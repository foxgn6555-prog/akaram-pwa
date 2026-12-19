-- تجربة محلية فقط: مرحلة منفصلة بعد التصدير والمراجعة، وليست هجرة أو RPC عاماً.
-- تعيد حساب الضريبة والسلف محلياً فقط ضمن شروط محافظة ومقارنة الصف السابق.
-- لا تُوصل بالإنتاج: الأقفال عامة ومكلفة والتداخل الجزئي ومسارات إعادة التصدير
-- والتزامن والتدقيق الكامل لم تُراجع؛ الحالات المتغيرة أو المعدلة تُرفض.
create or replace function app.unified_tax_test_finalize_employee_export(p_export uuid)
returns integer language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_export public.hr_month_exports; v_driver record; v_row public.hr_month_export_rows;
  v_count integer:=0; v_base numeric; v_old_net numeric; v_due numeric; v_before jsonb;
begin
  if auth.uid() is null or not coalesce(app.has_role(array['ops_room','super_admin']),false) then
    raise exception 'UNIFIED_TAX_EXPORT_FORBIDDEN';
  end if;
  select * into v_export from public.hr_month_exports where id=p_export;
  if not found then raise exception 'UNIFIED_TAX_EXPORT_NOT_FOUND'; end if;
  perform app.unified_tax_test_lock_sources(v_export.period_month);
  lock table public.advances in share row exclusive mode nowait;
  select * into v_export from public.hr_month_exports where id=p_export for update;
  if not found then raise exception 'UNIFIED_TAX_EXPORT_NOT_FOUND'; end if;
  if v_export.status<>'exported' or v_export.review_status='approved' then raise exception 'UNIFIED_TAX_EXPORT_NOT_EDITABLE'; end if;
  if v_export.id is distinct from (select e.id from public.hr_month_exports e where e.period_month=v_export.period_month and e.status in ('exported','approved') order by e.version desc limit 1) then
    raise exception 'UNIFIED_TAX_EXPORT_NOT_LATEST';
  end if;
  for v_driver in
    select d.id,d.employee_id from public.hr_month_export_rows r
      join app.unified_rented_tax_drivers d on d.employee_id=r.employee_id
      where r.export_id=p_export and r.pay_type is not null order by d.employee_id
  loop
    select * into v_row from public.hr_month_export_rows where export_id=p_export and employee_id=v_driver.employee_id for update;
    if v_row.unified_tax_schema<>'legacy' then raise exception 'UNIFIED_TAX_ALREADY_APPLIED'; end if;
    if v_export.review_pct<>0 or v_row.adjusted_at is not null or v_row.review_relief<>'{}'::jsonb or v_row.review_relief_amount<>0 then
      raise exception 'UNIFIED_TAX_REVIEW_ALREADY_MODIFIED';
    end if;
    if exists(select 1 from public.advances a where a.employee_id=v_driver.employee_id and a.updated_at>v_export.exported_at) then
      raise exception 'UNIFIED_TAX_ADVANCE_CHANGED_AFTER_EXPORT';
    end if;
    v_base:=coalesce(v_row.deductions_total,0)-coalesce(v_row.rented_tax_amount,0)-coalesce(v_row.advance_installment,0);
    if v_base<0 or v_row.gross_amount is null then raise exception 'UNIFIED_TAX_EXPORT_TOTALS_INVALID'; end if;
    if v_base is distinct from round(coalesce(v_row.fixed_deductions_total,0)+coalesce(v_row.ops_deduction_amount,0)+coalesce(v_row.ops_deduction_days_amount,0)+coalesce(v_row.auto_deduction_amount,0),2) then
      raise exception 'UNIFIED_TAX_EXPORT_TOTALS_CHANGED';
    end if;
    select floor(least(greatest(0,v_row.gross_amount-v_base-coalesce(v_row.rented_tax_amount,0))+coalesce(v_row.overtime_amount,0),
      coalesce(sum(app.advance_installment_amount(a,v_row.gross_amount)),0))) into v_due
      from public.advances a where a.employee_id=v_driver.employee_id and a.status='delivered'
      and a.start_month<=v_export.period_month and a.amount>a.repaid_total;
    v_old_net:=greatest(0,greatest(0,v_row.gross_amount-v_base-coalesce(v_row.rented_tax_amount,0))+coalesce(v_row.overtime_amount,0)-coalesce(v_row.advance_installment,0));
    if v_due is distinct from coalesce(v_row.advance_installment,0) or v_row.proposed_net is distinct from v_old_net or v_row.final_net is distinct from v_old_net then
      raise exception 'UNIFIED_TAX_EXPORT_TOTALS_CHANGED';
    end if;
    v_before:=jsonb_build_object('tax',v_row.rented_tax_amount,'advance',v_row.advance_installment,'deductions',v_row.deductions_total,'net',v_row.proposed_net);
    -- نعيد الصف إلى مرحلة ما قبل الضريبة والإضافي والسلفة، ثم نطبقها بالترتيب الأصلي.
    update public.hr_month_export_rows set rented_tax_amount=0,rented_tax_pct=0,rented_tax_source=null,
      advance_installment=0,deductions_total=v_base,proposed_net=greatest(0,v_row.gross_amount-v_base),
      final_net=greatest(0,v_row.gross_amount-v_base) where id=v_row.id;
    perform app.unified_tax_test_apply_employee(v_driver.id,v_export.period_month,p_export);
    update public.hr_month_export_rows set proposed_net=proposed_net+coalesce(overtime_amount,0),
      final_net=final_net+coalesce(overtime_amount,0) where id=v_row.id;
    perform app.advance_apply_to_export(p_export,v_export.period_month,v_driver.employee_id);
    -- المطابقة الفعلية تضيف الإضافي بعد أرضية الصافي، بينما السلفة الأصلية قد
    -- تقتطع منه؛ نرفض هذا التعارض بدلاً من اعتماد أرقام لا تطابق المالية.
    if exists(select 1 from public.hr_month_export_rows r where r.id=v_row.id and
      r.proposed_net is distinct from greatest(0,round(r.gross_amount-r.deductions_total,2))+coalesce(r.overtime_amount,0)) then
      raise exception 'UNIFIED_TAX_FINANCE_NET_INCONSISTENT';
    end if;
    insert into public.hr_attendance_audit(employee_id,work_date,action,before,after,reason,actor)
      select v_driver.employee_id,v_export.period_month,'export',v_before,
        jsonb_build_object('export_id',p_export,'row_id',r.id,'unified_tax',r.rented_tax_amount,'advance',r.advance_installment,'deductions',r.deductions_total,'net',r.proposed_net,'schema',r.unified_tax_schema),
        'تجربة محلية: تطبيق ضريبة السائق على الكشف',auth.uid()
      from public.hr_month_export_rows r where r.export_id=p_export and r.employee_id=v_driver.employee_id;
    v_count:=v_count+1;
  end loop;
  return v_count;
end
$fn$;
revoke all on function app.unified_tax_test_finalize_employee_export(uuid) from public,anon,authenticated,service_role;
