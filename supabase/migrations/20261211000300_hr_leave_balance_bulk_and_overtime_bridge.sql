-- ─────────────────────────────────────────────────────────────────────────────
-- 20261211000300_hr_leave_balance_bulk_and_overtime_bridge.sql
--
-- طلب المستخدم:
--   · رصيد الإجازات الافتراضي = ١٢ يوماً في السنة (بدل ٣٠).
--   · منح/تعديل الرصيد ليس لموظف واحد فقط: قسم كامل · قسم فرعي · مسمى وظيفي
--     · شفت · مجموعة أفراد — مع إمكانية استثناء أفراد من المجموعة.
--   · تحويل الدوام الإضافي إلى إجازات: إذا ساوت الساعات الإضافية ساعات
--     شفت الموظف نفسه ⇒ يوم إجازة. تحويل شهري تلقائي، بلا حاجة لموافقة مدير.
--
-- ما كان موجوداً (فحص):
--   · hr_balance_set_grant(p_employee uuid, …) — موظف واحد فقط، لا صيغة جماعية.
--   · hr_leave_ledger يقبل kind='overtime' لكن لا دالة تكتبه ⇒ معامل ميت.
--   · overtime_minutes_per_leave_day في السياسة = null ولا دالة تقرأه.
--   · ١٢٣ موظفاً نشطاً، ٨ فقط لديهم منحة (تلقائية من app.hr_ensure_grant).
--
-- ملاحظة مهمة على الأرصدة القائمة:
--   المنح المخزّنة لا تُعاد كتابتها. تغيير annual_leave_days_default إلى ١٢
--   يؤثر على المنح المستقبلية فقط. المنح الـ٨ القائمة تبقى كما هي حتى تُعدَّل
--   صراحةً — لا نلمس بيانات سابقة بلا طلب.
-- ─────────────────────────────────────────────────────────────────────────────

-- ═══ ١) السياسة: ١٢ يوماً + تفعيل جسر الإضافي ═══════════════════════════════
update public.hr_policy
set settings = settings
  || jsonb_build_object(
       'annual_leave_days_default', 12,
       -- ساعات التحويل تُشتق من شفت الموظف نفسه؛ هذا الرقم لا يُستخدم
       -- إلا كبديل عند غياب شفت (موظف بلا تعيين شفت).
       'overtime_to_leave_fallback_hours', 8,
       -- تفعيل الجسر
       'overtime_to_leave_enabled', true,
       -- أقصى أيام تُضاف من الإضافي في السنة الواحدة
       'overtime_to_leave_max_days_per_year', 12
     )
where id = 1;

-- ═══ ٢) دوال مساعدة ═════════════════════════════════════════════════════════

-- ساعات شفت الموظف في تاريخ معيّن. تعتمد app.hr_effective_shift أولاً
-- (يحترم start_override/end_override)، ثم required_hours للشفتات المرنة،
-- ثم الفرق بين البداية والنهاية مع معالجة الشفتات الليلية، ثم البديل ٨.
create or replace function app.hr_shift_hours(p_employee uuid, p_date date default current_date)
returns numeric
language plpgsql stable security definer set search_path = public, app as $$
declare s record; v_hours numeric;
begin
  select * into s from app.hr_effective_shift(p_employee, p_date);
  if not found then
    return app.hr_policy_num('overtime_to_leave_fallback_hours', 8);
  end if;

  -- الشفتات المرنة تعرّف ساعاتها صراحةً
  if s.required_hours is not null and s.required_hours > 0 then
    return round(s.required_hours::numeric, 2);
  end if;

  -- الشفتات الثابتة: الفرق بين البداية والنهاية
  select extract(epoch from (s.end_time - s.start_time)) / 3600 into v_hours;
  if v_hours <= 0 then
    -- شفت ليلي يعبر منتصف الليل (مثال 22:00 → 05:00)
    v_hours := v_hours + 24;
  end if;
  if v_hours is null or v_hours <= 0 then
    return app.hr_policy_num('overtime_to_leave_fallback_hours', 8);
  end if;
  return round(v_hours, 2);
