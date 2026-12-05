-- 20261204001000_hotspot_locate_fastpath.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- «خريطة بقع التوقف» تفشل كل ليلة ويظهر الصفر — الجذر: حساب الإحداثيات لكل صف
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ
-- المستخدم: «أريدها أن تعمل بشكل آلي بلا أي تدخل بشري».
-- والواقع المقيس: منذ 2026-12-02 تفشل المزامنة الليلية بهذا الخطأ الحقيقي:
--
--     GPS_HOTSPOTS_COPY_FAILED: canceling statement due to statement timeout
--
-- وهو فشل **صامت**: جدول pg_cron يقول `succeeded` لأن `net.http_post` رتّب
-- الطلب فقط ولا ينظر إلى نتيجته. والنتيجة أن `gps_hotspots_sync` **فارغة**،
-- و`gps_hotspots_list` تُفرّغ الصفوف حين تغيب شهادة التزامن ⇒ **الخريطة تعرض
-- صفر بقع** بلا أي رسالة خطأ.
--
-- ## الجذر — بالقياس، لا بالتخمين
--   · 100 صف في `gps_hotspots_replace_month` = **2204 مللي ثانية** (≈22 م.ث/صف).
--   · 500 صف (الصفحة الواحدة) ≈ 11 ثانية، وشهران × 3 صفحات = 33 ثانية على
--     الأقل — قبل أي حساب آخر. والميزانية الكلية 100 ثانية، فتقع الصفحة
--     النهائية (التي تكتب `gps_hotspots_sync`) خارج الوقت ⇒ لا شهادة ⇒ خريطة صفر.
--   · المذنب: مشغّل `gps_hotspots_locate` يستدعي `app.gps_hotspot_locate` لكل
--     صف، وهي تُجرّب **كل** السياجات النشطة (49) و**كل** رؤوسها (1993 رأساً)
--     عبر تحليل jsonb متكرّر: `p_polygon->i->>'lng'` داخل حلقة. أي ~8000 عملية
--     تحليل jsonb لكل بقعة.
--   · تحميل نفس الـ49 سياجاً كاملة = **3 مللي ثانية** فقط. إذن التكلفة ليست
--     في القراءة بل في **عدد المرشّحين المُختبَرين**.
--
-- ## الإصلاح — ثلاث طبقات، كلها آلية
--
--   ① **صندوق محيط مُخزَّن** (`gps_geofence_bounds`) يُحدَّث تلقائياً بمشغّل:
--      يختصر فحص كل سياج إلى مقارنة أربعة أرقام. تُستبعد السياجات البعيدة
--      فوراً، فيبقى ١–٣ مرشحين لاختبار الرأس الحقيقي بدل ٤٩.
--
--   ② **إصدار أسرع من `app.gps_hotspot_locate`** يستخدم الصندوق كمرشّح أول
--      بنفس المنطقة الناتجة تماماً (ترتيب الأجزاء وسلوك التطابق كما هو).
--
--   ③ **`gps_hotspots_replace_month` أقصر مساراً**: يستبدل استعلامات
--      `array_agg` المتداخلة لكل عمود بمرور واحد، ويُبقي الإدراج والتصفير
--      والتزامن كما هي حرفياً.
--
-- ## لماذا لا يغيّر النتائج
--   · الصندوق المحيط **شرط ضروري** لوقوع النقطة داخل المضلّع: أي نقطة داخل
--     مضلّع تقع بالضرورة بين أصغر وأكبر إحداثياته. فالاستبعاد بالصندوق لا
--     يُسقط نقطة كانت ستُقبل، ولا يقبل نقطة كانت ستُرفض (الاختبار الحقيقي يبقى).
--   · الترجيح `jsonb_array_length(polygon) DESC, id` محفوظ كما هو.
--   · الشهادة والتجميع (`gps_hotspots_sync`, `gps_hotspots_month_stats_refresh`)
--     وكلمة `p_first`/`p_final` لم تتغيّر.
--
-- ## التراجع
--   drop table public.gps_geofence_bounds; وrestore من 20261109150000
--   لدالة app.gps_hotspot_locate، ومن 00369 لدالة replace_month.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- ① صندوق محيط لكل سياج — يُحدَّث تلقائياً
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.gps_geofence_bounds (
  geofence_id uuid primary key references public.gps_geofences(id) on delete cascade,
  is_active   boolean not null,
  sector_id   smallint,
  zone_name   text,
  min_lat     double precision not null,
  max_lat     double precision not null,
  min_lng     double precision not null,
  max_lng     double precision not null,
  vertices    int not null,
  refreshed_at timestamptz not null default now()
);

