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
--   (ب) الواجهة (في الالتزام نفسه): `zonesLoadMessage` — إن بقي خطأ صلاحية على
--       أي دور آخر مستقبلاً، يظهر سببه على الخريطة بدل الصمت.
--
-- نطاق التغيير: **قراءة فقط**. لا تُمنح كتابة ولا تُعدّل سياسات RLS.
-- لا يتغيّر سلوك أي دور قائم: الإضافة فقط.
--
-- ═══ عطل الترحيل الأول (أمسكه CI قبل الدمج) ═══
-- كتبتُ في المسودة الأولى نمط البحث `'ops_room', 'department_manager'` **بمسافة**
-- بعد الفاصلة. والنص الفعلي في `pg_get_functiondef` هو
-- `'ops_room','department_manager'` **بلا مسافة** — لأن المسافات تُطبَّع من المصدر.
-- فكان الاستبدال الحرفي يُرجع النص نفسه، ويُطلق الاستثناء `00412: لم يُعثر على النمط`
-- فيفشل الترحيل كاملاً. الآن نستعمل `regexp_replace` بنمط **لا يبالي بالمسافات**
-- (`\s*`)، مع تحقق نهائي يرفض المرور إن بقي الدور خارج أي بوابة.

-- ① بوابتا القراءة: حاويات + قواطع.
do $do$
declare
  t text;
  def text;
  new_def text;
  pat text := $pat$'ops_room'\s*,\s*'department_manager'$pat$;
  rep text := $rep$'ops_room','ops_room_manager','department_manager'$rep$;
begin
  foreach t in array array['public.gbs_zones_list()', 'public.gbs_containers_list(text,text,text,smallint)'] loop
    def := pg_get_functiondef(t::regprocedure);
    if position('''ops_room_manager''' in def) > 0 then
      continue;  -- مُصلَح أصلاً (إعادة تشغيل آمنة)
    end if;
    -- regexp_replace بلا أعلام يستبدل كل المطابقات؛ \s* يغطّي وجود المسافة وغيابها
    new_def := regexp_replace(def, pat, rep);
    if new_def = def then
      raise exception '00412: لم يُعثر على نمط قائمة الأدوار في %', t;
    end if;
    execute new_def;
  end loop;
end $do$;

-- ② نطاق القاطع: `app.gbs_read_sectors` نمطها مختلف
--    (`'ops_room','super_admin'`) وتُرجع `{}` لغير المعروفين ⇒ صفر حاويات
--    حتى بعد ①. نضمّ الدور بنفس الأسلوب.
do $do$
declare
  def text;
  new_def text;
  pat text := $pat$'ops_room'\s*,\s*'super_admin'$pat$;
  rep text := $rep$'ops_room','ops_room_manager','super_admin'$rep$;
begin
  def := pg_get_functiondef('app.gbs_read_sectors(uuid)'::regprocedure);
  if position('''ops_room_manager''' in def) > 0 then
    return;  -- مُصلَح أصلاً
  end if;
  new_def := regexp_replace(def, pat, rep);
  if new_def = def then
    raise exception '00412: لم يُعثر على نمط الأدوار في app.gbs_read_sectors';
  end if;
  execute new_def;
end $do$;

-- ③ التحقق: الدور صار داخل كل بوابة قراءة — وإلا نفشل صراحةً.
do $do$
declare
  t text;
  def text;
begin
  foreach t in array array[
    'public.gbs_zones_list()',
    'public.gbs_containers_list(text,text,text,smallint)',
    'app.gbs_read_sectors(uuid)'
  ] loop
    def := pg_get_functiondef(t::regprocedure);
    if position('''ops_room_manager''' in def) = 0 then
      raise exception '00412: % لم تُضمّن ops_room_manager بعد الترحيل', t;
    end if;
  end loop;
end $do$;
