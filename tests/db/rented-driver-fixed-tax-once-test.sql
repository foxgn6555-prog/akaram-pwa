-- 20261217000100 — ضريبة ثابتة واحدة لكل سائق خارجي على مجموع آلياته.
-- يغطي التوحيد بين الآليات، بقاء النسبة لكل آلية، رفض الإعدادات المتعارضة، قفل الاعتماد،
-- لقطة ما بعد الدفع، وسجل التدقيق وحرس دوال الكتابة. لا ينشئ موظف HR ولا يقرأ كشف HR.

set client_min_messages = notice;
select set_config('app.dedup_window_seconds', '0', false);

create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('auth.user_id', p::text, false),
         set_config('auth.role', 'authenticated', false),
         set_config('request.jwt.claims', jsonb_build_object('sub', p::text, 'role', 'authenticated')::text, false)
$$;
create or replace function pg_temp.expect_error(p_sql text, p_code text) returns void language plpgsql as $$
declare
  v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then raise exception 'EXPECTED_ERROR_NOT_RAISED: % (wanted %)', p_sql, p_code; end if;
  if position(p_code in v_msg) = 0 then raise exception 'WRONG_ERROR: got % wanted %', v_msg, p_code; end if;
end
$$;

begin;

do $test$
declare
  u_fin uuid := 'e9710000-0000-0000-0000-000000000001';
  u_dep uuid := 'e9710000-0000-0000-0000-000000000002';
  u_ops uuid := 'e9710000-0000-0000-0000-000000000003';
  v_a uuid := 'e971a000-0000-0000-0000-000000000001';
  v_b uuid := 'e971a000-0000-0000-0000-000000000002';
  d_a uuid := 'e971b000-0000-0000-0000-000000000001';
  v_month date := date '2025-05-01';
  v_idle_month date := date '2025-06-01';
  v_day date := date '2025-05-10';
  v_base numeric;
  v_tax numeric;
  v_net numeric;
  v_values numeric[];
  v_snapshot jsonb;
  v_sheet jsonb;
  v_status text;
  v_conflict boolean;
  v_n int;
