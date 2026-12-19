-- مسودة اختبارية فقط، ليست هجرة ولا يجوز تشغيلها على الإنتاج.
-- حراسة انتقالات الاعتماد بالتحديث، بما فيها المسار البديل المختبَر، دون استبدال
-- صلاحيات الاعتماد والتدقيق والسلف. الإدراج أو التعديل المباشر لصفوف معتمدة
-- ومسارات لم تُختبر ليست محمية بالكامل. المحاولة التجريبية ترفض التعارض
-- فوراً بدلاً من انتظار الأقفال، لكنها واسعة وتحتاج اختبار المسارات والتزامن.
-- المطابقة المعدّلة والتصدير والواجهة لا تزال مسودات غير موصولة للإنتاج.
create or replace function app.unified_tax_test_hr_approval_guard()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,app as $fn$
declare v_approve boolean;
begin
  v_approve:=(new.status='approved' and old.status is distinct from 'approved')
    or (new.review_status='approved' and old.review_status is distinct from 'approved');
  if not coalesce(v_approve,false) then return new; end if;
  -- يجب فحص اللقطة أيضاً لو تغيّرت الهوية بعد إنشائها، لا الهوية الحالية فقط.
  if not exists(select 1 from public.hr_month_export_rows r
    left join app.unified_rented_tax_drivers d on d.employee_id=r.employee_id
    left join app.unified_employee_tax_reconcile_inputs s on s.row_id=r.id
    where r.export_id=new.id and ((r.pay_type is not null and d.id is not null) or s.row_id is not null)) then return new; end if;
  perform app.unified_tax_test_lock_sources(new.period_month);
  if new.id is distinct from (select ex.id from public.hr_month_exports ex where ex.period_month=new.period_month and ex.status in ('exported','approved') order by ex.version desc limit 1) then
    raise exception 'UNIFIED_TAX_EXPORT_NOT_LATEST';
  end if;
  perform app.unified_tax_assert_month_ready(new.period_month);
  perform app.unified_tax_assert_employee_snapshots_current(new.period_month);
  return new;
end
$fn$;
revoke all on function app.unified_tax_test_hr_approval_guard() from public,anon,authenticated,service_role;
create trigger unified_tax_test_hr_approval_guard before update of status,review_status on public.hr_month_exports
for each row execute function app.unified_tax_test_hr_approval_guard();
