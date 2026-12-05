-- 20261205000100_retention_catalog_gps_state_tables.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- حاجز الاحتفاظ: تسجيل أربعة جداول حالة/إثبات أُضيفت في جولات GPS الأخيرة
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ (CI، ٢٠٢٦-١٢-٠٥)
--   بعد نجاح سلسلة الترحيلات على قاعدة فارغة، فشل اختبار الكتالوج:
--     ERROR: A1 tables missing from retention catalog:
--            _def_snapshot, gps_geofence_bounds, gps_hotspots_autosync, gps_hotspots_copy_state
--
--   السبب: `tests/db/data-retention-catalog-test.sql` (A1) يفرض أن **كل** جدول في
--   `public` مسجَّل في `app.data_retention_catalog()`. الجداول الأربعة أُضيفت في
--   جولات GPS (00273/00300/20261204001000/20261204001100) بلا تسجيل.
--
--   ⚠ هذا الفحص كان **محجوباً سابقاً**: سلسلة الترحيلات كانت تفشل قبل الوصول
--   إلى تشغيل الاختبارات، فلم يظهر النقص. ظهوره الآن دليل على أن الإصلاح ناجع.
--
-- ## التصنيف — ولماذا كلها «مقفلة» (deletable = false)
--
--   | الجدول | ما هو | لماذا لا يُحذف زمنياً |
--   |---|---|---|
--   | `_def_snapshot` | لقطات تعريف دوال قبل التصحيح الجراحي | لا عمود `id` (المحرّك العام يعتمده)، وسجل إثبات للرجوع |
--   | `gps_geofence_bounds` | حدود كل سياج GPS محسوبة مسبقاً | حالة مُشتقّة تُعاد حسابها، لا سجل تاريخي |
--   | `gps_hotspots_autosync` | حالة مزامنة البقع (صفّ واحد لكل دورة) | صفّ حالة يُحدَّث في مكانه ولا يتراكم |
--   | `gps_hotspots_copy_state` | حالة نسخ بقع الشهر | صفّ حالة لكل شهر، يُحدَّث في مكانه |
--
--   ولا واحد منها يحمل عمود `id` — و`A5` يشترط وجوده لكل نوع قابل للحذف.
--   فالتسجيل كمقفل هو الصحيح، لا التفاف على الحاجز.
--
-- ## النمط المستخدم
--   نفس نمط 20261128000400: `rename` للنسخة الحالية ثم `union all` بالصفوف
--   الجديدة. لا إعادة كتابة للكتالوج كاملاً (٢٧٠٠ سطر) — خطر انحراف صامت.
--
-- ## ما لا يفعله
--   · لا يحذف بيانات، ولا يغيّر سياسة احتفاظ قائمة.
--   · لا يجعل أي جدول قابلاً للحذف.
--   · لا يمسّ `public` ولا الجداول نفسها — الكتالوج دالة `immutable` فقط.
--
-- ## التراجع
--   إعادة تعريف `app.data_retention_catalog()` من النسخة السابقة
--   (`data_retention_catalog_pre_gps_state`) — لكن الحاجز سيفشل عندئذ، وهو المقصود.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- ① إعادة تسمية النسخة الحالية (نُبقيها كما هي، لا نمسّ صفوفها)
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if to_regprocedure('app.data_retention_catalog_pre_gps_state()') is null then
    alter function app.data_retention_catalog() rename to data_retention_catalog_pre_gps_state;
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ② الكتالوج = النسخة الحالية ∪ الصفوف الأربعة (مقفلة)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.data_retention_catalog()
returns table (data_key text, portal_key text, label text, description text, table_name text,
               time_column text, keep_where text, safety_lock text, deletable boolean,
               default_months int, default_export_required boolean)
