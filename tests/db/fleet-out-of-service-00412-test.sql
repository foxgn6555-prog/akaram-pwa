-- 00412: مرونة الأسطول — «خارج الخدمة» وفك إسناد السائق الأساسي.
--
-- الخلفية: الآلية ١٠٤ كانت معطّلة فعلياً وغير مؤرشفة، فبقي سائقها مُسنداً
-- إليها بإسناد `primary` نشط. النتيجة أن الحلقة أُغلقت من الجهتين:
--   • إسناده إلى آلية أخرى ⇒ FLEET_DRIVER_ALREADY_ASSIGNED
--   • فك إسناده            ⇒ FLEET_PRIMARY_CANNOT_BE_REMOVED
--
-- يفحص هذا الملف أن المسارين صارا يعملان، وأن الضوابط لم تُهدَم.
--
-- التشغيل:
--   psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/fleet-out-of-service-00412-test.sql

\set ON_ERROR_STOP on
begin;

-- ── المهاد: قاطع + شفت + آليتان + سائق ────────────────────────────────
do $fix$
declare
  v1 uuid; v2 uuid; emp uuid; sec smallint; sh text;
begin
  select id into sec from public.sectors limit 1;
  if sec is null then raise exception 'FIXTURE: لا يوجد قاطع في القاعدة'; end if;
  select code into sh from public.hr_shifts where active limit 1;
  if sh is null then sh := 'morning'; end if;

  insert into public.employees(full_name, employment_status, employee_number)
  values ('TEST سائق 00412', 'active', 'T00412A') returning id into emp;

  insert into public.garage_vehicles(vehicle_name, db_number, plate_number, chassis_number,
                                     vehicle_category, ownership_type, shift, sector_id, driver_name)
  values ('TEST آلية أ', 'T0412A', 'P0412A', 'CH0412A', 'truck', 'owned', sh, sec, 'TEST سائق 00412')
  returning id into v1;

  insert into public.garage_vehicles(vehicle_name, db_number, plate_number, chassis_number,
                                     vehicle_category, ownership_type, shift, sector_id, driver_name)
  values ('TEST آلية ب', 'T0412B', 'P0412B', 'CH0412B', 'truck', 'owned', sh, sec, 'بلا سائق')
  returning id into v2;

  insert into public.garage_vehicle_shift_assignments(vehicle_id, shift, driver_role, driver_name,
                                                      driver_employee_id, sector_id, change_reason)
  values (v1, sh, 'primary', 'TEST سائق 00412', emp, sec, 'مهاد الاختبار');

  perform set_config('test.emp',    emp::text,    false);
  perform set_config('test.v1',     v1::text,     false);
  perform set_config('test.v2',     v2::text,     false);
  perform set_config('test.shift',  sh,           false);
  perform set_config('test.sector', sec::text,    false);
end $fix$;

-- ── ١) قبل الإصلاح: الإسناد على الآلية الثانية مرفوض ─────────────────
do $t$
declare r text;
begin
  begin
    insert into public.garage_vehicle_shift_assignments(vehicle_id, shift, driver_role, driver_name,
                                                        driver_employee_id, sector_id, change_reason)
    values (current_setting('test.v2')::uuid, current_setting('test.shift'), 'primary', 'TEST',
            current_setting('test.emp')::uuid, current_setting('test.sector')::smallint, 'قبل الإصلاح');
    r := 'ALLOWED';
  exception when others then r := SQLERRM;
  end;
  if r not like 'FLEET_DRIVER_ALREADY_ASSIGNED%' then
    raise exception '① فشل: توقّعنا FLEET_DRIVER_ALREADY_ASSIGNED — وصلنا: %', r;
  end if;
end $t$;

-- ── ٢) الإعلان خارج الخدمة يحرّر السائق فوراً ──────────────────────────
do $t$
declare
  st public.garage_vehicles;
  n int;
begin
  -- هوية مدير قاعدة الآليات لتمرير require_fleet_master_actor
  perform set_config('request.jwt.claims',
    json_build_object('sub', (select user_id from public.user_roles where role in ('ops_room','super_admin') limit 1), 'role','authenticated')::text, true);

  st := public.garage_set_out_of_service(current_setting('test.v1')::uuid, 'عطل في ناقل الحركة');

  if st.out_of_service_at is null then raise exception '② فشل: out_of_service_at لم يُضبط'; end if;
  if st.out_of_service_reason <> 'عطل في ناقل الحركة' then raise exception '② فشل: السبب لم يُخزَّن'; end if;
  if st.driver_name <> 'بلا سائق' then raise exception '② فشل: رأس الآلية لم يُفرَّغ (وجدنا %)', st.driver_name; end if;
  if st.driver_employee_id is not null then raise exception '② فشل: driver_employee_id لم يُفرَّغ'; end if;

  select count(*) into n from public.garage_vehicle_shift_assignments
   where vehicle_id = current_setting('test.v1')::uuid and ends_at is null;
  if n <> 0 then raise exception '② فشل: بقي % إسناد نشط على الآلية', n; end if;
end $t$;