end$$;

-- الأيام المستحقة من الإضافي لموظف في شهر معيّن.
-- المنطق: مجموع الدقائق الإضافية المعتمدة ÷ (ساعات الشفت × ٦٠).
-- مثال: شفت ٨ ساعات + ٤٨٠ دقيقة إضافية ⇒ يوم واحد.
-- مثال: شفت ١٢ ساعة + ٤٨٠ دقيقة إضافية ⇒ ٠.٦٧ يوم.
create or replace function app.hr_overtime_leave_days(p_employee uuid, p_month date)
returns numeric
language plpgsql stable security definer set search_path = public, app as $$
declare
  m date := date_trunc('month', p_month)::date;
  v_minutes int;
  v_hours numeric;
  v_day_minutes numeric;
begin
  select coalesce(sum(ot_early_minutes + ot_late_minutes), 0) into v_minutes
  from public.hr_attendance_days
  where employee_id = p_employee
    and work_date >= m and work_date < (m + interval '1 month')::date;

  if v_minutes <= 0 then return 0; end if;

  -- منتصف الشهر لضمان التقاط تعيين الشفت الساري.
  -- ملاحظة: date + interval ينتج timestamp، لذا يلزم ::date وإلا فشل حلّ الدالة.
  v_hours := app.hr_shift_hours(p_employee, (m + interval '15 days')::date);
  v_day_minutes := v_hours * 60;
  if v_day_minutes <= 0 then return 0; end if;

  return round(v_minutes / v_day_minutes, 2);
end$$;

-- ═══ ٣) الجسر: تحويل شهري تلقائي ═════════════════════════════════════════════

-- يحوّل الإضافي المتراكم في شهر إلى أيام رصيد لموظف واحد.
-- idempotent: صف واحد لكل (موظف، شهر) — إعادة التشغيل تحدّثه لا تكرّره.
-- يُسجَّل في hr_leave_ledger بـ kind='overtime' و period_month = الشهر.
create or replace function app.hr_overtime_to_leave(p_employee uuid, p_month date)
returns numeric
language plpgsql security definer set search_path = public, app as $$
declare
  m date := date_trunc('month', p_month)::date;
  v_days numeric;
  v_year int := extract(year from m)::int;
  v_max numeric;
  v_used numeric;
  v_existing numeric;
begin
  if not app.hr_policy_bool('overtime_to_leave_enabled', true) then return 0; end if;

  v_days := app.hr_overtime_leave_days(p_employee, m);
  if v_days <= 0 then return 0; end if;

  -- سقف سنوي حتى لا يتحول الإضافي إلى رصيد غير محدود
  v_max := app.hr_policy_num('overtime_to_leave_max_days_per_year', 12);
  select coalesce(sum(days), 0) into v_used
  from public.hr_leave_ledger
  where employee_id = p_employee and year = v_year and kind = 'overtime'
    and period_month <> m;
  select coalesce(days, 0) into v_existing
  from public.hr_leave_ledger
  where employee_id = p_employee and period_month = m and kind = 'overtime';
  v_days := least(v_days, greatest(v_max - v_used, 0));
  if v_days <= 0 then return 0; end if;

  insert into public.hr_leave_ledger (employee_id, year, kind, days, period_month, note)
  values (p_employee, v_year, 'overtime', v_days, m,
          format('تحويل دوام إضافي شهر %s — %s يوم من ساعات الشفت',
                 to_char(m, 'MM/YYYY'), v_days))
  on conflict (employee_id, period_month) where kind = 'overtime'
  do update set days = excluded.days, note = excluded.note;

  return v_days;
end$$;

