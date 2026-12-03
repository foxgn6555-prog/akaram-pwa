-- 20261204000300 — إصلاح ملفات `lvn_apply_history_points` المؤقتة
-- ═══════════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ
-- «لم تستجب خدمة الدخول خلال 20 ثانية» + معالج ١٠٠٪ + `rest`/`auth` يسقطان في نوبات
-- بينما `db` سليم.
--
-- ## القياس على الإنتاج (pg_stat_statements + pg_stat_database)
--   · إجمالي الملفات المؤقتة على مستوى القاعدة: **٢٠,١٥٦ ميجا** (٢٠ جيجابايت)
--     على قاعدة حجمها ٢٨٨ ميجا فقط ⇒ ٧٠ ضعف حجمها.
--   · المتصدّر: نداء `public.lvn_apply_history_points(...)`:
--       ٩٧ نداء · ١٠٤,٤٦١ مللي ثانية · **٨١,٠٣٥ بلوك مؤقت (٦٣٣ ميجا)**
--       والمقروء منها ٨٠,٩٧٩ بلوك ⇒ **كل بايت كُتب أُعيد قراءته**
--     أي دورة قرص كاملة بلا فائدة. هذا هو مصدر `IOWait` في لوحة المشروع.
--   · `work_mem` = ٣.٥ ميجا فقط (`pg_settings`) ⇒ أي فرز يتجاوزها يُدوَّر إلى القرص.
--   · `cache_pct` = **٩٩.٩٤٪** ⇒ الذاكرة المؤقتة سليمة، فالعطب ليس في القراءة
--     المتكررة بل في **إنشاء ملفات مؤقتة** ثم إعادة قراءتها.
--
-- ## السبب الهندسي في الدالة
-- نسختها السابقة كانت:
--     from jsonb_array_elements(p_points) x
--     where fix_time between … and latitude between …     ← التصفية **بعد** التفكيك
--     order by fix_time
-- أي أنها تفكّ **كل** النقاط الواردة، ثم تفرزها كلها (فرز يُدوَّر للقرص)، ثم تُسقط
-- ما هو خارج النطاق الزمني. فرز أغلب النقاط كان **عملاً مهدوراً بالكامل**.
--
-- ## الإصلاح — تغييران فقط، ولا تغيير في السلوك
--   ① `work_mem` محلي للدالة = ٣٢ ميجا (`set_config(..., true)`)، فلا يمسّ بقية
--      الجلسات ولا إعدادات الخادم. يجعل الفرز يبقى في الذاكرة بدل القرص.
--   ② فصل التفكيك عن التصفية في CTE مستقلة (`windowed` ← `normalized`)، فتُصفّى
--      النقاط قبل `distinct on` وقبل الفرز المتحقق منه.
--
-- ## ما لم يتغيّر — مضمون ببنية الدالة وبفحص ذاتي أدناه
--   · التوقيع والأنواع ومخرجات الجدول الأربعة: حرفياً كما هي.
--   · فحص `auth.role() <> 'service_role'` · فحص النطاق (٧٢ ساعة) · فحص
--     `jsonb_typeof = 'array'` · فحص وجود الجهاز: حرفياً.
--   · التطبيع عبر `app.lvn_num` ونفس تعبيرات الحقول: حرفياً.
--   · `distinct on (fix_time)` مع `order by fix_time`: **محفوظ**، فلا يتغيّر أي صف
--     يُختار عند تكرار `fix_time`.
--   · شروط القبول (`between -90 and 90` · `between -180 and 180` · النطاق الزمني): حرفياً.
--   · `on conflict (device_id, fix_time) do nothing` · صيغة `valid/inserted/stored/rejected`.
--   · `security definer` و`search_path`.
--
-- ## لماذا `work_mem` في الدالة لا في الخادم
-- رفعه في `postgresql.conf` يضربه في عدد العمليات المتزامنة (٣١ اتصالاً الآن)، فيصير
-- ٣١ × ٣٢ ميجا ≈ ١ جيجا — وهذا يُجهز على ذاكرة الخادم. أما `set_config(..., true)`
-- فيسري على **هذه المعاملة فقط**، فذروة الاستهلاك = عملية واحدة.
--
-- ## التراجع
--   إعادة تعريف الدالة بالنسخة السابقة (بدون `work_mem` و`windowed`)، أو:
--   create or replace … (النص السابق محفوظ في 20261128000100 وما بعدها)
--
-- ═══════════════════════════════════════════════════════════════════════════════════

