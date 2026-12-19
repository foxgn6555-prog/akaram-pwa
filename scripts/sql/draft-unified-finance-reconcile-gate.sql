-- مسودة للاختبار المحلي فقط، ليست هجرة ولا تُطبّق على الإنتاج.
-- تستبدل تعبير الضريبة في دالة المطابقة الموجودة دون إعادة كتابة بقية الدالة،
-- لكن منظومة إنشاء اللقطات والتصدير وحماية التزامن والواجهة غير مكتملة.
-- يلزم تدقيق نص القاعدة المستهدفة والصلاحيات والتاريخ قبل إعداد أي هجرة.
do $block$
declare
  v_old constant text := 'round(coalesce(r.gross_amount, 0) * coalesce(r.rented_tax_pct, 0) / 100, 2) as tax_exp';
  v_new constant text := 'app.unified_employee_tax_expected_for_row(r.unified_tax_schema, r.id, r.gross_amount, r.rented_tax_pct) as tax_exp';
  v_oid oid := to_regprocedure('app.finance_payroll_reconcile__raw(date)');
  v_def text; v_count int; v_owner oid; v_acl aclitem[]; v_security boolean; v_config text[]; after_proc record;
begin
  if v_oid is null then raise exception 'UNIFIED_TAX_RECONCILE_NOT_FOUND'; end if;
  select pg_get_functiondef(p.oid),p.proowner,p.proacl,p.prosecdef,p.proconfig
    into v_def,v_owner,v_acl,v_security,v_config from pg_proc p where p.oid=v_oid;
  v_count:=(length(v_def)-length(replace(v_def,v_old,'')))/length(v_old);
  if v_count<>1 then raise exception 'UNIFIED_TAX_RECONCILE_DEFINITION_CHANGED: %',v_count; end if;
  execute replace(v_def,v_old,v_new);
  select p.proowner,p.proacl,p.prosecdef,p.proconfig,p.prosrc into after_proc from pg_proc p where p.oid=v_oid;
  if after_proc.proowner is distinct from v_owner or after_proc.proacl is distinct from v_acl
     or after_proc.prosecdef is distinct from v_security or after_proc.proconfig is distinct from v_config
     or position(v_new in after_proc.prosrc)=0 or position(v_old in after_proc.prosrc)>0 then
    raise exception 'UNIFIED_TAX_RECONCILE_PROPERTIES_CHANGED';
  end if;
end
$block$;