-- يشغّل التحويل لكل الموظفين النشطين في شهر معيّن.
-- يُنادى من pg_cron شهرياً، ويمكن استدعاؤه يدوياً لإعادة الحساب.
create or replace function app.hr_overtime_to_leave_month(p_month date)
returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  r record;
  v_days numeric;
  v_count int := 0;
  v_total numeric := 0;
begin
  for r in
    select distinct a.employee_id
    from public.hr_attendance_days a
    join public.employees e on e.id = a.employee_id
    where a.work_date >= date_trunc('month', p_month)::date
      and a.work_date < (date_trunc('month', p_month)::date + interval '1 month')::date
      and (a.ot_early_minutes > 0 or a.ot_late_minutes > 0)
      and e.archived_at is null
  loop
    v_days := app.hr_overtime_to_leave(r.employee_id, p_month);
    if v_days > 0 then
      v_count := v_count + 1;
      v_total := v_total + v_days;
    end if;
  end loop;
  return jsonb_build_object('month', date_trunc('month', p_month)::date,
                            'employees_credited', v_count,
                            'total_days', round(v_total, 2));
end$$;

-- ═══ ٤) المنح الجماعي ════════════════════════════════════════════════════════

-- معاينة: من سيشمله المنح؟ (نفس منطق التطبيق — تُستدعى قبل التنفيذ)
create or replace function public.hr_balance_bulk_preview(
  p_year integer default null,
  p_department uuid default null,
  p_branch uuid default null,
  p_job_title uuid default null,
  p_shift uuid default null,
  p_employee_ids uuid[] default null,
  p_exclude_ids uuid[] default null
)
returns table (
  employee_id uuid,
  employee_number text,
  full_name text,
  department_name text,
  shift_name text,
  current_grant numeric,
  has_grant boolean
)
language plpgsql stable security definer set search_path = public, app as $$
declare y int := coalesce(p_year, extract(year from current_date)::int);
begin
  if not app.has_role(array['hr_officer','super_admin','ops_room_manager']) then
    raise exception 'HR_FORBIDDEN';
  end if;

  return query
  select e.id, e.employee_number, e.full_name,
         d.name,
         sh.name,
         coalesce(l.days, 0),
         l.id is not null
  from public.employees e
  left join public.departments d on d.id = e.department_id
  left join lateral (
    select s.name from app.hr_effective_shift(e.id, current_date) s limit 1
  ) shift_row on true
  left join public.hr_shifts sh on sh.name = shift_row.name
  left join public.hr_leave_ledger l
    on l.employee_id = e.id and l.year = y and l.kind = 'grant'
  where e.archived_at is null
    and (p_department is null or e.department_id = p_department or d.parent_id = p_department)
    and (p_branch is null or e.branch_id = p_branch)
    and (p_job_title is null or e.job_title_id = p_job_title)
    and (p_shift is null or exists (
          select 1 from public.employee_shift_assignments a
          where a.employee_id = e.id and a.shift_id = p_shift
        ))
    and (p_employee_ids is null or e.id = any(p_employee_ids))
    and (p_exclude_ids is null or not (e.id = any(p_exclude_ids)))
  order by d.name, e.full_name;
end$$;

-- التنفيذ: يمنح/يعدّل رصيداً لكل من شملهم المعيار، في عملية واحدة.
-- p_mode: 'set' يستبدل المنحة · 'add' يضيف إليها
create or replace function public.hr_balance_bulk_grant(
  p_days numeric,
  p_year integer default null,
  p_department uuid default null,
  p_branch uuid default null,
  p_job_title uuid default null,
  p_shift uuid default null,
  p_employee_ids uuid[] default null,
  p_exclude_ids uuid[] default null,
  p_mode text default 'set',
  p_note text default null
)
returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  y int := coalesce(p_year, extract(year from current_date)::int);
  r record;
  v_after numeric;
  v_created int := 0;
  v_updated int := 0;
  v_total numeric := 0;
