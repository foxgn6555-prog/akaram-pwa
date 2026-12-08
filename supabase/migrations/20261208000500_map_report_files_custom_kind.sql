-- 20261208000500_map_report_files_custom_kind.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- أرشيف تقارير الخريطة: قبول النوع «مخصّص» في قيد `kind_id`
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## السبب
-- أُضيف نوع تصدير تاسع: `custom` — «مخصّص (أعمدة تختارها)». يسمح للمستخدم
-- بتحديد الأعمدة التي يريدها بالضبط قبل التصدير.
--
-- المشكلة: قيد `map_report_files_kind_valid` في الجدول يحصر `kind_id` في
-- الثمانية السابقة. فكل تصدير من النوع الجديد كان **يفشل في الأرشفة** بصمت
-- نسبي (تُظهر الواجهة خطأ الأرشفة بعد نجاح التنزيل). الملف يصل للمستخدم،
-- لكن السجل الدائم — وهو الدليل الرسمي بعد حذف نقاط GPS خلال ٤٨ ساعة —
-- لا يعلم عنه شيئاً. أي أن التقرير يصبح غير موثَّق.
--
-- ## لماذا توسيع القيد لا حذفه
-- الحذف كان سيسمح بأي نصّ في `kind_id`، فيصير الأرشيف غير قابل للاستعلام
-- الموثوق («كم تقرير أزقة صدر؟» تصبح بلا جواب). القيد قائمة بيضاء مقصودة،
-- والتوسيع يضيف القيمة المشروعة الوحيدة.
--
-- ## الأمان
--   · لا عمود يُحذف · لا صفّ يُحذف · لا دالة تُحذف
--   · القيم الثمانية القديمة كلها باقية — لا كسر لأي ملف مؤرشف
--   · `not valid` غير مستخدمة: الجدول حديث والبيانات قليلة، والتحقق الفوري
--     يكشف أي صفّ شاذّ الآن لا بعد شهور
--
-- ## لا يُعدَّل
-- تعليق الجدول (`comment on table`) يبقى كما هو: يصف الغرض لا القائمة.

alter table public.map_report_files
  drop constraint if exists map_report_files_kind_valid;

alter table public.map_report_files
  add constraint map_report_files_kind_valid check (kind_id in
    ('sheet', 'alley', 'street', 'driver', 'vehicle', 'mahalla', 'uncertain', 'full', 'custom'));

comment on constraint map_report_files_kind_valid on public.map_report_files is
  'الأنواع المسموحة في الأرشيف. custom = أعمدة يختارها المستخدم — تُؤرشف كغيرها '
  'لأن حذف نقاط GPS بعد ٤٨ ساعة يجعل هذا السجل الدليل الوحيد على محتوى الملف.';

-- ───────────────────────────────────────────────────────────────────────────
-- فحص ذاتي — لا يشترط وجود بيانات (القاعدة الفارغة حالة مشروعة)
-- ───────────────────────────────────────────────────────────────────────────
do $check$
declare
  v_def text;
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint
   where conname = 'map_report_files_kind_valid'
     and conrelid = 'public.map_report_files'::regclass;

  if v_def is null then
    raise exception 'MAP_REPORT_KIND_SELFCHECK: القيد غائب بعد التعديل — الترحيل فشل.';
  end if;

  -- النوع الجديد مقبول
  if position('custom' in v_def) = 0 then
    raise exception 'MAP_REPORT_KIND_SELFCHECK: custom غير مقبول في القيد.';
  end if;

  -- والأنواع الثمانية القديمة لم تُفقد (لا كسر لملفات مؤرشفة)
  if position('sheet' in v_def) = 0
     or position('uncertain' in v_def) = 0
     or position('full' in v_def) = 0 then
    raise exception 'MAP_REPORT_KIND_SELFCHECK: نوع قديم فُقد من القيد — تراجع.';
  end if;

  raise notice 'MAP_REPORT_FILES_CUSTOM_KIND: الفحص الذاتي ناجح — ٩ أنواع مقبولة.';
end $check$;
