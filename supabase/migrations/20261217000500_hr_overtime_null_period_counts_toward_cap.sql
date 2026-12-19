-- إصلاح أمامي لسقف تحويل الإضافي السنوي.
-- السجلات القديمة ذات period_month = NULL تُحتسب من سقف السنة أيضاً؛ وإلا
-- يستطيع التحويل الشهري تجاوز الحد بعد ترحيل/إدخال أرصدة إضافي قديمة.
-- لا يغيّر هذا الترحيل أي صف رصيد ولا يشغّل التحويل؛ يحدّث تعريف الدالة فقط.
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

  -- سقف سنوي: تشمل السجلات القديمة غير المرتبطة بشهر معيّن.
  v_max := app.hr_policy_num('overtime_to_leave_max_days_per_year', 12);
  select coalesce(sum(days), 0) into v_used
  from public.hr_leave_ledger
  where employee_id = p_employee and year = v_year and kind = 'overtime'
    and (period_month is null or period_month <> m);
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

revoke all on function app.hr_overtime_to_leave(uuid, date) from public, anon, authenticated;

do $check$
declare
  definition text;
begin
  select lower(pg_get_functiondef('app.hr_overtime_to_leave(uuid, date)'::regprocedure)) into definition;
  if position('period_month is null or period_month <> m' in definition) = 0 then
    raise exception 'HR_OVERTIME_LEGACY_CAP_SELFCHECK: NULL-month rows are not counted';
  end if;
  if has_function_privilege('authenticated', 'app.hr_overtime_to_leave(uuid, date)'::regprocedure, 'EXECUTE')
     or has_function_privilege('anon', 'app.hr_overtime_to_leave(uuid, date)'::regprocedure, 'EXECUTE') then
    raise exception 'HR_OVERTIME_LEGACY_CAP_SELFCHECK: client execution must remain revoked';
  end if;
end
$check$;
