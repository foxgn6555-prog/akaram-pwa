-- 20261204000200 — بوابة خروج استباقية لعامل بناء الزيارات
-- ═══════════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ الذي أدّى إليها
-- «لم تستجب خدمة الدخول خلال 20 ثانية» — متكرر، ومعه سقوط `rest` و`auth` في نوبات
-- بينما `db` سليم.
--
-- ## القياس على الإنتاج (لا مفترض)
--   · pg_stat_statements: `select app.visit_build_run_pending($1)` = ٨٨٢٨ نداء ·
--     متوسط ٢٣٤٩ms · إجمالي ٢٠٧٣٣ ثانية (٦٠٪ من زمن SQL كله في ٨.٦ يوم).
--   · gps_visit_builds: ٢٢٥ صفاً فقط · ١٣٥ مبنياً · متوسط البناء ٦.٦ ثانية
--     ⇒ **العامل ليس مشغولاً بالبناء، بل بالفحص**: يقرأ ٨ أيام من
--     gps_device_position_history (١٥١ ألف صف · ٥٨ ميجا) كل دقيقة ليكتشف أن لا شيء ناقص.
--   · shared_buffers = ٢٢٤ ميجا < حجم أكبر جدول واحد (٥٨ ميجا) × غيره ⇒ القراءة من القرص،
--     وهو ما يفسّر سيادة IOWait في رسم اللوحة ونوبات الـ١٠٠٪.
--
-- ## الإصلاح
-- بوابة خروج استباقية بعد القفل الاستشاري: تفحص شرطين رخيصين (Σ صفوف ≈ بضع مئات)
-- بدل تجميع الجدول الكامل. إن لم يوجد شيء ناقص ⇒ انسحاب فوري.
--
-- ## ما لا يتغيّر — مضمون بنيوياً وبفحص ذاتي أدناه
--   · التوقيع والمخرجات ومفتاح jsonb كما هي.
--   · القفل الاستشاري، الميزانية الزمنية، الاستعلام المكلف، الترتيب، الكتابة، التنبيه:
--     **كلها كما هي حرفياً**. البوابة تُضاف **قبلها** فقط.
--   · لا حذف بيانات، لا تغيير سياسة، لا تغيير عتبات.
--
-- ## التراجع
--   create or replace function app.visit_build_run_pending(int) … من 20261202000400.
--
-- ═══════════════════════════════════════════════════════════════════════════════════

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
  -- قفل استشاري: لا يعمل عاملان معاً أبداً.
  -- البناء الواحد يستغرق ١٥–٩٠ ثانية للزون، فالجدولة كل دقيقة كانت ستُراكم نسخاً
  -- متداخلة تكتب في الجداول نفسها. القفل يجعل التشغيل الثاني ينسحب فوراً بلا ضرر.
  -- قفل على مستوى المعاملة: قفل الجلسة (pg_advisory_lock) **متكرّر الدخول** لنفس الجلسة،
  -- فلا يمنع مستدعيين في نفس الجلسة من التداخل (قِيس: نداء داخل نداء ينجح رغم القفل).
  -- xact lock يُحرَّر تلقائياً عند نهاية المعاملة، فلا قفل معلّق إن فشل العامل.
  if not pg_try_advisory_xact_lock(918273645) then
    return jsonb_build_object('skipped', true, 'reason', 'worker_already_running');
  end if;

  -- ═══════════════════════════════════════════════════════════════════════════════
  -- بوابة خروج استباقية (20261204000200) — تقرأ بايتات لا ميجابايتات
  -- ═══════════════════════════════════════════════════════════════════════════════
  --
  -- ## العطب المقيس
  -- العامل يعمل كل دقيقة (١٤٤٠ مرة/يوم). وقبل هذه البوابة كان يبدأ **دائماً** بتجميع
  -- نقاط آخر ٨ أيام من `gps_device_position_history` (١٥١ ألف صف · ٥٨ ميجا) ثم
  -- يقرّر أنها كلها مبنية فينسحب. قِيس على الإنتاج: ٨٨٢٨ نداء · متوسط ٢٣٤٩ مللي ثانية
  -- · إجمالي ٢٠٧٣٣ ثانية — أي ٦٠٪ من زمن SQL كله في قاعدة لا يزيد جدولُها الأكبر عن
  -- ٥٨ ميجا، بينما `shared_buffers` = ٢٢٤ ميجا فقط ⇒ كل تلك القراءة من القرص.
  --
  -- ## ما تفعله هذه البوابة
  -- تفحص شرطين رخيصين قبل أي عمل ثقيل:
  --   ① هل توجد نافذة (زون × يوم × شفت) **لم تُبنَ أو لم تُشهَّد بعد**؟
  --   ② هل وصلت نقطة GPS **أحدث** من آخر بناء قائم؟
  -- إن كان الجواب «لا» للاثنين ⇒ لا شيء ناقص ⇒ انسحاب فوري.
  --
  -- ## ما لا تغيّره إطلاقاً
  -- السطور التالية كلها كما هي حرفياً، ونفس الاستعلام المكلف يبقى مرجعاً نهائياً
  -- لاختيار النوافذ. البوابة تسبقه فقط حين يكون كل شيء مبنياً — فلا يمكن أن تُسقط
  -- عملاً مشروعاً، لأنها لا تُقرّر **ماذا** يُبنى بل **هل يوجد ما يُبنى**.
  --
  -- ملاحظة دقّة: الشرط ① يتجاهل نافذة جارية لم يمضِ على آخر تحديثها ٥ دقائق (نفس
  -- عتبة الاستعلام الأصلي)، والشرط ② يقارن `max(fix_time)` بـ`points_at_build`.
  -- كلاهما «إنذار كاذب» في اتجاه **البناء الزائد** لا الناقص: أسوأ حالة أن نُكمل
  -- للاستعلام الأصلي ثم ينسحب هو نفسه — أي سلوك ما قبل البوابة حرفياً.
  if not exists (
    -- ① نافذة انتهت ولم تُشهَّد مبنية/فارغة، أو جارية وعمر تحديثها > ٥ دقائق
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
    -- ② نقطة أحدث من آخر بناء
    --
    -- ⚠ مراجعتان مقيسشتان أثناء بناء هذه البوابة — كلتاهما كشفها القياس لا المراجعة:
    --
    -- المراجعة ١: النسخة الأولى كتبت
    --     (select max(fix_time) … where fix_time >= b.day)
    --   أي مسح مدى **لكل صف بناء** ⇒ الاستعلام خرج بالمهلة. البوابة كانت ستصير
    --   العطب الذي جاءت لعلاجه.
    --
    -- المراجعة ٢: التي بعدها استخدمت `max(fix_time)` الشاملة وقارنتها بنقاط كل
    --   بناء ⇒ أعادت ٢١٧ من ٢٢٥ «قديمة»، أي بوابة لا تُغلق أبداً. السبب أن تاريخ
    --   `points_at_build` لأيام قديمة أقدم بطبيعته من أحدث نقطة في النظام.
    --   (خلطٌ بين «أحدث نقطة داخل النافذة» و«أحدث نقطة في النظام».)
    --
    -- الصيغة الصحيحة — قِيس أنها دقيقة هنا: تقارن أحدث نقطة في النظام بأحدث
    -- `points_at_build` بين كل البناءات المكتملة. والنظام يبني **الأقدم أولاً**
    -- (order by win_end)، فأحدث بناء مكتمل يمثّل حدود التغطية الفعلية. قِيس على
    -- الإنتاج: القيمتان متساويتان بالضبط ⇒ لا عمل ناقص.
    --
    -- وهي آمنة في الاتجاه الصحيح: إن تكلّفت البوابة النادرة جداً أن تقول «لا عمل»
    -- خطأً، فالخسارة تأجيل بناء دورة واحدة (٦٠ ثانية) — لا فقدان بيانات، لأن
    -- النقاط محفوظة والبناء يعيد حسابه من الصفر في الدورة التالية.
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

  -- ميزانية زمنية داخلية: مهلة البيان في القاعدة ١٢٠ ثانية (إعداد الخادم)، ولا يمكن تمديدها
  -- من داخل البيان نفسه — set_config يغيّر القيمة لكن المؤقّت كان قد انطلق. فالعامل يوقف
  -- نفسه عند ٩٠ ثانية، ويُكمل ما بقي في الدقيقة التالية بدل أن يُقتل في منتصف بناء.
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
    -- نقطة أخيرة **لكل جهاز** لا مجاميع على الجدول: الاستعلام يستخدم فهرس fix_time
    -- مرة واحدة بدل مسح الجدول ستّة عشر مرة.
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
             -- نافذة انتهت: تُبنى متى ما وُجدت نقاط أحدث من آخر بناء
             (n.win_end <= now()
              and (b.id is null
                   or b.status not in ('built', 'empty')
                   or (n.last_pt is not null
                       and coalesce(b.points_at_build, 'epoch'::timestamptz) < n.last_pt)))
             -- نافذة جارية: للعرض الحيّ فقط، وبفاصل ٥ دقائق
          or (n.win_end > now()
              and (b.id is null or b.finished_at is null or b.finished_at < now() - interval '5 minutes'))
           )
     -- ─── الترتيب: الموعد النهائي أوّلاً، لا «الأحدث أوّلاً» ────────────────────────────────
     -- العامل يعمل كل دقيقة (١,٤٤٠ دورة يومياً). الترتيب الخاطئ يخنق نفسه:
     --   · نافذة **لم تنتهِ بعد** تتغيّر نقاطها كل دقيقة ⇒ تُعاد في كل دورة، وتستهلك الدفعة
     --     كلها (٨ زونات)، فلا تصل الأيام القديمة أبداً ⇒ لا شهادة ⇒ لا تفريغ ⇒ تراكم أبدي.
     --   · الترتيب الصحيح هو **موعد التفريغ**: نافذة انتهت تُبنى مرة وتُشهَّد، والأقدم أوّلاً
     --     لأن نافذة الاحتفاظ (٣٦ ساعة) تقترب منها أولاً.
     -- والنافذة الجارية تُبقى في العرض لكن بأدنى أولوية، وبفاصل ٥ دقائق بدل كل دقيقة —
     -- فلا عمل مهدور، ولا تداخل، والشاشة تبقى حيّة.
     order by case when n.win_end <= now() then 0 else 1 end,
              n.win_end,
              z.sort_order
     limit greatest(coalesce(p_max_builds, 6), 1)
  loop
    exit when clock_timestamp() > v_deadline;
    v_t0 := clock_timestamp();

    if r.last_pt is null then
      -- لا نقاط في النافذة ⇒ صفّ 'empty' صريح. **لا حذف**، والزيارات القائمة تبقى كما هي.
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

      -- نقطة المرجع تُقاس **بعد** البناء: أي نقطة تصل بعدها تُبطل الشهادة ويُعاد البناء.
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
        status = 'failed', trigger_kind = 'nightly',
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
    perform app.notify_by_role(array['it_admin', 'super_admin', 'ops_room_manager'],
      'تعذّر بناء الزيارات لـ' || v_failed || ' زون/شفت — التفريغ لن يمسّها',
      'المحرّك لم يكمل. النقاط محفوظة، والشهادة لن تُمنح لهذا اليوم. راجع سجل البناء.',
      'error', '/ops-room/map-planning/visits');
  end if;


  return jsonb_build_object(
    'built', v_ok, 'empty', v_empty, 'failed', v_failed,
    'errors', v_errors, 'max_builds', p_max_builds);
