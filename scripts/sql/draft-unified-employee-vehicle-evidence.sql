-- مسودة محلية فقط: مراجعة بشرية لسياق عمل سائق موظف على آلية خلال شهر.
-- الاختيار والملاحظة ليسا بحد ذاتهما إثباتاً لعمل أو تطابق مستحقين؛ الواجهة
-- ودورة الاعتماد والمستندات والتزامن تحتاج تصميم وتحقق قبل أي تشغيل فعلي.
create table if not exists app.unified_employee_vehicle_evidence (
  driver_id uuid not null references app.unified_rented_tax_drivers(id),
  month date not null check(month=date_trunc('month',month)::date),
  vehicle_id uuid not null references public.garage_vehicles(id),
  basis text not null check(length(trim(basis))>=10),
  actor uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  primary key(driver_id,month,vehicle_id)
);
create table if not exists app.unified_employee_vehicle_evidence_audit (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references app.unified_rented_tax_drivers(id),
  month date not null,
  vehicle_id uuid not null references public.garage_vehicles(id),
  action text not null check(action in ('add','remove')),
  before_state jsonb, after_state jsonb,
  reason text not null check(length(trim(reason))>=10),
  actor uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table app.unified_employee_vehicle_evidence enable row level security;
alter table app.unified_employee_vehicle_evidence_audit enable row level security;
revoke all on app.unified_employee_vehicle_evidence,app.unified_employee_vehicle_evidence_audit from public,anon,authenticated;

create or replace function public.deputy_unified_tax_vehicle_review(p_driver uuid,p_month date,p_vehicle uuid,p_add boolean,p_basis text)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_before app.unified_employee_vehicle_evidence; v_after app.unified_employee_vehicle_evidence;
begin
  perform app.unified_rented_tax_require_deputy();
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  if p_add is null or length(trim(coalesce(p_basis,'')))<10 then raise exception 'UNIFIED_TAX_EVIDENCE_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(p_month::text));
  if exists(select 1 from app.unified_rented_tax_month_locks where month=p_month) then raise exception 'UNIFIED_TAX_MONTH_LOCKED'; end if;
  perform id from app.unified_rented_tax_drivers where id=p_driver and employee_id is not null for update;
  if not found then raise exception 'UNIFIED_TAX_EMPLOYEE_NOT_LINKED'; end if;
  if p_add then
    if not exists(select 1 from public.garage_vehicles where id=p_vehicle and ownership_type='rented') then raise exception 'UNIFIED_TAX_RENTED_VEHICLE_REQUIRED'; end if;
    insert into app.unified_employee_vehicle_evidence(driver_id,month,vehicle_id,basis,actor)
      values(p_driver,p_month,p_vehicle,trim(p_basis),auth.uid()) returning * into v_after;
    insert into app.unified_employee_vehicle_evidence_audit(driver_id,month,vehicle_id,action,after_state,reason,actor)
      values(p_driver,p_month,p_vehicle,'add',to_jsonb(v_after),trim(p_basis),auth.uid());
  else
    delete from app.unified_employee_vehicle_evidence where driver_id=p_driver and month=p_month and vehicle_id=p_vehicle returning * into v_before;
    if not found then raise exception 'UNIFIED_TAX_EVIDENCE_NOT_FOUND'; end if;
    insert into app.unified_employee_vehicle_evidence_audit(driver_id,month,vehicle_id,action,before_state,reason,actor)
      values(p_driver,p_month,p_vehicle,'remove',to_jsonb(v_before),trim(p_basis),auth.uid());
  end if;
end
$fn$;
revoke all on function public.deputy_unified_tax_vehicle_review(uuid,date,uuid,boolean,text) from public,anon;
grant execute on function public.deputy_unified_tax_vehicle_review(uuid,date,uuid,boolean,text) to authenticated;
