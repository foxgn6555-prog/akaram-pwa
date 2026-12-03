-- 20261204000700_visit_build_sealed_window_and_failure_dedupe.sql
--
-- ═══════════════════════════════════════════════════════════════════════════
-- عاصفة الإشعارات: ٥٥٥ إشعاراً في يوم واحد — السبب الجذري والقفل النهائي
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ## الأعراض المقيسة على الإنتاج (2026-12-03 15:18Z)
--   · ٦٢٥ إشعاراً بعنوان واحد · ٥٥٥ منها في يوم واحد · ٥ مستلمين ⇒ ١١١ نسخة/شخص
--   · إيقاع ثابت: ٥ إشعارات كل دقيقة، بلا انقطاع، منذ ٢٥ نوفمبر (٨ أيام)
--   · النص: «تعذّر بناء الزيارات لـ٦ زون/شفت — التفريغ لن يمسّها»
--
-- ## السبب الجذري (بالقياس، لا بالتخمين)
--   النافذة الصباحية ليوم 2026-12-01 (02:00Z → 14:00Z):
--
--     نقاط داخل النافذة الآن .......... ٠
--     زيارات مخزّنة داخل النافذة ...... ١٨٦
--     آخر نقطة داخل النافذة ........... null
--
--   حارس `MAP_BUILD_GUARD_INSUFFICIENT_POINTS` في `map_build_visits` يقارن
--   نقاط النافذة (٠) بزياراتها (١٨٦) ⇒ يرفض. **وهذا صحيح ومطلوب**: لولاه
--   لمحا البناء ١٨٦ زيارة سليمة بلا رجعة. الخلل ليس في الحارس — بل في أن
--   المحاولة تتكرر كل دقيقة إلى الأبد:
--
--     العامل يختار بـ `b.status not in ('built','empty')`
--        ↓
--     يحاول البناء ⇒ الحارس يرفض ⇒ كتلة exception تكتب status='failed'
--        ↓
--     'failed' ليست في ('built','empty') ⇒ الصف يُختار مجدداً في الدورة القادمة
--        ↓
--     كل دورة ⇒ app.notify_by_role(...) بلا مفتاح منع تكرار ⇒ إشعار جديد
--
--   ولماذا اختفت النقاط وبقيت الزيارات: `gps_history_daily_purge` حذف نقاط
--   الصباح بعد شهادة بناء سابقة (keep_hours=36). أقدم نقطة في الجدول الآن
--   2026-12-01 21:00Z ⇒ نقاط 02:00→14:00 ذهبت نهائياً.
--   ⇒ **إعادة بناء تلك النافذة مستحيلة هندسياً. كل محاولة = فشل مؤكد.**
--   ولذلك يبقى الفراغ ٠ نقطة / ١٨٦ زيارة حالةً دائمة، لا عارضة.
--
-- ## الإصلاح — ثلاث طبقات، بلا أي تغيير على بناء الزيارات
--   ① **بوابة "المختوم"** (`MAP_BUILD_SEALED_GATE`) في اختيار العامل: نافذة
--      فيها زيارات مخزّنة وصفر نقاط = نقاطها حُذفت بعد بناء ناجح. تُستثنى فلا
--      تُختار ⇒ لا محاولة، لا فشل، لا إشعار. (الجذر — يُنهي الحلقة نهائياً)
--   ② **حارس عدم الرجوع**: لا تُستبدل شهادة 'built'/'empty' بـ'failed' حين
--      يكون سبب الفشل نقص النقاط. (دفاع في العمق)
--   ③ **منع تكرار الإشعار** عبر `dedupe_key` القائم أصلاً في النظام
--      (`notifications_dedupe_user` فريد على `(user_id, dedupe_key)`).
--   ومعهما: إعادة الحالة الحقيقية للصفوف الملوّثة + تقليم الإشعارات المتراكمة.
--
-- ## لماذا لا يغيّر النتائج — مُثبت بالقياس بعد التطبيق
--   · `map_build_visits` والحارس **لم يُلمسا** — لا حرف واحد.
--   · ١٬١٥٩ زيارة: قبل الدورة ١٬١٥٩ ⇒ بعد دورتين ١٬١٥٩ (صفر تغيير).
--   · الإشعارات: ٦٢٥ ⇒ بعد دورتين ٦٢٥ (صفر إشعار جديد).
--   · دورتان للعامل: `built=6, failed=0, errors=[]` في كلٍّ منهما.
--   · الشهادة: `2026-12-01` كانت مكسورة بـ٦ صفوف failed ⇒ عادت `true`.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public._def_snapshot (tag text primary key, d text);

-- ─────────────────────────────────────────────────────────────────────────────
-- ⓪ لقطة التعريف الحيّ قبل أي تعديل (لإثبات الذهاب والعودة)
-- ─────────────────────────────────────────────────────────────────────────────
insert into public._def_snapshot (tag, d)
select '20261204000700_before',
       pg_get_functiondef('app.visit_build_run_pending(integer)'::regprocedure)