begin
  insert into auth.users (id, email) values
    (u_fin, 'fixed-tax-fin@t.iq'),
    (u_dep, 'fixed-tax-dep@t.iq'),
    (u_ops, 'fixed-tax-ops@t.iq')
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values
    (u_fin, 'finance_officer'),
    (u_dep, 'deputy_director'),
    (u_ops, 'ops_room')
  on conflict do nothing;

  insert into public.garage_vehicles
    (id, vehicle_name, db_number, plate_number, chassis_number, image_path, driver_name, shift,
     sector_id, garage_parent_sector, vehicle_category, ownership_type, lessor_name, created_by)
  values
    (v_a, 'كابسة ضريبة 1', 'DB-FT1', 'P-FT1', 'CH-FT001', 'g/ft1.jpg', 'سائق خارجي', 'morning',
     3, 'karrada', 'compactor_large', 'rented', 'شركة الاختبار', u_ops),
    (v_b, 'كابسة ضريبة 2', 'DB-FT2', 'P-FT2', 'CH-FT002', 'g/ft2.jpg', 'سائق خارجي', 'evening',
     3, 'karrada', 'compactor_large', 'rented', 'شركة الاختبار', u_ops)
  on conflict (id) do nothing;

  insert into public.station_external_drivers (id, full_name, contractor_name, active, created_at)
  values (d_a, 'سائق خارجي متعدد الآليات', 'شركة الاختبار', true, now())
  on conflict (id) do nothing;

  -- سجل خارجي فقط؛ لا يُنشأ أي موظف أو راتب HR.
  insert into public.rented_attendance_days
    (driver_external_id, vehicle_id, day, status, departures_count, source)
  values
    (d_a, v_a, v_day, 'present', 1, 'sync'),
    (d_a, v_b, v_day, 'present', 1, 'sync')
  on conflict (driver_external_id, vehicle_id, day) do nothing;

  perform pg_temp.as_user(u_fin);
  perform public.rented_rates_save(v_month, 25000, null, 0, 0, 40000, null, 0, 0, 'سعر اختبار الثابت');
  perform public.rented_salary_save(d_a, v_a, v_month, 'daily', 30000, 'أساسي الآلية الأولى');
  perform public.rented_salary_save(d_a, v_b, v_month, 'daily', 40000, 'أساسي الآلية الثانية');

  -- القيمة نفسها على آليتين: تُخصم مرة واحدة من 70,000 لا مرتين،
  -- ويُوزَّع الخصم على السطرين (30,000 + 20,000).
  perform pg_temp.as_user(u_dep);
  perform public.rented_tax_save(v_a, 'fixed', 50000, 'ثابت موحد للاختبار');
  perform public.rented_tax_save(v_b, 'fixed', 50000, 'ثابت موحد للاختبار');

  select sum(base_amount), sum(tax_amount), sum(net_amount)
    into v_base, v_tax, v_net
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_base <> 70000 or v_tax <> 50000 or v_net <> 20000 then
    raise exception 'FIXED_ONCE: base/tax/net=%/%/% (wanted 70000/50000/20000)', v_base, v_tax, v_net;
  end if;
  select array_agg(tax_amount order by vehicle_id)
    into v_values
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_values <> array[30000::numeric, 20000::numeric] then
    raise exception 'FIXED_ALLOCATION: per-vehicle amounts=% (wanted {30000,20000})', v_values;
  end if;
  if exists (select 1 from app.rented_settlement_rows(v_month) where driver_external_id = d_a and fixed_tax_conflict) then
    raise exception 'FIXED_MATCHING_VALUES_WRONGLY_CONFLICT';
  end if;

  -- السلوك المنشور يطبق الضريبة الشهرية المضبوطة حتى إن لم يحضر السائق؛ لا تغيّره عملية التوحيد.
  perform pg_temp.as_user(u_fin);
  perform public.rented_salary_save(d_a, v_a, v_idle_month, 'daily', 30000, 'راتب بلا حضور');
  perform public.rented_salary_save(d_a, v_b, v_idle_month, 'daily', 40000, 'راتب بلا حضور');
  perform pg_temp.as_user(u_dep);
  select sum(base_amount), sum(tax_amount), sum(net_amount)
    into v_base, v_tax, v_net
    from app.rented_settlement_rows(v_idle_month)
   where driver_external_id = d_a;
  if v_base <> 0 or v_tax <> 50000 or v_net <> 0 then
    raise exception 'FIXED_NO_ATTENDANCE: base/tax/net=%/%/% (wanted 0/50000/0)', v_base, v_tax, v_net;
  end if;

  -- لا تُخفّض قيمة الضريبة الثابتة إذا تجاوزت مجموع الأساسي؛ الصافي يظل صفراً كما في السلوك القديم.
  perform pg_temp.as_user(u_fin);
  perform public.rented_salary_save(d_a, v_a, v_month, 'daily', 10000, 'أساسي أقل من الضريبة');
  perform public.rented_salary_save(d_a, v_b, v_month, 'daily', 15000, 'أساسي أقل من الضريبة');
  perform pg_temp.as_user(u_dep);
  select sum(base_amount), sum(tax_amount), sum(net_amount)
    into v_base, v_tax, v_net
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_base <> 25000 or v_tax <> 50000 or v_net <> 0 then
    raise exception 'FIXED_EXCEEDS_BASE: base/tax/net=%/%/% (wanted 25000/50000/0)', v_base, v_tax, v_net;
  end if;
  perform pg_temp.as_user(u_fin);
  perform public.rented_salary_save(d_a, v_a, v_month, 'daily', 30000, 'استعادة الأساسي للاختبار');
  perform public.rented_salary_save(d_a, v_b, v_month, 'daily', 40000, 'استعادة الأساسي للاختبار');
  perform pg_temp.as_user(u_dep);

  -- النسبة لا تتغير: 10٪ من 30,000 + 20٪ من 40,000 = 11,000.
  perform public.rented_tax_save(v_a, 'percent', 10, 'نسبة الآلية الأولى');
  perform public.rented_tax_save(v_b, 'percent', 20, 'نسبة الآلية الثانية');
  select sum(base_amount), sum(tax_amount), sum(net_amount)
    into v_base, v_tax, v_net
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_base <> 70000 or v_tax <> 11000 or v_net <> 59000 then
    raise exception 'PERCENT_UNCHANGED: base/tax/net=%/%/% (wanted 70000/11000/59000)', v_base, v_tax, v_net;
  end if;

  -- اختلاف الثابت على آليتين عاملتين حالة مراجعة، ولا يُختار مبلغ اعتباطي.
  perform public.rented_tax_save(v_a, 'fixed', 50000, 'قيمة أولى لاختبار التعارض');
  perform public.rented_tax_save(v_b, 'fixed', 70000, 'قيمة ثانية لاختبار التعارض');
  select bool_and(fixed_tax_conflict), min(cardinality(fixed_tax_values))
    into v_conflict, v_n
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_conflict is not true or v_n <> 2 then
    raise exception 'CONFLICT_FLAG: bool/cardinality=%/% (wanted true/2)', v_conflict, v_n;
  end if;
  select fixed_tax_values into v_values
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a
   limit 1;
  if v_values <> array[50000::numeric, 70000::numeric] then
    raise exception 'CONFLICT_VALUES: got %', v_values;
  end if;
  select sum(tax_amount), sum(net_amount) into v_tax, v_net
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_tax <> 0 or v_net <> 70000 then
    raise exception 'CONFLICT_FAIL_CLOSED: tax/net=%/% (wanted 0/70000)', v_tax, v_net;
  end if;

  insert into public.rented_attendance_months (month, status) values (v_month, 'draft')
  on conflict (month) do nothing;
  perform pg_temp.as_user(u_dep);
  perform pg_temp.expect_error(
    format('select public.rented_month_decide_deputy(%L,true,null)', v_month),
    'RENTED_TAX_FIXED_CONFLICT');
  select status into v_status from public.rented_attendance_months where month = v_month;
  if v_status <> 'draft' then raise exception 'CONFLICT_APPROVED: status=%', v_status; end if;

  -- توحيد الإعداد يحلّ التعارض؛ الاعتماد يمرّ.
  perform public.rented_tax_save(v_b, 'fixed', 50000, 'توحيد مبلغ السائق');
  perform public.rented_month_decide_deputy(v_month, true, 'مبالغ ثابتة موحدة');

  -- إذا عاد التعارض بعد الاعتماد، يجب أن يوقف حارس قاعدة البيانات الصرف أيضاً.
  perform pg_temp.as_user(u_dep);
  perform public.rented_tax_save(v_b, 'fixed', 70000, 'إعادة تعارض قبل الصرف');
  perform pg_temp.as_user(u_fin);
  perform pg_temp.expect_error(
    format('select public.rented_month_pay(%L,%L)', v_month, 'محاولة صرف مع تعارض'),
    'RENTED_TAX_FIXED_CONFLICT');
  select status into v_status
    from public.rented_attendance_months where month = v_month;
  if v_status <> 'deputy_approved'
     or exists (select 1 from private.rented_attendance_settlement_snapshots where month = v_month) then
    raise exception 'CONFLICT_PAID: status/snapshot_exists=%/%', v_status,
      exists (select 1 from private.rented_attendance_settlement_snapshots where month = v_month);
  end if;

  -- إعادة التوحيد تسمح بالصرف وتُنشئ اللقطة في معاملة الدفع.
  perform pg_temp.as_user(u_dep);
  perform public.rented_tax_save(v_b, 'fixed', 50000, 'إعادة توحيد قبل الصرف');
  perform pg_temp.as_user(u_fin);
  perform public.rented_month_pay(v_month, 'صرف اختبار الثابت مرة واحدة');

  select s.snapshot into v_snapshot
    from private.rented_attendance_settlement_snapshots s
    join public.rented_attendance_months m using (month)
   where s.month = v_month and m.status = 'finance_paid';
  if v_snapshot is null
     or (v_snapshot->'totals'->>'tax')::numeric <> 50000
     or (v_snapshot->'totals'->>'net')::numeric <> 20000 then
    raise exception 'PAYMENT_SNAPSHOT: %', v_snapshot;
  end if;

  -- تغيير الإعداد بعد الدفع لا يعيد تسعير كشف الشهر المدفوع.
  perform pg_temp.as_user(u_dep);
  perform public.rented_tax_save(v_a, 'fixed', 10000, 'تغيير بعد الدفع');
  perform public.rented_tax_save(v_b, 'fixed', 10000, 'تغيير بعد الدفع');
  perform pg_temp.as_user(u_fin);
  select public.rented_payroll_sheet(v_month) into v_sheet;
  if v_sheet->>'fixed_tax_policy' <> 'driver_monthly_once'
     or (v_sheet->'totals'->>'tax')::numeric <> 50000
     or (v_sheet->'totals'->>'net')::numeric <> 20000
     or (v_sheet->'month_row' ? 'settlement_snapshot') then
    raise exception 'PAID_SHEET_NOT_FROZEN: %', v_sheet;
  end if;
  select sum(tax_amount) into v_tax
    from app.rented_settlement_rows(v_month)
   where driver_external_id = d_a;
  if v_tax <> 10000 then raise exception 'LIVE_TAX_FIXTURE: got %', v_tax; end if;

  -- لقطة الرواتب لا تُمنح مباشرةً لأي API role؛ تُقرأ فقط عبر RPC المالية المقيّد بالدور.
  if has_schema_privilege('authenticated', 'private', 'usage')
     or has_schema_privilege('service_role', 'private', 'usage')
     or has_table_privilege('authenticated', 'private.rented_attendance_settlement_snapshots', 'select')
     or has_table_privilege('service_role', 'private.rented_attendance_settlement_snapshots', 'select') then
    raise exception 'SETTLEMENT_SNAPSHOT_DIRECT_ACCESS_GRANTED';
  end if;

  -- التحقق من حرس صلاحيات الكتابة بعد تسجيل الدوال المؤجرة في الكتالوج.
  if exists (select 1 from app.write_guard_audit() where left(fn, 7) = 'rented_' and not guarded) then
    raise exception 'RENTED_WRITE_GUARD_MISSING';
  end if;
  if not exists (select 1 from public.rented_attendance_audit where entity = 'month' and action = 'deputy_approve' and entity_id = '2025-05')
     or not exists (select 1 from public.rented_attendance_audit where entity = 'month' and action = 'finance_pay' and entity_id = '2025-05')
     or (select count(*) from public.rented_attendance_audit where entity = 'tax' and entity_id in (v_a::text, v_b::text) and action = 'save') < 7 then
    raise exception 'AUDIT_MISSING: tax/approval/payment audit was not retained';
  end if;

  perform pg_temp.as_user(u_ops);
  perform pg_temp.expect_error(
    format('select public.rented_tax_save(%L,''fixed'',1000,''منع بلا صلاحية'')', v_a),
    'PERMISSION_DENIED');

  raise notice '✔ ضريبة الثابت مرة واحدة، النسبة محفوظة، التعارض مرفوض، لقطة الصرف والتدقيق وحرس الصلاحيات نجحت';
end
$test$;

rollback;
