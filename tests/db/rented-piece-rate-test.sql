-- 20261203000800–0820 — اختبار أجر الشحنة والوردية
--
-- يغطي ما طلبه المستخدم بالحرف:
--   K1  شحنتان بسعر 25,000 = 50,000 (المثال الذي ذكره)
--   K2  شحنة مجانية تُطرح قبل الضرب
--   K3  الشحنة الإضافية بسعرها المستقل
--   K4  أرضية المستحق ترفع الصافي
--   K5  الجسر: كل زيارة مكتملة الوزن في المحطة = شحنة واحدة في كشف الحضور
--   K6  الوزن لا يؤثر على العدد (شحنة خفيفة = شحنة) — قرار (أ)
--   K7  زيارة بلا اكتمال وزن لا تُحتسب
--   K8  الأجر بالوردية للآلية التي لا تذهب للمحطة
--   K9  تجاوز السعر لكل آلية يتقدّم على السعر العام
--   K10 أجر السائق الخاص يتقدّم على السعر العام
--   K11 التعديل اليدوي محميّ من الطمس بالمزامنة
--   K12 رفع الحماية يعيد الرقم الآلي
--   K13 الضريبة تُخصم من مستحق الشحنة
--   K14 تغيير السعر لا يمسّ شهراً ماضياً (نطاق السريان)
--   K15 آلية بلا شحنات = صفر (قرار المستخدم)

begin;
select set_config('app.dedup_window_seconds', '0', true);
do $test$
declare
  u_fin uuid := 'e9400000-0000-0000-0000-000000000001';
  u_ops uuid := 'e9400000-0000-0000-0000-000000000002';
  u_dep uuid := 'e9400000-0000-0000-0000-000000000003';
  v_a   uuid := 'e940a000-0000-0000-0000-000000000001';  -- كابسة مؤجرة (شحنات)
  v_b   uuid := 'e940a000-0000-0000-0000-000000000002';  -- شفل مؤجر (ورديات) — لا يذهب للمحطة
  d_a   uuid := 'e940b000-0000-0000-0000-000000000001';
  d_b   uuid := 'e940b000-0000-0000-0000-000000000002';
  v_day date;
  v_month date;
  l1 uuid; l2 uuid; l3 uuid;
  n int; v numeric; t text; r record;
