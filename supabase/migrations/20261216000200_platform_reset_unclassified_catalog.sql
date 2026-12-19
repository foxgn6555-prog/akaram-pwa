-- توسيع كتالوج التصفير: تصنيف صريح لا اكتشاف تلقائي. لا ينفّذ الترحيل أي حذف.
-- جداول النسخ/الأرشيفات الخمسة القديمة اختيارية: تُصنّف عند وجودها فقط لأنها قد لا توجد في تثبيت جديد.
-- _def_snapshot سجلّ إثبات للرجوع الجراحي؛ يبقى محمياً من التصفير مثل كتالوج الاحتفاظ.
-- بقية الجداول الإضافية مطلوبة؛ يفشل الترحيل إن غاب أي منها.
-- يسبق هذا الملف 20261216000100_platform_reset_attendance_recorders.sql.
-- يُضاف _def_snapshot إلى قائمة الحماية؛ بقية استثناءات platform_reset_never_tables تبقى كما هي.
create or replace function app.platform_reset_extra_tables()
returns table(category text, table_name text)
language sql stable as $catalog$
  select e.category, e.table_name
    from (values
    ('attendance','attendance_manual_recorders'),
    ('accounts','account_page_levels'), ('accounts','account_session_policy'),
    ('accounts','device_switch_codes'), ('accounts','role_grant_requests'),
    ('citizen','citizen_signin_attempts'),
    ('system_settings','login_support_settings'), ('letters','support_tickets'),
    ('letters','login_support_requests'), ('letters','login_support_messages'),
    ('gps_hotspots','gps_hotspots_autosync'), ('gps_hotspots','gps_hotspots_copy_state'),
    ('org_sectors','gps_geofence_bounds'),
    ('reset_maps','gps_visit_builds'), ('reset_maps','map_alleys'),
    ('reset_maps','map_edit_log'), ('reset_maps','map_export_log'),
    ('reset_maps','map_export_prefs'), ('reset_maps','map_geometry_reviews'),
    ('reset_maps','map_import_batches'), ('reset_maps','map_import_skips'),
    ('reset_maps','map_mahallas'), ('reset_maps','map_report_files'),
    ('reset_maps','map_streets'), ('reset_maps','map_visits'), ('reset_maps','map_zones'),
    ('reset_rented','rented_attendance_audit'), ('reset_rented','rented_attendance_days'),
    ('reset_rented','rented_attendance_months'), ('reset_rented','rented_driver_salaries'),
    ('reset_rented','rented_shipment_rates'), ('reset_rented','rented_vehicle_daily_rates'),
    ('reset_rented','rented_vehicle_discharge_settings'), ('reset_rented','rented_vehicle_rate_overrides'),
    ('reset_rented','rented_vehicle_taxes'),
    ('reset_backups','_backup_test_vehicles_employees_20261205'),
    ('reset_backups','_bak_dup_employees_00377'),
    ('reset_backups','_bak_employees_dup_20261211'),
    ('reset_backups','_bak_test_employees_20261211'),
    -- أرشيف الحسابات المحذوفة يبقى قابلاً للمسح باختيار فئة الأرشيف صراحة، لا ضمن فئة الحسابات.
    ('reset_backups','removed_accounts_archive'),
    ('reset_security','login_source_locks'), ('reset_security','security_events'),
    ('reset_security','sensitive_roles')
  ) as e(category, table_name)
   where e.table_name not in (
     '_backup_test_vehicles_employees_20261205', '_bak_dup_employees_00377',
     '_bak_employees_dup_20261211', '_bak_test_employees_20261211', 'removed_accounts_archive'
   )
      or to_regclass(format('public.%I', e.table_name)) is not null
$catalog$;
revoke all on function app.platform_reset_extra_tables() from public, anon, authenticated;

-- _def_snapshot is explicitly locked in the retention catalog: keep surgical rollback evidence out of reset.
do $never_tables$
declare
  definition text;
  needle constant text := '''platform_reset_requests''';
  replacement constant text := '''platform_reset_requests'', ''_def_snapshot''';
begin
  if '_def_snapshot' = any(app.platform_reset_never_tables()) then return; end if;
  select pg_get_functiondef('app.platform_reset_never_tables()'::regprocedure) into definition;
  if definition is null or (length(definition) - length(replace(definition, needle, ''))) / length(needle) <> 1 then
    raise exception 'RESET_NEVER_TABLES_DEFINITION_CHANGED: review required';
  end if;
  execute replace(definition, needle, replacement);
  if not ('_def_snapshot' = any(app.platform_reset_never_tables())) then
    raise exception 'RESET_NEVER_TABLES_EVIDENCE_NOT_PROTECTED';
  end if;
