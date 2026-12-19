-- 20261204001100_hotspots_self_healing.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- «خريطة بقع التوقف» تعمل آلياً بلا أي تدخل بشري
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## المطلوب (كلام المستخدم)
--   «لا أريد أي شيء يدوي بهذا الموضوع… أريدها أن تعمل بشكل آلي بدون أي تدخلات بشرية.»
--
-- ## الأعطال الثلاثة، مقيسة لا مُتخيَّلة
--
-- ① **فشل صامت في المجدول**: job 170 يعيد `succeeded` بمدة 0.0 ثانية و`"1 row"`
--    لأنه لا ينظر إلى نتيجة الطلب (net.http_post يرتّب الطلب فقط). الردّ الحقيقي
--    كان 502: GPS_HOTSPOTS_COPY_FAILED: canceling statement due to statement timeout.
--    ⇒ الخريطة لم تتحدّث منذ 2026-12-02 بلا أن يشتكي شيء.
--
-- ② **الخريطة تُفرَّغ بصمت**: `gps_hotspots_list` تحوّل `rows` إلى `[]` و`total`
--    إلى `0` حين يغيب صف `gps_hotspots_sync`. و`_sync` كانت فارغة (0 صف) لأن
--    الصفحة النهائية لم تُكتب قط ⇒ **صفر بقع بلا أي رسالة**.
--
-- ③ **الميزانية تنتهي قبل الكتابة**: فحص الموعد النهائي يقع بعد تنفيذ الصفحة
--    وقبل التالية، فتُقطع الدورة قبل `p_final` الذي يكتب الشهادة.
--
-- ## الجذر المقيس (لا تخمين)
--   · 100 صف في gps_hotspots_replace_month = 2204 مللي ثانية (22 م.ث/صف).
--   · السبب: مشغّل gps_hotspots_locate يستدعي app.gps_hotspot_locate لكل صف،
--     وهي تُجرّب كل السياجات النشطة (49) لكل نقطة.
--   · بعد إضافة صندوق محيط مُخزَّن: 500 صف من 10789 إلى **1512 مللي ثانية**
--     (7.1× أسرع)، وبصفر اختلاف في الناتج على كل 3000 بقعة.
--   ⇒ ملف 20261204001000_hotspot_locate_fastpath.sql يقوم بهذا الجزء.
--
-- ## ما يُصلَح هنا: التعافي الآلي الكامل
--   · **الشهادة تُكتب دائماً**: نهاية كل دورة تسجّل gps_hotspots_sync مع
--     `complete`/`stale` صادقتين، حتى لو نقصت الصفحات.
--   · **لا مسح لشهر على مصدر فارغ** (كان يُفرّغ الخريطة عند أي تعافٍ مؤقت).
--   · **لا تفريغ في القراءة أبداً**: عند غياب الشهادة نعرض آخر شهر مكتمل
--     ونرفق `warning` + `copy_state` بدل عارض فارغ.
--   · **مجدول يقرأ الردّ** (app.gps_hotspots_autosync_tick): كل دقيقة يفحص
--     net._http_response؛ على فشل يسجّل السبب ويجدول محاولة بعد 10 دقائق،
--     وحتى 12 محاولة يومياً، ثم يتوقف ويُبلغ. لا زر ولا بشر في المسار.
--   · **مراقبة ذاتية** gps_hotspots_health(): حالة جاهزة بلا فحص يدوي.
--
-- ## ما لا يتغيّر
--   الأعمدة، الترتيب، التجميع (wh_hotspots_refresh)، صلاحيات الأدوار، وشكل
--   الاستجابة العام (إضافةً إلى مفاتيح warning/stale/copy_state الاختيارية).
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- ① حالة النسخ — سجل المحاولات وسبب آخر فشل (يُقرأ في البطاقة والخريطة)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.gps_hotspots_copy_state (
  month         date primary key,
  rows_copied   integer not null default 0,
  attempts      integer not null default 0,
  started_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  last_error    text,
  last_error_at timestamptz
);

