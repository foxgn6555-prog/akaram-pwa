-- تجربة محلية فقط: تغيّر RPC الصرف في قاعدة الاختبار، وليست هجرة إنتاج.
-- موانع النشر: الأقفال شديدة الاتساع وترفض التعارض فوراً، في جميع الشهور؛
-- لم تُراجع كل تبعيات الإنتاج أو الأداء أو مسارات التعديل أو واجهة إعادة المحاولة.
-- تُشغّل بعد المسودات الأخرى على قاعدة اختبار منفصلة فقط.
create function app.unified_tax_test_lock_sources(p_month date)
returns void language plpgsql security definer set search_path=pg_catalog,public,app as $fn$
begin
  if p_month is null then raise exception 'UNIFIED_TAX_MONTH_INVALID'; end if;
  if not pg_try_advisory_xact_lock(hashtext('unified-rented-tax-month'),hashtext(date_trunc('month',p_month)::date::text)) then
    raise exception using errcode='55P03',message='UNIFIED_TAX_SOURCE_BUSY';
  end if;
  -- قفل يمنع كتّاب المصادر وحراسها الآخرين، بلا انتظار أو ترقية لاحقة بين الحراس.
  -- مكلف جداً وعام لجميع الشهور؛ لا يغطي جداول لم تُحصر بعد.
  lock table public.hr_month_exports,public.hr_month_export_rows,public.rented_attendance_months,
    public.rented_attendance_days,public.rented_driver_salaries,public.rented_shipment_rates,
    public.rented_vehicle_rate_overrides,public.rented_vehicle_daily_rates,public.rented_vehicle_taxes,
    public.rented_vehicle_discharge_settings,public.garage_vehicles,public.station_external_drivers,
    app.unified_rented_tax_drivers,app.unified_rented_tax_rules,app.unified_rented_tax_entitlements,
    app.unified_rented_tax_entitlement_vehicles,app.unified_employee_vehicle_evidence,
    app.unified_employee_tax_reconcile_inputs in share row exclusive mode nowait;
end
$fn$;
revoke all on function app.unified_tax_test_lock_sources(date) from public,anon,authenticated,service_role;

alter function public.rented_month_pay(date,text) set schema app;
revoke all on function app.rented_month_pay(date,text) from public,anon,authenticated,service_role;

create function public.rented_month_pay(p_month date,p_note text default null)
returns void language plpgsql security definer set search_path=pg_catalog,public,app,auth as $fn$
begin
  -- يسبق فحص الدور القفل المكلف؛ تظل الفحوص الأصلية سارية داخل الدالتين.
  if auth.uid() is null or not coalesce(app.has_role(array['finance_officer','super_admin']),false) then raise exception 'UNIFIED_TAX_FINANCE_FORBIDDEN'; end if;
  perform app.unified_tax_test_lock_sources(p_month);
  -- تحفظ اللقطة وتقفل الشهر ثم تنفذ الصرف القديم؛ الاستثناء يتراجع بهما معاً.
  perform app.unified_tax_capture_rented_snapshot(date_trunc('month',p_month)::date);
  perform app.rented_month_pay(p_month,p_note);
end
$fn$;
revoke all on function public.rented_month_pay(date,text) from public,anon;
grant execute on function public.rented_month_pay(date,text) to authenticated,service_role;