end
$never_tables$;

-- الحفاظ على نسخة الكتالوج السابقة وإضافاتها؛ يُرفض أي اختلاف قبل تغيير الدالة.
do $migration$
declare
  def text; needle constant text := 'from app.platform_reset_catalog_attmanual() c';
  expected text[]; actual text[]; duplicates text;
begin
  select pg_get_functiondef('app.platform_reset_catalog()'::regprocedure) into def;
  if def not like '%app.platform_reset_catalog_attmanual()%' then
    raise exception 'RESET_CATALOG_DEFINITION_CHANGED: review required';
  end if;
  -- جميع الإضافات يجب أن توجد في القاعدة وتكون فريدة ومختلفة عن الاستثناءات البنيوية.
  select string_agg(x.table_name, ', ' order by x.table_name) into duplicates
    from app.platform_reset_extra_tables() x
   where to_regclass(format('public.%I', x.table_name)) is null
      or x.table_name = any(app.platform_reset_never_tables());
  if duplicates is not null then raise exception 'RESET_CATALOG_EXTRA_TABLES_INVALID: %', duplicates; end if;
  select string_agg(table_name, ', ') into duplicates from (
    select table_name from app.platform_reset_extra_tables() group by table_name having count(*) > 1
  ) d;
  if duplicates is not null then raise exception 'RESET_CATALOG_EXTRA_DUPLICATE: %', duplicates; end if;
  -- نرفض النقل الصامت لجدول مصنّف سابقاً إلى فئة أخرى.
  select string_agg(x.table_name, ', ' order by x.table_name) into duplicates
    from app.platform_reset_extra_tables() x join app.platform_reset_catalog() c
      on x.table_name = any(c.tables) and c.key <> x.category;
  if duplicates is not null then raise exception 'RESET_CATALOG_CATEGORY_CONFLICT: %', duplicates; end if;

  execute $ddl$
    create or replace function app.platform_reset_catalog()
    returns table(key text, label text, grp text, sort integer, tables text[], buckets text[])
    language sql stable as $body$
      select c.key, c.label, c.grp, c.sort,
        array(select distinct t from unnest(
          c.tables || case when c.key = 'attendance' then array[
            'unmatched_archive_device_users', 'unmatched_archive_punches',
            'unmatched_unit_people_edits', 'unmatched_unit_day_edits',
            'unmatched_unit_audit', 'unmatched_unit_independent_people']
            when c.key = 'accounts' then array['unmatched_unit_permissions']
            else array[]::text[] end
          || coalesce((select array_agg(e.table_name) from app.platform_reset_extra_tables() e where e.category=c.key), array[]::text[])
        ) t), c.buckets
      from app.platform_reset_catalog_attmanual() c
      union all
      select v.key, v.label, v.grp, v.sort,
        array(select e.table_name from app.platform_reset_extra_tables() e where e.category=v.key order by e.table_name),
        case when v.key = 'reset_maps' then array['map-reports']::text[] else array[]::text[] end
      from (values
        ('reset_maps','بيانات الخرائط والزيارات','الخرائط',201),
        ('reset_rented','بيانات الآليات المؤجرة وحضورها','الأسطول',135),
        ('reset_backups','النسخ والأرشيفات المحفوظة في قاعدة البيانات','السجلات',241),
        ('reset_security','سجلات وإعدادات الأمن','السجلات',242)
      ) v(key,label,grp,sort)
      where v.key <> 'reset_backups'
         or exists (select 1 from app.platform_reset_extra_tables() e where e.category=v.key)
    $body$
  $ddl$;
  select array_agg(e.table_name order by e.table_name) into expected from app.platform_reset_extra_tables() e;
  select array_agg(x.table_name order by x.table_name) into actual
    from app.platform_reset_extra_tables() x join app.platform_reset_catalog() c
      on c.key=x.category and x.table_name=any(c.tables);
  if actual is distinct from expected then raise exception 'RESET_CATALOG_EXTRA_VERIFICATION_FAILED'; end if;
end
$migration$;

-- The catalog now filters legacy tables by current existence; keep its readers STABLE too.
create or replace function app.platform_reset_category_of(p_table text) returns text language sql stable as
$$ select c.key from app.platform_reset_catalog() c where p_table = any(c.tables) limit 1 $$;

create or replace function app.platform_reset_tables(p_categories text[]) returns text[] language sql stable as
$$ select coalesce(array_agg(distinct t), '{}') from app.platform_reset_catalog() c, unnest(c.tables) t where c.key = any(p_categories) $$;