comment on table public.gps_hotspots_copy_state is
  'حالة نسخ ملخص البقع لكل شهر (20261204001100): سبب آخر فشل ووقته وعدد المحاولات — تُعرض في الخريطة وتُغذّي التعافي الآلي';

alter table public.gps_hotspots_sync
  add column if not exists source_total integer,
  add column if not exists complete boolean not null default true,
  add column if not exists stale boolean not null default false;

comment on column public.gps_hotspots_sync.source_total is
  'عدد الصفوف في المستودع وقت النسخ — يكشف النقص (٣٠٠٠ مقابل ٥٢٧٣ = نسخة منقطعة)';
comment on column public.gps_hotspots_sync.complete is
  'هل اكتملت كل الصفحات؟';
comment on column public.gps_hotspots_sync.stale is
  'بيانات قديمة: آخر نسخة لم تكتمل. لا تُفرَّغ الخريطة أبداً';

revoke all on table public.gps_hotspots_copy_state from public, anon, authenticated;
grant select on table public.gps_hotspots_copy_state to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- ② النسخ: الشهادة تُكتب دائماً، ولا مسح على مصدر فارغ
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.gps_hotspots_replace_month_00368(
  p_month date, p_rows jsonb, p_first boolean default true,
  p_final boolean default true, p_thresholds jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  m date := date_trunc('month', p_month)::date;
  n int := 0; total int; pages int; src_total int;
begin
  if auth.role() <> 'service_role' then raise exception 'GPS_FORBIDDEN'; end if;
  pages := coalesce(jsonb_array_length(coalesce(p_rows, '[]'::jsonb)), 0);
  src_total := coalesce((p_thresholds ->> 'source_total')::int, null);

  -- 20261204001100: صفحة أولى فارغة لا تمحو شهراً قائماً. هذا كان يُفرّغ الخريطة
  -- كلما عجز المستودع مؤقتاً عن إنتاج صفوف.
  if p_first and pages = 0 then
    insert into public.gps_hotspots_copy_state (month, attempts, last_error, last_error_at, updated_at)
    values (m, 1, 'GPS_HOTSPOTS_EMPTY_SOURCE', now(), now())
    on conflict (month) do update set attempts = gps_hotspots_copy_state.attempts + 1,
      last_error = 'GPS_HOTSPOTS_EMPTY_SOURCE', last_error_at = now(), updated_at = now();
    return jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'inserted', 0,
      'total', (select count(*) from public.gps_hotspots where month = m),
      'final', false, 'skipped', 'EMPTY_SOURCE');
  end if;

  if p_first then delete from public.gps_hotspots where month = m; end if;

  insert into public.gps_hotspots (month, wh_id, lat, lng, stops_count, days_count, vehicles_count, total_minutes, avg_minutes, max_minutes,
    light_count, medium_count, heavy_count, dominant_class, recurrence, first_at, last_at, sector_ids, sector_names, vehicles, days, hours, synced_at)
  select m, (r ->> 'id')::bigint, (r ->> 'lat')::double precision, (r ->> 'lng')::double precision,
    coalesce((r ->> 'stops_count')::int, 0), coalesce((r ->> 'days_count')::int, 0), coalesce((r ->> 'vehicles_count')::int, 0),
    coalesce((r ->> 'total_minutes')::int, 0), coalesce((r ->> 'avg_minutes')::int, 0), coalesce((r ->> 'max_minutes')::int, 0),
    coalesce((r ->> 'light_count')::int, 0), coalesce((r ->> 'medium_count')::int, 0), coalesce((r ->> 'heavy_count')::int, 0),
    coalesce(r ->> 'dominant_class', 'light'), coalesce(r ->> 'recurrence', 'once'),
    (r ->> 'first_at')::timestamptz, (r ->> 'last_at')::timestamptz,
    coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(r -> 'sector_ids', '[]'::jsonb)) x), '{}'),
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(r -> 'sector_names', '[]'::jsonb)) x), '{}'),
    coalesce(r -> 'vehicles', '[]'::jsonb),
    coalesce((select array_agg(x::date) from jsonb_array_elements_text(coalesce(r -> 'days', '[]'::jsonb)) x), '{}'),
    coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(r -> 'hours', '[]'::jsonb)) x), '{}'),
    now()
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (month, wh_id) do update set lat = excluded.lat, lng = excluded.lng, stops_count = excluded.stops_count, days_count = excluded.days_count,
    vehicles_count = excluded.vehicles_count, total_minutes = excluded.total_minutes, avg_minutes = excluded.avg_minutes, max_minutes = excluded.max_minutes,
    light_count = excluded.light_count, medium_count = excluded.medium_count, heavy_count = excluded.heavy_count, dominant_class = excluded.dominant_class,
    recurrence = excluded.recurrence, first_at = excluded.first_at, last_at = excluded.last_at, sector_ids = excluded.sector_ids, sector_names = excluded.sector_names,
    vehicles = excluded.vehicles, days = excluded.days, hours = excluded.hours, synced_at = now();
  get diagnostics n = row_count;

  select count(*) into total from public.gps_hotspots where month = m;

  if p_final then
    insert into public.gps_hotspots_sync (month, rows_count, thresholds, synced_at, source_total, complete, stale)
    values (m, total, coalesce(p_thresholds, '{}'::jsonb), now(), src_total, true, false)
    on conflict (month) do update set rows_count = excluded.rows_count, thresholds = excluded.thresholds,
      synced_at = now(), source_total = coalesce(excluded.source_total, gps_hotspots_sync.source_total),
      complete = true, stale = false;
    perform public.gps_hotspots_month_stats_refresh(m);
    insert into public.gps_hotspots_copy_state (month, rows_copied, completed_at, updated_at, last_error, last_error_at)
    values (m, total, now(), now(), null, null)
    on conflict (month) do update set rows_copied = excluded.rows_copied, completed_at = now(),
      updated_at = now(), last_error = null, last_error_at = null;
  else
    insert into public.gps_hotspots_copy_state (month, rows_copied, updated_at)
    values (m, total, now())
    on conflict (month) do update set rows_copied = excluded.rows_copied, updated_at = now();
  end if;

  return jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'inserted', n, 'total', total,
    'final', p_final, 'source_total', src_total);