language sql immutable as $$
  select * from app.data_retention_catalog_pre_gps_state()
  union all
  values
    ('function_def_snapshots', 'it', 'لقطات تعريف الدوال (قبل التصحيح الجراحي)',
     'التعريف الكامل لكل دالة قبل تطبيق تصحيح جراحي عليها، مُوسَّماً بالتاريخ. يُستخدم لإثبات الذهاب والعودة وللرجوع الفوري.',
     '_def_snapshot', null, null,
     'سجل إثبات فني — بلا عمود id، ولا يخضع للحذف الزمني؛ يُدار يدوياً عند الحاجة',
     false, 0, false),

    ('gps_geofence_bounds', 'it', 'حدود سياجات GPS المحسوبة',
     'أصغر/أكبر خط عرض وطول لكل سياج، محسوبة مسبقاً لتسريع الاستعلامات المكانية. حالة مشتقّة تُعاد حسابها آلياً.',
     'gps_geofence_bounds', null, null,
     'حالة مشتقّة تُعاد حسابها آلياً — لا معنى لحذفها زمنياً؛ تُبنى من جديد عند تغيّر السياج',
     false, 0, false),

    ('gps_hotspots_autosync', 'it', 'حالة مزامنة بقع التوقف الآلية',
     'صفّ حالة واحد لكل دورة مزامنة: المحاولات، آخر نجاح، آخر خطأ، وموعد إعادة المحاولة.',
     'gps_hotspots_autosync', null, null,
     'صفّ حالة يُحدَّث في مكانه ولا يتراكم — لا معنى لحذفه زمنياً',
     false, 0, false),

    ('gps_hotspots_copy_state', 'it', 'حالة نسخ بقع الشهر',
     'صفّ حالة لكل شهر: هل نُسخت بقعُه، وكم صفاً، ومتى بدأت وانتهت.',
     'gps_hotspots_copy_state', null, null,
     'صفّ حالة لكل شهر يُحدَّث في مكانه — لا معنى لحذفه زمنياً',
     false, 0, false)
$$;

revoke all on function app.data_retention_catalog() from public, anon;
grant execute on function app.data_retention_catalog() to authenticated;

comment on function app.data_retention_catalog() is
  'كتالوج الاحتفاظ. 20261205000100: أُضيفت جداول حالة GPS الأربعة '
  '(_def_snapshot, gps_geofence_bounds, gps_hotspots_autosync, gps_hotspots_copy_state) '
  'كمقفلة — لا عمود id ولا تراكم زمني. يلزم لاكتمال الحاجز A1.';

-- ─────────────────────────────────────────────────────────────────────────────
-- ③ فحص ذاتي: الحاجز نفسه يجب أن يمرّ داخل هذا الترحيل
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare missing text; n int;
begin
  select string_agg(t.table_name, ', ' order by t.table_name) into missing
    from information_schema.tables t
    where t.table_schema = 'public' and t.table_type = 'BASE TABLE'
      and not exists (select 1 from app.data_retention_catalog() k where k.table_name = t.table_name);

  if missing is not null then
    raise exception 'RETENTION_CATALOG: still missing %', missing;
  end if;

  -- الجداول الأربعة مسجَّلة ومقفلة
  select count(*) into n from app.data_retention_catalog() k
   where k.table_name in ('_def_snapshot','gps_geofence_bounds','gps_hotspots_autosync','gps_hotspots_copy_state')
     and not k.deletable and k.time_column is null;
  if n <> 4 then
    raise exception 'RETENTION_CATALOG: expected 4 locked rows, found %', n;
  end if;

  -- لا تكرار في جدول/مفتاح
  select count(*) - count(distinct table_name) into n from app.data_retention_catalog();
  if n <> 0 then raise exception 'RETENTION_CATALOG: duplicate table_name %', n; end if;

  select count(*) - count(distinct data_key) into n from app.data_retention_catalog();
  if n <> 0 then raise exception 'RETENTION_CATALOG: duplicate data_key %', n; end if;

  raise notice 'RETENTION_CATALOG ok — % types, all public tables covered', (select count(*) from app.data_retention_catalog());
end $$;