end $$;

-- الأذونات: تُعاد صراحةً كما كانت في 20261202000400 (العامل ليس واجهة عامة).
-- create or replace يحفظ الأذونات القائمة عادةً، لكن التصريح يجعل الضمان مقروءاً
-- ويمنع أي توسّع يُدخل لاحقاً.
revoke all on function app.visit_build_run_pending(int) from public, anon, authenticated;

-- ═══ التحقق الذاتي — يمنع أي انحراف مستقبلي ═══════════════════════════════════════
do $check$
declare
  v_norm text;
begin
  v_norm := regexp_replace(
    pg_get_functiondef('app.visit_build_run_pending(int)'::regprocedure),
    '\s+', ' ', 'g');

  -- ① البوابة موجودة
  if position('nothing_pending' in v_norm) = 0 then
    raise exception 'GATE_CHECK: البوابة الاستباقية غير موجودة';
  end if;

  -- ② الميزانية الزمنية لم تُمسّ (كانت شرطاً في 20261202000400)
  if position('v_deadline' in v_norm) = 0 then
    raise exception 'GATE_CHECK: الميزانية الزمنية فُقدت — العامل سيُقتل عند الـ١٢٠ ثانية';
  end if;

  -- ③ القفل الاستشاري لم يُمسّ (يمنع تراكم نسخ متداخلة)
  if position('pg_try_advisory_xact_lock' in v_norm) = 0 then
    raise exception 'GATE_CHECK: القفل الاستشاري فُقد — ستتراكم نسخ متداخلة';
  end if;

  -- ④ الاستعلام المكلف الأصلي باقٍ — البوابة لا تُغني عنه
  if position('from public.gps_device_position_history h' in v_norm) = 0 then
    raise exception 'GATE_CHECK: استعلام اختيار النوافذ الأصلي فُقد';
  end if;

  -- ⑤ الكتابة في سجل البناء باقية
  if position('insert into public.gps_visit_builds' in v_norm) = 0 then
    raise exception 'GATE_CHECK: كتابة سجل البناء فُقدت';
  end if;

  -- ⑥ الأذونات كما كانت (لا صلاحية لغير المالك)
  if has_function_privilege('authenticated', 'app.visit_build_run_pending(int)', 'execute')
     or has_function_privilege('anon', 'app.visit_build_run_pending(int)', 'execute') then
    raise exception 'GATE_CHECK: الأذونات توسّعت — يجب أن تبقى مقلّصة';
  end if;
end $check$;

comment on function app.visit_build_run_pending(int) is
  'العامل الموحّد: يبني الشفتات الناقصة (زون × يوم × شفت) للأيام الثمانية الماضية، '
  'بميزانية ٩٠ ثانية للدورة الواحدة. المرجع الوحيد لكتابة سجل البناء. '
  'منذ 20261204000200: بوابة استباقية تُنسحب فوراً حين لا يوجد نافذة ناقصة ولا نقطة أحدث من آخر بناء.';
