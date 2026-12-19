-- حاجز أمان: لا نسمح بتصفير يمس سجلي الموظف المحميين.
-- الحماية مؤقتاً على مستوى العملية كلها، لا تحاول إخفاء الصفوف عن أعداد المعاينة
-- ولا تغيّر قواعد الحذف الجزئي المعقّدة أو محرك الزيارات.
-- لا يُنفّذ هذا الترحيل تصفيراً ولا يغيّر أي سجل.
do $migration$
declare
  def text;
  needle constant text := 'tabs := app.platform_reset_tables(q.categories);';
  replacement constant text := $guard$
  tabs := app.platform_reset_tables(q.categories);
  if 'employees' = any(tabs) and exists (
    select 1 from public.employees
     where employee_number in ('E-0006', 'F-000022000001')
        or id::text in ('5d41ac7b-4f0f-4e35-b949-5d4870a532ea', '3dce8df2-0db4-43bd-b695-49fc1ba0a81d')
  ) then
    raise exception 'RESET_PROTECTED_EMPLOYEE: E-0006 / F-000022000001';
  end if;
$guard$;
begin
  select pg_get_functiondef('app.platform_reset_execute(uuid)'::regprocedure) into def;
  if position('RESET_PROTECTED_EMPLOYEE: E-0006 / F-000022000001' in def) > 0 then return; end if;
  if def is null or (length(def) - length(replace(def, needle, ''))) / length(needle) <> 1 then
    raise exception 'RESET_EXECUTOR_DEFINITION_CHANGED: review required';
  end if;
  execute replace(def, needle, replacement);
end
$migration$;
