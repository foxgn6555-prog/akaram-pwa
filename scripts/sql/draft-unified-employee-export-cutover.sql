-- اختبار محلي فقط في قاعدة معزولة، ليس هجرة ولا تصميم جاهز للإنتاج.
-- تجربة فصل الضريبة الافتراضية عن تصدير HR العادي: الكشف القديم لا يتغير،
-- وتُطبّق القواعد الموثقة لاحقاً بنموذج دفعة تجريبي قبل اعتماد المعاون.
-- الترحيل الحقيقي يتطلب تصميم تاريخ بدء وتغطية جميع المسارات والهوية والواجهة
-- والسلف والتزامن؛ على الأخص تصفية الخدمة تستخدم الدالة القديمة نفسها.
alter function app.rented_tax_apply_to_export(uuid,date,uuid) rename to rented_tax_apply_to_export__legacy_unified_test;
revoke all on function app.rented_tax_apply_to_export__legacy_unified_test(uuid,date,uuid) from public,anon,authenticated,service_role;
create function app.rented_tax_apply_to_export(p_export uuid,p_month date,p_employee uuid default null)
returns integer language plpgsql security definer set search_path=pg_catalog,public,app as $fn$
declare v_version integer; v_status text;
begin
  select version,status into v_version,v_status from public.hr_month_exports where id=p_export and period_month=p_month;
  if not found then raise exception 'UNIFIED_TAX_EXPORT_MONTH_MISMATCH'; end if;
  -- الإبقاء على مسار تصفية الخدمة كما كان لا يعني أنه متكامل مع الضريبة الموحدة.
  if v_version=-1 and v_status='superseded' and current_setting('app.settlement_calc',true)<>'' then
    return app.rented_tax_apply_to_export__legacy_unified_test(p_export,p_month,p_employee);
  end if;
  if v_status<>'exported' then raise exception 'UNIFIED_TAX_EXPORT_NOT_EDITABLE'; end if;
  -- لا نسبة عامة تلقائية. توثيق القواعد والمطابقة يتم قبل اعتماد الكشف.
  return 0;
end
$fn$;
revoke all on function app.rented_tax_apply_to_export(uuid,date,uuid) from public,anon,authenticated,service_role;
