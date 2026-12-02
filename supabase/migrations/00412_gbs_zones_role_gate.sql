-- 00412_gbs_zones_role_gate.sql
--
-- سبب الترحيل (بلاغ المستخدم: «الزونات لا تظهر في شاشات الحاويات»).
--
-- ما قِيس فعلياً على قاعدة الإنتاج (قراءة فقط):
--   gps_geofences: 45 صفاً من المزوّد (41 نشط) + 8 صفوف من المنصة (8 نشطة)
--   سلامة المضلّع: صفر فارغ، صفر أقل من ٣ نقاط، 8/8 صالحة (44–186 نقطة)
--   gbs_zones_list(): `where g.is_active` فقط — **لا تفلتر المصدر إطلاقاً**
--   بوّابة الأدوار فيها: array['ops_room','department_manager','follow_up','super_admin']
--   توزيع user_roles: **ops_room_manager = ٤ مستخدمين، وليس في القائمة**
--
-- ⇒ البيانات سليمة والفلترة سليمة؛ العطل في **الصلاحية**: مستخدم
--   `ops_room_manager` يستدعي `gbs_zones_list()` فتُرمى `GBS_FORBIDDEN`،
--   والشاشة كانت تكتب `zones.data ?? []` فترسم خريطة بلا حدود وبلا رسالة.
--
-- الإصلاح في طبقتين:
--   (أ) هذا الترحيل: ضمّ `ops_room_manager` إلى بوابة قراءة الحاويات والقواطع.
--   (ب) الواجهة (في نفس الالتزام): `zonesLoadMessage` — إن بقي خطأ صلاحية على
--       أي دور آخر مستقبلاً، يظهر سببه على الخريطة بدل الصمت.
--
-- نطاق التغيير: **قراءة فقط**. لا تُمنح كتابة ولا تُعدّل سياسات RLS ولا
-- `gbs_containers_list`'s بوابة القراءة تبقى كما هي (نفس الأدوار + نطاق القاطع).
-- لا يتغيّر سلوك أي دور قائم: الإضافة فقط.

-- ① بوابة قراءة الحاويات والقواطع: ضمّ دور مدير غرفة العمليات.
--    نستعمل نصّ التعريف ونستبدل نمط قائمة الأدوار بدل إعادة كتابة الدالة،
--    كي لا تُفقد أي سطور أخرى (نفس أسلوب 20261111120000). وإن لم يوجد النمط
--    نُفشل الترحيل صراحةً بدل تركه صامتاً بلا أثر.
do $do$
declare
  f record;
  def text;
  new_def text;
  pat text := $pat$'ops_room', 'department_manager'$pat$;
  rep text := $rep$'ops_room', 'ops_room_manager', 'department_manager'$rep$;
  targets text[] := array['public.gbs_zones_list()', 'public.gbs_containers_list()'];
  t text;
begin
  foreach t in array targets loop
    def := pg_get_functiondef(t::regprocedure);
    if position('''ops_room_manager''' in def) > 0 then
      continue;  -- مُصلَح أصلاً (إعادة تشغيل آمنة)
    end if;
    new_def := replace(def, pat, rep);
    if new_def = def then
      raise exception '00412: لم يُعثر على نمط قائمة الأدوار في %', t;
    end if;
    execute new_def;
  end loop;
end $do$;

-- ② نطاق القاطع: `app.gbs_read_sectors(uuid)` تُرجع لا شيء لغير الأدوار المعروفة،
--    فيرى مدير غرفة العمليات حاويات صفراً حتى بعد (أ). نضمّه بنفس الأسلوب.
do $do$
declare
  def text;
  new_def text;
begin
  def := pg_get_functiondef('app.gbs_read_sectors(uuid)'::regprocedure);
  if position('''ops_room_manager''' in def) = 0 then
    new_def := replace(def, '''ops_room''', '''ops_room'', ''ops_room_manager''');
    if new_def = def then
      raise exception '00412: لم يُعثر على نمط الأدوار في app.gbs_read_sectors';
    end if;
    execute new_def;
  end if;
end $do$;

-- ③ التحقق: الطرح يجب أن يكون صفراً — أي أن الدور صار داخل كل بوابة قراءة.
do $do$
declare
  t text;
  def text;
begin
  foreach t in array array[
    'public.gbs_zones_list()',
    'public.gbs_containers_list()',
    'app.gbs_read_sectors(uuid)'
  ] loop
    def := pg_get_functiondef(t::regprocedure);
    if position('''ops_room_manager''' in def) = 0 then
      raise exception '00412: % لم تُضمّن ops_room_manager بعد الترحيل', t;
    end if;
  end loop;
end $do$;