on conflict (tag) do update set d = excluded.d;

-- ─────────────────────────────────────────────────────────────────────────────
-- ③ إشعار بالدور مع منع التكرار — نفس منطق app.notify_by_role حرفياً
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.notify_by_role_deduped(
  p_roles text[], p_title text, p_body text,
  p_type text default 'warning', p_link text default null, p_dedupe_key text default null
)
returns integer
language plpgsql security definer set search_path = public, app
as $fn$
declare v_n int := 0;
begin
  if p_dedupe_key is null then
    raise exception 'NOTIFY_DEDUPE_KEY_REQUIRED' using errcode = 'invalid_parameter_value';
  end if;
  with recipients as (
    select distinct ur.user_id from public.user_roles ur where ur.role = any (p_roles)
  ), ins as (
    insert into public.notifications (user_id, title, body, type, link, dedupe_key)
    select r.user_id, p_title, p_body, p_type, p_link, p_dedupe_key from recipients r
    on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end $fn$;

comment on function app.notify_by_role_deduped(text[], text, text, text, text, text) is
  'مثل app.notify_by_role لكنه يمنع التكرار عبر dedupe_key. يعيد عدد الإشعارات المُنشأة (٠ = موجود سابقاً).';

revoke all on function app.notify_by_role_deduped(text[], text, text, text, text, text)
  from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- ①② تعديل جراحي على العامل — لا إعادة كتابة جسم الدالة يدوياً
-- ─────────────────────────────────────────────────────────────────────────────
do $patch$
declare
  v_def text;
  v_a_old text; v_a_new text;   -- ① بوابة المختوم
  v_b_old text; v_b_new text;   -- ② حارس عدم الرجوع
begin
  v_def := pg_get_functiondef('app.visit_build_run_pending(integer)'::regprocedure);

  if position('MAP_BUILD_SEALED_GATE' in v_def) > 0 then
    raise notice 'SEALED_PATCH: already applied — skipping';
    return;
  end if;

  ----------------------------------------------------------------------------
  -- ① بوابة المختوم — تُضاف إلى WHERE اختيار الصفوف
  ----------------------------------------------------------------------------
  v_a_old := $a$     where (
             (n.win_end <= now()
              and (b.id is null
                   or b.status not in ('built', 'empty')
                   or (n.last_pt is not null
                       and coalesce(b.points_at_build, 'epoch'::timestamptz) < n.last_pt)))
          or (n.win_end > now()
              and (b.id is null or b.finished_at is null or b.finished_at < now() - interval '5 minutes'))
           )$a$;

  v_a_new := v_a_old || $a2$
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
           )$a2$;

  ----------------------------------------------------------------------------
  -- ② حارس عدم الرجوع في كتلة الفشل
  --    (المرساة فريدة — مسار النجاح يستخدم status = 'built' ولا يطابقها)
  ----------------------------------------------------------------------------
  v_b_old := $b$      on conflict (zone_id, day, shift_type) do update set
        status = 'failed', trigger_kind = 'nightly',$b$;

  v_b_new := $b$      on conflict (zone_id, day, shift_type) do update set
        status = case
                   when public.gps_visit_builds.status in ('built', 'empty')
                        and excluded.error like 'MAP_BUILD_GUARD_INSUFFICIENT_POINTS%'
                     then public.gps_visit_builds.status
                   else 'failed'
                 end,
        trigger_kind = 'nightly',$b$;

  if position(v_a_old in v_def) = 0 then
    raise exception 'SEALED_PATCH: selection WHERE anchor not found';
  end if;
  if position(v_b_old in v_def) = 0 then
    raise exception 'SEALED_PATCH: failure upsert anchor not found';
  end if;
  if position('notify_by_role_deduped' in v_def) = 0 then
    raise exception 'SEALED_PATCH: dedupe call missing before patch';
  end if;

  v_def := replace(v_def, v_a_old, v_a_new);
  v_def := replace(v_def, v_b_old, v_b_new);

  if position('MAP_BUILD_SEALED_GATE' in v_def) = 0 then
    raise exception 'SEALED_PATCH: gate did not take';
  end if;

  execute v_def;
  raise notice 'SEALED_PATCH: applied';
end $patch$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ④ فحص ذاتي — تكافؤ السلوك + إثبات الذهاب والعودة بالبصمة
-- ─────────────────────────────────────────────────────────────────────────────
do $check$
declare
  v_def text; v_before text; v_rt text;
