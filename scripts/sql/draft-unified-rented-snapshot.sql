-- مسودة محلية فقط: لقطة مستحقات للتجربة، ليست مسار صرف ولا هجرة.
-- قفل الشهر هنا يمنع تعديل القواعد الجديدة فقط. دوال الحضور والرواتب والأسعار
-- الحالية لا تشترك في القفل؛ لذلك لا يضمن هذا النموذج سلامة التزامن ولا يُنشر.
create table if not exists app.unified_rented_tax_snapshots (
  month date primary key check(month=date_trunc('month',month)::date),
  rows jsonb not null check(jsonb_typeof(rows)='array'),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);
alter table app.unified_rented_tax_snapshots enable row level security;
revoke all on app.unified_rented_tax_snapshots from public,anon,authenticated;

-- داخلية فقط: يُلزم مستقبلاً استدعاؤها ذرياً من مسار الصرف بعد توحيد أقفال جميع المصادر.
create or replace function app.unified_tax_capture_rented_snapshot(p_month date)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
declare v_status text; v_rows jsonb; v_missing integer;
begin
  if auth.uid() is null or not coalesce(app.has_role(array['finance_officer','super_admin']),false) then raise exception 'UNIFIED_TAX_FINANCE_FORBIDDEN'; end if;
  if p_month is null or p_month<>date_trunc('month',p_month)::date then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  perform pg_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(p_month::text));
  select status into v_status from public.rented_attendance_months where month=p_month for update;
  if v_status is distinct from 'deputy_approved' then raise exception 'UNIFIED_TAX_MONTH_NOT_APPROVED'; end if;
  if exists(select 1 from app.unified_rented_tax_snapshots where month=p_month) then raise exception 'UNIFIED_TAX_SNAPSHOT_EXISTS'; end if;
  perform app.unified_tax_assert_month_ready(p_month);
  perform app.unified_tax_assert_employee_snapshots_current(p_month);
  select coalesce(jsonb_agg(r order by r->>'driver_external_id',r->>'vehicle_id'),'[]'::jsonb),
         count(*) filter(where not coalesce((r->>'has_salary')::boolean,false) and coalesce((r->>'present_days')::int,0)>0)::int
    into v_rows,v_missing from app.unified_tax_preview_rented_rows(p_month) r;
  if v_missing>0 then raise exception 'RENTED_SALARY_MISSING'; end if;
  insert into app.unified_rented_tax_snapshots(month,rows,created_by) values(p_month,v_rows,auth.uid());
  insert into app.unified_rented_tax_month_locks(month,locked_by) values(p_month,auth.uid());
end
$fn$;
revoke all on function app.unified_tax_capture_rented_snapshot(date) from public,anon,authenticated;

-- تجربة داخلية ذرّية فقط؛ الدالة العامة القديمة لا تزال قابلة للاستدعاء منفردة.
-- دالة الصرف القديمة تفحص صفوف التسوية القديمة لا اللقطة، وكتّاب البيانات لا
-- يشتركون في القفل؛ لذلك هذه الدالة ممنوعة من الاستخدام الفعلي والنشر.
create or replace function app.unified_tax_test_pay_and_snapshot(p_month date,p_note text default null)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
begin
  perform app.unified_tax_capture_rented_snapshot(p_month);
  perform public.rented_month_pay(p_month,p_note);
end
$fn$;
revoke all on function app.unified_tax_test_pay_and_snapshot(date,text) from public,anon,authenticated;
