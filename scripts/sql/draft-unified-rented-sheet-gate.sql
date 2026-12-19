-- مسودة محلية فقط: لا تُنشر. تعرض اللقطة المسجلة لشهر صرف عبر الحارس التجريبي.
-- الأشهر المدفوعة القديمة بلا لقطة تبقى على سلوكها السابق ولا تُعد مجمّدة.
-- معاينة الشهور غير المدفوعة توقف العرض إذا لم تكتمل الهوية أو المراجعة؛
-- يلزم تصميم واجهة مراجعة أولية قبل تفعيلها. اعتماد المالية والتصدير غير موصولين.
alter function public.rented_payroll_sheet(date) set schema app;
revoke all on function app.rented_payroll_sheet(date) from public,anon,authenticated,service_role;

create function public.rented_payroll_sheet(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,app,auth as $fn$
declare
  m date:=date_trunc('month',coalesce(p_month,(now() at time zone 'Asia/Baghdad')::date))::date;
  month_row jsonb; v_status text; v_rows jsonb; v_totals jsonb;
begin
  if not coalesce(app.has_role(array['finance_officer','deputy_director','executive_director','super_admin']),false) then
    raise exception 'RENTED_SALARY_FORBIDDEN';
  end if;
  select to_jsonb(x),x.status into month_row,v_status from public.rented_attendance_months x where x.month=m;
  select s.rows into v_rows from app.unified_rented_tax_snapshots s where s.month=m;
  if v_rows is null then
    -- الشهر المقفل بالنظام التجريبي يجب ألا يعود بصمت إلى الحساب الحي عند فقد اللقطة.
    if exists(select 1 from app.unified_rented_tax_month_locks l where l.month=m) then raise exception 'UNIFIED_TAX_SNAPSHOT_REQUIRED'; end if;
    -- لا ندّعي إعادة إنشاء تاريخ الأشهر التي صُرفت قبل وجود اللقطة.
    if v_status='finance_paid' then return app.rented_payroll_sheet(m); end if;
    -- للمعاينة الحديثة لا تُعرض ضريبة الآلية القديمة بدل ضريبة السائق.
    select coalesce(jsonb_agg(r order by r->>'db_number',r->>'driver_external_id'),'[]'::jsonb)
      into v_rows from app.unified_tax_preview_rented_rows(m) r;
  elsif v_status is distinct from 'finance_paid' then
    raise exception 'UNIFIED_TAX_SNAPSHOT_STATE_INVALID';
  end if;
  select jsonb_build_object(
    'base',coalesce(sum((r->>'base_amount')::numeric),0),
    'absence',coalesce(sum((r->>'absence_deduction')::numeric),0),
    'tax',coalesce(sum((r->>'tax_amount')::numeric),0),
    'net',coalesce(sum((r->>'net_amount')::numeric),0),
    'drivers',count(distinct r->>'driver_external_id'),
    'rows_with_salary',count(*) filter(where coalesce((r->>'has_salary')::boolean,false))
  ) into v_totals from jsonb_array_elements(v_rows) r;
  return jsonb_build_object('month',to_char(m,'YYYY-MM'),'status',coalesce(v_status,'draft'),'month_row',month_row,'totals',v_totals,'rows',v_rows);
end
$fn$;
revoke all on function public.rented_payroll_sheet(date) from public,anon;
grant execute on function public.rented_payroll_sheet(date) to authenticated,service_role;
