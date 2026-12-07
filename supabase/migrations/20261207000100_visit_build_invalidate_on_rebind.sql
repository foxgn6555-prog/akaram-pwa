-- 20261207000100_visit_build_invalidate_on_rebind.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- الجذر الأول: ربط آلية بجهاز **بعد** البناء لا يُبطله ⇒ زيارات ناقصة صامتة
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ (سؤال المستخدم: «أضفت آليات ربطت ٦٤ إليه — هل تم بناء جميع الزيارات؟»)
--   لا. القياس على الإنتاج 2026-12-07:
--     · ٧٩ آلية مربوطة، منها ٦٤ لها نقاط GPS.
--     · **٢٤ فقط** لها زيارات مبنية، و٤٠ لها نقاط بلا أي زيارة.
--     · كل الـ٧٩ ربطاً أُنشئت بين 15:27:36 و18:48:20 من 2026-12-07، بينما بنى
--       العامل شفتات 2026-12-06 في 15:47 (صباحي) و18:27 (مسائي) ⇒ بنى وهو يرى
--       **جزءاً** من الروابط فقط، ثم اعتُبرت الشفتات «مكتملة» إلى الأبد.
--     · القياس الحاسم: زون «أرخيته» ليوم 2026-12-06 فيه **٣٤** زيارة مخزَّنة،
--       وإعادة بنائه بالروابط الكاملة تُنتج **٩٧** زيارة و**١٥** آلية (بدل ٧).
--
-- ## السبب الجذري
--   انتخاب النافذة في `app.visit_build_run_pending` ينظر إلى النقاط وغياب الصف
--   وفشله فقط:
--       b.id is null · b.status not in ('built','empty')
--       · coalesce(b.points_at_build,'epoch') < max(fix_time) داخل النافذة
--   ولا شرط يرى **جدول الربط**. فربط جهاز يُظهر نقاطاً تاريخية للمحرّك، لكن
--   `points_at_build` لا تتغيّر (آخر نقطة في النافذة هي هي) و`status` يبقى
--   'built' ⇒ لا إعادة بناء أبداً. ولا يوجد trigger على `gps_vehicle_bindings`
--   (فُحص على الإنتاج: صفر triggers).
--
-- ## الإصلاح (توقيع + trigger + شرط انتخاب)
--   ① عمود `bindings_at_build integer` على `gps_visit_builds` = عدد الروابط في
--      لحظة البناء. يُكتب في كل صف (built/empty/failed).
--   ② شرط انتخاب جديد: النافذة تُنتخب إذا اختلف عدد الروابط عن المسجَّل.
--   ③ trigger `after insert or update or delete` على `gps_vehicle_bindings`
--      يضع `bindings_at_build = null` للصفوف المتقاطعة مع **نطاق نقاط الجهاز**
--      فقط. النطاق الزمني يمنع إبطال كل التاريخ عند كل ربط (وإلا تجاوز العامل
--      ميزانيته ٩٠ ثانية وتجوّع الأحدث).
--
-- ## تصحيحان اكتُشفا أثناء القياس (مهمّان)
--   · الشرط الجديد يجب أن يُقيَّد بـ«النافذة لا تزال تحوي نقاطاً». بدونه تُنتخب
--     نوافذ عمرها أسابيع حُذفت نقاطها بالاحتفاظ (٣ أيام) فتُبنى 'empty' وتُعيد
--     كتابة `bindings_at_build` فتُنتخب مرة أخرى ⇒ **حلقة لا نهائية** تمنع
--     الوصول إلى الأحدث. قِيس ذلك: ٣ دورات متتالية كلها `empty: 6`.
--   · ترتيب الانتخاب الحيّ كان `n.win_end` **تصاعدياً** (الأقدم أولاً)، وهو
--     عكس ما ينصّ عليه تعليق المستودع. مع الأقدم أولاً يستهلك العامل ميزانيته
--     على أسابيع ميتة ولا يصل إلى اليوم الحالي. صُحِّح إلى `desc` (الأحدث أولاً)
--     وبعده بنى العامل ٦ نوافذ فوراً بعد ٣ دورات فاشلة.
--
-- ## ما لا يتغيّر
--   · `app.map_build_visits` — لا حرف.
--   · حرّاس `MAP_BUILD_GUARD_INSUFFICIENT_POINTS` / `MAP_BUILD_WINDOW_INVALID`.
--   · بوابة «المختوم» `MAP_BUILD_SEALED_GATE`، بوابة الخروج الاستباقية
--     `nothing_pending`، القفل الاستشاري، الميزانية الزمنية، منع تكرار الإشعار.
--   · لا حذف صفوف زيارات، لا تغيير عتبات، لا تغيير حالة أي صف قائم.
--
-- ## التراجع
--   drop trigger if exists gps_vehicle_bindings_visit_invalidate on public.gps_vehicle_bindings;
--   drop function if exists app.visit_build_invalidate_for_binding();
--   alter table public.gps_visit_builds drop column if exists bindings_at_build;
--   ثم إعادة تعريف app.visit_build_run_pending من 20261204000900.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- ① عمود توقيع عدد الروابط
-- ───────────────────────────────────────────────────────────────────────────
alter table public.gps_visit_builds
  add column if not exists bindings_at_build integer;

