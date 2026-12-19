-- 20261203000840 — اختبار الأجر اليومي لكل آلية (بالوردية)
--
-- يغطي طلب المستخدم بالحرف:
--   D1  آلية زارت المحطة مرة واحدة فقط ⇒ أجر يوم كامل (لا نصف أجر)
--   D2  آلية زارت ٣ مرات في يوم ⇒ الأجر نفسه (الزيارات لا تزيد)
--   D3  الأجر اليومي يختلف من آلية لأخرى (100,000 مقابل 70,000)
--   D4  الأجر × أيام الحضور (يومان = 200,000)
--   D5  آلية غائبة ⇒ صفر (لا تُدفع أيام لم تحضر)
--   D6  سعر جديد بتاريخ سريان لاحق ⇒ الشهر الماضي لم يتغيّر (200,000 تبقى) — السجل التاريخي 843
--   D7  الشهر التالي يرى السعر الجديد
--   D8  الأرضية ترفع المستحق عند قلّة الحضور
--   D9  الوضع الافتراضي per_shift عند إضافة الأجر (بلا اختيار صريح)
--   D10 جرد الشهر يحوّل آلية لها أجر يومي إلى وضع الوردية تلقائياً
--   D11 الجرد لا يمسّ شهراً مصروفاً
--   D12 بلا صلاحية مالية ⇒ PERMISSION_DENIED (حارس الوحدة قبل فحص الدور القديم)
--   D13 سبب إلزامي عند الإلغاء (٣ أحرف)
--   D14 الإلغاء يعيد الآلية إلى وضعها العادي (لا أجر يومي)
--   D15 عدد الورديات لا يتأثر بعدد الزيارات (يوم بثلاث زيارات = وردية واحدة)
--   D16 الوحدة finance.rented-rates مربوطة بهاتين الدالتين في كتالوج الصلاحيات

select set_config('app.dedup_window_seconds', '0', false);
begin;

do $test$
declare
  u_fin  uuid := 'e9500000-0000-0000-0000-000000000001';
  u_ops  uuid := 'e9500000-0000-0000-0000-000000000002';
  u_none uuid := 'e9500000-0000-0000-0000-000000000003';
  v_a uuid := 'e950a000-0000-0000-0000-000000000001';   -- 100,000/يوم
  v_b uuid := 'e950a000-0000-0000-0000-000000000002';   -- 70,000/يوم
  d_a uuid := 'e950b000-0000-0000-0000-000000000001';
  d_b uuid := 'e950b000-0000-0000-0000-000000000002';
  v_day date; v_month date; v_prev date; v_n int; r record; v_val numeric;
  n_ok int := 0; n_fail int := 0; msgs text[] := array[]::text[];
  function_body text;
