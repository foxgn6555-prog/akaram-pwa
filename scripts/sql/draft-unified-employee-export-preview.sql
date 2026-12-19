-- معاينة محلية فقط لصف تصدير موظف جديد قبل الضريبة والسلف.
-- لا تعدل الصف ولا تُوصَل بالتصدير؛ المطابقة المالية الحالية تفترض نسبة فقط،
-- ولا تدعم الضريبة الثابتة أو التداخل الجزئي. لا يُنشر دون تعديلها واختبارها.
-- عدد الآليات يجب أن يأتي من عمل موثق للشهر؛ إدخال غير موثّق ليس دليلاً.
create or replace function app.unified_tax_preview_employee_export(p_driver uuid,p_month date,p_export uuid,p_vehicle_count integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare d app.unified_rented_tax_drivers; r public.hr_month_export_rows; rule app.unified_rented_tax_rules; tax numeric;
begin
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  if p_vehicle_count is null or p_vehicle_count<0 then raise exception 'TAX_VEHICLE_COUNT_INVALID'; end if;
  select * into d from app.unified_rented_tax_drivers where id=p_driver;
  if not found or d.employee_id is null then raise exception 'UNIFIED_TAX_EMPLOYEE_NOT_LINKED'; end if;
  select row_.* into r from public.hr_month_export_rows row_
    join public.hr_month_exports ex on ex.id=row_.export_id
    where row_.export_id=p_export and row_.employee_id=d.employee_id and ex.period_month=p_month and ex.status='exported';
  if not found or r.pay_type is null then raise exception 'UNIFIED_TAX_EMPLOYEE_ROW_MISSING'; end if;
  if p_export is distinct from (select ex.id from public.hr_month_exports ex where ex.period_month=p_month and ex.status in ('exported','approved') order by ex.version desc limit 1) then
    raise exception 'UNIFIED_TAX_EXPORT_NOT_LATEST';
  end if;
  if coalesce(r.rented_tax_amount,0)<>0 then raise exception 'UNIFIED_TAX_ROW_ALREADY_TAXED'; end if;
  select * into rule from app.unified_rented_tax_rules where driver_id=p_driver and month=p_month;
  tax:=app.unified_tax_quote_employee(p_driver,p_month,r.gross_amount,p_vehicle_count);
  return jsonb_build_object('export_id',p_export,'row_id',r.id,'employee_id',d.employee_id,
    'gross',r.gross_amount,'mode',rule.mode,'amount',rule.amount,'vehicle_count',p_vehicle_count,
    'tax',tax,'deductions_after',coalesce(r.deductions_total,0)+tax,
    'proposed_net_after',greatest(0,coalesce(r.proposed_net,0)-tax),
    'final_net_after',greatest(0,coalesce(r.final_net,r.proposed_net,0)-tax));
end
$fn$;
revoke all on function app.unified_tax_preview_employee_export(uuid,date,uuid,integer) from public,anon,authenticated;
