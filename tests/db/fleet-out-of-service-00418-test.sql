-- 00418: مرونة الأسطول — «خارج الخدمة» وفك إسناد السائق الأساسي.
--
-- الخلفية: الآلية ١٠٤ كانت معطّلة فعلياً وغير مؤرشفة، فبقي سائقها مُسنداً
-- إليها بإسناد `primary` نشط. النتيجة أن الحلقة أُغلقت من الجهتين:
--   • إسناده إلى آلية أخرى ⇒ FLEET_DRIVER_ALREADY_ASSIGNED
--   • فك إسناده            ⇒ FLEET_PRIMARY_CANNOT_BE_REMOVED
--
-- يفحص هذا الملف أن المسارين صارا يعملان، وأن الضوابط لم تُهدَم.
--
-- التشغيل:
--   psql -d <db> -v ON_ERROR_STOP=1 -f tests/db/fleet-out-of-service-00418-test.sql

\set ON_ERROR_STOP on
begin;

-- ── المهاد: قاطع + شفت + آليتان + سائق ────────────────────────────────
do $fix$
declare
  v1 uuid; v2 uuid; emp uuid; sec smallint; sh text; actor uuid; jt uuid;
begin
  select id into sec from public.sectors limit 1;
  if sec is null then raise exception 'FIXTURE: لا يوجد قاطع في القاعدة'; end if;
  select code into sh from public.hr_shifts where is_active limit 1;
  if sh is null then raise exception 'FIXTURE: لا يوجد شفت نشط — الترحيلات تنشئها'; end if;

  -- المنشئ: مدير قاعدة الآليات (created_by إلزامي بلا افتراضي).
  -- على قاعدة فارغة (CI) لا يوجد مستخدم — ننشئه هنا ليصير الملف مكتفياً بذاته.
  select ur.user_id into actor from public.user_roles ur
   where ur.role in ('ops_room','super_admin') order by ur.role limit 1;
  if actor is null then
    -- pgcrypto غير مضمون في صندوق الاختبار ⇒ نملأ ما هو إلزامي فقط
    insert into auth.users(id, email, created_at)
    values (gen_random_uuid(), 'test-00418@local', now())
    returning id into actor;
    insert into public.user_roles(user_id, role) values (actor, 'ops_room');
  end if;

  -- require_fleet_driver يرفض من ليس مسارُه الوظيفي drives_vehicles
  insert into public.departments(name, code, is_job_title, drives_vehicles)
  values ('TEST سائق', 'T00418JT', true, true)
  on conflict (code) do update set drives_vehicles = true
  returning id into jt;
  if jt is null then
    select id into jt from public.departments where code = 'T00418JT';
  end if;

  insert into public.employees(full_name, employment_status, employee_number, job_title_id)
  values ('TEST سائق 00418', 'active', 'T00418A', jt) returning id into emp;

  -- garage_vehicles: image_path و created_by إلزامية (garage_parent_sector يشتقّه trigger)
  insert into public.garage_vehicles(vehicle_name, db_number, plate_number, chassis_number,
                                     image_path, vehicle_category, ownership_type, shift,
                                     sector_id, driver_name, created_by)
  values ('TEST آلية أ', 'T0418A', 'P0418A', 'CH0418A', 'import/no-photo', 'truck', 'owned', sh,
          sec, 'TEST سائق 00418', actor)
  returning id into v1;

  insert into public.garage_vehicles(vehicle_name, db_number, plate_number, chassis_number,
                                     image_path, vehicle_category, ownership_type, shift,
                                     sector_id, driver_name, created_by)
  values ('TEST آلية ب', 'T0418B', 'P0418B', 'CH0418B', 'import/no-photo', 'truck', 'owned', sh,
          sec, 'بلا سائق', actor)
  returning id into v2;

  insert into public.garage_vehicle_shift_assignments(vehicle_id, shift, driver_role, driver_name,
                                                      driver_employee_id, sector_id, change_reason, created_by)
  values (v1, sh, 'primary', 'TEST سائق 00418', emp, sec, 'مهاد الاختبار', actor);

  perform set_config('test.emp',    emp::text,    false);
  perform set_config('test.actor',  actor::text,  false);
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
                                                        driver_employee_id, sector_id, change_reason, created_by)
    values (current_setting('test.v2')::uuid, current_setting('test.shift'), 'primary', 'TEST',
            current_setting('test.emp')::uuid, current_setting('test.sector')::smallint, 'قبل الإصلاح',
            current_setting('test.actor')::uuid);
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

-- ── ٦) لا فكّ أساسي على آلية خارج الخدمة (FLEET_VEHICLE_OFF_FLEET) ───
--     الآلية أ خرجت من الخدمة في ② ⇒ فكّ إسنادها مرفوض بكودها المفهوم.
do $t$
declare asg uuid; r text;
begin
  insert into public.garage_vehicle_shift_assignments(vehicle_id, shift, driver_role, driver_name,
                                                      driver_employee_id, sector_id, change_reason, created_by)
  values (current_setting('test.v1')::uuid, current_setting('test.shift'), 'primary', 'TEST سائق 00418',
          current_setting('test.emp')::uuid, current_setting('test.sector')::smallint, 'إسناد مؤقت للفحص',
          current_setting('test.actor')::uuid)
  returning id into asg;

  begin
    perform public.garage_end_vehicle_shift_assignment(asg, 'محاولة على آلية خارج الخدمة');
    r := 'ALLOWED';
  exception when others then r := SQLERRM;
  end;

  if r not like 'FLEET_VEHICLE_OFF_FLEET%' then
    raise exception '⑥ فشل: توقّعنا FLEET_VEHICLE_OFF_FLEET — وصلنا: %', r;
  end if;

  -- الإسناد ما زال حياً (لم يُنهَ)
  if not exists (select 1 from public.garage_vehicle_shift_assignments where id = asg and ends_at is null) then
    raise exception '⑥ فشل: الإسناد أُنهي رغم الرفض';
  end if;

  -- تنظيف: نُنهي الإسناد المؤقت مباشرة حتى لا يعطّل ⑦/⑧
  update public.garage_vehicle_shift_assignments set ends_at = now() where id = asg;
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
