-- إصلاح كتالوج التصفير فقط: مفوّضو التسجيل تابعون لتفعيلات الحضور اليدوي.
-- لا ننفّذ أي طلب تصفير، ولا نغيّر الاعتماديات أو حماية الجداول غير المصنّفة.
-- نعدّل التعريف الحالي بحارس صارم بدلاً من نسخه أو إغفال إضافات أخرى للكتالوج.
do $migration$
declare
  definition text;
  needle constant text := '''unmatched_archive_device_users'', ''unmatched_archive_punches''';
  replacement constant text := '''attendance_manual_recorders'', ''unmatched_archive_device_users'', ''unmatched_archive_punches''';
  existing_categories text[];
begin
  select array_agg(c.key order by c.key) into existing_categories
    from app.platform_reset_catalog() c
   where 'attendance_manual_recorders' = any(c.tables);

  if existing_categories = array['attendance']::text[] then
    return; -- قابل لإعادة التنفيذ دون تكرار الجدول
  end if;
  if existing_categories is not null then
    raise exception 'RESET_CATALOG_RECORDER_CONFLICT: %', existing_categories;
  end if;

  select pg_get_functiondef('app.platform_reset_catalog()'::regprocedure) into definition;
  if definition is null or (length(definition) - length(replace(definition, needle, ''))) / length(needle) <> 1 then
    raise exception 'RESET_CATALOG_DEFINITION_CHANGED: review required';
  end if;
  execute replace(definition, needle, replacement);

  select array_agg(c.key order by c.key) into existing_categories
    from app.platform_reset_catalog() c
   where 'attendance_manual_recorders' = any(c.tables);
  if existing_categories is distinct from array['attendance']::text[] then
    raise exception 'RESET_CATALOG_RECORDER_WRONG_CATEGORY: %', existing_categories;
  end if;
end
$migration$;
