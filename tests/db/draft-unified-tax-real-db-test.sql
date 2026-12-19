-- db-tests: skip — يحتاج ترتيب تجهيز محلياً عبر scripts/test-draft-unified-tax.mjs.
-- يُشغّل بعد تحميل المسودات وtests/db/rented-vehicle-tax-test.sql؛ لا يختبر تكاملاً منشوراً.
begin;
do $$
declare
  m date:=current_setting('test.rt_m')::date;
  x uuid:=current_setting('test.rt_x2')::uuid;
  employee uuid:='c7000000-0000-0000-0000-0000000000e2';
  vehicle uuid:='c7000000-0000-0000-0000-0000000000b2';
  ext uuid:='c7000000-0000-0000-0000-0000000000f1';
  ext2 uuid:='c7000000-0000-0000-0000-0000000000f2';
  driver uuid; driver2 uuid; n int; base numeric; employee_tax numeric; rented_tax numeric; sheet jsonb;
  old_tax numeric; old_advance numeric;
begin
  insert into public.station_external_drivers(id,full_name,contractor_name,active)
    values(ext,'سائق اختبار موحد','اختبار محلي',true),(ext2,'سائق ثان','اختبار محلي',true);
  insert into public.rented_attendance_days(driver_external_id,vehicle_id,day,status,departures_count,source)
    select ext,vehicle,(m+g)::date,'present',1,'sync' from generate_series(0,9) g;
  insert into public.rented_attendance_days(driver_external_id,vehicle_id,day,status,departures_count,source)
    values(ext2,vehicle,m,'present',1,'sync');
  insert into public.rented_driver_salaries(driver_external_id,vehicle_id,month,salary_mode,daily_amount)
    values(ext,vehicle,m,'daily',120000),(ext2,vehicle,m,'daily',100000);
  select base_amount into base from app.rented_settlement_rows(m) where driver_external_id=ext and vehicle_id=vehicle;
  if base is distinct from 1200000::numeric then raise exception 'DRAFT_TEST_BASE: %',base; end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  driver:=public.deputy_unified_tax_identity_create(employee,ext,'مراجعة هوية السائق محلياً');
  driver2:=public.deputy_unified_tax_identity_create(null,ext2,'تسجيل السائق الثاني للاختبار');
  perform public.deputy_unified_tax_rule_set(driver,m,'percent',3,'قرار اختبار محلي');
  if app.unified_tax_quote_external(driver2,m,vehicle,100000)<>0 then raise exception 'DRAFT_TEST_NO_DEFAULT_TAX'; end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
  begin
    perform public.deputy_unified_tax_rule_set(driver2,m,'fixed',1,'محاولة غير مصرح بها');
    raise exception 'DRAFT_TEST_PERMISSION_ALLOWED';
  exception when others then
    if position('UNIFIED_RENTED_TAX_FORBIDDEN' in sqlerrm)=0 then raise; end if;
  end;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  begin
    perform public.deputy_payroll_approve(x);
    raise exception 'DRAFT_TEST_UNREVIEWED_HR_APPROVAL';
  exception when others then
    if position('UNIFIED_TAX_MATCH_REVIEW_REQUIRED' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform app.unified_tax_quote_employee(driver,m,1200000,1);
    raise exception 'DRAFT_TEST_UNCONFIRMED_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_MATCH_REVIEW_REQUIRED' in sqlerrm)=0 then raise; end if;
  end;
  -- يرفض نموذج التطبيق كشفاً غير موجود أو شهره مختلفاً أو كشفاً مستبدلاً.
  begin
    perform app.unified_tax_test_apply_employee(driver,m,'c7000000-0000-0000-0000-000000000099');
    raise exception 'DRAFT_TEST_MISSING_EXPORT_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_NOT_FOUND' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform app.unified_tax_test_apply_employee(driver,(m + interval '1 month')::date,x);
    raise exception 'DRAFT_TEST_WRONG_EXPORT_MONTH_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_MONTH_MISMATCH' in sqlerrm)=0 then raise; end if;
  end;
  begin
    update public.hr_month_exports set status='superseded' where id=x;
    perform app.unified_tax_test_apply_employee(driver,m,x);
    raise exception 'DRAFT_TEST_SUPERSEDED_EXPORT_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_NOT_EDITABLE' in sqlerrm)=0 then raise; end if;
  end;
  begin
    insert into public.hr_month_exports(period_month,version,status)
      select period_month,version+100,'exported' from public.hr_month_exports where id=x;
    perform app.unified_tax_test_apply_employee(driver,m,x);
    raise exception 'DRAFT_TEST_OLDER_EXPORT_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_NOT_LATEST' in sqlerrm)=0 then raise; end if;
  end;
  -- تطبيق دفعة الكشف يرفض مستخدماً بلا صلاحية، ويتراجع بالكامل إذا تعذر أحد الصفوف.
  begin
    perform app.unified_tax_test_finalize_employee_export(x);
    raise exception 'DRAFT_TEST_BATCH_UNAUTHORIZED';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_FORBIDDEN' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform public.deputy_unified_tax_identity_create('c7000000-0000-0000-0000-0000000000e1',null,'هوية اختبار لمعاملة دفعة');
    perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
    begin
      perform app.unified_tax_test_finalize_employee_export(x);
      raise exception 'DRAFT_TEST_BATCH_PARTIAL_ALLOWED';
    exception when others then
      if position('UNIFIED_TAX_MATCH_REVIEW_REQUIRED' in sqlerrm)=0 then raise; end if;
    end;
    if exists(select 1 from app.unified_employee_tax_reconcile_inputs s join public.hr_month_export_rows r on r.id=s.row_id where r.export_id=x) then
      raise exception 'DRAFT_TEST_BATCH_NOT_ATOMIC';
    end if;
    if exists(select 1 from public.hr_attendance_audit where reason='تجربة محلية: تطبيق ضريبة السائق على الكشف' and employee_id='c7000000-0000-0000-0000-0000000000e1') then
      raise exception 'DRAFT_TEST_BATCH_AUDIT_NOT_ATOMIC';
    end if;
    raise exception 'DRAFT_TEST_ROLLBACK_BRANCH';
  exception when others then
    if sqlerrm<>'DRAFT_TEST_ROLLBACK_BRANCH' then raise; end if;
  end;
  -- مراجعة عملين منفصلين لا تُفترض من اختلاف المبلغ؛ هذا الفرع يعود تلقائياً لبياناته.
  begin
    update public.rented_driver_salaries set daily_amount=110000 where driver_external_id=ext and vehicle_id=vehicle and month=m;
    perform public.deputy_unified_tax_confirm_distinct(driver,m,'مراجعة أن عملي الكشفين منفصلان');
    perform public.deputy_unified_tax_vehicle_review(driver,m,vehicle,true,'مراجعة سجل عمل الموظف');
    perform app.unified_tax_test_apply_employee(driver,m,x);
    select rented_tax_amount into employee_tax from public.hr_month_export_rows where export_id=x and employee_id=employee;
    select (r->>'tax_amount')::numeric into rented_tax from app.unified_tax_preview_rented_rows(m) r where r->>'driver_external_id'=ext::text;
    if employee_tax<>36000 or rented_tax<>33000 then raise exception 'DRAFT_TEST_DISTINCT_TAX: %, %',employee_tax,rented_tax; end if;
    raise exception 'DRAFT_TEST_ROLLBACK_BRANCH';
  exception when others then
    if sqlerrm<>'DRAFT_TEST_ROLLBACK_BRANCH' then raise; end if;
  end;
  -- الثابت على عمل منفصل: مطابقة المالية الأصلية بعد التعديل التجريبي، ثم اعتمادها كاملاً.
  begin
    update public.rented_driver_salaries set daily_amount=110000 where driver_external_id=ext and vehicle_id=vehicle and month=m;
    perform public.deputy_unified_tax_confirm_distinct(driver,m,'مراجعة أن عملي الكشفين منفصلان');
    perform public.deputy_unified_tax_vehicle_review(driver,m,vehicle,true,'مراجعة سجل عمل الموظف');
    perform public.deputy_unified_tax_vehicle_review(driver,m,'c7000000-0000-0000-0000-0000000000b1',true,'مراجعة عمل آلية ثانية للاختبار');
    perform public.deputy_unified_tax_rule_set(driver,m,'fixed',20000,'قاعدة ثابتة لكل آلية');
    perform app.unified_tax_test_apply_employee(driver,m,x);
    select rented_tax_amount into employee_tax from public.hr_month_export_rows where export_id=x and employee_id=employee;
    select (r->>'tax_amount')::numeric into rented_tax from app.unified_tax_preview_rented_rows(m) r where r->>'driver_external_id'=ext::text;
    if employee_tax<>40000 or rented_tax<>20000 then raise exception 'DRAFT_TEST_FIXED_TAX: %, %',employee_tax,rented_tax; end if;
    perform public.deputy_payroll_approve(x);
    perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
    select count(*) into n from app.finance_payroll_reconcile__raw(m) where employee_id=employee and money_ok;
    if n<>1 then raise exception 'DRAFT_TEST_FIXED_FINANCE_RECONCILE'; end if;
    update public.hr_month_export_rows set rented_tax_amount=19000 where export_id=x and employee_id=employee;
    select count(*) into n from app.finance_payroll_reconcile__raw(m) where employee_id=employee and not money_ok and 'RENTED_TAX_MISMATCH'=any(issues);
    if n<>1 then raise exception 'DRAFT_TEST_FIXED_MISMATCH_NOT_DETECTED'; end if;
    update public.hr_month_export_rows set rented_tax_amount=40000 where export_id=x and employee_id=employee;
    perform public.finance_payroll_approve(x,true);
    if not exists(select 1 from public.hr_month_exports where id=x and status='approved') then raise exception 'DRAFT_TEST_FIXED_FINANCE_APPROVAL'; end if;
    raise exception 'DRAFT_TEST_ROLLBACK_BRANCH';
  exception when others then
    if sqlerrm<>'DRAFT_TEST_ROLLBACK_BRANCH' then raise; end if;
  end;
  perform public.deputy_unified_tax_confirm_match(driver,m,'مراجعة المستحق نفسه في الكشفين');
  -- كشف حقيقي بضريبة قديمة وقسط سلفة يغطي الصافي: إلغاء الضريبة يزيد القسط دون تجاوز الصافي.
  begin
    perform public.deputy_unified_tax_identity_create('c7000000-0000-0000-0000-0000000000e1',null,'هوية السائق لاختبار السلفة');
    select rented_tax_amount into old_tax from public.hr_month_export_rows where export_id=x and employee_id='c7000000-0000-0000-0000-0000000000e1';
    if old_tax<=0 then raise exception 'DRAFT_TEST_LEGACY_TAX_SETUP'; end if;
    insert into public.advances(ref_no,employee_id,employee_name,type_id,type_name,amount,requested_amount,repayment_method,monthly_amount,status,requested_by,start_month,created_at,updated_at)
      select 'UNIFIED-LOCAL-TEST','c7000000-0000-0000-0000-0000000000e1','اختبار',advance_types.id,advance_types.name,2000000,2000000,'fixed',2000000,'delivered',
        'c7000000-0000-0000-0000-000000000001',m,ex.exported_at-interval '1 minute',ex.exported_at-interval '1 minute'
      from public.advance_types cross join public.hr_month_exports ex where ex.id=x order by advance_types.id limit 1;
    perform app.advance_apply_to_export(x,m,'c7000000-0000-0000-0000-0000000000e1');
    select advance_installment into old_advance from public.hr_month_export_rows where export_id=x and employee_id='c7000000-0000-0000-0000-0000000000e1';
    perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
    begin
      update public.advances set updated_at=(select exported_at+interval '1 minute' from public.hr_month_exports where id=x) where ref_no='UNIFIED-LOCAL-TEST';
      perform app.unified_tax_test_finalize_employee_export(x);
      raise exception 'DRAFT_TEST_STALE_ADVANCE_ALLOWED';
    exception when others then
      if position('UNIFIED_TAX_ADVANCE_CHANGED_AFTER_EXPORT' in sqlerrm)=0 then raise; end if;
    end;
    begin
      update public.hr_month_exports set review_pct=5 where id=x;
      perform app.unified_tax_test_finalize_employee_export(x);
      raise exception 'DRAFT_TEST_MODIFIED_REVIEW_ALLOWED';
    exception when others then
      if position('UNIFIED_TAX_REVIEW_ALREADY_MODIFIED' in sqlerrm)=0 then raise; end if;
    end;
    -- يحاكي النظام القديم اقتطاع السلفة من الإضافي، خلاف معادلة المالية.
    -- يجب رفض هذا التعارض لا حفظ كشف سيُرفض لاحقاً.
    begin
      update public.hr_month_export_rows set overtime_amount=5000,advance_installment=advance_installment+5000,
        deductions_total=deductions_total+5000 where export_id=x and employee_id='c7000000-0000-0000-0000-0000000000e1';
      perform app.unified_tax_test_finalize_employee_export(x);
      raise exception 'DRAFT_TEST_OVERTIME_MISMATCH_ALLOWED';
    exception when others then
      if position('UNIFIED_TAX_FINANCE_NET_INCONSISTENT' in sqlerrm)=0 then raise; end if;
    end;
    if app.unified_tax_test_finalize_employee_export(x)<>2 then raise exception 'DRAFT_TEST_ADVANCE_BATCH_COUNT'; end if;
    if not exists(select 1 from public.hr_month_export_rows where export_id=x and employee_id='c7000000-0000-0000-0000-0000000000e1'
      and rented_tax_amount=0 and advance_installment=old_advance+old_tax and proposed_net=0 and final_net=0) then
      raise exception 'DRAFT_TEST_ADVANCE_RECALC_FAILED';
    end if;
    perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
    select count(*) into n from app.finance_payroll_reconcile__raw(m)
      where employee_id='c7000000-0000-0000-0000-0000000000e1' and money_ok;
    if n<>1 then raise exception 'DRAFT_TEST_ADVANCE_FINANCE_RECONCILE: %', (select row_to_json(t) from (select issues,gross_stored,gross_expected,deductions_stored,deductions_expected,net_stored,net_expected from app.finance_payroll_reconcile__raw(m) where employee_id='c7000000-0000-0000-0000-0000000000e1') t); end if;
    raise exception 'DRAFT_TEST_ROLLBACK_BRANCH';
  exception when others then
    if sqlerrm<>'DRAFT_TEST_ROLLBACK_BRANCH' then raise; end if;
  end;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000001');
  begin
    update public.hr_month_export_rows set rented_tax_amount=36000 where export_id=x and employee_id=employee;
    perform app.unified_tax_test_finalize_employee_export(x);
    raise exception 'DRAFT_TEST_EXISTING_TAX_OVERWRITTEN';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_TOTALS_CHANGED' in sqlerrm)=0 then raise; end if;
  end;
  if app.unified_tax_test_finalize_employee_export(x)<>1 then raise exception 'DRAFT_TEST_BATCH_COUNT'; end if;
  if not exists(select 1 from public.hr_attendance_audit where employee_id=employee and actor=auth.uid() and reason='تجربة محلية: تطبيق ضريبة السائق على الكشف') then raise exception 'DRAFT_TEST_BATCH_AUDIT_MISSING'; end if;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000003');
  perform app.unified_tax_assert_employee_snapshots_current(m);
  -- حتى لو بقي رقم الإقرار نفسه ومجاميعه صحيحة، تغيّر بياناته يبطل اللقطة.
  begin
    update app.unified_rented_tax_entitlements set created_at=created_at - interval '1 second' where driver_id=driver and month=m;
    perform public.deputy_payroll_approve(x);
    raise exception 'DRAFT_TEST_CHANGED_MATCH_METADATA_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED' in sqlerrm)=0 then raise; end if;
  end;
  -- فك الهوية لا يجعل صف اللقطة يختفي من فحص الاعتماد.
  begin
    update app.unified_rented_tax_drivers set employee_id=null where id=driver;
    perform public.deputy_payroll_approve(x);
    raise exception 'DRAFT_TEST_REMOVED_IDENTITY_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_REQUIRED' in sqlerrm)=0 then raise; end if;
  end;
  begin
    update public.hr_month_export_rows set pay_type=null where export_id=x and employee_id=employee;
    perform public.deputy_payroll_approve(x);
    raise exception 'DRAFT_TEST_REMOVED_PAY_TYPE_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_REQUIRED' in sqlerrm)=0 then raise; end if;
  end;
  select rented_tax_amount into employee_tax from public.hr_month_export_rows where export_id=x and employee_id=employee;
  select (r->>'tax_amount')::numeric into rented_tax from app.unified_tax_preview_rented_rows(m) r where r->>'driver_external_id'=ext::text;
  if employee_tax<>0 or rented_tax<>36000 then raise exception 'DRAFT_TEST_TAX: employee %, rented %',employee_tax,rented_tax; end if;
  sheet:=public.rented_payroll_sheet(m);
  if (sheet->'totals'->>'tax')::numeric<>36000 then raise exception 'DRAFT_TEST_PREVIEW_TOTAL'; end if;
  -- بعد اكتمال اللقطة يستخدم مسار المعاون الأصلي مع تدقيقه، والتغيير اللاحق يمنع الاعتماد.
  perform public.deputy_payroll_approve(x);
  begin
    perform app.unified_tax_test_apply_employee(driver,m,x);
    raise exception 'DRAFT_TEST_REVIEWED_EXPORT_ALLOWED';
  exception when others then
    if position('UNIFIED_TAX_EXPORT_NOT_EDITABLE' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform public.deputy_unified_tax_rule_set(driver,m,'percent',4,'تعديل لاحق للاختبار');
    perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
    perform public.finance_payroll_approve(x,true);
    raise exception 'DRAFT_TEST_STALE_HR_APPROVAL';
  exception when others then
    if position('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED' in sqlerrm)=0 then raise; end if;
  end;
  begin
    perform public.deputy_unified_tax_rule_set(driver,m,'percent',4,'تعديل لاحق للاختبار');
    perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
    perform public.finance_payroll_approve_discard_missing_draft(x,true,true);
    raise exception 'DRAFT_TEST_ALTERNATE_APPROVAL_BYPASS';
  exception when others then
    if position('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED' in sqlerrm)=0 then raise; end if;
  end;
  perform auth.set_test_user('c7000000-0000-0000-0000-000000000007');
  select count(*) into n from app.unified_finance_payroll_reconcile__test(m) where employee_id=employee and money_ok;
  if n<>1 then raise exception 'DRAFT_TEST_FINANCE_RECONCILE'; end if;
  perform public.finance_payroll_approve(x,true);
  if not exists(select 1 from public.hr_month_exports where id=x and status='approved') then raise exception 'DRAFT_TEST_HR_FINANCE_APPROVAL'; end if;
  insert into public.rented_attendance_months(month,status) values(m,'deputy_approved');
  if has_function_privilege('authenticated','app.rented_month_pay(date,text)','execute') then raise exception 'DRAFT_TEST_RAW_PAY_EXPOSED'; end if;
  if not has_function_privilege('authenticated','public.rented_month_pay(date,text)','execute') then raise exception 'DRAFT_TEST_GUARDED_PAY_UNAVAILABLE'; end if;
  perform public.rented_month_pay(m,'اختبار صرف محلي');
  if not exists(select 1 from public.rented_attendance_months where month=m and status='finance_paid') then raise exception 'DRAFT_TEST_PAYMENT'; end if;
  select rows into sheet from app.unified_rented_tax_snapshots where month=m;
  if not exists(select 1 from jsonb_array_elements(sheet) r where r->>'driver_external_id'=ext::text and (r->>'tax_amount')::numeric=36000) then
    raise exception 'DRAFT_TEST_SNAPSHOT';
  end if;
  if has_function_privilege('authenticated','app.rented_payroll_sheet(date)','execute') then raise exception 'DRAFT_TEST_RAW_SHEET_EXPOSED'; end if;
  update public.rented_driver_salaries set daily_amount=130000 where driver_external_id=ext and vehicle_id=vehicle and month=m;
  update public.station_external_drivers set full_name='اسم تغير بعد الصرف' where id=ext;
  sheet:=public.rented_payroll_sheet(m);
  if (sheet->'totals'->>'tax')::numeric<>36000 or not exists(
    select 1 from jsonb_array_elements(sheet->'rows') r where r->>'driver_external_id'=ext::text
      and (r->>'tax_amount')::numeric=36000 and r->>'driver_name'='سائق اختبار موحد'
  ) then raise exception 'DRAFT_TEST_HISTORY_CHANGED'; end if;
  raise notice 'DRAFT_TEST: linked entitlement, finance reconciliation and experimental snapshot passed';
end $$;
rollback;