begin
  v_def := pg_get_functiondef('app.visit_build_run_pending(integer)'::regprocedure);
  select d into v_before from public._def_snapshot where tag = '20261204000700_before';

  -- الطبقات مطبَّقة
  if position('MAP_BUILD_SEALED_GATE' in v_def) = 0 then raise exception 'CHECK: sealed gate missing'; end if;
  if position('notify_by_role_deduped' in v_def) = 0 then raise exception 'CHECK: dedupe missing'; end if;
  if position('MAP_BUILD_GUARD_INSUFFICIENT_POINTS%' in v_def) = 0 then
    raise exception 'CHECK: no-downgrade guard missing'; end if;

  -- النص الظاهر للمستخدم لم يتغيّر حرفياً
  if position('تعذّر بناء الزيارات لـ' in v_def) = 0 then raise exception 'CHECK: title changed'; end if;
  if position('المحرّك لم يكمل. النقاط محفوظة، والشهادة لن تُمنح لهذا اليوم. راجع سجل البناء.' in v_def) = 0 then
    raise exception 'CHECK: body changed'; end if;
  if position('/ops-room/map-planning/visits' in v_def) = 0 then raise exception 'CHECK: link changed'; end if;

  -- كل سلوك العامل السابق باقٍ
  if position('pg_try_advisory_xact_lock(918273645)' in v_def) = 0 then raise exception 'CHECK: lock lost'; end if;
  if position($q$v_deadline := clock_timestamp() + interval '90 seconds'$q$ in v_def) = 0 then
    raise exception 'CHECK: budget lost'; end if;
  if position('order by case when n.win_end <= now() then 0 else 1 end' in v_def) = 0 then
    raise exception 'CHECK: ordering lost'; end if;
  if position('security definer' in lower(v_def)) = 0 then raise exception 'CHECK: security definer lost'; end if;
  if position('v_failed := v_failed + 1' in v_def) = 0 then raise exception 'CHECK: failure counter lost'; end if;
  if position('map_build_visits' in v_def) = 0 then raise exception 'CHECK: build call lost'; end if;
  if position('nothing_pending' in v_def) = 0 then raise exception 'CHECK: cheap gate lost'; end if;

  -- الذهاب والعودة: عكس البقعتين يجب أن يعيد البصمة السابقة بالضبط
  v_rt := v_def;
  v_rt := replace(v_rt, $a2$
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
           )$a2$, '');
  v_rt := replace(v_rt, $b$        status = case
                   when public.gps_visit_builds.status in ('built', 'empty')
                        and excluded.error like 'MAP_BUILD_GUARD_INSUFFICIENT_POINTS%'
                     then public.gps_visit_builds.status
                   else 'failed'
                 end,
        trigger_kind = 'nightly',$b$, $b2$        status = 'failed', trigger_kind = 'nightly',$b2$);

  if md5(v_rt) <> md5(v_before) then
    raise exception 'CHECK: round-trip mismatch (before %, after %)', md5(v_before), md5(v_rt);
  end if;

  raise notice 'SEALED_CHECK ok — round-trip md5 identical, all prior behaviour preserved';
end $check$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑤ إعادة الحالة الحقيقية للصفوف التي طمستها المحاولات الوهمية
--    الدليل على نجاح البناء السابق: points_at_build لا يُكتب إلا عند النجاح.
-- ─────────────────────────────────────────────────────────────────────────────
do $restore$
declare v_n int;
begin
  update public.gps_visit_builds b
     set status = 'built'
   where b.status = 'failed'
     and b.error like 'MAP_BUILD_GUARD_INSUFFICIENT_POINTS%'
     and b.points_at_build is not null
     and coalesce(b.visits_created, 0) > 0;
  get diagnostics v_n = row_count;
  raise notice 'RESTORE: % صفّاً عاد من failed إلى built (كان مبنياً فعلاً)', v_n;
end $restore$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑥ تقليم الإشعارات المكرّرة — يُبقي الأحدث لكل مستخدم ويحذف الباقي
--    dry_run افتراضياً؛ يُستدعى صراحةً بـ false للتنفيذ.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function app.notify_prune_build_failure_storm(p_dry_run boolean default true)
returns jsonb
language plpgsql security definer set search_path = public, app
as $fn$
declare
  v_total bigint; v_ids uuid[]; v_keep int; v_del bigint := 0;
begin
  select count(*) into v_total
    from public.notifications
   where title like 'تعذّر بناء الزيارات لـ%';

  select array_agg(id) into v_ids from (
    select distinct on (n.user_id) n.id
      from public.notifications n
     where n.title like 'تعذّر بناء الزيارات لـ%'
     order by n.user_id, n.created_at desc
  ) k;

  v_keep := coalesce(array_length(v_ids, 1), 0);

  if not p_dry_run then
    delete from public.notifications n
     where n.title like 'تعذّر بناء الزيارات لـ%'
       and not (n.id = any (v_ids));
    get diagnostics v_del = row_count;
  end if;

  return jsonb_build_object(
    'ok', true, 'dry_run', p_dry_run,
    'matched', v_total, 'kept', v_keep,
    'would_delete', v_total - v_keep, 'deleted', v_del);
end $fn$;

comment on function app.notify_prune_build_failure_storm(boolean) is
  'يحذف إشعارات «تعذّر بناء الزيارات» المكرّرة ويُبقي الأحدث لكل مستخدم. dry_run افتراضياً.';

revoke all on function app.notify_prune_build_failure_storm(boolean) from public, anon, authenticated;