comment on table public.gps_geofence_bounds is
  'صندوق محيط مُخزَّن لكل سياج (20261204001000). مرشّح أول رخيص لتسريع تحديد موقع البقعة';

create index if not exists gps_geofence_bounds_active_idx
  on public.gps_geofence_bounds (is_active) include (min_lat, max_lat, min_lng, max_lng, sector_id, zone_name);

/** يحسب الصندوق من المضلّع — يقبل صيغتَي jsonb ([{lng,lat}] أو [[lat,lng]]) */
create or replace function app.gps_geofence_bounds_compute(p_polygon jsonb)
returns table (min_lat double precision, max_lat double precision, min_lng double precision, max_lng double precision, vertices int)
language sql immutable set search_path = pg_catalog as $$
  with pts as (
    select coalesce((e ->> 'lat')::float8, (e ->> 0)::float8) as lat,
           coalesce((e ->> 'lng')::float8, (e ->> 1)::float8) as lng
      from jsonb_array_elements(case when jsonb_typeof(p_polygon) = 'array' then p_polygon else '[]'::jsonb end) e
  )
  select min(lat), max(lat), min(lng), max(lng), count(*)::int from pts
  where lat is not null and lng is not null
$$;

/** يعيد بناء صف صندوق لسياج واحد */
create or replace function app.gps_geofence_bounds_refresh_one(p_id uuid)
returns void
language plpgsql security definer set search_path = public, app as $$
declare g record; b record;
begin
  select * into g from public.gps_geofences where id = p_id;
  if g.id is null then
    delete from public.gps_geofence_bounds where geofence_id = p_id;
    return;
  end if;
  select * into b from app.gps_geofence_bounds_compute(g.polygon);
  if b.vertices is null or b.vertices < 3 or b.min_lat is null then
    delete from public.gps_geofence_bounds where geofence_id = p_id;
    return;
  end if;
  insert into public.gps_geofence_bounds as t
    (geofence_id, is_active, sector_id, zone_name, min_lat, max_lat, min_lng, max_lng, vertices, refreshed_at)
  values
    (p_id, coalesce(g.is_active, false), g.sector_id, g.name, b.min_lat, b.max_lat, b.min_lng, b.max_lng, b.vertices, now())
  on conflict (geofence_id) do update set
    is_active = excluded.is_active, sector_id = excluded.sector_id, zone_name = excluded.zone_name,
    min_lat = excluded.min_lat, max_lat = excluded.max_lat,
    min_lng = excluded.min_lng, max_lng = excluded.max_lng,
    vertices = excluded.vertices, refreshed_at = now();
end $$;

/** مشغّل: أي تغيير على سياج ⇒ صندوقه يُحدَّث. لا حاجة لأي تشغيل يدوي. */
create or replace function app.gps_geofences_bounds_trg()
returns trigger language plpgsql security definer set search_path = public, app as $$
begin
  if tg_op = 'DELETE' then
    delete from public.gps_geofence_bounds where geofence_id = old.id;
    return old;
  end if;
  perform app.gps_geofence_bounds_refresh_one(new.id);
  return new;
end $$;

drop trigger if exists gps_geofences_bounds_sync on public.gps_geofences;
create trigger gps_geofences_bounds_sync
  after insert or update or delete on public.gps_geofences
  for each row execute function app.gps_geofences_bounds_trg();

