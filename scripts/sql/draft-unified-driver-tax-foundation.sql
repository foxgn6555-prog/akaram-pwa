-- مسودة محلية غير جاهزة للنشر: تأسيس الهويات والقواعد فقط، دون وصلها بالكشوف.
-- لا تستبدل دوال الإنتاج ولا تمنع الازدواج في الإنتاج. تتطلب مراجعة وتكامل واختباراً.
create schema if not exists app;

create table if not exists app.unified_rented_tax_drivers (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid unique references public.employees(id),
  external_driver_id uuid unique references public.station_external_drivers(id),
  constraint unified_tax_driver_identity_required check (employee_id is not null or external_driver_id is not null),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create table if not exists app.unified_rented_tax_rules (
  driver_id uuid not null references app.unified_rented_tax_drivers(id),
  month date not null check (month = date_trunc('month', month)::date),
  mode text not null check (mode in ('fixed', 'percent')),
  amount numeric(18,2) not null check (amount >= 0 and (mode <> 'percent' or amount <= 100)),
  reason text not null check (length(trim(reason)) >= 3),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  primary key (driver_id, month)
);

-- المستحق الموحد يجب إثباته؛ هذه الجداول وحدها لا تمنع الخصم المزدوج.
-- الجدول لا يُستخدم حتى تكتمل آلية الإثبات والربط والتكامل مع الكشوف.
create table if not exists app.unified_rented_tax_entitlements (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references app.unified_rented_tax_drivers(id),
  month date not null check (month = date_trunc('month', month)::date),
  -- UUID للتدقيق فقط: لا FK لأن إعادة بناء صف الكشف قد تستبدله.
  employee_export_row_id uuid unique,
  employee_gross numeric,
  relationship text not null default 'same' check (relationship in ('same','distinct')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  unique (driver_id, month)
);
-- صف واحد للموظف قد يقابل عدة آليات؛ ليس آلية واحدة لكل كشف راتب.
-- الربط المؤكد لكل آلية منفصل ويحتاج تحققاً من سجلات العمل قبل استخدامه.
create table if not exists app.unified_rented_tax_entitlement_vehicles (
  entitlement_id uuid not null references app.unified_rented_tax_entitlements(id),
  vehicle_id uuid not null references public.garage_vehicles(id),
  external_driver_id uuid not null references public.station_external_drivers(id),
  base_amount numeric not null,
  primary key (entitlement_id, vehicle_id)
);

alter table app.unified_rented_tax_drivers enable row level security;
alter table app.unified_rented_tax_rules enable row level security;
alter table app.unified_rented_tax_entitlements enable row level security;
alter table app.unified_rented_tax_entitlement_vehicles enable row level security;
revoke all on app.unified_rented_tax_drivers, app.unified_rented_tax_rules, app.unified_rented_tax_entitlements, app.unified_rented_tax_entitlement_vehicles from public, anon, authenticated;

-- رقمية قاعدة البيانات، لا عمليات النقطة العائمة. لا قاعدة تعني صفر استقطاع.
create or replace function app.unified_rented_tax_amount(p_mode text, p_amount numeric, p_gross numeric)
returns numeric language plpgsql immutable set search_path = pg_catalog as $fn$
begin
  if p_gross is null or p_gross < 0 or p_gross::text in ('NaN','Infinity','-Infinity') then raise exception 'TAX_GROSS_INVALID'; end if;
  if p_mode is null and p_amount is null then return 0; end if;
  if p_mode is null or p_mode not in ('fixed','percent') or p_amount is null or p_amount < 0 or p_amount::text in ('NaN','Infinity','-Infinity') or (p_mode='percent' and p_amount>100) then
    raise exception 'TAX_POLICY_INVALID';
  end if;
  return round(case when p_mode='fixed' then p_amount else p_gross*p_amount/100 end, 2);
end
$fn$;
revoke all on function app.unified_rented_tax_amount(text,numeric,numeric) from public, anon, authenticated;

-- مسودة واجهات مكتوبة للمعاون فقط؛ لا تُنشر قبل ربط التجميد والكشوف والصلاحيات.
create table if not exists app.unified_rented_tax_audit (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('identity_create','identity_link','rule_set','rule_clear','match_confirmed','distinct_confirmed')),
  driver_id uuid not null references app.unified_rented_tax_drivers(id),
  vehicle_id uuid references public.garage_vehicles(id),
  month date,
  before_state jsonb,
  after_state jsonb,
  reason text not null check (length(trim(reason)) >= 3),
  actor uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table app.unified_rented_tax_audit enable row level security;
revoke all on app.unified_rented_tax_audit from public, anon, authenticated;

create or replace function app.unified_rented_tax_require_deputy()
returns void language plpgsql stable security definer set search_path=pg_catalog,public,app,auth as $fn$
begin
  if auth.uid() is null or not coalesce(app.has_role(array['deputy_director','super_admin']),false) then
    raise exception 'UNIFIED_RENTED_TAX_FORBIDDEN';
  end if;
end
$fn$;
revoke all on function app.unified_rented_tax_require_deputy() from public, anon, authenticated;

-- لا يُنشأ الربط بمجرد تطابق الأسماء. يلزم اختيار سجلين محددين وسبب مكتوب.
create or replace function public.deputy_unified_tax_identity_create(p_employee uuid, p_external uuid, p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_id uuid;
begin
  perform app.unified_rented_tax_require_deputy();
  if p_employee is null and p_external is null then raise exception 'UNIFIED_TAX_IDENTITY_REQUIRED'; end if;
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'UNIFIED_TAX_REASON_REQUIRED'; end if;
  if p_employee is not null and not exists(select 1 from public.employees where id=p_employee) then raise exception 'UNIFIED_TAX_EMPLOYEE_NOT_FOUND'; end if;
  if p_external is not null and not exists(select 1 from public.station_external_drivers where id=p_external) then raise exception 'UNIFIED_TAX_EXTERNAL_NOT_FOUND'; end if;
  insert into app.unified_rented_tax_drivers(employee_id,external_driver_id,created_by)
    values(p_employee,p_external,auth.uid()) returning id into v_id;
  insert into app.unified_rented_tax_audit(action,driver_id,after_state,reason,actor)
    values('identity_create',v_id,jsonb_build_object('employee_id',p_employee,'external_driver_id',p_external),trim(p_reason),auth.uid());
  return v_id;
end
$fn$;
revoke all on function public.deputy_unified_tax_identity_create(uuid,uuid,text) from public, anon;
grant execute on function public.deputy_unified_tax_identity_create(uuid,uuid,text) to authenticated;

-- تُربط هوية موجودة بسجل ثانٍ فقط صراحةً، ولا يُسمح باستبدال الربط بصمت.
create or replace function public.deputy_unified_tax_identity_link(p_driver uuid, p_employee uuid, p_external uuid, p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_before app.unified_rented_tax_drivers; v_after app.unified_rented_tax_drivers;
begin
  perform app.unified_rented_tax_require_deputy();
  if length(trim(coalesce(p_reason,''))) < 3 then raise exception 'UNIFIED_TAX_REASON_REQUIRED'; end if;
  select * into v_before from app.unified_rented_tax_drivers where id=p_driver for update;
  if not found then raise exception 'UNIFIED_TAX_DRIVER_NOT_FOUND'; end if;
  -- الربط يجب أن يسبق تسجيل القواعد والمستحقات، فلا تتغير الهوية خلف كشوف سابقة.
  if exists (select 1 from app.unified_rented_tax_rules r where r.driver_id=p_driver)
     or exists (select 1 from app.unified_rented_tax_entitlements e where e.driver_id=p_driver)
     or exists (select 1 from app.unified_rented_tax_audit a where a.driver_id=p_driver and a.action in ('rule_set','rule_clear')) then
    raise exception 'UNIFIED_TAX_IDENTITY_LOCKED';
  end if;
  if (p_employee is not null and v_before.employee_id is not null and p_employee<>v_before.employee_id)
    or (p_external is not null and v_before.external_driver_id is not null and p_external<>v_before.external_driver_id) then
    raise exception 'UNIFIED_TAX_LINK_CONFLICT';
  end if;
  if coalesce(p_employee,v_before.employee_id) is not distinct from v_before.employee_id
     and coalesce(p_external,v_before.external_driver_id) is not distinct from v_before.external_driver_id then
    raise exception 'UNIFIED_TAX_LINK_UNCHANGED';
  end if;
  if p_employee is not null and not exists(select 1 from public.employees where id=p_employee) then raise exception 'UNIFIED_TAX_EMPLOYEE_NOT_FOUND'; end if;
  if p_external is not null and not exists(select 1 from public.station_external_drivers where id=p_external) then raise exception 'UNIFIED_TAX_EXTERNAL_NOT_FOUND'; end if;
  update app.unified_rented_tax_drivers set employee_id=coalesce(p_employee,employee_id), external_driver_id=coalesce(p_external,external_driver_id)
   where id=p_driver returning * into v_after;
  insert into app.unified_rented_tax_audit(action,driver_id,before_state,after_state,reason,actor)
    values('identity_link',p_driver,to_jsonb(v_before),to_jsonb(v_after),trim(p_reason),auth.uid());
end
$fn$;
revoke all on function public.deputy_unified_tax_identity_link(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.deputy_unified_tax_identity_link(uuid,uuid,uuid,text) to authenticated;

-- كشف الموظفين: النسبة مرة واحدة على إجمالي الراتب؛ الثابت مرة لكل آلية مميزة.
-- p_vehicle_count يجب أن ينتج من روابط عمل موثّقة للفترة؛ ليس من الاسم أو الربط الحالي فقط.
create or replace function app.unified_employee_rented_tax_amount(p_mode text, p_amount numeric, p_gross numeric, p_vehicle_count integer)
returns numeric language plpgsql immutable set search_path=pg_catalog,app as $fn$
begin
  if p_vehicle_count is null or p_vehicle_count < 0 then raise exception 'TAX_VEHICLE_COUNT_INVALID'; end if;
  if p_gross is null or p_gross < 0 or p_gross::text in ('NaN','Infinity','-Infinity') then raise exception 'TAX_GROSS_INVALID'; end if;
  if p_mode is null and p_amount is null then return 0; end if;
  if p_mode is null or p_mode not in ('fixed','percent') or p_amount is null or p_amount < 0 or p_amount::text in ('NaN','Infinity','-Infinity') or (p_mode='percent' and p_amount > 100) then
    raise exception 'TAX_POLICY_INVALID';
  end if;
  if p_vehicle_count=0 then return 0; end if;
  if p_mode='fixed' then return round(p_amount*p_vehicle_count,2); end if;
  return round(p_gross*p_amount/100,2);
end
$fn$;
revoke all on function app.unified_employee_rented_tax_amount(text,numeric,numeric,integer) from public,anon,authenticated;

-- قفل مستقل لحماية اللقطات بعد اكتمال مسار التكامل؛ لا يغيّر حالة أشهر الإنتاج.
create table if not exists app.unified_rented_tax_month_locks (
  month date primary key check (month=date_trunc('month',month)::date),
  locked_at timestamptz not null default now(),
  locked_by uuid references auth.users(id)
);
alter table app.unified_rented_tax_month_locks enable row level security;
revoke all on app.unified_rented_tax_month_locks from public, anon, authenticated;

-- كتابة قاعدة واحدة لكل سائق وشهر؛ الثابت يطبق على كل آلية مؤهلة، والنسبة مرة على إجمالي كشف الموظف.
-- غير موصولة بالكشوف، ولا تُستخدم في الإنتاج قبل استكمال مسار القفل وتكامل المالية.
create or replace function public.deputy_unified_tax_rule_set(p_driver uuid, p_month date, p_mode text, p_amount numeric, p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_before app.unified_rented_tax_rules; v_after app.unified_rented_tax_rules;
begin
  perform app.unified_rented_tax_require_deputy();
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  if length(trim(coalesce(p_reason,'')))<3 then raise exception 'UNIFIED_TAX_REASON_REQUIRED'; end if;
  if p_mode is null or p_mode not in ('fixed','percent') or p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<0 or p_amount<>round(p_amount,2) or p_amount>9999999999999999.99 or (p_mode='percent' and p_amount>100) then raise exception 'UNIFIED_TAX_POLICY_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(p_month::text));
  if exists(select 1 from app.unified_rented_tax_month_locks where month=p_month) then raise exception 'UNIFIED_TAX_MONTH_LOCKED'; end if;
  perform id from app.unified_rented_tax_drivers where id=p_driver for update;
  if not found then raise exception 'UNIFIED_TAX_DRIVER_NOT_FOUND'; end if;
  select * into v_before from app.unified_rented_tax_rules where driver_id=p_driver and month=p_month for update;
  insert into app.unified_rented_tax_rules(driver_id,month,mode,amount,reason,created_by)
  values(p_driver,p_month,p_mode,p_amount,trim(p_reason),auth.uid())
  on conflict(driver_id,month) do update set mode=excluded.mode,amount=excluded.amount,reason=excluded.reason,created_by=excluded.created_by,created_at=now()
  returning * into v_after;
  insert into app.unified_rented_tax_audit(action,driver_id,month,before_state,after_state,reason,actor)
  values('rule_set',p_driver,p_month,case when v_before.driver_id is null then null else to_jsonb(v_before) end,to_jsonb(v_after),trim(p_reason),auth.uid());
end
$fn$;
revoke all on function public.deputy_unified_tax_rule_set(uuid,date,text,numeric,text) from public,anon;
grant execute on function public.deputy_unified_tax_rule_set(uuid,date,text,numeric,text) to authenticated;

create or replace function public.deputy_unified_tax_rule_clear(p_driver uuid,p_month date,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_before app.unified_rented_tax_rules;
begin
  perform app.unified_rented_tax_require_deputy();
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  if length(trim(coalesce(p_reason,'')))<3 then raise exception 'UNIFIED_TAX_REASON_REQUIRED'; end if;
  perform pg_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(p_month::text));
  if exists(select 1 from app.unified_rented_tax_month_locks where month=p_month) then raise exception 'UNIFIED_TAX_MONTH_LOCKED'; end if;
  delete from app.unified_rented_tax_rules where driver_id=p_driver and month=p_month returning * into v_before;
  if not found then raise exception 'UNIFIED_TAX_RULE_NOT_FOUND'; end if;
  insert into app.unified_rented_tax_audit(action,driver_id,month,before_state,reason,actor)
  values('rule_clear',p_driver,p_month,to_jsonb(v_before),trim(p_reason),auth.uid());
end
$fn$;
revoke all on function public.deputy_unified_tax_rule_clear(uuid,date,text) from public,anon;
grant execute on function public.deputy_unified_tax_rule_clear(uuid,date,text) to authenticated;

-- قائمة المعرّفين صراحةً فقط؛ لا تستنتج الهوية من الاسم.
create or replace function public.deputy_unified_tax_rule_list(p_month date)
returns table(driver_id uuid,employee_id uuid,external_driver_id uuid,employee_name text,external_name text,mode text,amount numeric,reason text,locked boolean)
language plpgsql stable security definer set search_path=pg_catalog,public,app,auth as $fn$
begin
  perform app.unified_rented_tax_require_deputy();
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  return query select d.id,d.employee_id,d.external_driver_id,e.full_name,x.full_name,r.mode,r.amount,r.reason,
    exists(select 1 from app.unified_rented_tax_month_locks l where l.month=p_month)
  from app.unified_rented_tax_drivers d
  left join public.employees e on e.id=d.employee_id
  left join public.station_external_drivers x on x.id=d.external_driver_id
  left join app.unified_rented_tax_rules r on r.driver_id=d.id and r.month=p_month
  order by coalesce(e.full_name,x.full_name),d.id;
end
$fn$;
revoke all on function public.deputy_unified_tax_rule_list(date) from public,anon;
grant execute on function public.deputy_unified_tax_rule_list(date) to authenticated;

-- مراجعة بشرية صريحة: نفس العمل كله، أو عملان مختلفان بالكامل.
-- الاختلاف الجزئي غير مدعوم، ولا يُستنتج الاختلاف أو التطابق من المبلغ أو الاسم.
-- لا تُستخدم للإنتاج قبل وصلها بالتصدير والاعتماد والتجميد الفعلي.
create or replace function app.unified_tax_review_relationship(p_driver uuid,p_month date,p_reason text,p_relationship text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare
  d app.unified_rented_tax_drivers; v_row uuid; v_gross numeric; v_external numeric;
  v_export uuid; v_id uuid; v_count int; v_missing int; v_previous jsonb; v_previous_id uuid;
begin
  perform app.unified_rented_tax_require_deputy();
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  if length(trim(coalesce(p_reason,'')))<10 then raise exception 'UNIFIED_TAX_REASON_REQUIRED'; end if;
  if p_relationship is null or p_relationship not in ('same','distinct') then raise exception 'UNIFIED_TAX_RELATION_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(p_month::text));
  if exists(select 1 from app.unified_rented_tax_month_locks where month=p_month) then raise exception 'UNIFIED_TAX_MONTH_LOCKED'; end if;
  select * into d from app.unified_rented_tax_drivers where id=p_driver for update;
  if not found or d.employee_id is null or d.external_driver_id is null then raise exception 'UNIFIED_TAX_IDENTITY_INCOMPLETE'; end if;
  select ex.id into v_export from public.hr_month_exports ex
   where ex.period_month=p_month and ex.status in ('exported','approved') order by ex.version desc limit 1;
  if v_export is null then raise exception 'UNIFIED_TAX_EMPLOYEE_EXPORT_MISSING'; end if;
  select r.id,r.gross_amount into v_row,v_gross from public.hr_month_export_rows r
   where r.export_id=v_export and r.employee_id=d.employee_id;
  if v_row is null or v_gross is null or v_gross<0 then raise exception 'UNIFIED_TAX_EMPLOYEE_ROW_MISSING'; end if;
  select count(*)::int,count(*) filter(where not coalesce(s.has_salary,false))::int,sum(s.base_amount)
   into v_count,v_missing,v_external from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id;
  if v_count=0 or v_missing>0 or v_external is null then raise exception 'UNIFIED_TAX_RENTED_ROWS_MISSING'; end if;
  if p_relationship='same' and round(v_gross,2)<>round(v_external,2) then raise exception 'UNIFIED_TAX_TOTAL_MISMATCH'; end if;
  -- إعادة المراجعة ممكنة فقط لمطابقة أصبحت قديمة، مع حفظ بياناتها في التدقيق.
  select e.id, jsonb_build_object('entitlement',to_jsonb(e), 'vehicles',
    coalesce((select jsonb_agg(to_jsonb(v) order by v.vehicle_id) from app.unified_rented_tax_entitlement_vehicles v where v.entitlement_id=e.id),'[]'::jsonb))
    into v_previous_id,v_previous from app.unified_rented_tax_entitlements e
    where e.driver_id=p_driver and e.month=p_month for update;
  if v_previous_id is not null then
    if app.unified_rented_tax_match_status(p_driver,p_month) in ('confirmed','distinct') then raise exception 'UNIFIED_TAX_MATCH_ALREADY_CONFIRMED'; end if;
    delete from app.unified_rented_tax_entitlement_vehicles where entitlement_id=v_previous_id;
    delete from app.unified_rented_tax_entitlements where id=v_previous_id;
  end if;
  insert into app.unified_rented_tax_entitlements(driver_id,month,employee_export_row_id,employee_gross,relationship,created_by)
    values(p_driver,p_month,v_row,v_gross,p_relationship,auth.uid()) returning id into v_id;
  insert into app.unified_rented_tax_entitlement_vehicles(entitlement_id,vehicle_id,external_driver_id,base_amount)
    select v_id,s.vehicle_id,d.external_driver_id,s.base_amount from app.rented_settlement_rows(p_month) s
    where s.driver_external_id=d.external_driver_id;
  insert into app.unified_rented_tax_audit(action,driver_id,month,before_state,after_state,reason,actor)
    values(case when p_relationship='same' then 'match_confirmed' else 'distinct_confirmed' end,p_driver,p_month,v_previous,jsonb_build_object('relationship',p_relationship,'entitlement_id',v_id,'export_id',v_export,'employee_row',v_row,'gross',v_gross,'vehicles',v_count),trim(p_reason),auth.uid());
  return v_id;
end
$fn$;
revoke all on function app.unified_tax_review_relationship(uuid,date,text,text) from public,anon,authenticated;
create or replace function public.deputy_unified_tax_confirm_match(p_driver uuid,p_month date,p_reason text)
returns uuid language sql security definer set search_path=pg_catalog,app as $fn$
  select app.unified_tax_review_relationship(p_driver,p_month,p_reason,'same')
$fn$;
create or replace function public.deputy_unified_tax_confirm_distinct(p_driver uuid,p_month date,p_reason text)
returns uuid language sql security definer set search_path=pg_catalog,app as $fn$
  select app.unified_tax_review_relationship(p_driver,p_month,p_reason,'distinct')
$fn$;
revoke all on function public.deputy_unified_tax_confirm_match(uuid,date,text),public.deputy_unified_tax_confirm_distinct(uuid,date,text) from public,anon;
grant execute on function public.deputy_unified_tax_confirm_match(uuid,date,text),public.deputy_unified_tax_confirm_distinct(uuid,date,text) to authenticated;

-- لا يُفترض بقاء الإقرار صحيحاً بعد إعادة التصدير أو تغيير مصادر مستحق الآليات.
-- دالة فحص فقط: يجب على محول الكشف المستقبلي إيقاف الحساب عند stale.
create or replace function app.unified_rented_tax_match_status(p_driver uuid,p_month date)
returns text language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare v_ent app.unified_rented_tax_entitlements; d app.unified_rented_tax_drivers;
  v_row uuid; v_gross numeric; v_external numeric; v_export uuid; n int; missing int;
begin
  select * into v_ent from app.unified_rented_tax_entitlements where driver_id=p_driver and month=p_month;
  if not found then return 'unconfirmed'; end if;
  select * into d from app.unified_rented_tax_drivers where id=p_driver;
  if not found or d.employee_id is null or d.external_driver_id is null then return 'stale'; end if;
  select ex.id into v_export from public.hr_month_exports ex where ex.period_month=p_month and ex.status in ('exported','approved') order by ex.version desc limit 1;
  select r.id,r.gross_amount into v_row,v_gross from public.hr_month_export_rows r where r.export_id=v_export and r.employee_id=d.employee_id;
  if v_row is distinct from v_ent.employee_export_row_id or v_gross is null or v_gross<0 or v_gross is distinct from v_ent.employee_gross then return 'stale'; end if;
  select count(*)::int,count(*) filter(where not coalesce(s.has_salary,false))::int,sum(s.base_amount)
    into n,missing,v_external from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id;
  if n=0 or missing>0 or v_external is null or (v_ent.relationship='same' and round(v_external,2)<>round(v_gross,2)) then return 'stale'; end if;
  if exists (
    select 1 from (
      (select v.vehicle_id,v.base_amount from app.unified_rented_tax_entitlement_vehicles v where v.entitlement_id=v_ent.id and v.external_driver_id=d.external_driver_id
       except select s.vehicle_id,s.base_amount from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id)
      union all
      (select s.vehicle_id,s.base_amount from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id
       except select v.vehicle_id,v.base_amount from app.unified_rented_tax_entitlement_vehicles v where v.entitlement_id=v_ent.id and v.external_driver_id=d.external_driver_id)
    ) changed
  ) then return 'stale'; end if;
  return case when v_ent.relationship='same' then 'confirmed' else 'distinct' end;
end
$fn$;
revoke all on function app.unified_rented_tax_match_status(uuid,date) from public,anon,authenticated;

-- محولان تجريبيان داخليان للاختبار فقط؛ لم يوصلا بدوال التصدير أو الدفع الفعلية.
-- عند وجود مصدرين يوقف الحساب ما لم تُراجع العلاقة صراحةً: تطابق كامل أو اختلاف كامل.
-- التداخل الجزئي غير مدعوم؛ السبب المكتوب لا يغني عن فحص مستندات العمل.
create or replace function app.unified_tax_quote_employee(p_driver uuid,p_month date,p_gross numeric,p_vehicle_count integer)
returns numeric language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare d app.unified_rented_tax_drivers; r app.unified_rented_tax_rules; v_status text; v_row uuid; v_gross numeric;
begin
  select * into d from app.unified_rented_tax_drivers where id=p_driver;
  if not found or d.employee_id is null then raise exception 'UNIFIED_TAX_EMPLOYEE_NOT_LINKED'; end if;
  select hr.id,hr.gross_amount into v_row,v_gross from public.hr_month_export_rows hr join public.hr_month_exports ex on ex.id=hr.export_id
   where hr.employee_id=d.employee_id and ex.period_month=p_month and ex.status in ('exported','approved') order by ex.version desc limit 1;
  if v_row is null or v_gross is distinct from p_gross then raise exception 'UNIFIED_TAX_EMPLOYEE_ROW_CHANGED'; end if;
  if d.external_driver_id is not null and exists(select 1 from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id) then
    v_status:=app.unified_rented_tax_match_status(p_driver,p_month);
    if v_status not in ('confirmed','distinct') then raise exception 'UNIFIED_TAX_MATCH_REVIEW_REQUIRED: %',v_status; end if;
    if v_status='confirmed' then return 0; end if; -- العمل نفسه فقط في كشف الآليات.
  end if;
  select * into r from app.unified_rented_tax_rules where driver_id=p_driver and month=p_month;
  return app.unified_employee_rented_tax_amount(r.mode,r.amount,p_gross,p_vehicle_count);
end
$fn$;
revoke all on function app.unified_tax_quote_employee(uuid,date,numeric,integer) from public,anon,authenticated;

create or replace function app.unified_tax_quote_external(p_driver uuid,p_month date,p_vehicle uuid,p_gross numeric)
returns numeric language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare d app.unified_rented_tax_drivers; r app.unified_rented_tax_rules; v_status text; n int; v_before numeric;
begin
  select * into d from app.unified_rented_tax_drivers where id=p_driver;
  if not found or d.external_driver_id is null then raise exception 'UNIFIED_TAX_EXTERNAL_NOT_LINKED'; end if;
  select count(*)::int into n from app.rented_settlement_rows(p_month) s where s.driver_external_id=d.external_driver_id and s.vehicle_id=p_vehicle and s.base_amount=p_gross and s.has_salary;
  if n<>1 then raise exception 'UNIFIED_TAX_RENTED_ROW_CHANGED'; end if;
  if d.employee_id is not null and exists(select 1 from public.hr_month_export_rows hr join public.hr_month_exports ex on ex.id=hr.export_id where hr.employee_id=d.employee_id and ex.period_month=p_month and ex.status in ('exported','approved')) then
    v_status:=app.unified_rented_tax_match_status(p_driver,p_month);
    if v_status not in ('confirmed','distinct') then raise exception 'UNIFIED_TAX_MATCH_REVIEW_REQUIRED: %',v_status; end if;
  end if;
  select * into r from app.unified_rented_tax_rules where driver_id=p_driver and month=p_month;
  if r.mode='percent' then
    -- فرق مجموعين تراكميين يوزع التقريب، فيساوي مجموع الاستقطاعات نسبة الإجمالي مرة واحدة.
    select coalesce(sum(s.base_amount),0) into v_before from app.rented_settlement_rows(p_month) s
      where s.driver_external_id=d.external_driver_id and s.vehicle_id<p_vehicle and s.has_salary;
    return round((v_before+p_gross)*r.amount/100,2)-round(v_before*r.amount/100,2);
  end if;
  return app.unified_rented_tax_amount(r.mode,r.amount,p_gross);
end
$fn$;
revoke all on function app.unified_tax_quote_external(uuid,date,uuid,numeric) from public,anon,authenticated;

-- يسمح بإعداد كشف مبدئي للمراجعة، لكن يجب على نقاط الاعتماد المستقبلية استدعاء هذا الحارس.
-- لا يربط السجلين تلقائياً ولا يغير حالات الكشوف الحالية. لا يُنشر بمفرده.
create or replace function app.unified_tax_assert_month_ready(p_month date)
returns void language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare d record; s text;
begin
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  for d in
    select u.id from app.unified_rented_tax_drivers u
    where u.employee_id is not null and u.external_driver_id is not null
      and exists (select 1 from public.hr_month_export_rows hr join public.hr_month_exports ex on ex.id=hr.export_id where hr.employee_id=u.employee_id and ex.period_month=p_month and ex.status in ('exported','approved'))
      and exists (select 1 from app.rented_settlement_rows(p_month) rent where rent.driver_external_id=u.external_driver_id)
  loop
    s:=app.unified_rented_tax_match_status(d.id,p_month);
    if s not in ('confirmed','distinct') then raise exception 'UNIFIED_TAX_MATCH_REVIEW_REQUIRED: %',s; end if;
  end loop;
end
$fn$;
revoke all on function app.unified_tax_assert_month_ready(date) from public,anon,authenticated;

-- معاينة نظرية لتداخل جزئي موثّق فقط، لا توصل بالكشوف قبل اعتماد إثبات الجزء المتداخل.
create or replace function app.unified_tax_split_percentage(p_employee_gross numeric,p_verified_overlap numeric,p_percent numeric)
returns table(employee_tax numeric,rented_tax numeric)
language plpgsql immutable set search_path=pg_catalog as $fn$
declare v_total numeric; v_rented numeric;
begin
  if p_employee_gross is null or p_verified_overlap is null or p_percent is null
     or p_employee_gross::text in ('NaN','Infinity','-Infinity')
     or p_verified_overlap::text in ('NaN','Infinity','-Infinity')
     or p_percent::text in ('NaN','Infinity','-Infinity')
     or p_employee_gross<0 or p_verified_overlap<0 or p_verified_overlap>p_employee_gross or p_percent<0 or p_percent>100 then
    raise exception 'TAX_OVERLAP_INVALID';
  end if;
  v_total:=round(p_employee_gross*p_percent/100,2);
  v_rented:=round(p_verified_overlap*p_percent/100,2);
  return query select v_total-v_rented,v_rented;
end
$fn$;
revoke all on function app.unified_tax_split_percentage(numeric,numeric,numeric) from public,anon,authenticated;
