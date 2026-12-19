-- تجربة محلية فقط، ليست هجرة ولا دالة تشغيل فعلية.
-- توحيد أقفال الحضور والرواتب والتصدير وتدقيق إثبات المطابقة غير مكتمل؛
-- ولذلك لا يجوز استدعاء هذا النموذج من مسار التصدير الفعلي بعد.
create or replace function app.unified_tax_test_apply_employee(p_driver uuid,p_month date,p_export uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,app as $fn$
declare
  d app.unified_rented_tax_drivers; r public.hr_month_export_rows; rule app.unified_rented_tax_rules;
  v_ids uuid[]; v_evidence jsonb; v_match uuid; v_match_snapshot jsonb;
  v_destination text := 'employee'; v_status text; v_preview jsonb; v_tax numeric;
  v_export public.hr_month_exports;
begin
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(p_month::text));
  if exists(select 1 from app.unified_rented_tax_month_locks where month=p_month) then raise exception 'UNIFIED_TAX_MONTH_LOCKED'; end if;
  -- لا تُطبق قاعدة شهر على كشف شهر آخر أو على كشف أُقرّ أو استُبدل.
  select * into v_export from public.hr_month_exports where id=p_export for update;
  if not found then raise exception 'UNIFIED_TAX_EXPORT_NOT_FOUND'; end if;
  if v_export.period_month is distinct from p_month then raise exception 'UNIFIED_TAX_EXPORT_MONTH_MISMATCH'; end if;
  if v_export.status<>'exported' or v_export.review_status='approved' then raise exception 'UNIFIED_TAX_EXPORT_NOT_EDITABLE'; end if;
  if v_export.id is distinct from (select ex.id from public.hr_month_exports ex where ex.period_month=p_month and ex.status in ('exported','approved') order by ex.version desc limit 1) then
    raise exception 'UNIFIED_TAX_EXPORT_NOT_LATEST';
  end if;
  select * into d from app.unified_rented_tax_drivers where id=p_driver for update;
  if not found or d.employee_id is null then raise exception 'UNIFIED_TAX_EMPLOYEE_NOT_LINKED'; end if;
  select * into r from public.hr_month_export_rows where export_id=p_export and employee_id=d.employee_id for update;
  if not found then raise exception 'UNIFIED_TAX_EMPLOYEE_ROW_MISSING'; end if;
  if r.unified_tax_schema<>'legacy' or exists(select 1 from app.unified_employee_tax_reconcile_inputs where row_id=r.id) then raise exception 'UNIFIED_TAX_ALREADY_APPLIED'; end if;
  select * into rule from app.unified_rented_tax_rules where driver_id=p_driver and month=p_month;
  select coalesce(array_agg(vehicle_id order by vehicle_id),'{}'::uuid[]),
         coalesce(jsonb_agg(to_jsonb(e) order by vehicle_id),'[]'::jsonb)
    into v_ids,v_evidence from app.unified_employee_vehicle_evidence e where driver_id=p_driver and month=p_month;
  if d.external_driver_id is not null and exists(select 1 from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id) then
    v_status:=app.unified_rented_tax_match_status(p_driver,p_month);
    if v_status not in ('confirmed','distinct') then raise exception 'UNIFIED_TAX_MATCH_REVIEW_REQUIRED'; end if;
    select id into v_match from app.unified_rented_tax_entitlements where driver_id=p_driver and month=p_month;
    if v_match is null then raise exception 'UNIFIED_TAX_MATCH_REVIEW_REQUIRED'; end if;
    select jsonb_build_object('entitlement',to_jsonb(e),'vehicles',
      coalesce((select jsonb_agg(to_jsonb(v) order by v.vehicle_id) from app.unified_rented_tax_entitlement_vehicles v where v.entitlement_id=e.id),'[]'::jsonb))
      into v_match_snapshot from app.unified_rented_tax_entitlements e where e.id=v_match;
    if v_status='confirmed' then v_destination:='rented'; else v_match:=null; end if;
  end if;
  -- لا نحول وجود قاعدة إلى صفر بسبب غياب مراجعة آلية الموظف.
  if v_destination='employee' and rule.mode is not null and cardinality(v_ids)=0 then raise exception 'UNIFIED_TAX_EVIDENCE_REQUIRED'; end if;
  v_preview:=app.unified_tax_preview_employee_export(p_driver,p_month,p_export,cardinality(v_ids));
  v_tax:=(v_preview->>'tax')::numeric;
  insert into app.unified_employee_tax_reconcile_inputs(row_id,driver_id,gross,mode,amount,vehicle_ids,destination,match_id,evidence,rule_snapshot,match_snapshot)
    values(r.id,p_driver,r.gross_amount,rule.mode,rule.amount,v_ids,v_destination,v_match,v_evidence,case when rule.driver_id is null then null else to_jsonb(rule) end,v_match_snapshot);
  update public.hr_month_export_rows set
    unified_tax_schema='unified',rented_tax_amount=v_tax,
    rented_tax_pct=case when v_destination='employee' and rule.mode='percent' then rule.amount else 0 end,
    rented_tax_source=case when rule.mode is null then null else 'custom' end,
    deductions_total=(v_preview->>'deductions_after')::numeric,
    proposed_net=(v_preview->>'proposed_net_after')::numeric,
    final_net=(v_preview->>'final_net_after')::numeric
  where id=r.id;