begin
  -- ── تهيئة ────────────────────────────────────────────────────────────────
  insert into auth.users (id, email) values
    (u_fin, 'dr-fin@t.iq'), (u_ops, 'dr-ops@t.iq'), (u_none, 'dr-none@t.iq')
    on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values
    (u_fin, 'finance_officer'), (u_ops, 'ops_room')
    on conflict do nothing;

  insert into public.garage_vehicles
    (id, vehicle_name, db_number, plate_number, chassis_number, image_path, driver_name, shift,
     sector_id, garage_parent_sector, vehicle_category, ownership_type, lessor_name, created_by)
  values
    (v_a, 'كابسة أجر 100', 'DB-DR1', 'P-DR1', 'CH-DR001', 'g/dr1.jpg', 'سائق أجر أ', 'morning',
     3, 'karrada', 'compactor_large', 'rented', 'شركة أ', u_ops),
    (v_b, 'شفل أجر 70',   'DB-DR2', 'P-DR2', 'CH-DR002', 'g/dr2.jpg', 'سائق أجر ب', 'evening',
     3, 'karrada', 'shovel',          'rented', 'شركة ب', u_ops)
  on conflict (id) do nothing;

  insert into public.station_external_drivers (id, full_name, contractor_name, active, created_at)
  values (d_a, 'سائق أجر أ', 'شركة أ', true, now()),
         (d_b, 'سائق أجر ب', 'شركة ب', true, now())
  on conflict (id) do nothing;

  -- يومان ماضيان في شهر ماضٍ (الشهر السابق) كي لا يمسّهما «الشهر الحالي»
  v_month := date_trunc('month', (now() at time zone 'Asia/Baghdad')::date - interval '40 days')::date;
  v_prev  := (v_month - interval '1 month')::date;
  v_day   := (v_month + interval '4 days')::date;

  -- ── D12: بلا صلاحية مالية ────────────────────────────────────────────────
  perform set_config('request.jwt.claims', json_build_object('sub', u_none, 'role', 'authenticated')::text, true);
  perform set_config('auth.user_id', u_none::text, true);
  begin
    perform public.rented_daily_rate_save(v_a, 100000, v_month, 'اختبار');
    n_fail := n_fail + 1; msgs := array_append(msgs, 'D12 FAIL — مستخدم بلا دور لم يُرفض');
  exception when others then
    if sqlerrm like '%PERMISSION_DENIED%' then
      n_ok := n_ok + 1; msgs := array_append(msgs, 'D12 OK — حارس وحدة المالية رفض الاستدعاء');
    else
      n_fail := n_fail + 1; msgs := array_append(msgs, 'D12 FAIL — رمز مختلف: ' || sqlerrm);
    end if;
  end;

  -- المالية الآن
  perform set_config('request.jwt.claims', json_build_object('sub', u_fin, 'role', 'authenticated')::text, true);
  perform set_config('auth.user_id', u_fin::text, true);
  perform public.rented_daily_rate_save(v_a, 100000, v_month, 'أجر كابسة');
  perform public.rented_daily_rate_save(v_b,  70000, v_month, 'أجر شفل');

  -- ── D1: زيارة واحدة في يوم واحد ⇒ أجر يوم كامل ───────────────────────────
  insert into public.garage_departures
    (vehicle_id, driver_name, shift, sector_id, departed_at, returned_at, departed_by, returned_by, driver_external_id)
  values (v_a, 'سائق أجر أ', 'morning', 3, (v_day + time '06:00') at time zone 'Asia/Baghdad',
          (v_day + time '18:00') at time zone 'Asia/Baghdad', u_fin, u_fin, d_a);

  insert into public.vehicle_trip_legs (departure_id, sequence_no, origin_type, destination_type, departed_by)
  select g.id, 1, 'work_site', 'transfer_station', u_fin
    from public.garage_departures g where g.vehicle_id = v_a and g.driver_external_id = d_a;

  insert into public.ts_visit_weighing_steps (visit_leg_id, weight_tons, destination, vehicle_kind, completed_at)
  select l.id, 4.0, 'transfer_station', 'compactor_large', (v_day + time '08:00') at time zone 'Asia/Baghdad'
    from public.vehicle_trip_legs l
    join public.garage_departures g on g.id = l.departure_id
   where g.vehicle_id = v_a and g.driver_external_id = d_a;

  perform app.rented_attendance_sync_day(v_day);
  perform app.rented_attendance_sync_station(v_day);

  select s.shipments_counted, s.base_amount into r
    from app.rented_settlement_rows(v_month) s where s.vehicle_id = v_a;
  if r.shipments_counted = 1 and r.base_amount = 100000 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D1 OK — زيارة واحدة ⇒ شحنة %s وأجر يوم كامل %s', r.shipments_counted, r.base_amount));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D1 FAIL — شحنة %s أساس %s', r.shipments_counted, r.base_amount));
  end if;

  -- ── D2/D15: ثلاث زيارات في اليوم نفسه ⇒ الأجر نفسه. أُضيف يوماً ثانياً بثلاث زيارات ──
  v_day := (v_month + interval '5 days')::date;
  insert into public.garage_departures
    (vehicle_id, driver_name, shift, sector_id, departed_at, returned_at, departed_by, returned_by, driver_external_id)
  values (v_a, 'سائق أجر أ', 'morning', 3, (v_day + time '06:00') at time zone 'Asia/Baghdad',
          (v_day + time '09:00') at time zone 'Asia/Baghdad', u_fin, u_fin, d_a),
         (v_a, 'سائق أجر أ', 'morning', 3, (v_day + time '10:00') at time zone 'Asia/Baghdad',
          (v_day + time '13:00') at time zone 'Asia/Baghdad', u_fin, u_fin, d_a),
         (v_a, 'سائق أجر أ', 'morning', 3, (v_day + time '14:00') at time zone 'Asia/Baghdad',
          (v_day + time '17:00') at time zone 'Asia/Baghdad', u_fin, u_fin, d_a);

  insert into public.vehicle_trip_legs (departure_id, sequence_no, origin_type, destination_type, departed_by)
  select g.id, 1, 'work_site', 'transfer_station', u_fin
    from public.garage_departures g
   where g.vehicle_id = v_a and g.driver_external_id = d_a
     and (g.departed_at at time zone 'Asia/Baghdad')::date = v_day;

  insert into public.ts_visit_weighing_steps (visit_leg_id, weight_tons, destination, vehicle_kind, completed_at)
  select l.id, 4.0, 'transfer_station', 'compactor_large', (v_day + time '08:00') at time zone 'Asia/Baghdad'
    from public.vehicle_trip_legs l
    join public.garage_departures g on g.id = l.departure_id
   where g.vehicle_id = v_a and (g.departed_at at time zone 'Asia/Baghdad')::date = v_day;

  perform app.rented_attendance_sync_day(v_day);
  perform app.rented_attendance_sync_station(v_day);

  -- D15 أولاً: الورديات لليوم = 1 ولو كانت الزيارات 3
  select a.shifts_counted, a.shipments_counted into r
    from public.rented_attendance_days a
   where a.vehicle_id = v_a and a.driver_external_id = d_a and a.day = v_day;
  if coalesce(r.shifts_counted, 0) = 1 and r.shipments_counted = 3 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D15 OK — 3 زيارات في يوم = وردية واحدة (ورديات %s · زيارات %s)', r.shifts_counted, r.shipments_counted));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D15 FAIL — ورديات %s زيارات %s', r.shifts_counted, r.shipments_counted));
  end if;

  -- ── D2/D4: الأساسي = 100,000 × يومين = 200,000 رغم 4 زيارات ──────────────
  select s.present_days, s.shifts_counted, s.shipments_counted, s.base_amount into r
    from app.rented_settlement_rows(v_month) s where s.vehicle_id = v_a;
  if r.base_amount = 200000 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D4 OK — يومان × 100,000 = %s (زيارات %s)', r.base_amount, r.shipments_counted));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D4 FAIL — أساس %s (يومان؟ %s)', r.base_amount, r.present_days));
  end if;
  if r.shipments_counted = 4 and r.base_amount = 200000 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D2 OK — %s زيارات لم تزد الأجر: %s', r.shipments_counted, r.base_amount));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D2 FAIL — زيارات %s أساس %s', r.shipments_counted, r.base_amount));
  end if;

  -- ── D3: آلية أخرى بأجر مختلف ─────────────────────────────────────────────
  insert into public.garage_departures
    (vehicle_id, driver_name, shift, sector_id, departed_at, returned_at, departed_by, returned_by, driver_external_id)
  values (v_b, 'سائق أجر ب', 'evening', 3, (v_day + time '18:00') at time zone 'Asia/Baghdad',
          (v_day + time '23:00') at time zone 'Asia/Baghdad', u_fin, u_fin, d_b);
  perform app.rented_attendance_sync_day(v_day);

  select s.base_amount, s.daily_rate into r from app.rented_settlement_rows(v_month) s where s.vehicle_id = v_b;
  if r.base_amount = 70000 and r.daily_rate = 70000 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D3 OK — آلية ثانية بأجر مستقل %s', r.base_amount));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D3 FAIL — أساس %s سعر %s', r.base_amount, r.daily_rate));
  end if;

  -- ── D5: غياب ⇒ صفر ───────────────────────────────────────────────────────
  -- صف غياب يدوي: source='manual' يتطلب سبباً ومُعدِّلاً (rented_attendance_days_manual_check)
  insert into public.rented_attendance_days
    (driver_external_id, vehicle_id, day, shift, status, departures_count, source,
     manual_reason, manual_by, manual_at)
  values (d_b, v_b, (v_month + interval '6 days')::date, 'evening', 'absent', 0, 'manual',
          'اختبار الغياب', u_fin, now())
  on conflict (driver_external_id, vehicle_id, day) do update
     set status = 'absent', source = 'manual', manual_reason = 'اختبار الغياب',
         manual_by = u_fin, manual_at = now();

  select s.present_days, s.base_amount into r from app.rented_settlement_rows(v_month) s where s.vehicle_id = v_b;
  if r.present_days = 1 and r.base_amount = 70000 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D5 OK — الغياب لا يزيد الأجر (حضور %s ⇒ %s)', r.present_days, r.base_amount));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D5 FAIL — حضور %s أساس %s', r.present_days, r.base_amount));
  end if;

  -- ── D6: سعر جديد بتاريخ لاحق لا يغيّر الشهر الماضي ───────────────────────
  perform public.rented_daily_rate_save(v_a, 150000,
    (date_trunc('month', (now() at time zone 'Asia/Baghdad')::date) + interval '1 month')::date,
    'زيادة من الشهر القادم');

  select s.base_amount, s.daily_rate into r from app.rented_settlement_rows(v_month) s where s.vehicle_id = v_a;
  if r.base_amount = 200000 and r.daily_rate = 100000 then
    n_ok := n_ok + 1;
    msgs := array_append(msgs, format('D6 OK — شهر ماضٍ لم يتغيّر: %s × يومين = %s', r.daily_rate, r.base_amount));
  else
    n_fail := n_fail + 1;
    msgs := array_append(msgs, format('D6 FAIL — سعر %s أساس %s', r.daily_rate, r.base_amount));
  end if;

  -- ── D7: الشهر القادم يرى السعر الجديد ────────────────────────────────────
  v_val := app.rented_daily_rate(v_a, (date_trunc('month', (now() at time zone 'Asia/Baghdad')::date) + interval '1 month')::date);
  if v_val = 150000 then
    n_ok := n_ok + 1; msgs := array_append(msgs, format('D7 OK — الشهر القادم يرى %s', v_val));
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D7 FAIL — قرأ %s', v_val));
  end if;

  -- ── D8: الأرضية ──────────────────────────────────────────────────────────
  v_val := app.rented_calc_day_rate(0, 100000, 60000);
  if v_val = 60000 then
    n_ok := n_ok + 1; msgs := array_append(msgs, 'D8 OK — الأرضية ترفع 0 إلى 60,000');
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D8 FAIL — قرأ %s', v_val));
  end if;

  -- ── D10: الجرد يحوّل الآلية إلى وضع الوردية ───────────────────────────────
  v_n := app.rented_daily_rate_sweep(v_month);
  select count(*) into v_n from public.rented_driver_salaries s
   where s.month = v_month and s.salary_mode = 'per_shift' and s.vehicle_id in (v_a, v_b);
  if v_n >= 2 then
    n_ok := n_ok + 1; msgs := array_append(msgs, format('D10 OK — الجرد أنشأ وضع الوردية لـ %s آلية', v_n));
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D10 FAIL — %s صفوف', v_n));
  end if;

  -- ── D9: الوضع الافتراضي per_shift عند عدم تمريره ──────────────────────────
  perform public.rented_salary_save(d_a, v_a, v_prev, null, 0, 'بلا وضع');
  select s.salary_mode into r from public.rented_driver_salaries s
   where s.driver_external_id = d_a and s.vehicle_id = v_a and s.month = v_prev;
  if r.salary_mode = 'per_shift' then
    n_ok := n_ok + 1; msgs := array_append(msgs, 'D9 OK — الوضع الافتراضي وردية (per_shift)');
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D9 FAIL — الوضع %s', r.salary_mode));
  end if;

  -- ── D11: الجرد لا يمسّ شهراً مصروفاً ─────────────────────────────────────
  insert into public.rented_attendance_months (month, status) values (v_prev, 'finance_paid')
  on conflict (month) do update set status = 'finance_paid';
  delete from public.rented_driver_salaries where month = v_prev;
  v_n := app.rented_daily_rate_sweep(v_prev);
  select count(*) into v_n from public.rented_driver_salaries where month = v_prev;
  if v_n = 0 then
    n_ok := n_ok + 1; msgs := array_append(msgs, 'D11 OK — الشهر المصروف لم يُلمس');
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D11 FAIL — أُضيف %s صفاً لشهر مصروف', v_n));
  end if;

  -- ── D13: سبب إلزامي عند الإلغاء ──────────────────────────────────────────
  begin
    perform public.rented_daily_rate_clear(v_a, 'ab');
    n_fail := n_fail + 1; msgs := array_append(msgs, 'D13 FAIL — سبب قصير قُبل');
  exception when others then
    if sqlerrm like '%RENTED_REASON_REQUIRED%' then
      n_ok := n_ok + 1; msgs := array_append(msgs, 'D13 OK — سبب قصير مرفوض');
    else
      n_fail := n_fail + 1; msgs := array_append(msgs, format('D13 FAIL — رمز مختلف: %s', sqlerrm));
    end if;
  end;

  -- ── D14: الإلغاء يعيد الآلية إلى وضعها العادي ────────────────────────────
  -- 843: الإلغاء بتاريخ محدد يمسّ ذلك السعر وحده ويُبقي السابق
  declare v_next date := (date_trunc('month', (now() at time zone 'Asia/Baghdad')::date) + interval '1 month')::date;
  begin
    perform public.rented_daily_rate_clear(v_a, 'إلغاء السعر الجديد', v_next);
    if app.rented_daily_rate(v_a, v_month) = 100000 then
      n_ok := n_ok + 1; msgs := array_append(msgs, 'D14a OK — إلغاء سريان واحد أبقى السعر السابق للشهر الماضي');
    else
      n_fail := n_fail + 1; msgs := array_append(msgs, 'D14a FAIL — ضاع سعر الشهر الماضي');
    end if;
  end;

  perform public.rented_daily_rate_clear(v_a, 'إلغاء تجريبي');
  v_val := app.rented_daily_rate(v_a, v_month);
  if v_val is null then
    n_ok := n_ok + 1; msgs := array_append(msgs, 'D14 OK — بعد الإلغاء لا أجر يومي');
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D14 FAIL — بقي %s', v_val));
  end if;

  -- ── D16: الربط في كتالوج الصلاحيات ───────────────────────────────────────
  select count(*) into v_n from public.permission_write_bindings b
   where b.fn in ('rented_daily_rate_save', 'rented_daily_rate_clear')
     and b.unit_key = 'finance.rented-rates' and b.action = 'edit';
  if v_n = 2 then
    n_ok := n_ok + 1; msgs := array_append(msgs, 'D16 OK — الدالتان مربوطتان بوحدة الأجر اليومي');
  else
    n_fail := n_fail + 1; msgs := array_append(msgs, format('D16 FAIL — %s ربط', v_n));
  end if;

  -- ── النتيجة ──────────────────────────────────────────────────────────────
  if n_fail > 0 then
    raise exception 'DAILY_RATE_TESTS_FAILED: %', array_to_string(msgs, ' | ');
  end if;
  raise notice 'DAILY_RATE_TESTS_PASSED %', n_ok;
  -- لا نرفع استثناء عند النجاح: الاستثناء يُظهر أثراً أحمر. نطبع النتيجة ثم نتراجع.
  raise notice 'DAILY_RATE_TESTS_ALL_PASSED';
end $test$;

-- الاختبار كله داخل معاملة تُتراجَع: لا يترك صفوفاً
rollback;