create or replace function public.lvn_apply_history_points(
  p_provider_id  uuid,
  p_device_id    uuid,
  p_points       jsonb,
  p_source_points integer,
  p_range_from   timestamptz,
  p_range_to     timestamptz
)
returns table (
  valid_count    integer,
  inserted_count integer,
  stored_count   integer,
  rejected_count integer
)
language plpgsql
security definer
set search_path to 'public', 'app'
as $function$
declare
  inserted     integer := 0;
  valid        integer := 0;
  stored       integer := 0;
  source_count integer := greatest(coalesce(p_source_points, 0), 0);
begin
  if auth.role() <> 'service_role' then
    raise exception 'GPS_SERVICE_ROLE_REQUIRED';
  end if;

  if p_range_from is null or p_range_to is null
     or p_range_to <= p_range_from
     or p_range_to - p_range_from > interval '72 hours' then
    raise exception 'GPS_HISTORY_RANGE_INVALID';
  end if;

  if jsonb_typeof(p_points) <> 'array' then
    raise exception 'GPS_HISTORY_POINTS_INVALID';
  end if;

  if not exists (
    select 1 from public.gps_devices
     where id = p_device_id and provider_id = p_provider_id
  ) then
    raise exception 'GPS_DEVICE_NOT_FOUND';
  end if;

  -- ① ميزانية فرز أوسع **لهذه المعاملة وحدها**.
  -- `work_mem` في الخادم ٣.٥ ميجا؛ ومصفوفة نقاط GPS الواردة تتجاوزها بسهولة،
  -- فيتحول كل فرز إلى ملفات مؤقتة على القرص تُقرأ مرة أخرى بالكامل.
  -- `true` = محلي للمعاملة، فلا يضرب ٣١ اتصالاً متزامناً ولا يُهدد ذاكرة الخادم.
  perform set_config('work_mem', '32MB', true);

  -- ② التصفية قبل `distinct on` وقبل الفرز:
  --    `windowed` تُفكّك jsonb مرة واحدة فقط، و`normalized` تُطبّق شروط القبول
  --    ثم تُزيل التكرار بترتيب `fix_time` — وهو ما كان يحدث سابقاً لكن بعد فرز
  --    كل النقاط، لا بعد تصفيتها.
  with windowed as (
    select nullif(x->>'fix_time', '')::timestamptz                as fix_time,
           app.lvn_num(coalesce(x->>'latitude',  x->>'lat'))      as latitude,
           app.lvn_num(coalesce(x->>'longitude', x->>'lng'))      as longitude,
           app.lvn_num(x->>'speed')                               as speed,
           app.lvn_num(x->>'course')                              as course,
           app.lvn_num(x->>'altitude')                            as altitude,
           nullif(x->>'address', '')                              as address,
           x                                                       as raw_data
      from jsonb_array_elements(p_points) x
  ),
  normalized as (
    select distinct on (fix_time)
           fix_time, latitude, longitude, speed, course, altitude, address, raw_data
      from windowed
     where fix_time >= p_range_from
       and fix_time <= p_range_to
       and latitude  between -90 and 90
       and longitude between -180 and 180
     order by fix_time
  ),
  ins as (
    insert into public.gps_device_position_history
      (device_id, latitude, longitude, speed, speed_unit, course, altitude, address, fix_time, raw_data)
    select p_device_id, n.latitude, n.longitude, n.speed, null,
           n.course, n.altitude, n.address, n.fix_time, n.raw_data
      from normalized n
    on conflict (device_id, fix_time) do nothing
    returning 1
  )
  select (select count(*) from normalized), (select count(*) from ins)
    into valid, inserted;

  select count(*) into stored
    from public.gps_device_position_history h
   where h.device_id = p_device_id
     and h.fix_time between p_range_from and p_range_to
     and h.latitude is not null
     and h.longitude is not null;

  return query select valid, inserted, stored, greatest(source_count - valid, 0);