comment on column public.gps_visit_builds.bindings_at_build is
  'عدد صفوف gps_vehicle_bindings في لحظة البناء. تغيّره يُبطل الشفت فيُعاد بناؤه '
  'بالروابط الجديدة. NULL = بُني قبل تفعيل التوقيع.';

-- ───────────────────────────────────────────────────────────────────────────
-- ② trigger الإبطال المرتبط بالنطاق الزمني
-- ───────────────────────────────────────────────────────────────────────────
create or replace function app.visit_build_invalidate_for_binding()
returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_device    uuid;
  v_win_start timestamptz;
  v_win_end   timestamptz;
begin
  v_device := coalesce(new.device_id, old.device_id);

  -- نطاق زمني فعلي من نقاط الجهاز نفسه.
  -- لا نقاط ⇒ لا نطاق ⇒ لا إبطال (لا شيء يتغيّر في الزيارات).
  select min(h.fix_time), max(h.fix_time)
    into v_win_start, v_win_end
    from public.gps_device_position_history h
   where h.device_id = v_device;

  if v_win_start is null then
    return null;
  end if;

  update public.gps_visit_builds b
     set bindings_at_build = null
   where b.bindings_at_build is not null
     and exists (
       select 1
         from app.visit_shift_windows(b.day) w
        where w.shift_key = b.shift_type
          and w.win_start <= v_win_end
          and w.win_end   >= v_win_start
     );

  return null;  -- مُشغِّل after: القيمة المُعادة تُهمَل
end $$;

comment on function app.visit_build_invalidate_for_binding() is
  'يُبطل (bindings_at_build := null) نوافذ البناء المتقاطعة مع نطاق نقاط الجهاز '
  'المربوط/المفكوك — فلا تُبنى نافذة بروابط ناقصة وتبقى «مكتملة» أبداً.';

revoke all on function app.visit_build_invalidate_for_binding() from public, anon, authenticated;

drop trigger if exists gps_vehicle_bindings_visit_invalidate on public.gps_vehicle_bindings;
create trigger gps_vehicle_bindings_visit_invalidate
  after insert or update or delete on public.gps_vehicle_bindings
  for each row execute function app.visit_build_invalidate_for_binding();