begin
  if not app.has_role(array['hr_officer','super_admin','ops_room_manager','ops_room']) then
    raise exception 'HR_FORBIDDEN';
  end if;
  if p_days is null or p_days < 0 or p_days > 365 then raise exception 'HR_AMOUNT_INVALID'; end if;
  if p_mode not in ('set','add') then raise exception 'HR_MODE_INVALID'; end if;

  for r in select * from public.hr_balance_bulk_preview(
             y, p_department, p_branch, p_job_title, p_shift, p_employee_ids, p_exclude_ids)
  loop
    if p_mode = 'set' then v_after := p_days; else v_after := r.current_grant + p_days; end if;
    if v_after > 365 then v_after := 365; end if;

    if r.has_grant then
      update public.hr_leave_ledger
      set days = v_after, created_by = auth.uid(), created_at = now(),
          note = coalesce(nullif(trim(p_note), ''), 'تعديل جماعي — ' || p_days || ' يوم')
      where employee_id = r.employee_id and year = y and kind = 'grant';
      v_updated := v_updated + 1;
    else
      insert into public.hr_leave_ledger (employee_id, year, kind, days, note, created_by)
      values (r.employee_id, y, 'grant', v_after,
              coalesce(nullif(trim(p_note), ''), 'منحة جماعية — ' || p_days || ' يوم'), auth.uid());
      v_created := v_created + 1;
    end if;
    v_total := v_total + v_after;
  end loop;

  insert into public.audit_logs (table_name, record_id, operation, old_row, new_row, actor_id)
  values ('hr_leave_ledger', 'bulk:' || y || ':' || now()::text, 'UPDATE',
          jsonb_build_object('mode', p_mode, 'days', p_days, 'year', y),
          jsonb_build_object('department', p_department, 'branch', p_branch,
                             'job_title', p_job_title, 'shift', p_shift,
                             'created', v_created, 'updated', v_updated,
                             'excluded', p_exclude_ids), auth.uid());

  return jsonb_build_object('year', y, 'mode', p_mode, 'days', p_days,
                            'created', v_created, 'updated', v_updated,
                            'total_days', round(v_total, 2));
end$$;

-- ═══ ٥) الصلاحيات ════════════════════════════════════════════════════════════
revoke all on function app.hr_shift_hours(uuid, date) from public, anon, authenticated;
revoke all on function app.hr_overtime_leave_days(uuid, date) from public, anon, authenticated;
revoke all on function app.hr_overtime_to_leave(uuid, date) from public, anon, authenticated;
revoke all on function app.hr_overtime_to_leave_month(date) from public, anon, authenticated;

grant execute on function public.hr_balance_bulk_preview(integer, uuid, uuid, uuid, uuid, uuid[], uuid[]) to authenticated;
grant execute on function public.hr_balance_bulk_grant(numeric, integer, uuid, uuid, uuid, uuid, uuid[], uuid[], text, text) to authenticated;

-- ═══ ٦) الجدولة: أول كل شهر ══════════════════════════════════════════════════
select cron.unschedule('hr_overtime_to_leave_monthly')
where exists (select 1 from cron.job where jobname = 'hr_overtime_to_leave_monthly');

select cron.schedule(
  'hr_overtime_to_leave_monthly',
  '15 1 1 * *',   -- الأول من كل شهر 01:15 UTC (04:15 بغداد)
  $$ select app.hr_overtime_to_leave_month((current_date - interval '1 month')::date) $$
);

comment on function public.hr_balance_bulk_grant is
  'منح/تعديل رصيد إجازات جماعي: قسم · قسم فرعي · مسمى · شفت · أفراد، مع استثناء (20261211000300)';
comment on function app.hr_overtime_to_leave is
  'تحويل الإضافي إلى أيام رصيد: دقائق الإضافي ÷ (ساعات الشفت × ٦٠) — شهري تلقائي (20261211000300)';
