-- يشغله runner في معاملة تُلغى؛ يختبر التصدير الفعلي محلياً فقط.
do $$
declare
  m date:=current_setting('test.rt_m')::date;
  old_x uuid:=current_setting('test.rt_x2')::uuid;
  employee uuid:='c7000000-0000-0000-0000-0000000000e1';
  vehicle uuid:='c7000000-0000-0000-0000-0000000000b1';
  v_old_tax numeric; v_gross numeric; v_tax numeric; v_driver uuid; x uuid; v_temp uuid; n integer;
begin
  select rented_tax_amount into v_old_tax from public.hr_month_export_rows where export_id=old_x and employee_id=employee;
  if v_old_tax<=0 then raise exception 'CUTOVER_TEST_EXPECTED_LEGACY_TAX'; end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
  x:=public.ops_month_export(m);
  if exists(select 1 from public.hr_month_export_rows where export_id=x and coalesce(rented_tax_amount,0)<>0) then
    raise exception 'CUTOVER_TEST_DEFAULT_TAX_APPLIED';
  end if;
  if (select rented_tax_amount from public.hr_month_export_rows where export_id=old_x and employee_id=employee) is distinct from v_old_tax then
    raise exception 'CUTOVER_TEST_HISTORY_CHANGED';
  end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  v_driver:=public.deputy_unified_tax_identity_create(employee,null,'إنشاء هوية تجربة التصدير');
  perform public.deputy_unified_tax_rule_set(v_driver,m,'percent',4,'ضريبة تجربة التصدير');
  perform public.deputy_unified_tax_vehicle_review(v_driver,m,vehicle,true,'مراجعة العمل لاختبار التصدير');
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
  if app.unified_tax_test_finalize_employee_export(x)<>1 then raise exception 'CUTOVER_TEST_FINALIZE_COUNT'; end if;
  select gross_amount,rented_tax_amount into v_gross,v_tax from public.hr_month_export_rows where export_id=x and employee_id=employee;
  if v_tax is distinct from round(v_gross*0.04,2) then raise exception 'CUTOVER_TEST_RULE_NOT_APPLIED: %/%',v_tax,v_gross; end if;
  if (select rented_tax_amount from public.hr_month_export_rows where export_id=x and employee_id='c7000000-0000-0000-0000-0000000000e2')<>0 then
    raise exception 'CUTOVER_TEST_UNCONFIGURED_DRIVER_TAXED';
  end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  perform public.deputy_payroll_approve(x);
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
  select count(*) into n from app.finance_payroll_reconcile__raw(m) where employee_id=employee and money_ok;
  if n<>1 then raise exception 'CUTOVER_TEST_FINANCE_MISMATCH'; end if;
  perform public.finance_payroll_approve(x,true);
  if not exists(select 1 from public.hr_month_exports where id=x and status='approved') then raise exception 'CUTOVER_TEST_NOT_APPROVED'; end if;
  -- مسار التصفية يستخدم كشفاً مؤقتاً خاصاً؛ يبقى على الحساب القديم في هذه التجربة.
  insert into public.hr_month_exports(period_month,version,status) values(m,-1,'superseded') returning id into v_temp;
  perform app.hr_export_insert_rows(v_temp,m,employee);
  perform set_config('app.settlement_calc',employee::text,true);
  perform app.rented_tax_apply_to_export(v_temp,m,employee);
  if not exists(select 1 from public.hr_month_export_rows where export_id=v_temp and employee_id=employee and rented_tax_amount>0) then
    raise exception 'CUTOVER_TEST_TERMINATION_LEGACY_CHANGED';
  end if;
  perform set_config('app.settlement_calc','',true);
  raise notice 'CUTOVER_TEST: real HR export, zero default, rule, reconciliation and approvals passed';
end $$;