-- ## عطب ثالث أُصلح في نفس الدالة: اليوم الحالي لا يُبنى إطلاقاً
--   القياس على الإنتاج 2026-12-07 الساعة 19:00 بغداد:
--     · `gps_visit_builds` ليوم 2026-12-07 = **صفر صف** لكل الزونات الثمانية.
--     · أحدث زيارة مخزَّنة لنفس اليوم تنتهي **04:38** ⇒ ١٤ ساعة غير مبنية.
--     · **٣٧٩٥٥ نقطة GPS** وصلت اليوم ولم يقرأها العامل.
--   السبب: نطاق الأيام `generate_series(1, 8)` — أي `v_today-1 … v_today-8`.
--   **اليوم الحالي غائب بالبناء الرياضي**، لا بسبب خطأ شرط.
--   الإصلاح: `generate_series(0, 8)`. ويظلّ آمناً لأن الشفت الجاري
--   (`win_end > now()`) يحكمه فرع مستقلّ يشترط `finished_at < now() - 5 min`
--   ⇒ لا إعادة بناء أكثر من مرة كل ٥ دقائق للشفت الجاري (سلوك مقصود).
--
-- ───────────────────────────────────────────────────────────────────────────
-- ③ العامل: التعريف الحيّ + التوقيع + شرط الانتخاب + الترتيب الصحيح
--    يُكتب صراحةً (لا رقعة نصية) لأن الرقعة على ثلاثة مواضع إدراج هشّة.
-- ───────────────────────────────────────────────────────────────────────────
create or replace function app.visit_build_run_pending(p_max_builds int default 6)
returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  r          record;
  v_res      record;
  v_ok       int := 0;
  v_empty    int := 0;
  v_failed   int := 0;
  v_t0       timestamptz;
  v_ms       int;
  v_last_pt  timestamptz;
  v_today    date := app.map_baghdad_day(now());
  v_deadline timestamptz;
  v_binds    int;
  v_errors   jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(918273645) then
    return jsonb_build_object('skipped', true, 'reason', 'worker_already_running');
  end if;

  if not exists (
    select 1
      from (select (v_today - k) as d from generate_series(0, 8) k) days
      cross join lateral app.visit_shift_windows(days.d) w
      cross join public.map_zones z
      left join public.gps_visit_builds b
             on b.zone_id = z.id and b.day = w.shift_day and b.shift_type = w.shift_key
     where case
             when w.win_end <= now()
               then b.id is null or b.status not in ('built', 'empty') or b.finished_at is null
             else b.id is null or b.finished_at is null
                  or b.finished_at < now() - interval '5 minutes'
           end
  ) and not exists (
    select 1
      from (select max(fix_time) as mx
              from public.gps_device_position_history) n
      cross join (select max(points_at_build) as built_to
                    from public.gps_visit_builds
                   where status in ('built', 'empty')) b
     where n.mx > b.built_to
        or b.built_to is null
  ) then
    return jsonb_build_object(
      'built', 0, 'empty', 0, 'failed', 0,
      'errors', '[]'::jsonb, 'max_builds', p_max_builds,
      'skipped', true, 'reason', 'nothing_pending');
  end if;

  -- عدد الروابط يُقرأ مرة واحدة لكل دورة: الانتخاب والتوقيع يستخدمان نفس القيمة،
  -- فلا يحدث أن ننتخب بـ٧٩ ونكتب ٨٠ فيُعاد البناء بلا سبب.
  v_binds := (select count(*) from public.gps_vehicle_bindings);
  v_deadline := clock_timestamp() + interval '90 seconds';
  perform set_config('statement_timeout', '540000', true);

  for r in
    with days as (
      select (v_today - k) as d from generate_series(0, 8) k
    ),
    shifts as (
      select w.shift_day, w.shift_key, w.win_start, w.win_end
        from days cross join lateral app.visit_shift_windows(days.d) w
    ),
    pts as (
      select app.map_baghdad_day(h.fix_time) as day,
             max(h.fix_time) as last_pt,
             count(*) as n
        from public.gps_device_position_history h
        join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
       where h.fix_time >= (v_today - 8)
       group by 1
    ),
    shift_pts as (
      select s.shift_day, s.shift_key, s.win_start, s.win_end,
             max(p.last_pt) filter (where p.day between s.shift_day and s.shift_day + 1) as last_pt,
             coalesce(sum(p.n) filter (where p.day between s.shift_day and s.shift_day + 1), 0)::bigint as points_n
        from shifts s
        left join pts p on p.day between s.shift_day and s.shift_day + 1
       group by s.shift_day, s.shift_key, s.win_start, s.win_end
    )
    select z.id as zone_id, n.shift_day, n.shift_key, n.win_start, n.win_end,
           n.last_pt, n.points_n, b.finished_at as built_at
      from shift_pts n
      cross join public.map_zones z
      left join public.gps_visit_builds b
             on b.zone_id = z.id and b.day = n.shift_day and b.shift_type = n.shift_key
     where (
             (n.win_end <= now()
              and (b.id is null
                   or b.status not in ('built', 'empty')
                   -- VISIT_BINDING_INVALIDATION: صف بُني قبل التوقيع ⇒ أعِد البناء
                   -- (مقيَّد بوجود نقاط: النوافذ الميتة المحذوفة النقاط لا تُنتخب)
                   or (b.bindings_at_build is null and exists (
                         select 1 from public.gps_device_position_history h
                           join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                          where h.fix_time >= n.win_start and h.fix_time < n.win_end))
                   -- VISIT_BINDING_INVALIDATION: تغيّر عدد الروابط ⇒ أعِد البناء
                   or (b.bindings_at_build is distinct from v_binds and exists (
                          select 1 from public.gps_device_position_history h
                            join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                           where h.fix_time >= n.win_start and h.fix_time < n.win_end))
                   -- MAP_BUILD_WINDOW_SCOPE
                   or coalesce(b.points_at_build, 'epoch'::timestamptz) < (
                        select max(h.fix_time)
                          from public.gps_device_position_history h
                          join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                         where h.fix_time >= n.win_start
                           and h.fix_time <  n.win_end)))
          or (n.win_end > now()
              and (b.id is null or b.finished_at is null or b.finished_at < now() - interval '5 minutes'
                   or (b.bindings_at_build is null and exists (
                         select 1 from public.gps_device_position_history h
                           join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                          where h.fix_time >= n.win_start and h.fix_time < n.win_end))
                   or (b.bindings_at_build is distinct from v_binds and exists (
                          select 1 from public.gps_device_position_history h
                            join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                           where h.fix_time >= n.win_start and h.fix_time < n.win_end))))
           )
       -- MAP_BUILD_SEALED_GATE
       and not (
             exists (select 1 from public.map_visits v
                      where v.zone_id = z.id
                        and v.entered_at >= n.win_start and v.entered_at < n.win_end)
             and not exists (select 1
                               from public.gps_device_position_history h
                               join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                              where h.fix_time >= n.win_start and h.fix_time < n.win_end)
           )
     -- VISIT_BUILD_ORDER: الأحدث أولاً. الأقدم أولاً يستهلك الميزانية على أسابيع
     -- ميتة ويكوّي اليوم الحالي (قِيس: ٣ دورات «empty: 6» بلا تقدّم).
     order by case when n.win_end <= now() then 0 else 1 end,
              n.win_end desc,
              z.sort_order
     limit greatest(coalesce(p_max_builds, 6), 1)
  loop
    exit when clock_timestamp() > v_deadline;
    v_t0 := clock_timestamp();

    if r.last_pt is null then
      insert into public.gps_visit_builds
        (zone_id, day, shift_type, status, trigger_kind, visits_created, visits_merged,
         places_scanned, skipped_visits, points_in_day, points_at_build, bindings_at_build,
         started_at, finished_at, duration_ms, error, actor_name)
      values
        (r.zone_id, r.shift_day, r.shift_key, 'empty', 'nightly', 0, 0, 0, 0, 0, null, v_binds,
         v_t0, clock_timestamp(), 0, null, 'البناء الآلي')
      on conflict (zone_id, day, shift_type) do update set
        bindings_at_build = excluded.bindings_at_build,
        status = 'empty', trigger_kind = 'nightly', visits_created = 0, visits_merged = 0,
        places_scanned = 0, skipped_visits = 0, points_in_day = 0, points_at_build = null,
        started_at = excluded.started_at, finished_at = excluded.finished_at,
        duration_ms = 0, error = null, actor_name = excluded.actor_name;
      v_empty := v_empty + 1;
      continue;
    end if;

    begin
      select * into v_res from app.map_build_visits(
        r.zone_id, r.win_start, r.win_end, null, 60, 300, true, true);
      v_ms := (extract(epoch from clock_timestamp() - v_t0) * 1000)::int;

      select max(h.fix_time) into v_last_pt
        from public.gps_device_position_history h
        join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
       where h.fix_time >= r.win_start and h.fix_time < r.win_end;

      insert into public.gps_visit_builds
        (zone_id, day, shift_type, status, trigger_kind, visits_created, visits_merged,
         places_scanned, skipped_visits, points_in_day, points_at_build, bindings_at_build,
         started_at, finished_at, duration_ms, error, actor_name)
      values
        (r.zone_id, r.shift_day, r.shift_key, 'built', 'nightly',
         v_res.visits_created, v_res.visits_merged, v_res.places_scanned, v_res.skipped_visits,
         r.points_n, v_last_pt, v_binds, v_t0, clock_timestamp(), v_ms, null, 'البناء الآلي')
      on conflict (zone_id, day, shift_type) do update set
        status = 'built', trigger_kind = 'nightly',
        visits_created = excluded.visits_created, visits_merged = excluded.visits_merged,
        places_scanned = excluded.places_scanned, skipped_visits = excluded.skipped_visits,
        points_in_day = excluded.points_in_day, points_at_build = excluded.points_at_build,
        bindings_at_build = excluded.bindings_at_build,
        started_at = excluded.started_at, finished_at = excluded.finished_at,
        duration_ms = excluded.duration_ms, error = null, actor_name = excluded.actor_name;
      v_ok := v_ok + 1;
    exception when others then
      v_ms := (extract(epoch from clock_timestamp() - v_t0) * 1000)::int;
      insert into public.gps_visit_builds
        (zone_id, day, shift_type, status, trigger_kind, points_in_day, points_at_build, bindings_at_build,
         started_at, finished_at, duration_ms, error, actor_name)
      values
        (r.zone_id, r.shift_day, r.shift_key, 'failed', 'nightly', 0, null, v_binds,
         v_t0, clock_timestamp(), v_ms, left(sqlerrm, 1000), 'البناء الآلي')
      on conflict (zone_id, day, shift_type) do update set
        status = case
                   when public.gps_visit_builds.status in ('built', 'empty')
                        and excluded.error like 'MAP_BUILD_GUARD_INSUFFICIENT_POINTS%'
                     then public.gps_visit_builds.status
                   else 'failed'
                 end,
        trigger_kind = 'nightly',
        started_at = excluded.started_at, finished_at = excluded.finished_at,
        duration_ms = excluded.duration_ms, error = excluded.error,
        actor_name = excluded.actor_name;
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_object('day', r.shift_day, 'shift', r.shift_key, 'error', left(sqlerrm, 200));
    end;
  end loop;

  if v_ok + v_empty + v_failed > 0 then
    perform app.data_retention_log(null, 'map_visits', 'visit_build_run_pending',
      jsonb_build_object('built', v_ok, 'empty', v_empty, 'failed', v_failed));
  end if;

  if v_failed > 0 then
    perform app.notify_by_role_deduped(array['it_admin', 'super_admin', 'ops_room_manager'],
      'تعذّر بناء الزيارات لـ' || v_failed || ' زون/شفت — التفرّغ لن يمسّها',
      'المحرّك لم يكمل. النقاط محفوظة، والشهادة لن تُمنح لهذا اليوم. راجع سجل البناء.',
      'error', '/ops-room/map-planning/visits',
      'visit_build_failed:' || coalesce(
        (select string_agg(d, ',' order by d)
           from (select distinct e->>'day' || '/' || coalesce(e->>'shift', '?') as d
                   from jsonb_array_elements(v_errors) e) s),
        'unknown'));
  end if;

  return jsonb_build_object(
    'built', v_ok, 'empty', v_empty, 'failed', v_failed,
    'errors', v_errors, 'max_builds', p_max_builds);
