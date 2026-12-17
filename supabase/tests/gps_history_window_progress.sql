-- بيانات مستقلة لكل اختبار؛ تُزال كاملةً عند نهاية المعاملة.
begin;
insert into auth.users(id,email) values ('92100000-0000-0000-0000-000000000001','gps-a-ops@example.invalid'), ('92100000-0000-0000-0000-000000000002','gps-a-employee@example.invalid');
insert into public.user_roles(user_id,role) values ('92100000-0000-0000-0000-000000000001','ops_room'), ('92100000-0000-0000-0000-000000000002','employee');
do $$
declare p uuid; d uuid; v uuid;
begin
 select id into p from public.gps_providers where type='vendor_api' limit 1;
 if p is null then raise exception 'GPS_TEST_PROVIDER_MISSING'; end if;
 insert into public.gps_devices(provider_id,external_id,name) values(p,'isolated-gps-a','جهاز اختبار') returning id into d;
 insert into public.garage_vehicles(vehicle_name,db_number,plate_number,chassis_number,image_path,shift,driver_name,sector_id,created_by)
 values('آلية اختبار GPS','GPS-TEST-a','GPS-TEST-a','GPS-TEST-a','test/gps.png','morning','سائق اختبار',1,'92100000-0000-0000-0000-000000000001') returning id into v;
 insert into public.gps_vehicle_bindings(device_id,garage_vehicle_id,match_method) values(d,v,'manual');
 insert into public.garage_departures(vehicle_id,driver_name,shift,sector_id,departed_by,departed_at)
 values(v,'سائق اختبار','morning',1,'92100000-0000-0000-0000-000000000001',now()-interval '1 hour');
end $$;
do $$declare ops uuid:='92100000-0000-0000-0000-000000000001';employee uuid:='92100000-0000-0000-0000-000000000002';dep uuid;n bigint;expected integer;begin
 execute'reset role';select gd.id into dep from public.garage_departures gd join public.gps_vehicle_bindings b on b.garage_vehicle_id=gd.vehicle_id join public.gps_devices d on d.id=b.device_id where d.external_id='isolated-gps-a'order by gd.departed_at desc limit 1;
 select greatest(1,ceil(extract(epoch from(coalesce(returned_at,now())-departed_at))/259200.0)::integer)into expected from public.garage_departures where id=dep;
 perform set_config('role','authenticated',false);perform set_config('request.jwt.claim.sub',ops::text,false);
 select count(*)into n from public.gps_trip_history_windows(dep);if n<>expected then raise exception'GPS_HISTORY_WINDOWS_COUNT_FAIL % %',n,expected;end if;
 if exists(select 1 from public.gps_trip_history_windows(dep)where range_to<=range_from or window_index<0 or status not in('pending','running','success','partial','failed'))then raise exception'GPS_HISTORY_WINDOWS_SHAPE_FAIL';end if;
 perform set_config('request.jwt.claim.sub',employee::text,false);begin perform public.gps_trip_history_windows(dep);raise exception'GPS_HISTORY_WINDOWS_EMPLOYEE_ACCEPTED';exception when others then if sqlerrm='GPS_HISTORY_WINDOWS_EMPLOYEE_ACCEPTED'then raise;end if;if sqlerrm not like'%GPS_FORBIDDEN%'then raise;end if;end;
 raise notice'✅ GPS الجولة 13: تقدم النوافذ/الحالات/الحدود/العزل ناجح';end$$;

rollback;
