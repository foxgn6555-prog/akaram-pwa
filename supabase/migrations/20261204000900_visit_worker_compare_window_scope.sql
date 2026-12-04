-- 20261204000900_visit_worker_compare_window_scope.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- حلقـة إعادة بناء لا نهائية لنافذة واحدة تُجوّع كل ما بعدها
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ (سؤال المستخدم: «متى ستُبنى زيارات يوم ٤؟»)
--   الجواب القاسي: **لا** — لا في وقت محدّد ولا في وقت متأخر. اكتشفنا أن:
--     · gps_visit_builds يحوي صفوفاً حتى 2026-12-02 فقط. يوم ٣ ويوم ٤: **صفر صف**.
--     · الاستدعاء الأخير للعامل (21:14) بنى ٦ مرات — **كلها نفس النافذة**
--       `2026-12-02 / evening` — وبنفس `points_at_build` القديمة (2026-12-03 00:23).
--     · العامل «نجح» في كل دورة (succeeded) وهو يعيد بناء الشيء نفسه إلى الأبد.
--
-- ## السبب الجذري (بالقياس، لا بالتخمين)
--   في اختيار العامل (الترحيل 20261202000400) يُقرأ «آخر نقطة» من CTE اسمه
--   `shift_pts`، وهو يجمّع **يومين كاملين** بلا حدود النافذة الساعية:
--
--       left join pts p on p.day between s.shift_day and s.shift_day + 1
--       max(p.last_pt) filter (where p.day between s.shift_day and s.shift_day + 1)
--
--   فقيمة `n.last_pt` = نهاية اليوم التالي (مثلاً 2026-12-03 20:59 لنافذة ٢ ديسمبر).
--   بينما `b.points_at_build` يُخزَّن من **داخل** النافذة (2026-12-03 00:23).
--   إذن الشرط التالي **صحيح أبدياً**:
--
--       coalesce(b.points_at_build,'epoch') < n.last_pt
--
--   ⇒ النافذة تُنتخب كل دقيقة ⇒ تُعاد وتُعاد، والترتيب `order by n.win_end`
--   تصاعدي فتبقى الأقدم تسبق ⇒ **لا تصل النافذتان ٣ و٤ إلى الدور أبداً**.
--
-- ## الإصلاح — تغيير واحد: مقارنة من نفس النطاق
--   بدل مقارنة آخر نقطة في «يومين» بآخر نقطة «داخل النافذة»، نقارن آخر نقطة
--   **داخل النافذة نفسها** (نفس نطاق `map_build_visits`). فيصير المعنى:
--   «هل ظهرت نقاط جديدة في هذه النافذة بعد آخر بناء لها؟» — وهو المقصود أصلاً.
--
-- ## دليل الإثبات (شُغِّل على الإنتاج قبل التطبيق)
--   الاختيار بعد الإصلاح، على الزون الأول، للنوافذ من ٢ ديسمبر:
--     2026-12-02 morning  → SKIP_done   (مبنية، ونقاطها حُذفت)
--     2026-12-02 evening  → SKIP_done   (points_at_build = win_last_pt بالضبط)
--     2026-12-03 morning  → PICK_no_build
--     2026-12-03 evening  → PICK_no_build
--     2026-12-04 morning  → PICK_no_build
--     2026-12-04 evening  → PICK_no_build
--   وقبل الإصلاح كانت ٢ ديسمبر مسائي تُنتخب دائماً و٣ و٤ لا تُنتخب أبداً.
--
-- ## ما لا يتغيّر
--   · `map_build_visits` والحارس `MAP_BUILD_GUARD_INSUFFICIENT_POINTS` — لا حرف.
--   · بوابة «المختوم» (`MAP_BUILD_SEALED_GATE`) — كما هي.
--   · بوابة الخروج الاستباقية، القفل الاستشاري، الميزانية الزمنية، منع تكرار
--     الإشعار، حارس عدم الرجوع — كلها كما هي حرفياً.
--   · النوافذ المبنية سابقاً تبقى مبنية: الشرط الجديد أضيق لا أوسع، ولا ينتخب
--     نافذة مبنية إلا إن ظهرت فيها نقاط **بعد** آخر بناء.
--   · لا حذف بيانات، لا تغيير نتائج قائمة، لا تغيير عتبات.
--
-- ## التراجع
--   create or replace function app.visit_build_run_pending(int) … من
--   20261204000200 (البوابة الاستباقية) مع بقاء بوابة «المختوم».
-- ═══════════════════════════════════════════════════════════════════════════════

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
  v_errors   jsonb := '[]'::jsonb;