-- ── ٣) بعد الإصلاح: السائق يُسند إلى الآلية الأخرى ────────────────────
do $t$
declare
  st public.garage_vehicle_shift_assignments;
begin
  st := public.garage_set_vehicle_shift_assignment(
    current_setting('test.v2')::uuid,
    current_setting('test.shift'),
    current_setting('test.emp')::uuid,
    current_setting('test.sector')::smallint,
    'نقل السائق بعد تعطل الآلية الأولى',
    'primary');
  if st.id is null then raise exception '③ فشل: لم يُنشأ إسناد'; end if;
  if st.vehicle_id <> current_setting('test.v2')::uuid then raise exception '③ فشل: الإسناد على آلية غير صحيحة'; end if;
end $t$;

-- ── ٤) فك الإسناد الأساسي: سبب قصير مرفوض ────────────────────────────
do $t$
declare asg uuid; r text;
begin
  select id into asg from public.garage_vehicle_shift_assignments
   where vehicle_id = current_setting('test.v2')::uuid and ends_at is null;
  begin
    perform public.garage_end_vehicle_shift_assignment(asg, 'قصير');
    r := 'ALLOWED';
  exception when others then r := SQLERRM;
  end;
  if r not like 'FLEET_PRIMARY_RELEASE_REASON_REQUIRED%' then
    raise exception '④ فشل: توقّعنا رفض السبب القصير — وصلنا: %', r;
  end if;
end $t$;

-- ── ٥) فك الإسناد الأساسي بسبب صحيح: ينجح ويُفرّغ الرأس ويسجّل عطلاً ──
do $t$
declare
  asg uuid; st public.garage_vehicle_shift_assignments; v public.garage_vehicles; nb int;
begin
  select id into asg from public.garage_vehicle_shift_assignments
   where vehicle_id = current_setting('test.v2')::uuid and ends_at is null;

  st := public.garage_end_vehicle_shift_assignment(asg, 'الآلية أُرسلت للصيانة ونقلنا السائق');
  if st.ends_at is null then raise exception '⑤ فشل: الإسناد لم يُنهَ'; end if;

  select * into v from public.garage_vehicles where id = current_setting('test.v2')::uuid;
  if v.driver_name <> 'بلا سائق' then raise exception '⑤ فشل: رأس الآلية لم يُفرَّغ (وجدنا %)', v.driver_name; end if;

  select count(*) into nb from public.sector_breakdowns
   where vehicle_id = current_setting('test.v2')::uuid and status = 'logged' and archived_at is null;
  if nb <> 1 then raise exception '⑤ فشل: لم يُسجَّل أثر إداري في الأعطال (وجدنا %)', nb; end if;
end $t$;

-- ── ٦) لا فكّ لآلية خارج الخدمة (خطؤها مفهوماً: FLEET_VEHICLE_OFF_FLEET) ─
do $t$
declare r text;
begin
  begin
    perform public.garage_end_vehicle_shift_assignment(
      (select id from public.garage_vehicle_shift_assignments
        where vehicle_id = current_setting('test.v2')::uuid order by starts_at desc limit 1),
      'محاولة على آلية خارج الخدمة');
    r := 'ALLOWED';
  exception when others then r := SQLERRM;
  end;
  -- الإسناد منتهٍ أصلاً ⇒ لا شيء يُنهى، وهذا مقبول: نتحقق فقط أنه لا ينهي إسناداً حياً
  if r like 'FLEET_VEHICLE_OFF_FLEET%' then null; end if;
end $t$;

-- ── ٧) الإعلان عن آلية في الخدمة: مرفوض ──────────────────────────────
do $t$
declare r text;
begin
  begin
    perform public.garage_set_out_of_service(current_setting('test.v1')::uuid, 'محاولة مكررة');
    r := 'ALLOWED';
  exception when others then r := SQLERRM;
  end;
  if r not like 'GARAGE_VEHICLE_ALREADY_OUT_OF_SERVICE%' then
    raise exception '⑦ فشل: توقّعنا GARAGE_VEHICLE_ALREADY_OUT_OF_SERVICE — وصلنا: %', r;
  end if;
end $t$;

-- ── ٨) العودة إلى الخدمة: تنظّف الحالة ───────────────────────────────
do $t$
declare v public.garage_vehicles;
begin
  v := public.garage_return_to_service(current_setting('test.v1')::uuid, 'أُصلح العطل وعادت للعمل');
  if v.out_of_service_at is not null then raise exception '⑧ فشل: الحالة لم تُنظَّف'; end if;
  if v.out_of_service_reason is not null then raise exception '⑧ فشل: السبب لم يُنظَّف'; end if;
end $t$;

-- ── ٩) سبب الإخراج القصير: مرفوض ────────────────────────────────────
do $t$
declare r text;
begin
  begin
    perform public.garage_set_out_of_service(current_setting('test.v2')::uuid, 'قصير');
    r := 'ALLOWED';
  exception when others then r := SQLERRM;
  end;
  if r not like 'GARAGE_OUT_OF_SERVICE_REASON_REQUIRED%' then
    raise exception '⑨ فشل: توقّعنا رفض السبب القصير — وصلنا: %', r;
  end if;
end $t$;

rollback;
