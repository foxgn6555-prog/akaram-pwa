-- مسودة داخلية فقط. لا تُبدّل دالة المطابقة المالية أو أي RPC.
-- مدخلات unified يجب أن تُستخرج مستقبلاً من لقطة موثقة غير قابلة للتغيير
-- تتضمن هوية السائق والعمل والآليات والمطابقة؛ وجود UUID هنا لا يثبت صحتها.
-- التداخل الجزئي غير مدعوم. لا تربط هذا الحساب قبل تصميم حفظ تلك اللقطة.
create or replace function app.unified_employee_tax_expected(
  p_schema text, p_gross numeric, p_legacy_pct numeric,
  p_mode text, p_amount numeric, p_vehicle_ids uuid[],
  p_destination text, p_match_id uuid
) returns numeric language plpgsql immutable set search_path=pg_catalog,app as $fn$
declare v_count integer;
begin
  -- السجلات القديمة تحتفظ تماماً بالمعادلة الحالية، دون افتراض وجود لقطة جديدة.
  if p_schema='legacy' then
    return round(coalesce(p_gross,0)*coalesce(p_legacy_pct,0)/100,2);
  end if;
  if p_schema is distinct from 'unified' then raise exception 'UNIFIED_TAX_SNAPSHOT_REQUIRED'; end if;
  if p_gross is null or p_gross<0 or p_gross::text in ('NaN','Infinity','-Infinity') then raise exception 'TAX_GROSS_INVALID'; end if;
  if p_destination is null or p_destination not in ('employee','rented') then raise exception 'UNIFIED_TAX_DESTINATION_INVALID'; end if;
  if p_destination='rented' and p_match_id is null then raise exception 'UNIFIED_TAX_MATCH_REQUIRED'; end if;
  if p_destination='employee' and p_match_id is not null then raise exception 'UNIFIED_TAX_MATCH_CONFLICT'; end if;
  if p_vehicle_ids is null or array_position(p_vehicle_ids,null) is not null then raise exception 'TAX_VEHICLE_EVIDENCE_INVALID'; end if;
  select count(distinct v)::int into v_count from unnest(p_vehicle_ids) v;
  if v_count<>cardinality(p_vehicle_ids) then raise exception 'TAX_VEHICLE_EVIDENCE_INVALID'; end if;
  if p_mode is null and p_amount is null then return 0; end if;
  if p_mode is null or p_mode not in ('fixed','percent') or p_amount is null or p_amount<0
      or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<>round(p_amount,2)
      or (p_mode='percent' and p_amount>100) then raise exception 'TAX_POLICY_INVALID'; end if;
  if p_destination='rented' then return 0; end if;
  return app.unified_employee_rented_tax_amount(p_mode,p_amount,p_gross,v_count);
end
$fn$;
revoke all on function app.unified_employee_tax_expected(text,numeric,numeric,text,numeric,uuid[],text,uuid) from public,anon,authenticated;