begin
  if not pg_try_advisory_xact_lock(918273645) then
    return jsonb_build_object('skipped', true, 'reason', 'worker_already_running');
  end if;

  if not exists (
    select 1
      from (select (v_today - k) as d from generate_series(1, 8) k) days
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

  v_deadline := clock_timestamp() + interval '90 seconds';
  perform set_config('statement_timeout', '540000', true);

  for r in
    with days as (
      select (v_today - k) as d from generate_series(1, 8) k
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
                   -- MAP_BUILD_WINDOW_SCOPE ★ (20261204000900)
                   -- المقارنة الآن بنطاق النافذة نفسها، لا بيومين كاملين.
                   -- قبل الإصلاح: coalesce(b.points_at_build,'epoch') < n.last_pt
                   -- وn.last_pt = نهاية اليوم التالي ⇒ صحيح أبدياً ⇒ حلقة لا نهائية.
                   -- بعد الإصلاح: آخر نقطة **داخل** [win_start, win_end) وهي نفس
                   -- النقاط التي يبني منها map_build_visits ⇒ تفاح بتفاح.
                   or coalesce(b.points_at_build, 'epoch'::timestamptz) < (
                        select max(h.fix_time)
                          from public.gps_device_position_history h
                          join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                         where h.fix_time >= n.win_start
                           and h.fix_time <  n.win_end)))
          or (n.win_end > now()
              and (b.id is null or b.finished_at is null or b.finished_at < now() - interval '5 minutes'))
           )
       -- MAP_BUILD_SEALED_GATE ★ نافذة "مختومة": فيها زيارات مخزّنة لكن صفر
       -- نقاط ⇒ نقاطها حُذفت بعد بناء ناجح. إعادة البناء مستحيلة هندسياً، وأي
       -- محاولة تعني فشلاً كل دقيقة وإشعاراً كل دقيقة إلى الأبد. تُستثنى.
       and not (
             exists (select 1 from public.map_visits v
                      where v.zone_id = z.id
                        and v.entered_at >= n.win_start and v.entered_at < n.win_end)
             and not exists (select 1
                               from public.gps_device_position_history h
                               join public.gps_vehicle_bindings vb on vb.device_id = h.device_id
                              where h.fix_time >= n.win_start and h.fix_time < n.win_end)
           )
     order by case when n.win_end <= now() then 0 else 1 end,
              n.win_end,
              z.sort_order
     limit greatest(coalesce(p_max_builds, 6), 1)
  loop
    exit when clock_timestamp() > v_deadline;
    v_t0 := clock_timestamp();

    if r.last_pt is null then
      insert into public.gps_visit_builds
        (zone_id, day, shift_type, status, trigger_kind, visits_created, visits_merged,
         places_scanned, skipped_visits, points_in_day, points_at_build,
         started_at, finished_at, duration_ms, error, actor_name)
      values
        (r.zone_id, r.shift_day, r.shift_key, 'empty', 'nightly', 0, 0, 0, 0, 0, null,
         v_t0, clock_timestamp(), 0, null, 'البناء الآلي')
      on conflict (zone_id, day, shift_type) do update set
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
         places_scanned, skipped_visits, points_in_day, points_at_build,
         started_at, finished_at, duration_ms, error, actor_name)
      values
        (r.zone_id, r.shift_day, r.shift_key, 'built', 'nightly',
         v_res.visits_created, v_res.visits_merged, v_res.places_scanned, v_res.skipped_visits,
         r.points_n, v_last_pt, v_t0, clock_timestamp(), v_ms, null, 'البناء الآلي')
      on conflict (zone_id, day, shift_type) do update set
        status = 'built', trigger_kind = 'nightly',
        visits_created = excluded.visits_created, visits_merged = excluded.visits_merged,
        places_scanned = excluded.places_scanned, skipped_visits = excluded.skipped_visits,
        points_in_day = excluded.points_in_day, points_at_build = excluded.points_at_build,
        started_at = excluded.started_at, finished_at = excluded.finished_at,
        duration_ms = excluded.duration_ms, error = null, actor_name = excluded.actor_name;
      v_ok := v_ok + 1;
    exception when others then
      v_ms := (extract(epoch from clock_timestamp() - v_t0) * 1000)::int;
      insert into public.gps_visit_builds
        (zone_id, day, shift_type, status, trigger_kind, points_in_day, points_at_build,
         started_at, finished_at, duration_ms, error, actor_name)
      values
        (r.zone_id, r.shift_day, r.shift_key, 'failed', 'nightly', 0, null,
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
      'تعذّر بناء الزيارات لـ' || v_failed || ' زون/شفت — التفريغ لن يمسّها',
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

-- ─────────────────────────────────────────────────────────────────────────────
-- فحص ذاتي بعد التطبيق: التعريف الحيّ يجب أن يحمل الوسم الجديد
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app' and p.proname = 'visit_build_run_pending'
       and pg_get_functiondef(p.oid) like '%MAP_BUILD_WINDOW_SCOPE%'
  ) then
    raise exception '20261204000900: التطبيق لم يستقر — الوسم غير موجود';
  end if;
end $$;
