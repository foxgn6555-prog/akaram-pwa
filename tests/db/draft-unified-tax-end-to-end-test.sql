-- تجربة محلية متراجَع عنها: تصدير HR الحقيقي ثم مطابقة وصرف الآليات الحقيقي.
do $$
declare
  m date:=current_setting('test.rt_m')::date;
  e uuid:='c7000000-0000-0000-0000-0000000000e2';
  v uuid:='c7000000-0000-0000-0000-0000000000b2';
  ext uuid:='d7000000-0000-0000-0000-0000000000f1';
  ext2 uuid:='d7000000-0000-0000-0000-0000000000f2';
  driver uuid; x uuid; r jsonb; t numeric; n integer;
begin
  insert into public.station_external_drivers(id,full_name,contractor_name,active)
    values(ext,'سائق اختبار الربط','تجربة محلية',true),(ext2,'سائق اختبار مستقل','تجربة محلية',true);
  insert into public.rented_attendance_days(driver_external_id,vehicle_id,day,status,departures_count,source)
    select ext,v,(m+g)::date,'present',1,'sync' from generate_series(0,9) g;
  insert into public.rented_attendance_days(driver_external_id,vehicle_id,day,status,departures_count,source)
    values(ext2,v,m,'present',1,'sync');
  insert into public.rented_driver_salaries(driver_external_id,vehicle_id,month,salary_mode,daily_amount)
    values(ext,v,m,'daily',120000),(ext2,v,m,'daily',100000);
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
  x:=public.ops_month_export(m);
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  driver:=public.deputy_unified_tax_identity_create(e,ext,'توثيق هوية السائق للاختبار');
  perform public.deputy_unified_tax_identity_create(null,ext2,'توثيق هوية السائق المستقل');
  perform public.deputy_unified_tax_rule_set(driver,m,'percent',3,'قرار نسبة تجربة محلية');
  perform public.deputy_unified_tax_confirm_match(driver,m,'مراجعة وإثبات تطابق المستحق');
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
  if app.unified_tax_test_finalize_employee_export(x)<>1 then raise exception 'END_TO_END_FINALIZE_COUNT'; end if;
  select rented_tax_amount into t from public.hr_month_export_rows where export_id=x and employee_id=e;
  if t<>0 then raise exception 'END_TO_END_EMPLOYEE_DUPLICATE_TAX'; end if;
  select j into r from app.unified_tax_preview_rented_rows(m) j where j->>'driver_external_id'=ext::text;
  if (r->>'tax_amount')::numeric<>36000 then raise exception 'END_TO_END_RENTED_TAX'; end if;
  select j into r from app.unified_tax_preview_rented_rows(m) j where j->>'driver_external_id'=ext2::text;
  if (r->>'tax_amount')::numeric<>0 then raise exception 'END_TO_END_SECOND_DRIVER_DEFAULT'; end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  perform public.deputy_payroll_approve(x);
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
  select count(*) into n from app.finance_payroll_reconcile__raw(m) where employee_id=e and money_ok;
  if n<>1 then raise exception 'END_TO_END_FINANCE_RECONCILE'; end if;
  perform public.finance_payroll_approve(x,true);
  insert into public.rented_attendance_months(month,status) values(m,'deputy_approved');
  perform public.rented_month_pay(m,'صرف تجربة محلية');
  select j into r from jsonb_array_elements((select rows from app.unified_rented_tax_snapshots where month=m)) j
    where j->>'driver_external_id'=ext::text;
  if (r->>'tax_amount')::numeric<>36000 then raise exception 'END_TO_END_PAID_SNAPSHOT'; end if;
end $$;
