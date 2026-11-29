-- 20261203000840 — الأجر اليومي لكل آلية مؤجرة، بوردية مرتبطة بشفتات النظام
--
-- طلب المستخدم (2026-11-29):
--   «الأجر اليومي للآلية أريده قابلاً للتخصيص — كل آلية نحدد أجرها اليومي، وليس أجراً ثابتاً
--    للجميع. لا نحتاج موضوع الشحنات بل سيكون حسب الشفت.»
--   «الشفت يكون حسب شفتات النظام الموجودة: مرن صباحي 5 ص → 5 م، مرن مسائي 5 م → 5 ص.»
--   «الأجر اليومي يتغير بوقت ويحتاج تاريخ سريان، ولا يغيّر شهراً ماضياً.»
--   «الوردية هي الوضع الافتراضي لكل آلية عند إضافتها.»

-- الأجر اليومي **سجل تاريخي** لا صف واحد: صف لكل (آلية، تاريخ سريان) في
-- public.rented_vehicle_daily_rates. رفع الأجر يضيف سعراً ولا يمحو السابق، فيبقى كشف الشهر الماضي
-- على سعره. (النسخة الأولى خزّنته في جدول التجاوز بصفتك صفاً واحداً فأضاع الماضي — أُصلح هنا.)
--
-- ما يضيفه:
--   840-①  جدول rented_vehicle_daily_rates + RLS (قراءة للمالية، كتابة عبر الدوال فقط).
--   840-②  app.rented_daily_rate(vehicle, month): الأجر اليومي الفعّال **لتاريخ الشهر المطلوب**
--           (آخر سريان <= آخر يوم في الشهر) — فلا يغيّر سعرٌ جديد شهراً ماضياً.
--   840-②-بrented_daily_rate_save / _clear (سبب إلزامي) + rented_daily_rates_list.
--   840-③  الشفت: app.rented_shift_block(shift) — مرن صباحي/مسائي، الوظيفة يوم واحد.
--           الوصف التشغيلي فقط؛ الحساب لا يعتمد عليه (الأجر عن اليوم لا عن الساعة).
--   840-④  سطر الأجر اليومي: الأساسي = الأجر اليومي × أيام الحضور (الزيارات لا تزيد ولا تنقص).
--   840-⑤  الوضع الافتراضي: per_shift عند إضافة الأجر، وختم الجرد ⑥ يحوّل الأيام القديمة إليه.
--   840-⑥  جرد الشهر: آلية لها أجر يومي بلا وضع محفوظ ⇒ تُحسب بالوردية تلقائياً.
--   840-⑦  مزامنة اليوم تكتب الوردية صراحةً (shifts_counted): خرجت الآلية ⇒ وردية واحدة.
--
-- ⚠️ لا يحذف صفوفاً، ولا يمسّ شهراً مصروفاً: كل الحساب يُقرأ عند العرض.

begin;

-- ═══ ① جدول الأجر اليومي — سجل تاريخي لا صف واحد ═══════════════════════════════
-- صف واحد لكل آلية كان يطمس السعر السابق، فيضيع أجر الشهر الماضي عند رفع الأجر.
-- لذلك: صف لكل (آلية، تاريخ سريان)، والمفتاح الأساسي مركّب فلا يطمس شيئاً.
create table if not exists public.rented_vehicle_daily_rates (
  vehicle_id     uuid not null references public.garage_vehicles(id) on delete cascade,
  effective_from date not null,
  daily_rate     numeric(14, 2) not null check (daily_rate >= 0),
  note           text check (note is null or length(note) <= 500),
  set_by         uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  primary key (vehicle_id, effective_from)
);

comment on table public.rented_vehicle_daily_rates is
  '20261203000840: الأجر اليومي لكل آلية مؤجرة بتاريخ سريان. صف لكل (آلية، تاريخ) — لا يطمس سعراً سابقاً، فالشهر الماضي يبقى على سعره.';

create index if not exists idx_rented_daily_rates_vehicle
  on public.rented_vehicle_daily_rates(vehicle_id, effective_from desc);