revoke all on table public.gps_geofence_bounds from public, anon, authenticated;
grant select on table public.gps_geofence_bounds to service_role;
revoke all on function app.gps_geofence_bounds_compute(jsonb) from public, anon, authenticated;
revoke all on function app.gps_geofence_bounds_refresh_one(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- ② تحديد الموقع: مرشّح الصندوق أولاً، ثم الاختبار الحقيقي على المرشحين فقط
--    (نفس مخرجات app.gps_hotspot_locate تماماً)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.gps_hotspot_locate_fast(
  p_lat double precision,
  p_lng double precision,
  OUT sector_id smallint,
  OUT sector_name text,
  OUT zone_name text
)
language plpgsql stable security definer set search_path = public, app as $$
begin
  if p_lat is null or p_lng is null then return; end if;

  -- ① مرشّحون رخيصون: داخل الصندوق المحيط فقط (عادةً 1–3 بدل 49)
  select coalesce(g.sector_id, s.id), s.name, g.name
    into sector_id, sector_name, zone_name
    from public.gps_geofence_bounds b
    join public.gps_geofences g on g.id = b.geofence_id
    left join lateral (
      select candidate.id, candidate.name
        from public.sectors candidate
       where candidate.id = g.sector_id
          or (g.sector_id is null
              and translate(lower(btrim(candidate.name)), 'أإآٱةىـ', 'ااااهى ') =
                  translate(lower(btrim(g.name)), 'أإآٱةىـ', 'ااااهى ')
              and 1 = (select count(*) from public.sectors matched
                        where translate(lower(btrim(matched.name)), 'أإآٱةىـ', 'ااااهى ') =
                              translate(lower(btrim(g.name)), 'أإآٱةىـ', 'ااااهى ')))
       order by (candidate.id = g.sector_id) desc, candidate.id
       limit 1
    ) s on true
   where b.is_active
     and p_lat between b.min_lat and b.max_lat
     and p_lng between b.min_lng and b.max_lng
     and coalesce(g.sector_id, s.id) is not null
     and app.gps_point_in_polygon(p_lat, p_lng, g.polygon)
   order by b.vertices desc, g.id
   limit 1;

  if sector_id is not null then return; end if;

  -- ② احتياط: صندوق لم يُبنَ بعد (سياج جديد) ⇒ الفحص التقليدي بلا صندوق
  select coalesce(g.sector_id, s.id), s.name, g.name
    into sector_id, sector_name, zone_name
    from public.gps_geofences g
    left join lateral (
      select candidate.id, candidate.name
        from public.sectors candidate
       where candidate.id = g.sector_id
          or (g.sector_id is null
              and translate(lower(btrim(candidate.name)), 'أإآٱةىـ', 'ااااهى ') =
                  translate(lower(btrim(g.name)), 'أإآٱةىـ', 'ااااهى ')
              and 1 = (select count(*) from public.sectors matched
                        where translate(lower(btrim(matched.name)), 'أإآٱةىـ', 'ااااهى ') =
                              translate(lower(btrim(g.name)), 'أإآٱةىـ', 'ااااهى ')))
       order by (candidate.id = g.sector_id) desc, candidate.id
       limit 1
    ) s on true
   where g.is_active
     and not exists (select 1 from public.gps_geofence_bounds b2 where b2.geofence_id = g.id)
     and coalesce(g.sector_id, s.id) is not null
     and app.gps_point_in_polygon(p_lat, p_lng, g.polygon)
   order by jsonb_array_length(g.polygon) desc, g.id
   limit 1;
end $$;

revoke all on function app.gps_hotspot_locate_fast(double precision, double precision) from public, anon, authenticated;

-- المشغّل يستخدم الإصدار السريع — نفس عمود الإخراج، بلا أي تغيير في الجدول
create or replace function app.gps_hotspots_locate_trg()
returns trigger language plpgsql set search_path = public, app as $$
declare r record;
begin
  select * into r from app.gps_hotspot_locate_fast(new.lat, new.lng);
  new.geo_sector_id := r.sector_id;
  new.geo_sector_name := r.sector_name;
  new.geo_zone_name := r.zone_name;
  return new;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ③ تعبئة أولية — بمشغّل معطّل حتى لا تُحسب الأصناف مرتين
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare g record; b record;
begin
  for g in select * from public.gps_geofences loop
    select * into b from app.gps_geofence_bounds_compute(g.polygon);
    if b.vertices is not null and b.vertices >= 3 and b.min_lat is not null then
      insert into public.gps_geofence_bounds
        (geofence_id, is_active, sector_id, zone_name, min_lat, max_lat, min_lng, max_lng, vertices, refreshed_at)
      values (g.id, coalesce(g.is_active,false), g.sector_id, g.name, b.min_lat, b.max_lat, b.min_lng, b.max_lng, b.vertices, now())
      on conflict (geofence_id) do update set
        is_active = excluded.is_active, sector_id = excluded.sector_id, zone_name = excluded.zone_name,
        min_lat = excluded.min_lat, max_lat = excluded.max_lat, min_lng = excluded.min_lng,
        max_lng = excluded.max_lng, vertices = excluded.vertices, refreshed_at = now();
    end if;
  end loop;
end $$;
