-- إصلاح أمامي بعد الترحيل الإنتاجي المجمّع platform_reset_catalog_and_safety.
-- _def_snapshot دليل رجوع جراحي: يُزال من reset_backups ويُضاف إلى قائمة الحماية الدائمة.
-- لا ينفّذ هذا الترحيل تصفيراً ولا يحذف أو يعدّل أي صف.

do $catalog$
declare
  definition text;
  categories text[];
  needle constant text := '(''reset_backups'',''_def_snapshot''),';
begin
  select array_agg(distinct c.key order by c.key) into categories
    from app.platform_reset_catalog() c
   where '_def_snapshot' = any(c.tables);

  if categories is null then
    return; -- أُزيل مسبقاً من كتالوج التصفير
  end if;
  if categories is distinct from array['reset_backups']::text[] then
    raise exception 'RESET_DEF_SNAPSHOT_CATEGORY_CONFLICT: %', categories;
  end if;

  select pg_get_functiondef('app.platform_reset_extra_tables()'::regprocedure) into definition;
  if definition is null
     or (length(definition) - length(replace(definition, needle, ''))) / length(needle) <> 1 then
    raise exception 'RESET_EXTRA_TABLES_DEFINITION_CHANGED: review required';
  end if;

  execute replace(definition, needle, '');

  if app.platform_reset_category_of('_def_snapshot') is not null then
    raise exception 'RESET_DEF_SNAPSHOT_STILL_CATALOGED';
  end if;
end
$catalog$;

do $never_tables$
declare
  definition text;
  needle constant text := '''platform_reset_requests''';
  replacement constant text := '''platform_reset_requests'', ''_def_snapshot''';
begin
  if not ('_def_snapshot' = any(app.platform_reset_never_tables())) then
    select pg_get_functiondef('app.platform_reset_never_tables()'::regprocedure) into definition;
    if definition is null
       or (length(definition) - length(replace(definition, needle, ''))) / length(needle) <> 1 then
      raise exception 'RESET_NEVER_TABLES_DEFINITION_CHANGED: review required';
    end if;

    execute replace(definition, needle, replacement);
  end if;

  if not ('_def_snapshot' = any(app.platform_reset_never_tables())) then
    raise exception 'RESET_DEF_SNAPSHOT_NOT_PROTECTED';
  end if;
end
$never_tables$;
