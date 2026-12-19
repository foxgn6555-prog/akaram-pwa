-- مسودة اختبارية فقط، ليست هجرة ولا تُستدعى من الإنتاج.
-- تُعيد صفوف التسوية الحالية مع استبدال الضريبة المحسوبة على الآلية بمسودة
-- ضريبة السائق. لا تتضمن تثبيت نتائج الدفع أو تكامل اعتماد الكشفين.
create or replace function app.unified_tax_preview_rented_rows(p_month date)
returns setof jsonb language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare r record; v_driver uuid; v_tax numeric; v_rule app.unified_rented_tax_rules;
begin
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  for r in select * from app.rented_settlement_rows(p_month) loop
    select id into v_driver from app.unified_rented_tax_drivers where external_driver_id=r.driver_external_id;
    if v_driver is null then raise exception 'UNIFIED_TAX_IDENTITY_REQUIRED'; end if;
    select * into v_rule from app.unified_rented_tax_rules where driver_id=v_driver and month=p_month;
    if r.has_salary then
      v_tax:=app.unified_tax_quote_external(v_driver,p_month,r.vehicle_id,r.base_amount);
    else
      -- الصف غير المستحق ليس مجالاً لخصم ثابت أو لتقدير راتب افتراضي.
      v_tax:=0;
    end if;
    return next to_jsonb(r) || jsonb_build_object(
      'tax_mode',v_rule.mode,'tax_value',v_rule.amount,'tax_set',v_rule.driver_id is not null,
      'tax_amount',v_tax,'net_amount',greatest(r.base_amount-v_tax,0));
  end loop;
end
$fn$;
revoke all on function app.unified_tax_preview_rented_rows(date) from public,anon,authenticated;