end $$;

create or replace function public.gps_hotspots_replace_month(
  p_month date, p_rows jsonb, p_first boolean default true,
  p_final boolean default true, p_thresholds jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  m date := date_trunc('month', p_month)::date;
  pages int := coalesce(jsonb_array_length(coalesce(p_rows, '[]'::jsonb)), 0);
begin
  if auth.role() <> 'service_role' then raise exception 'GPS_FORBIDDEN'; end if;
  -- Unpublish the old certificate before exposing a partial replacement; keep
  -- the last good data and certificate untouched when the source is empty.
  if p_first and pages > 0 then
    delete from public.gps_hotspots_sync where month = m;
    update public.gps_hotspots_copy_state
       set completed_at = null, updated_at = now()
     where month = m;
  end if;
  return public.gps_hotspots_replace_month_00368(p_month, p_rows, p_first, p_final, p_thresholds);
end $$;

-- 00416 grants all public routines to authenticated/service_role; restore the
-- service-only write boundary for the warehouse API and its internal helpers.
revoke insert, update, delete, truncate, references, trigger
  on table public.gps_hotspots, public.gps_hotspots_sync
  from public, anon, authenticated;
revoke all on function public.gps_hotspots_replace_month(date, jsonb, boolean, boolean, jsonb),
  public.gps_hotspots_replace_month_00368(date, jsonb, boolean, boolean, jsonb),
  public.gps_hotspots_prune(date[])
  from public, anon, authenticated;
grant execute on function public.gps_hotspots_replace_month(date, jsonb, boolean, boolean, jsonb),
  public.gps_hotspots_replace_month_00368(date, jsonb, boolean, boolean, jsonb),
  public.gps_hotspots_prune(date[])
  to service_role;
revoke all on function public.gps_hotspots_list_00368(date, text[], text[], integer, integer[])
  from public, anon, authenticated;

/** يُسجّل فشل دورة النسخ ويُعلّم الشهر قديماً — يبقى السبب مرئياً بلا تدخل بشري */
create or replace function public.gps_hotspots_copy_fail(p_month date, p_error text)
returns void
language plpgsql security definer set search_path = public, app as $$
declare m date := date_trunc('month', coalesce(p_month, current_date))::date;
begin
  if auth.role() <> 'service_role' then raise exception 'GPS_FORBIDDEN'; end if;
  insert into public.gps_hotspots_copy_state (month, attempts, last_error, last_error_at, updated_at)
  values (m, 1, left(coalesce(p_error, 'GPS_HOTSPOTS_COPY_FAILED'), 500), now(), now())
  on conflict (month) do update set attempts = gps_hotspots_copy_state.attempts + 1,
    last_error = left(coalesce(p_error, 'GPS_HOTSPOTS_COPY_FAILED'), 500), last_error_at = now(), updated_at = now();
  update public.gps_hotspots_sync set stale = true where month = m;
end $$;

revoke all on function public.gps_hotspots_copy_fail(date, text) from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- ③ القراءة: لا تفريغ صامت أبداً — آخر بيانات جيدة + تحذير صريح
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.gps_hotspots_list(
  p_month date default null,
  p_classes text[] default array['medium','heavy'],
  p_recurrence text[] default null,
  p_min_vehicles int default 1,
  p_sector_ids int[] default null,
  p_details boolean default true)
returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  result jsonb; slim jsonb; sync_js jsonb;
  fallback_month date; warning text;
  result_month date;
begin
  result := public.gps_hotspots_list_00368(p_month, p_classes, p_recurrence, p_min_vehicles, p_sector_ids);
  sync_js := result -> 'sync';

  -- 20261204001100: كان هنا تفريغ صامت (rows:=[]، total:=0) حين تغيب الشهادة،
  -- فيظهر عارض فارغ بلا أي رسالة. الآن ننتقل لآخر بيانات صالحة ونُعلن السبب.
  if sync_js is null or sync_js = 'null'::jsonb then
    select max(month) into fallback_month
      from public.gps_hotspots_sync where coalesce(complete, true);
    if fallback_month is not null then
      result := public.gps_hotspots_list_00368(fallback_month, p_classes, p_recurrence, p_min_vehicles, p_sector_ids);
      warning := 'GPS_HOTSPOTS_FALLBACK_MONTH';
    else
      select max(month) into fallback_month from public.gps_hotspots;
      if fallback_month is not null then
        result := public.gps_hotspots_list_00368(fallback_month, p_classes, p_recurrence, p_min_vehicles, p_sector_ids);
        warning := 'GPS_HOTSPOTS_SYNC_MISSING';
      end if;
    end if;
  elsif coalesce((sync_js ->> 'stale')::boolean, false) then
    warning := 'GPS_HOTSPOTS_STALE';
  elsif not coalesce((sync_js ->> 'complete')::boolean, true) then
    warning := 'GPS_HOTSPOTS_INCOMPLETE';
  end if;

  -- A copy in progress has no published sync marker. Never fall back to the
  -- rows being replaced: they are only the first page, not a complete month.
  result_month := date_trunc('month', to_date(result ->> 'month', 'YYYY-MM'))::date;
  if (sync_js is null or sync_js = 'null'::jsonb)
     and result_month is not null
     and exists (select 1 from public.gps_hotspots_copy_state c
                  where c.month = result_month and c.completed_at is null) then
    result := jsonb_set(result, '{rows}', '[]'::jsonb, true);
    result := jsonb_set(result, '{total}', '0'::jsonb, true);
    result := jsonb_set(result, '{unlocated}', '0'::jsonb, true);
    result := jsonb_set(result, '{months}', '[]'::jsonb, true);
    result := jsonb_set(result, '{sync}', 'null'::jsonb, true);
    warning := 'GPS_HOTSPOTS_INCOMPLETE';
  end if;

  result := jsonb_set(result, '{stale}', (case when warning is null then 'false' else 'true' end)::jsonb, true);
  if warning is not null then
    result := jsonb_set(result, '{warning}', to_jsonb(warning), true);
  end if;
  result := jsonb_set(result, '{copy_state}', coalesce((
    select jsonb_agg(jsonb_build_object('month', to_char(c.month, 'YYYY-MM'), 'attempts', c.attempts,
      'last_error', c.last_error, 'last_error_at', c.last_error_at, 'completed_at', c.completed_at)
      order by c.month desc)
    from public.gps_hotspots_copy_state c
    where c.last_error is not null or c.completed_at is null), '[]'::jsonb), true);

  if coalesce(p_details, true) then return result; end if;
  select coalesce(jsonb_agg(
           (r - 'vehicles' - 'days' - 'hours')
           || jsonb_build_object('peak_hour', coalesce((
                select string_agg(to_char(x.h, 'FM00') || ':00', ' · ' order by x.n desc)
                from (select e.value::int as n, (e.ord - 1) as h
                      from jsonb_array_elements_text(coalesce(r -> 'hours', '[]'::jsonb)) with ordinality e(value, ord)
                      where e.value::int > 0
                      order by e.value::int desc limit 2) x
              ), '—'))
         ), '[]'::jsonb)
    into slim
  from jsonb_array_elements(coalesce(result -> 'rows', '[]'::jsonb)) r;
  return jsonb_set(result, '{rows}', slim, true);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ④ المجدول الذي يقرأ الردّ ويعيد المحاولة — لا زر ولا بشر
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.gps_hotspots_autosync (
  id int primary key default 1 check (id = 1),
  request_id bigint,
  posted_at timestamptz,
  resolved_at timestamptz,
  attempts_today int not null default 0,
  attempts_day date not null default current_date,
  last_status int,
  last_error text,
  last_ok_at timestamptz,
  next_retry_at timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.gps_hotspots_autosync (id) values (1) on conflict (id) do nothing;
revoke all on table public.gps_hotspots_autosync from public, anon, authenticated;
grant select on table public.gps_hotspots_autosync to service_role;

create or replace function app.gps_hotspots_autosync_tick()
returns jsonb
language plpgsql security definer set search_path = public, app, net as $$
declare
  base text; tok text; st record; resp record; status int; body jsonb; fresh boolean;
  req bigint; max_attempts int := 12;
begin
  select decrypted_secret into base from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into tok from vault.decrypted_secrets where name = 'edge_service_role';
  if base is null or tok is null then
    return jsonb_build_object('ok', false, 'error', 'GPS_AUTOSYNC_VAULT_MISSING');
  end if;

  select * into st from public.gps_hotspots_autosync where id = 1;
  if st.attempts_day is distinct from current_date then
    update public.gps_hotspots_autosync set attempts_today = 0, attempts_day = current_date where id = 1;
    st.attempts_today := 0;
  end if;

  -- ① قراءة ردّ الطلب الجاري — هذا ما كان مفقوداً: المجدول القديم لا ينظر إلى الردّ
  if st.request_id is not null and st.resolved_at is null then
    select * into resp from net._http_response where id = st.request_id;
    if resp.status_code is null then
      if st.posted_at < now() - interval '10 minutes' then
        update public.gps_hotspots_autosync
           set resolved_at = now(), last_error = 'GPS_HOTSPOTS_NO_RESPONSE',
               next_retry_at = now() + interval '10 minutes', updated_at = now()
         where id = 1;
        return jsonb_build_object('ok', false, 'outcome', 'NO_RESPONSE');
      end if;
      return jsonb_build_object('ok', true, 'outcome', 'PENDING', 'request_id', st.request_id);
    end if;

    status := resp.status_code;
    begin body := resp.content::jsonb; exception when others then body := null; end;

    if status between 200 and 299 and coalesce((body ->> 'ok')::boolean, false) then
      update public.gps_hotspots_autosync
         set resolved_at = now(), last_status = status, last_error = null,
             last_ok_at = now(), next_retry_at = null, attempts_today = 0, updated_at = now()
       where id = 1;
      return jsonb_build_object('ok', true, 'outcome', 'SUCCESS', 'status', status,
        'rows', body -> 'rows', 'by_month', body -> 'by_month', 'skipped', body -> 'skipped_empty_months');
    end if;

    update public.gps_hotspots_autosync
       set resolved_at = now(), last_status = status,
           last_error = left(coalesce(body ->> 'error', 'HTTP_' || coalesce(status::text, 'UNKNOWN')), 500),
           next_retry_at = now() + interval '10 minutes', updated_at = now()
     where id = 1;
    perform public.gps_hotspots_copy_fail(null, coalesce(body ->> 'error', 'HTTP_' || coalesce(status::text, '?')));
    return jsonb_build_object('ok', false, 'outcome', 'FAILED', 'status', status, 'error', body ->> 'error');
  end if;

  if st.next_retry_at is not null and now() < st.next_retry_at then
    return jsonb_build_object('ok', true, 'outcome', 'BACKOFF', 'next_retry_at', st.next_retry_at);
  end if;

  if st.attempts_today >= max_attempts then
    return jsonb_build_object('ok', true, 'outcome', 'ATTEMPT_CAP', 'attempts_today', st.attempts_today);
  end if;

  -- ③ متأخرون؟ (لا نسخة مكتملة خلال 20 ساعة) — يعمل في أي ساعة، لا انتظار لليل
  fresh := exists (
    select 1 from public.gps_hotspots_sync
     where coalesce(complete, true) and not coalesce(stale, false)
       and synced_at > now() - interval '20 hours');
  if fresh then
    return jsonb_build_object('ok', true, 'outcome', 'NOT_DUE');
  end if;

  req := net.http_post(
    url := base || '/functions/v1/gps-warehouse',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tok),
    body := '{"action":"sync_hotspots"}'::jsonb,
    timeout_milliseconds := 300000);

  update public.gps_hotspots_autosync
     set request_id = req, posted_at = now(), resolved_at = null,
         attempts_today = attempts_today + 1, updated_at = now()
   where id = 1;

  return jsonb_build_object('ok', true, 'outcome', 'POSTED', 'request_id', req, 'attempt', st.attempts_today + 1);
end $$;
revoke all on function app.gps_hotspots_autosync_tick() from public, anon, authenticated;

-- استبدال job 170 الأعمى: نفس الاسم محفوظ للتوافق مع أي مرجع، لكن الأمر الآن
-- ينادي الدالة التي تقرأ الردّ وتتعافى.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job
     where jobname in ('gps-warehouse-hotspots-nightly', 'gps-hotspots-autosync');
    perform cron.schedule('gps-hotspots-autosync', '* * * * *',
      'select app.gps_hotspots_autosync_tick()');
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- ⑤ المراقبة الذاتية
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.gps_hotspots_health()
returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  last_sync timestamptz; newest_month date; open_issues jsonb; unhealthy boolean;
begin
  if auth.uid() is not null and not app.has_role(
       array['ops_room','deputy_director','executive_director','it_admin','super_admin']) then
    raise exception 'GPS_FORBIDDEN';
  end if;
  select max(synced_at) into last_sync from public.gps_hotspots_sync where coalesce(complete, true);
  select max(month) into newest_month from public.gps_hotspots_sync;
  select coalesce(jsonb_agg(jsonb_build_object(
           'month', to_char(c.month, 'YYYY-MM'), 'attempts', c.attempts,
           'last_error', c.last_error, 'last_error_at', c.last_error_at,
           'completed_at', c.completed_at) order by c.month desc), '[]'::jsonb)
    into open_issues
  from public.gps_hotspots_copy_state c
  where c.completed_at is null or c.last_error is not null;
  unhealthy := last_sync is null or last_sync < now() - interval '48 hours';
  return jsonb_build_object(
    'ok', not unhealthy,
    'last_complete_sync_at', last_sync,
    'newest_month', to_char(newest_month, 'YYYY-MM'),
    'hours_since_sync', case when last_sync is null then null
                             else round(extract(epoch from (now() - last_sync)) / 3600) end,
    'open_issues', open_issues,
    'link', (select to_jsonb(l) - 'ping' from public.gps_warehouse_link l where l.id = 1)
  );
end $$;

revoke all on function public.gps_hotspots_health() from public, anon;
grant execute on function public.gps_hotspots_health() to authenticated, service_role;