end
$fn$;
revoke all on function app.unified_tax_test_apply_employee(uuid,date,uuid) from public,anon,authenticated;

-- حارس تجريبي قبل الاعتماد: يكتشف تغير المصدر منذ اللقطة ويطلب إعادة التصدير.
-- لا يحمي تزامن كُتّاب النظام القديم لأنهم لا يستخدمون قفل الشهر المشترك.
create or replace function app.unified_tax_assert_employee_snapshots_current(p_month date)
returns void language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare x record; v_rule jsonb; v_evidence jsonb; v_relation text; v_id uuid; v_expected numeric; v_match_snapshot jsonb;
begin
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  for x in
    with latest as (select id from public.hr_month_exports where period_month=p_month and status in ('exported','approved') order by version desc limit 1)
    select r.id,r.employee_id,r.pay_type,r.gross_amount,r.rented_tax_amount,r.rented_tax_pct,r.unified_tax_schema,
           d.id driver_id,d.external_driver_id,
           s.row_id snapshot_id,s.driver_id snapshot_driver,s.rule_snapshot,s.evidence,s.destination,s.match_snapshot
      from latest ex join public.hr_month_export_rows r on r.export_id=ex.id
      left join app.unified_rented_tax_drivers d on d.employee_id=r.employee_id
      left join app.unified_employee_tax_reconcile_inputs s on s.row_id=r.id
      where (r.pay_type is not null and d.id is not null) or s.row_id is not null
  loop
    if x.pay_type is null or x.unified_tax_schema<>'unified' or x.snapshot_id is null or x.snapshot_driver is distinct from x.driver_id then
      raise exception 'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_REQUIRED';
    end if;
    v_expected:=app.unified_employee_tax_expected_for_row(x.unified_tax_schema,x.id,x.gross_amount,x.rented_tax_pct);
    if x.rented_tax_amount is distinct from v_expected then raise exception 'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED'; end if;
    select to_jsonb(r) into v_rule from app.unified_rented_tax_rules r where r.driver_id=x.driver_id and r.month=p_month;
    if v_rule is distinct from x.rule_snapshot then raise exception 'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED'; end if;
    select coalesce(jsonb_agg(to_jsonb(e) order by e.vehicle_id),'[]'::jsonb) into v_evidence
      from app.unified_employee_vehicle_evidence e where e.driver_id=x.driver_id and e.month=p_month;
    if v_evidence is distinct from x.evidence then raise exception 'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED'; end if;
    if x.external_driver_id is not null and exists(select 1 from app.rented_settlement_rows(p_month) s where s.driver_external_id=x.external_driver_id) then
      v_relation:=app.unified_rented_tax_match_status(x.driver_id,p_month);
      if v_relation not in ('confirmed','distinct') then raise exception 'UNIFIED_TAX_MATCH_REVIEW_REQUIRED'; end if;
      select e.id,jsonb_build_object('entitlement',to_jsonb(e),'vehicles',
        coalesce((select jsonb_agg(to_jsonb(v) order by v.vehicle_id) from app.unified_rented_tax_entitlement_vehicles v where v.entitlement_id=e.id),'[]'::jsonb))
        into v_id,v_match_snapshot from app.unified_rented_tax_entitlements e where e.driver_id=x.driver_id and e.month=p_month;
      if v_id is distinct from nullif(x.match_snapshot->'entitlement'->>'id','')::uuid
         or v_match_snapshot is distinct from x.match_snapshot
         or (case when v_relation='confirmed' then 'rented' else 'employee' end) is distinct from x.destination then
        raise exception 'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED';
      end if;
    elsif x.match_snapshot is not null or x.destination<>'employee' then
      raise exception 'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED';
    end if;
  end loop;
end
$fn$;
revoke all on function app.unified_tax_assert_employee_snapshots_current(date) from public,anon,authenticated;