alter table public.rented_vehicle_daily_rates enable row level security;

drop policy if exists "rented_daily_rates: قراءة المالية" on public.rented_vehicle_daily_rates;
create policy "rented_daily_rates: قراءة المالية" on public.rented_vehicle_daily_rates
  for select to authenticated
  using (app.has_role(array['finance_officer','deputy_director','executive_director','ops_room','super_admin']));

-- الكتابة المباشرة ممنوعة: كل تعديل يمرّ بـ rented_daily_rate_save/_clear (تدقيق + سبب + صلاحية)
drop policy if exists "rented_daily_rates: منع الكتابة المباشرة" on public.rented_vehicle_daily_rates;
create policy "rented_daily_rates: منع الكتابة المباشرة" on public.rented_vehicle_daily_rates
  for insert to authenticated with check (false);
drop policy if exists "rented_daily_rates: منع التعديل المباشر" on public.rented_vehicle_daily_rates;
create policy "rented_daily_rates: منع التعديل المباشر" on public.rented_vehicle_daily_rates
  for update to authenticated using (false);
drop policy if exists "rented_daily_rates: منع الحذف المباشر" on public.rented_vehicle_daily_rates;
create policy "rented_daily_rates: منع الحذف المباشر" on public.rented_vehicle_daily_rates
  for delete to authenticated using (false);

-- ═══ ② الأجر الفعّال لشهر ════════════════════════════════════════════════════════
create or replace function app.rented_daily_rate(p_vehicle uuid, p_month date)
returns numeric
language sql stable security definer set search_path = public, app as $$
  select d.daily_rate
    from public.rented_vehicle_daily_rates d
   where d.vehicle_id = p_vehicle
     -- السريان يجب أن يقع داخل الشهر المطلوب أو قبله، لا بعده
     and d.effective_from <= (date_trunc('month', coalesce(p_month, current_date))
                              + interval '1 month' - interval '1 day')::date
   order by d.effective_from desc
   limit 1
$$;
comment on function app.rented_daily_rate(uuid, date) is
  '20261203000840: آخر أجر يومي سريانه <= آخر يوم في الشهر المطلوب. سعر بسريان لاحق لا يغيّر شهراً ماضياً.';