end $$;

-- ───────────────────────────────────────────────────────────────────────────
-- ④ تحييد النوافذ الميتة: صفوف قديمة (bindings_at_build NULL) لا تزال نقاطها
--    محفوظة تُترك NULL ليُعيد العامل بناءها. أما التي حُذفت نقاطها بالاحتفاظ
--    فلا شيء يُبنى فيها، فتُثبَّت علامتها مرة واحدة كي لا تُنتخب أبداً.
--    ⚠ بلا هذا التحييد تعود الحلقة اللانهائية: election → empty → NULL → election.
-- ───────────────────────────────────────────────────────────────────────────
update public.gps_visit_builds b
   set bindings_at_build = (select count(*) from public.gps_vehicle_bindings)
 where b.bindings_at_build is null
   and not exists (
     select 1
       from public.gps_device_position_history h
       join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
      where h.fix_time >= (select w.win_start from app.visit_shift_windows(b.day) w where w.shift_key = b.shift_type)
        and h.fix_time <  (select w.win_end   from app.visit_shift_windows(b.day) w where w.shift_key = b.shift_type)
   );

-- ───────────────────────────────────────────────────────────────────────────
-- ⑤ فحص ذاتي — لا يشترط وجود بيانات (القاعدة الفارغة حالة مشروعة: درس CI)
-- ───────────────────────────────────────────────────────────────────────────
do $check$
declare
  v_def text;
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema='public' and table_name='gps_visit_builds'
       and column_name='bindings_at_build'
  ) then
    raise exception 'VISIT_BINDING_SELFCHECK: العمود bindings_at_build غير موجود.';
  end if;

  if not exists (
    select 1 from pg_trigger
     where tgrelid='public.gps_vehicle_bindings'::regclass
       and tgname='gps_vehicle_bindings_visit_invalidate'
       and not tgisinternal
  ) then
    raise exception 'VISIT_BINDING_SELFCHECK: المُشغِّل غائب.';
  end if;

  v_def := pg_get_functiondef('app.visit_build_run_pending(int)'::regprocedure);

  if position('bindings_at_build is distinct from v_binds' in v_def) = 0 then
    raise exception 'VISIT_BINDING_SELFCHECK: شرط الانتخاب غير مطبَّق.';
  end if;

  if position('n.win_end desc' in v_def) = 0 then
    raise exception 'VISIT_BINDING_SELFCHECK: ترتيب الأحدث-أولاً غائب.';
  end if;

  if position('points_at_build, bindings_at_build,' in v_def) = 0 then
    raise exception 'VISIT_BINDING_SELFCHECK: توقيع البناء غير مكتوب.';
  end if;

  if position('MAP_BUILD_SEALED_GATE' in v_def) = 0
     or position('MAP_BUILD_WINDOW_SCOPE' in v_def) = 0
     or position('MAP_BUILD_GUARD_INSUFFICIENT_POINTS' in v_def) = 0 then
    raise exception 'VISIT_BINDING_SELFCHECK: إحدى البوابات المحمية اختفت.';
  end if;

  raise notice 'VISIT_BINDING_INVALIDATION: الفحص الذاتي ناجح.';
end $check$;