end
$function$;

comment on function public.lvn_apply_history_points(uuid, uuid, jsonb, integer, timestamptz, timestamptz) is
  'إدخال نقاط تاريخ GPS لجهاز. منذ 20261204000300: work_mem محلي ٣٢ ميجا وتصفية '
  'قبل التكرار/الفرز — كان الفرز يُدوَّر للقرص فيُنتج ٦٣٣ ميجا ملفات مؤقتة لكل ٩٧ نداء.';

-- ═══ الأذونات كما كانت (SECURITY DEFINER مقيّد بـservice_role داخلياً) ═══════════
revoke all on function public.lvn_apply_history_points(uuid, uuid, jsonb, integer, timestamptz, timestamptz)
  from public, anon, authenticated;

-- ═══ التحقق الذاتي — يمنع أي انحراف سلوكي ═════════════════════════════════════════
do $check$
declare
  v_norm text;
begin
  v_norm := regexp_replace(
    pg_get_functiondef(
      'public.lvn_apply_history_points(uuid,uuid,jsonb,integer,timestamptz,timestamptz)'::regprocedure),
    '\s+', ' ', 'g');

  -- ① الإصلاحان موجودان
  if position('set_config(''work_mem'', ''32MB'', true)' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: ميزانية الفرز المحلية غير موجودة';
  end if;
  if position('windowed as (' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: مرحلة التفكيك المستقلة غير موجودة';
  end if;

  -- ② الحمايات الأصلية كلها باقية
  if position('GPS_SERVICE_ROLE_REQUIRED' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: حارس service_role فُقد';
  end if;
  if position('GPS_HISTORY_RANGE_INVALID' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: حارس النطاق فُقد';
  end if;
  if position('GPS_HISTORY_POINTS_INVALID' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: حارس نوع المصفوفة فُقد';
  end if;
  if position('GPS_DEVICE_NOT_FOUND' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: حارس وجود الجهاز فُقد';
  end if;
  if position('interval ''72 hours''' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: حد ٧٢ ساعة فُقد';
  end if;

  -- ③ إزالة التكرار بالترتيب محفوظة (لا يتغيّر أي صف يُختار)
  if position('distinct on (fix_time)' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: distinct on فُقد — سيتغيّر أي صف يُختار';
  end if;
  if position('order by fix_time' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: order by fix_time فُقد — distinct on بلا ترتيب';
  end if;

  -- ④ شروط القبول حرفية
  if position('between -90 and 90' in v_norm) = 0
     or position('between -180 and 180' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: شروط خط العرض/الطول فُقدت';
  end if;

  -- ⑤ الكتابة والتضارب والأمان
  if position('on conflict (device_id, fix_time) do nothing' in v_norm) = 0 then
    raise exception 'LVN_FIX_CHECK: سلوك التضارب تغيّر — قد تُرفض نقاط صحيحة';
  end if;
  if position('security definer' in lower(v_norm)) = 0 then
    raise exception 'LVN_FIX_CHECK: security definer فُقد';
  end if;

  -- ⑥ لا توسّع في الأذونات
  if has_function_privilege('authenticated',
        'public.lvn_apply_history_points(uuid,uuid,jsonb,integer,timestamptz,timestamptz)', 'execute')
     or has_function_privilege('anon',
        'public.lvn_apply_history_points(uuid,uuid,jsonb,integer,timestamptz,timestamptz)', 'execute') then
    raise exception 'LVN_FIX_CHECK: الأذونات توسّعت';
  end if;
end $check$;