-- ═══ ②-ب الحفظ والإلغاء والقراءة (تناديها شاشة المالية) ═════════════════════════
create or replace function public.rented_daily_rate_save(
  p_vehicle_id uuid,
  p_daily_rate numeric,
  p_effective_from date default null,
  p_note text default null
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_from date := coalesce(p_effective_from, (now() at time zone 'Asia/Baghdad')::date); v_before jsonb;
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_RATES_FORBIDDEN'; end if;
  if p_daily_rate is null or p_daily_rate < 0 then raise exception 'RENTED_RATES_AMOUNT_INVALID'; end if;
  if not exists (select 1 from public.garage_vehicles
                  where id = p_vehicle_id and ownership_type = 'rented' and archived_at is null) then
    raise exception 'RENTED_VEHICLE_NOT_FOUND';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_before
    from public.rented_vehicle_daily_rates x where x.vehicle_id = p_vehicle_id;

  -- تاريخ واحد = صف واحد: نفس التاريخ يُحدَّث، والتواريخ الأخرى تبقى كما هي
  insert into public.rented_vehicle_daily_rates (vehicle_id, effective_from, daily_rate, note, set_by)
  values (p_vehicle_id, v_from, round(p_daily_rate, 2), nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (vehicle_id, effective_from) do update
     set daily_rate = excluded.daily_rate,
         note       = coalesce(excluded.note, public.rented_vehicle_daily_rates.note),
         set_by     = auth.uid();

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('daily_rate', p_vehicle_id::text, 'save_daily_rate', v_before,
          jsonb_build_object('daily_rate', p_daily_rate, 'effective_from', v_from),
          nullif(trim(coalesce(p_note, '')), ''), auth.uid());
end$$;

create or replace function public.rented_daily_rate_clear(
  p_vehicle_id uuid, p_reason text, p_effective_from date default null
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb;
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_RATES_FORBIDDEN'; end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'RENTED_REASON_REQUIRED'; end if;
  if not exists (select 1 from public.rented_vehicle_daily_rates where vehicle_id = p_vehicle_id) then
    raise exception 'RENTED_OVERRIDE_NOT_FOUND';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into v_before
    from public.rented_vehicle_daily_rates x where x.vehicle_id = p_vehicle_id;

  -- بلا تاريخ: يُلغى السجل كله (رجوع لأجر الوضع العادي). بتاريخ: يُلغى ذلك السعر وحده.
  if p_effective_from is null then
    delete from public.rented_vehicle_daily_rates where vehicle_id = p_vehicle_id;
  else
    delete from public.rented_vehicle_daily_rates
     where vehicle_id = p_vehicle_id and effective_from = p_effective_from;
  end if;

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('daily_rate', p_vehicle_id::text, 'clear_daily_rate', v_before,
          jsonb_build_object('cleared_from', p_effective_from), trim(p_reason), auth.uid());
end$$;

create or replace function public.rented_daily_rates_list()
returns table (
  vehicle_id uuid, db_number text, vehicle_name text, vehicle_category text,
  effective_from date, daily_rate numeric, note text, set_at timestamptz
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  if not app.has_role(array['finance_officer','deputy_director','executive_director','ops_room','super_admin']) then
    raise exception 'RENTED_RATES_FORBIDDEN';
  end if;
  return query
    select v.id, v.db_number, v.vehicle_name, v.vehicle_category,
           d.effective_from, d.daily_rate, d.note, d.created_at
      from public.garage_vehicles v
      join public.rented_vehicle_daily_rates d on d.vehicle_id = v.id
     where v.ownership_type = 'rented' and v.archived_at is null
     order by v.db_number, d.effective_from desc;
end$$;

comment on function public.rented_daily_rate_save(uuid, numeric, date, text) is
  '20261203000840: يضيف/يحدّث أجراً يومياً لتاريخ سريان معيّن. التواريخ الأخرى لا تُمسّ، ومُسجَّل في التدقيق.';
comment on function public.rented_daily_rate_clear(uuid, text, date) is
  '20261203000840: يلغي أجراً بتاريخ محدد، أو السجل كله عند ترك التاريخ فارغاً. بسبب إلزامي.';

revoke all on function public.rented_daily_rate_save(uuid, numeric, date, text) from public, anon;
revoke all on function public.rented_daily_rate_clear(uuid, text, date) from public, anon;
grant execute on function public.rented_daily_rate_save(uuid, numeric, date, text) to authenticated, service_role;
grant execute on function public.rented_daily_rate_clear(uuid, text, date) to authenticated, service_role;
grant execute on function public.rented_daily_rates_list() to authenticated, service_role;

-- ═══ ③ مثال الشفت — وصف تشغيلي لا يدخل الحساب ═══════════════════════════════════
-- «مرن صباحي» 05:00 → 17:00 و«مرن مسائي» 17:00 → 05:00 من الغد (نفس تعريف hr_shifts).
-- الشفت يحدّد **أي يوم** تُحسب فيه الآلية، وبما أن الوحدة أجر **يوم** كامل فالوردية = 1 لكل يوم حضور.
create or replace function app.rented_shift_block(p_shift text)
returns table (shift_key text, label_ar text, starts_at time, ends_at time, crosses_midnight boolean, shifts_per_day int)
language sql immutable as $$
  select v.k, v.lbl, v.s, v.e, (v.e <= v.s), 1
    from (values
      ('morning', 'مرن صباحي', time '05:00', time '17:00'),
      ('evening', 'مرن مسائي',  time '17:00', time '05:00'),
      ('night',   'ليلي',       time '19:00', time '07:00')
    ) as v(k, lbl, s, e)
   where v.k = coalesce(nullif(trim(p_shift), ''), 'morning')
$$;
comment on function app.rented_shift_block(text) is
  '20261203000840: تعريف الشفتات كما في شفتات النظام (00215). الغرض توضيح أن اليوم = وردية واحدة، لا 12 وردية.';

-- ═══ ④ سطر الأجر اليومي داخل الكشف ═════════════════════════════════════════════
create or replace function app.rented_calc_day_rate(
  p_present_days numeric,
  p_daily_rate   numeric,
  p_minimum      numeric
) returns numeric
language sql immutable as $$
  select greatest(
           round(greatest(coalesce(p_present_days, 0), 0) * coalesce(p_daily_rate, 0), 2),
           coalesce(p_minimum, 0))
$$;
comment on function app.rented_calc_day_rate(numeric, numeric, numeric) is
  '20261203000840: الأساسي بالأجر اليومي = الأجر اليومي × أيام الحضور، ثم تُطبَّق الأرضية. الزيارات لا تدخل.';

-- ═══ ⑤ الوضع الافتراضي عند إضافة الأجر ═════════════════════════════════════════
create or replace function public.rented_salary_save(
  p_driver_external_id uuid, p_vehicle_id uuid, p_month date,
  p_salary_mode text default 'per_shift', p_amount numeric default 0, p_note text default null
) returns void
language plpgsql volatile security definer set search_path = public, app as $$
declare v_before jsonb; v_m date := date_trunc('month', p_month)::date; v_status text;
        v_mode text := coalesce(nullif(trim(p_salary_mode), ''), 'per_shift');
begin
  if not app.has_role(array['finance_officer', 'super_admin']) then raise exception 'RENTED_SALARY_FORBIDDEN'; end if;
  if v_mode not in ('monthly', 'daily', 'per_shipment', 'per_shift') then
    raise exception 'RENTED_SALARY_MODE_INVALID';
  end if;
  if not exists (select 1 from public.garage_vehicles
                  where id = p_vehicle_id and ownership_type = 'rented' and archived_at is null) then
    raise exception 'RENTED_VEHICLE_NOT_FOUND';
  end if;
  select status into v_status from public.rented_attendance_months where month = v_m;
  if v_status = 'finance_paid' then raise exception 'RENTED_MONTH_LOCKED'; end if;

  -- 840-⑤: الوحدة (وردية/شحنة) يجوز أن تكون بصفر لأن السعر يأتي من بطاقة الأسعار.
  --        الشهري/اليومي يحتاجان رقماً موجباً.
  if p_amount is null or p_amount < 0 then raise exception 'RENTED_SALARY_AMOUNT_INVALID'; end if;
  if v_mode in ('monthly', 'daily') and p_amount <= 0 then raise exception 'RENTED_SALARY_AMOUNT_INVALID'; end if;

  select to_jsonb(x) into v_before from public.rented_driver_salaries x
   where x.driver_external_id = p_driver_external_id and x.vehicle_id = p_vehicle_id and x.month = v_m;

  insert into public.rented_driver_salaries
         (driver_external_id, vehicle_id, month, salary_mode, monthly_amount, daily_amount,
          shipment_amount, shift_amount, note, set_by)
  values (p_driver_external_id, p_vehicle_id, v_m, v_mode,
          case when v_mode = 'monthly' then round(p_amount, 2) else 0 end,
          case when v_mode = 'daily'   then round(p_amount, 2) else 0 end,
          case when v_mode = 'per_shipment' then round(p_amount, 2) else 0 end,
          case when v_mode = 'per_shift'    then round(p_amount, 2) else 0 end,
          nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (driver_external_id, vehicle_id, month) do update
     set salary_mode     = excluded.salary_mode,
         monthly_amount  = excluded.monthly_amount,
         daily_amount    = excluded.daily_amount,
         shipment_amount = excluded.shipment_amount,
         shift_amount    = excluded.shift_amount,
         note            = excluded.note,
         set_by          = auth.uid(),
         updated_at      = now();

  insert into public.rented_attendance_audit (entity, entity_id, action, before, after, reason, actor)
  values ('salary', p_driver_external_id::text || '/' || p_vehicle_id::text,
          'save_salary', v_before,
          jsonb_build_object('mode', v_mode, 'amount', p_amount, 'month', to_char(v_m, 'YYYY-MM')),
          nullif(trim(coalesce(p_note, '')), ''), auth.uid());
end$$;

-- ═══ ⑦ جرد الشهر: الأجر اليومي ⇒ وضع الوردية تلقائياً ══════════════════════════
-- لا يلمس شهراً مصروفاً، ولا صفاً له وضع محفوظ صراحةً (اختيار المالية يتقدّم).
create or replace function app.rented_daily_rate_sweep(p_month date)
returns int
language plpgsql volatile security definer set search_path = public, app as $$
declare v_m date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Baghdad')::date))::date;
        v_n int := 0; r record;
begin
  if exists (select 1 from public.rented_attendance_months where month = v_m and status = 'finance_paid') then
    return 0;
  end if;

  for r in
    select distinct a.driver_external_id, a.vehicle_id
      from public.rented_attendance_days a
     where a.day between v_m and (v_m + interval '1 month')::date - 1
       and app.rented_daily_rate(a.vehicle_id, v_m) is not null
       and not exists (select 1 from public.rented_driver_salaries s
                        where s.driver_external_id = a.driver_external_id
                          and s.vehicle_id = a.vehicle_id and s.month = v_m)
  loop
    insert into public.rented_driver_salaries
           (driver_external_id, vehicle_id, month, salary_mode, shift_amount)
    values (r.driver_external_id, r.vehicle_id, v_m, 'per_shift', 0)
    on conflict (driver_external_id, vehicle_id, month) do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end$$;
revoke all on function app.rented_daily_rate_sweep(date) from public, anon;
comment on function app.rented_daily_rate_sweep(date) is
  '20261203000840: يضمن أن كل آلية لها أجر يومي مُحدَّد تُحسب في الشهر بالوردية، دون المساس بأي وضع اختارته المالية أو شهر مصروف.';

-- ═══ ⑦-ب مزامنة اليوم: الوردية = 1 لكل يوم خرجت فيه الآلية ══════════════════════
-- طلب المستخدم: «الشفت مرن صباحي 5ص→5م … اليوم وردية واحدة». كانت المزامنة تكتب departures_count
-- فقط وتترك shifts_counted فارغاً، والكشف يعوّضه بـ coalesce. الآن يُكتب صراحةً:
--    خرجت الآلية ولو مرة واحدة ⇒ وردية واحدة · لم تخرج ⇒ صفر.
-- لا يمسّ تعديلاً يدوياً للشحنات، ولا صفاً مصدره manual.
create or replace function app.rented_attendance_sync_day(p_day date)
returns integer
language plpgsql security definer set search_path to 'public', 'app' as $$
declare v_n int := 0; v_today date := (now() at time zone 'Asia/Baghdad')::date;
begin
  if p_day is null then raise exception 'RENTED_ATT_DAY_REQUIRED'; end if;
  if p_day > v_today then return 0; end if;
  with dep as (
    select d.vehicle_id, d.driver_external_id, min(d.departed_at) as first_at, count(*)::int as n, max(d.shift) as shift
      from public.garage_departures d join public.garage_vehicles v on v.id = d.vehicle_id
     where v.ownership_type = 'rented' and d.driver_external_id is not null
       and (d.departed_at at time zone 'Asia/Baghdad')::date = p_day
     group by d.vehicle_id, d.driver_external_id
  ), assigned as (
    select a.vehicle_id, a.driver_external_id
      from public.garage_vehicle_shift_assignments a join public.garage_vehicles v on v.id = a.vehicle_id
     where v.ownership_type = 'rented' and a.driver_external_id is not null
       and a.starts_at < ((p_day + 1)::timestamp at time zone 'Asia/Baghdad')
       and (a.ends_at is null or a.ends_at >= (p_day::timestamp at time zone 'Asia/Baghdad'))
    union
    select d.vehicle_id, d.driver_external_id from dep d
  )
  insert into public.rented_attendance_days
    (driver_external_id, vehicle_id, day, shift, status, first_departure_at, departures_count, shifts_counted, source)
  select a.driver_external_id, a.vehicle_id, p_day, dep.shift,
         case when coalesce(dep.n, 0) > 0 then 'present' else 'absent' end,
         dep.first_at, coalesce(dep.n, 0),
         -- 840-⑦-ب: يوم = وردية واحدة
         case when coalesce(dep.n, 0) > 0 then 1 else 0 end, 'sync'
    from assigned a left join dep on dep.vehicle_id = a.vehicle_id and dep.driver_external_id = a.driver_external_id
  on conflict (driver_external_id, vehicle_id, day) do update
     set status = excluded.status, first_departure_at = excluded.first_departure_at,
         departures_count = excluded.departures_count,
         shifts_counted = excluded.shifts_counted,
         shift = coalesce(excluded.shift, public.rented_attendance_days.shift), updated_at = now()
   where public.rented_attendance_days.source = 'sync';
  get diagnostics v_n = row_count;
  return v_n;
end$$;
comment on function app.rented_attendance_sync_day(date) is
  '20261203000840: يبني صفوف الحضور من انطلاقات الكراج. shifts_counted = 1 لكل يوم خرجت فيه الآلية (اليوم وردية واحدة).';


-- ═══ ⑧ الكشف: الأساسي = الأجر اليومي × أيام الحضور ═══════════════════════════
-- أُعيد بناء app.rented_settlement_rows كاملاً هنا ليكون الملف مرجعاً واحداً للحالة النهائية.
-- الأساسي يُحسب **مرة واحدة** في CTE calc (base_amt) ثم تُبنى عليه الضريبة والصافي،
-- كي لا تختلف الأرقام بين الأعمدة (كانت المعادلة مكرَّرة ثلاث مرات في 000810).
drop function if exists app.rented_settlement_rows(date);

drop function if exists app.rented_settlement_rows(date);

create or replace function app.rented_settlement_rows(p_month date)
returns table (
  driver_external_id uuid, driver_name text, contractor_name text,
  vehicle_id uuid, db_number text, vehicle_name text, garage_parent_sector text,
  present_days int, absent_days int, days_in_month int,
  salary_mode text, monthly_amount numeric, daily_amount numeric, daily_value numeric,
  base_amount numeric, absence_deduction numeric, tax_mode text, tax_value numeric, tax_amount numeric,
  net_amount numeric, tons_discharged numeric, monthly_target_tons numeric, tons_per_trip numeric,
  trips_required int, has_salary boolean, tax_set boolean,
  -- 20261203000810: حقول الأجر بالوحدة
  shipments_counted numeric, shifts_counted numeric,
  shipment_price numeric, shift_price numeric,
  shipment_amount numeric, shift_amount numeric, piece_amount numeric,
  -- 20261203000840: الأجر اليومي لكل آلية
  daily_rate numeric, day_rate_from date, present_days_for_day_rate int
)
language sql stable security definer set search_path = public, app as $$
  with m as (
    select date_trunc('month', p_month)::date as first_day,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as last_day,
           extract(day from (date_trunc('month', p_month) + interval '1 month' - interval '1 day'))::int as dim
  ),
  att as (
    select a.driver_external_id, a.vehicle_id,
           count(*) filter (where a.status = 'present')::int as present_days,
           count(*) filter (where a.status = 'absent')::int  as absent_days,
           coalesce(sum(a.tons_discharged), 0) as tons,
           coalesce(sum(coalesce(a.shipments_counted, a.trips_count)), 0) as shipments,
           coalesce(sum(coalesce(a.shifts_counted,
                                 case when a.departures_count > 0 then 1 else 0 end)), 0) as shifts
      from public.rented_attendance_days a, m
     where a.day between m.first_day and m.last_day
     group by a.driver_external_id, a.vehicle_id
  ),
  -- السعر الفعّال للشهر: آخر سطر سريانه <= أول الشهر
  rate as (
    select r.* from public.rented_shipment_rates r, m
     where r.effective_from <= m.first_day
     order by r.effective_from desc
     limit 1
  ),
  keys as (
    select a.driver_external_id, a.vehicle_id from att a
    union
    select s.driver_external_id, s.vehicle_id from public.rented_driver_salaries s, m where s.month = m.first_day
  ),
  -- دمج السعر: تجاوز الآلية يتقدّم على العام (الحقل غير الفارغ فقط)
  pr as (
    select k.driver_external_id, k.vehicle_id,
           coalesce(o.shipment_price,       r.shipment_price)       as shipment_price,
           coalesce(o.extra_shipment_price, r.extra_shipment_price) as extra_shipment_price,
           coalesce(o.free_shipments,       r.free_shipments)       as free_shipments,
           coalesce(o.shipment_minimum,     r.shipment_minimum)     as shipment_minimum,
           coalesce(o.shift_price,          r.shift_price)          as shift_price,
           coalesce(o.extra_shift_price,    r.extra_shift_price)    as extra_shift_price,
           coalesce(o.free_shifts,          r.free_shifts)          as free_shifts,
           coalesce(o.shift_minimum,        r.shift_minimum)        as shift_minimum
      from keys k
      cross join rate r
      left join public.rented_vehicle_rate_overrides o on o.vehicle_id = k.vehicle_id
  ),
  calc as (
    select k.driver_external_id, k.vehicle_id, m.dim,
           pr.shipment_price, pr.extra_shipment_price, pr.free_shipments, pr.shipment_minimum,
           pr.shift_price, pr.extra_shift_price, pr.free_shifts, pr.shift_minimum,
           coalesce(att.present_days, 0) as p_days,
           coalesce(att.absent_days, 0)  as a_days,
           coalesce(att.tons, 0)         as tons,
           coalesce(att.shipments, 0)    as shipments,
           coalesce(att.shifts, 0)       as shifts,
           s.salary_mode, s.monthly_amount, s.daily_amount,
           -- سعر السائق الخاص يتقدّم على السعر العام عند الوحدة
           case when coalesce(s.shipment_amount, 0) > 0 then s.shipment_amount else pr.shipment_price end as eff_shipment_price,
           case when coalesce(s.shift_amount, 0)    > 0 then s.shift_amount    else pr.shift_price    end as eff_shift_price,
           -- 20261203000840: الأجر اليومي يُقرأ مرة واحدة لكل سطر
           app.rented_daily_rate(k.vehicle_id, m.first_day) as dr_daily,
           case
                        when app.rented_daily_rate(k.vehicle_id, m.first_day) is not null
                          then app.rented_calc_day_rate(coalesce(att.present_days, 0),
                                app.rented_daily_rate(k.vehicle_id, m.first_day),
                                pr.shift_minimum)
                        else case s.salary_mode
                          when 'monthly'      then round(coalesce(s.monthly_amount, 0) * coalesce(att.present_days, 0) / m.dim, 2)
                          when 'daily'        then round(coalesce(s.daily_amount, 0) * coalesce(att.present_days, 0), 2)
                          when 'per_shipment' then app.rented_calc_piece_pay(
                                coalesce(att.shipments, 0),
                                case when coalesce(s.shipment_amount, 0) > 0 then s.shipment_amount else pr.shipment_price end,
                                pr.extra_shipment_price, pr.free_shipments, pr.shipment_minimum)
                          when 'per_shift'    then app.rented_calc_piece_pay(
                                coalesce(att.shifts, 0),
                                case when coalesce(s.shift_amount, 0) > 0 then s.shift_amount else pr.shift_price end,
                                pr.extra_shift_price, pr.free_shifts, pr.shift_minimum)
                          else 0 end
                      end as base_amt
      from keys k
      cross join m
      join pr on pr.driver_external_id = k.driver_external_id and pr.vehicle_id = k.vehicle_id
      left join att on att.driver_external_id = k.driver_external_id and att.vehicle_id = k.vehicle_id
      left join public.rented_driver_salaries s
             on s.driver_external_id = k.driver_external_id and s.vehicle_id = k.vehicle_id and s.month = m.first_day
  )
  select c.driver_external_id,
         ed.full_name,
         ed.contractor_name,
         c.vehicle_id,
         v.db_number,
         v.vehicle_name,
         v.garage_parent_sector,
         c.p_days,
         c.a_days,
         c.dim,
         c.salary_mode,
         c.monthly_amount,
         c.daily_amount,
         -- قيمة اليوم (للعرض): الأجر اليومي للآلية إن وُجد، وإلا قيمة اليوم حسب الوضع
         case when c.dr_daily is not null then c.dr_daily
              when c.salary_mode = 'monthly' then round(c.monthly_amount / c.dim, 2)
              when c.salary_mode = 'daily'   then c.daily_amount
              else 0 end as daily_value,
         -- 840-④: الأجر اليومي يتقدّم على كل الأوضاع عند وجوده
         coalesce(c.base_amt, 0) as base_amount,
         -- خصم الغياب للشهري فقط، ولا يُطبَّق عند وجود أجر يومي
         case when c.salary_mode = 'monthly' and c.dr_daily is null
              then greatest(round(c.monthly_amount - (c.monthly_amount * c.p_days / c.dim), 2), 0)
              else 0 end as absence_deduction,
         t.mode,
         coalesce(t.fixed_amount, t.pct),
         -- الضريبة من الأساسي الفعلي نفسه (أي وضع)
         case when t.mode = 'fixed'   then t.fixed_amount
              when t.mode = 'percent' then round(coalesce(c.base_amt, 0) * t.pct / 100, 2)
              else 0 end as tax_amount,
         case when c.salary_mode is null and c.dr_daily is null then 0
              else greatest(coalesce(c.base_amt, 0)
                            - (case when t.mode = 'fixed'   then coalesce(t.fixed_amount, 0)
                                    when t.mode = 'percent' then round(coalesce(c.base_amt, 0) * t.pct / 100, 2)
                                    else 0 end), 0) end as net_amount,
         c.tons,
         coalesce(ds.monthly_target_tons, 0),
         ds.tons_per_trip,
         case when ds.tons_per_trip is null or ds.tons_per_trip = 0 then null
              else ceil(coalesce(ds.monthly_target_tons, 0) / ds.tons_per_trip)::int end as trips_required,
         (c.salary_mode is not null or c.dr_daily is not null) as has_salary,
         t.vehicle_id is not null as tax_set,
         -- حقول الوحدة
         c.shipments,
         c.shifts,
         c.eff_shipment_price,
         c.eff_shift_price,
         case when c.salary_mode = 'per_shipment' then c.eff_shipment_price else 0 end as shipment_amount,
         case when c.salary_mode = 'per_shift'    then c.eff_shift_price    else 0 end as shift_amount,
         case when c.dr_daily is not null then 0
              when c.salary_mode = 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
              when c.salary_mode = 'per_shift'    then app.rented_calc_piece_pay(c.shifts,    c.eff_shift_price,    c.extra_shift_price,    c.free_shifts,    c.shift_minimum)
              else 0 end as piece_amount,
         -- 20261203000840: حقول الأجر اليومي
         c.dr_daily,
         (select max(d.effective_from) from public.rented_vehicle_daily_rates d
           where d.vehicle_id = c.vehicle_id
             and d.effective_from <= (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date),
         case when c.dr_daily is not null then c.p_days else 0 end
    from calc c
    join public.station_external_drivers ed on ed.id = c.driver_external_id
    join public.garage_vehicles v           on v.id  = c.vehicle_id
    left join public.rented_vehicle_taxes t on t.vehicle_id = c.vehicle_id
    left join public.rented_vehicle_discharge_settings ds on ds.vehicle_id = c.vehicle_id
$$;
revoke all on function app.rented_settlement_rows(date) from public, anon;
grant execute on function app.rented_settlement_rows(date) to authenticated, service_role;

comment on function app.rented_settlement_rows(date) is
  '20261203000840: كشف المستحقات. الأجر اليومي للآلية (إن حُدّد) يتقدّم على الوضع ويُحسب بأيام الحضور فقط، لا بعدد زيارات المحطة.';

commit;