begin
  -- ── تهيئة ────────────────────────────────────────────────────────────────
  insert into auth.users (id, email) values
    (u_fin, 'pr-fin@t.iq'), (u_ops, 'pr-ops@t.iq'), (u_dep, 'pr-dep@t.iq')
    on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values
    (u_fin, 'finance_officer'), (u_ops, 'ops_room'), (u_dep, 'deputy_director')
    on conflict do nothing;

  insert into public.garage_vehicles
    (id, vehicle_name, db_number, plate_number, chassis_number, image_path, driver_name, shift,
     sector_id, garage_parent_sector, vehicle_category, ownership_type, lessor_name, created_by)
  values
    (v_a, 'كابسة مؤجرة شحنات', 'DB-PR1', 'P-PR1', 'CH-PR001', 'g/pr1.jpg', 'سائق شحنات', 'morning',
     3, 'karrada', 'compactor_large', 'rented', 'شركة أ', u_ops),
    (v_b, 'شفل مؤجر ورديات',   'DB-PR2', 'P-PR2', 'CH-PR002', 'g/pr2.jpg', 'سائق شفل',   'morning',
     3, 'karrada', 'shovel',          'rented', 'شركة ب', u_ops)
  on conflict (id) do nothing;

  insert into public.station_external_drivers (id, full_name, contractor_name, active, created_at)
  values (d_a, 'سائق شحنات', 'شركة أ', true, now()),
         (d_b, 'سائق شفل',   'شركة ب', true, now())
  on conflict (id) do nothing;

  -- يوم ماضٍ ثابت، وشهره
  v_day   := (now() at time zone 'Asia/Baghdad')::date - 5;
  v_month := date_trunc('month', v_day)::date;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_fin, 'role', 'authenticated')::text, true);
  perform set_config('auth.user_id', u_fin::text, true);

  -- ══ K1/K2/K3/K4: الحاسبة الصافية ═══════════════════════════════════════
  v := app.rented_calc_piece_pay(2, 25000, null, 0, 0);
  if v <> 50000 then raise exception 'K1: شحنتان × 25000 = 50000؟ وُجد %', v; end if;

  v := app.rented_calc_piece_pay(2, 25000, null, 2, 0);
  if v <> 0 then raise exception 'K2: شحنتان مجانيتان = 0؟ وُجد %', v; end if;

  v := app.rented_calc_piece_pay(3, 25000, 30000, 0, 0);
  if v <> 85000 then raise exception 'K3: 25000+30000+30000 = 85000؟ وُجد %', v; end if;

  v := app.rented_calc_piece_pay(1, 10000, null, 0, 40000);
  if v <> 40000 then raise exception 'K4: الأرضية 40000؟ وُجد %', v; end if;

  -- ══ سعر عام: 25,000 للشحنة · 40,000 للوردية ═════════════════════════════
  perform public.rented_rates_save(
    v_month, 25000, null, 0, 0, 40000, null, 0, 0, 'سعر الاختبار');
  v := (select shipment_price from public.rented_shipment_rates where effective_from = v_month);
  if v <> 25000 then raise exception 'RATE: السعر لم يُحفظ — وُجد %', v; end if;

  -- ══ انطلاقات: v_a مع إسناد، v_b مع إسناد ══════════════════════════════
  insert into public.garage_vehicle_shift_assignments
    (vehicle_id, shift, driver_role, driver_name, driver_external_id, sector_id, starts_at, created_by)
  values (v_a, 'morning', 'primary', 'سائق شحنات', d_a, 3, v_day::timestamptz, u_ops),
         (v_b, 'morning', 'primary', 'سائق شفل',   d_b, 3, v_day::timestamptz, u_ops)
  on conflict do nothing;

  insert into public.garage_departures
    (vehicle_id, driver_name, shift, sector_id, departed_at, returned_at, departed_by, returned_by, driver_external_id)
  values (v_a, 'سائق شحنات', 'morning', 3,
          (v_day + time '06:00') at time zone 'Asia/Baghdad', (v_day + time '08:00') at time zone 'Asia/Baghdad', u_ops, u_ops, d_a),
         (v_b, 'سائق شفل', 'morning', 3,
          (v_day + time '06:00') at time zone 'Asia/Baghdad', (v_day + time '08:00') at time zone 'Asia/Baghdad', u_ops, u_ops, d_b);

  n := app.rented_attendance_sync_day(v_day);
  if n = 0 then raise exception 'K5: المزامنة لم تُنشئ صفوفاً'; end if;

  -- ══ K5/K6/K7: الجسر من المحطة ═════════════════════════════════════════
  -- انطلاقة v_a: ثلاث زيارات للمحطة، اثنتان مكتملتان (وزن مختلف) وواحدة بلا اكتمال
  insert into public.vehicle_trip_legs (id, departure_id, sequence_no, origin_type, destination_type, departed_at, departed_by, arrived_at)
  select gen_random_uuid(), d.id, 1, 'work_site', 'transfer_station',
         (v_day + time '07:00') at time zone 'Asia/Baghdad', u_ops,
         (v_day + time '07:30') at time zone 'Asia/Baghdad'
    from public.garage_departures d where d.vehicle_id = v_a and d.driver_external_id = d_a
   returning id into l1;

  -- زيارة ثانية: نُنشئ انطلاقة أخرى لنفس الآلية (تمثّل شحنة ثانية)
  insert into public.garage_departures
    (vehicle_id, driver_name, shift, sector_id, departed_at, returned_at, departed_by, returned_by, driver_external_id)
  values (v_a, 'سائق شحنات', 'morning', 3,
          (v_day + time '11:00') at time zone 'Asia/Baghdad', (v_day + time '12:00') at time zone 'Asia/Baghdad', u_ops, u_ops, d_a);

  insert into public.vehicle_trip_legs (id, departure_id, sequence_no, origin_type, destination_type, departed_at, departed_by, arrived_at)
  select gen_random_uuid(), d.id, 1, 'work_site', 'transfer_station',
         (v_day + time '11:10') at time zone 'Asia/Baghdad', u_ops,
         (v_day + time '11:40') at time zone 'Asia/Baghdad'
    from public.garage_departures d
   where d.vehicle_id = v_a and d.driver_external_id = d_a
     and (d.departed_at at time zone 'Asia/Baghdad')::time = time '11:00'
   returning id into l2;

  -- زيارة ثالثة بلا اكتمال وزن
  insert into public.garage_departures
    (vehicle_id, driver_name, shift, sector_id, departed_at, returned_at, departed_by, returned_by, driver_external_id)
  values (v_a, 'سائق شحنات', 'morning', 3,
          (v_day + time '15:00') at time zone 'Asia/Baghdad', (v_day + time '16:00') at time zone 'Asia/Baghdad', u_ops, u_ops, d_a);
  insert into public.vehicle_trip_legs (id, departure_id, sequence_no, origin_type, destination_type, departed_at, departed_by, arrived_at)
  select gen_random_uuid(), d.id, 1, 'work_site', 'transfer_station',
         (v_day + time '15:10') at time zone 'Asia/Baghdad', u_ops,
         (v_day + time '15:40') at time zone 'Asia/Baghdad'
    from public.garage_departures d
   where d.vehicle_id = v_a and d.driver_external_id = d_a
     and (d.departed_at at time zone 'Asia/Baghdad')::time = time '15:00'
   returning id into l3;

  -- شحنة 1: وزن كبير. شحنة 2: وزن صغير جداً — العدد لا يتأثر بالوزن (K6)
  insert into public.ts_visit_weighing_steps (visit_leg_id, weight_tons, destination, vehicle_kind, completed_at)
  values (l1, 7.50, 'transfer_station', 'compactor_large',
          (v_day + time '07:50') at time zone 'Asia/Baghdad'),
         (l2, 0.50, 'transfer_station', 'compactor_large',
          (v_day + time '12:00') at time zone 'Asia/Baghdad');
  -- l3 tبقى بلا completed_at

  -- المشغّل يجب أن يكون حدّث الشحنة تلقائياً
  select shipments_counted, tons_discharged, trips_count into r
    from public.rented_attendance_days
   where driver_external_id = d_a and vehicle_id = v_a and day = v_day;
  if r.shipments_counted <> 2 then
    raise exception 'K5: الشحنات المحتسبة يجب أن تكون 2 (وزن 7.5 + 0.5، والثالثة بلا اكتمال)، وُجد %', r.shipments_counted;
  end if;
  if r.tons_discharged <> 8.00 then
    raise exception 'K5: الطن يجب أن يكون 8.00، وُجد %', r.tons_discharged;
  end if;
  if r.trips_count <> 2 then
    raise exception 'K5: trips_count يجب أن يطابق 2، وُجد %', r.trips_count;
  end if;
  -- K7: الزيارة الثالثة غير المكتملة لم تُحتسب (العدد 2 لا 3) — مؤكد أعلاه

  -- K6 صريحاً: شحنة 0.5 طن احتُسبت كاملة
  if not exists (select 1 from public.ts_visit_weighing_steps where visit_leg_id = l2 and weight_tons = 0.50) then
    raise exception 'K6: شحنة الوزن الصغير لم تُسجَّل';
  end if;

  -- ══ K15: v_b لا تذهب للمحطة ⇒ صفر شحنات ════════════════════════════════
  select shipments_counted into v from public.rented_attendance_days
   where driver_external_id = d_b and vehicle_id = v_b and day = v_day;
  if coalesce(v, -1) <> 0 then
    raise exception 'K15: آلية بلا شحنات يجب أن تكون صفراً، وُجد %', v;
  end if;

  -- ══ K8/K9/K10: الكشف — أوضاع الأجر ═════════════════════════════════════
  -- v_a: أجر بالشحنة، سعر السائق الخاص 26,000 ⇒ 2 × 26,000 = 52,000
  perform public.rented_salary_save(d_a, v_a, v_month, 'per_shipment', 26000, 'اختبار');
  -- v_b: أجر بالوردية بسعر السائق 45,000 ⇒ 1 × 45,000
  perform public.rented_salary_save(d_b, v_b, v_month, 'per_shift', 45000, 'اختبار');

  select base_amount, net_amount, shipments_counted, shifts_counted, piece_amount into r
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a and vehicle_id = v_a;
  if r.base_amount <> 52000 then
    raise exception 'K10: أجر السائق الخاص 26000×2 = 52000؟ وُجد %', r.base_amount;
  end if;
  if r.shipments_counted <> 2 then raise exception 'K10: الشحنات في الكشف يجب أن تكون 2، وُجد %', r.shipments_counted; end if;

  select base_amount, shifts_counted into r
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_b and vehicle_id = v_b;
  if r.base_amount <> 45000 then
    raise exception 'K8: الوردية 45000؟ وُجد %', r.base_amount;
  end if;
  if r.shifts_counted <> 1 then
    raise exception 'K8: الورديات يجب أن تكون 1، وُجد %', r.shifts_counted;
  end if;

  -- ══ K9: تجاوز الآلية يتقدّم على السعر العام ═════════════════════════════
  -- نُلغي سعر السائق الخاص (مبلغ صفر = سعر المالية العام) لتعود المقارنة للسعر العام/التجاوز.
  perform public.rented_salary_save(d_a, v_a, v_month, 'per_shipment', 0, 'بدون سعر خاص — سعر المالية العام');
  -- الآن السعر يأتي من العام (25,000) ⇒ 50,000
  select base_amount into r from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a and vehicle_id = v_a;
  if r.base_amount <> 50000 then
    raise exception 'K9أ: السعر العام 25000×2 = 50000؟ وُجد %', r.base_amount;
  end if;

  -- تجاوز الآلية إلى 30,000 ⇒ 60,000
  perform public.rented_vehicle_rate_save(v_a, 30000, null, null, null, null, null, null, null, 'تجاوز الآلية');
  select base_amount into r from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a and vehicle_id = v_a;
  if r.base_amount <> 60000 then
    raise exception 'K9ب: تجاوز الآلية 30000×2 = 60000؟ وُجد %', r.base_amount;
  end if;

  -- ══ K13: الضريبة تُخصم من مستحق الشحنة ═════════════════════════════════
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_dep, 'role', 'authenticated')::text, true);
  perform set_config('auth.user_id', u_dep::text, true);
  insert into public.rented_vehicle_taxes (vehicle_id, mode, fixed_amount, reason, set_by)
  values (v_a, 'fixed', 5000, 'ضريبة اختبار', u_dep)
  on conflict (vehicle_id) do update set mode = 'fixed', fixed_amount = 5000;

  select base_amount, tax_amount, net_amount into r
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a and vehicle_id = v_a;
  if r.base_amount <> 60000 then raise exception 'K13: الأساسي 60000؟ وُجد %', r.base_amount; end if;
  if r.tax_amount <> 5000 then raise exception 'K13: الضريبة 5000؟ وُجد %', r.tax_amount; end if;
  if r.net_amount <> 55000 then raise exception 'K13: الصافي 55000؟ وُجد %', r.net_amount; end if;

  -- ══ K11: التعديل اليدوي محميّ من الطمس ═════════════════════════════════
  perform set_config('request.jwt.claims',
    json_build_object('sub', u_ops, 'role', 'authenticated')::text, true);
  perform set_config('auth.user_id', u_ops::text, true);
  perform public.rented_day_units_set(d_a, v_a, v_day, 3, 1, 'شحنة ورقية إضافية');
  select shipments_counted, shipment_manual_override into r
    from public.rented_attendance_days
   where driver_external_id = d_a and vehicle_id = v_a and day = v_day;
  if r.shipments_counted <> 3 then raise exception 'K11: التعديل إلى 3؟ وُجد %', r.shipments_counted; end if;
  if not r.shipment_manual_override then raise exception 'K11: علم الحماية لم يُضبط'; end if;

  -- المزامنة يجب ألّا تُغيّر 3 (المحطة فيها 2)
  perform app.rented_attendance_sync_station(v_day);
  select shipments_counted into v from public.rented_attendance_days
   where driver_external_id = d_a and vehicle_id = v_a and day = v_day;
  if v <> 3 then raise exception 'K11: المزامنة طمست التعديل اليدوي (3 صار %)', v; end if;

  -- ══ K12: رفع الحماية يعيد الرقم الآلي (2) ══════════════════════════════
  perform public.rented_day_units_release(d_a, v_a, v_day, 'تصحيح بعد مراجعة');
  select shipments_counted, shipment_manual_override into r
    from public.rented_attendance_days
   where driver_external_id = d_a and vehicle_id = v_a and day = v_day;
  if r.shipments_counted <> 2 then
    raise exception 'K12: بعد رفع الحماية يجب أن تعود 2، وُجد %', r.shipments_counted;
  end if;
  if r.shipment_manual_override then raise exception 'K12: علم الحماية لم يُرفع'; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', u_fin, 'role', 'authenticated')::text, true);
  perform set_config('auth.user_id', u_fin::text, true);

  -- ══ K14: تغيير السعر لا يمسّ شهراً ماضياً ══════════════════════════════
  -- سعر جديد يسري من الشهر القادم — يجب ألّا يغيّر حساب شهرنا
  perform public.rented_rates_save((v_month + interval '1 month')::date, 99000, null, 0, 0, 99000, null, 0, 0, 'سعر الشهر القادم');
  select base_amount into r from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a and vehicle_id = v_a;
  if r.base_amount <> 60000 then
    raise exception 'K14: السعر الجديد أثّر على الشهر الماضي (60000 صار %)', r.base_amount;
  end if;

  -- سعر الشهر القادم فعّال للشهر القادم
  select count(*) into n from public.rented_shipment_rates
   where effective_from = (v_month + interval '1 month')::date and shipment_price = 99000;
  if n <> 1 then raise exception 'K14: سعر الشهر القادم لم يُحفظ'; end if;

  -- The runner treats every raised exception as failure; keep this completion marker non-fatal.
  raise notice 'PIECE_RATE_TESTS_PASSED';
end $test$;

rollback;
