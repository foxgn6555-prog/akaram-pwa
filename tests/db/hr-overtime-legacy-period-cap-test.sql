-- Regression: legacy overtime ledger rows without a period_month still consume the yearly cap.
-- Safe on a disposable PostgreSQL test DB; the outer transaction rolls back every fixture/change.
begin;

do $test$
declare
  employee uuid := gen_random_uuid();
  month_start date := date '2099-01-01';
  month_days numeric;
  credited numeric;
begin
  update public.hr_policy
     set settings = settings || jsonb_build_object(
       'overtime_to_leave_enabled', true,
       'overtime_to_leave_fallback_hours', 8,
       'overtime_to_leave_max_days_per_year', 12
     )
   where id = 1;
  if not found then raise exception 'TEST_FIXTURE: hr_policy row 1 is missing'; end if;

  insert into public.employees (id, employee_number, full_name, hire_date)
  values (employee, 'TEST-OT-' || replace(employee::text, '-', ''), 'اختبار سقف الإضافي القديم', month_start - 365);

  -- 4 days in a legacy row with no month + an existing 2-day current-month row.
  insert into public.hr_leave_ledger (employee_id, year, kind, days, period_month, note)
  values
    (employee, extract(year from month_start)::int, 'overtime', 4, null, 'legacy annual overtime'),
    (employee, extract(year from month_start)::int, 'overtime', 2, month_start, 'existing month value');

  -- No assigned shift: the configured 8-hour fallback makes 4800 minutes equal 10 days.
  -- Bypass only the derived-metrics trigger: this regression isolates the conversion cap.
  perform set_config('app.hr_metrics_running', '1', true);
  insert into public.hr_attendance_days (
    employee_id, work_date, status, source, ot_early_minutes, ot_late_minutes
  ) values (employee, month_start, 'present', 'manual', 4800, 0);

  credited := app.hr_overtime_to_leave(employee, month_start);
  if credited <> 8 then
    raise exception 'FAIL legacy rows must reduce available annual cap: expected 8, got %', credited;
  end if;
  select days into month_days from public.hr_leave_ledger
   where employee_id = employee and period_month = month_start and kind = 'overtime';
  if month_days <> 8 then
    raise exception 'FAIL current-month row should be replaced by capped amount: expected 8, got %', month_days;
  end if;
  if (select days from public.hr_leave_ledger where employee_id = employee and period_month is null and kind = 'overtime') <> 4 then
    raise exception 'FAIL legacy row must remain unchanged';
  end if;
end
$test$;

rollback;
