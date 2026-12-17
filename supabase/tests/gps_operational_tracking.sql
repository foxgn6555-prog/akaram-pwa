-- بيانات الاختبار مستقلة ولا تترك أثراً في القاعدة.
begin;
insert into auth.users(id,email) values
 ('92100000-0000-0000-0000-000000000005','gps-tracking-ops@example.invalid'),
 ('92100000-0000-0000-0000-000000000006','gps-tracking-employee@example.invalid');
insert into public.user_roles(user_id,role) values
 ('92100000-0000-0000-0000-000000000005','ops_room'),
 ('92100000-0000-0000-0000-000000000006','employee');
do $$
declare p uuid; d uuid; v uuid;
begin
 select id into p from public.gps_providers where type='vendor_api' limit 1;
 if p is null then raise exception 'GPS_TEST_PROVIDER_MISSING'; end if;
 insert into public.gps_devices(provider_id,external_id,name,online_status)
 values(p,'isolated-gps-tracking','جهاز اختبار','online') returning id into d;
 insert into public.gps_device_positions(device_id,latitude,longitude,speed,fix_time)
 values(d,33.31,44.36,0,now());
 insert into public.garage_vehicles(vehicle_name,db_number,plate_number,chassis_number,image_path,shift,driver_name,sector_id,created_by)
 values('آلية اختبار GPS','GPS-TRACKING','GPS-TRACKING','GPS-TRACKING','test/gps.png','morning','سائق GPS',1,'92100000-0000-0000-0000-000000000005') returning id into v;
 insert into public.gps_vehicle_bindings(device_id,garage_vehicle_id,match_method) values(d,v,'manual');
end $$;
do $$declare ops uuid:='92100000-0000-0000-0000-000000000005';gid uuid;vid uuid;pid uuid;zid uuid;dep uuid;n bigint;status text;begin
 select d.id,d.provider_id,b.garage_vehicle_id into gid,pid,vid from public.gps_devices d join public.gps_vehicle_bindings b on b.device_id=d.id where d.external_id='isolated-gps-tracking';
 perform set_config('role','service_role',false);
 update public.gps_devices set sensors='[{"name":"ACC","value":"ON"}]' where id=gid;
 update public.gps_device_positions set speed=0,latitude=33.31,longitude=44.36,fix_time=now() where device_id=gid;
 insert into public.gps_device_position_history(device_id,latitude,longitude,speed,fix_time,raw_data)values(gid,33.31,44.36,0,now(),'{"sensors":[{"name":"ACC","value":"ON"}]}');
 insert into public.gps_geofences(provider_id,external_id,name,source,polygon)values(pid,'test-zone','منطقة الاختبار','platform','[{"lat":33.30,"lng":44.35},{"lat":33.30,"lng":44.37},{"lat":33.32,"lng":44.37},{"lat":33.32,"lng":44.35}]')returning id into zid;
 insert into public.garage_departures(vehicle_id,driver_name,shift,sector_id,departed_by)values(vid,'سائق GPS','morning',1,ops)returning id into dep;
 execute'reset role';perform set_config('role','authenticated',false);perform set_config('request.jwt.claim.sub',ops::text,false);
 perform public.gps_assign_vehicle_geofence(vid,zid);select count(*)into n from public.gps_lvn_geofences(vid)where is_assigned;if n<>1 then raise exception'GPS_ZONE_ASSIGNMENT_LIST_FAIL';end if;
 select operational_status into status from public.gps_lvn_devices_v2(null,null,'idle',null,null,null,null,'active','inside',50,0)where id=gid;
 if status is distinct from 'idle'then raise exception'GPS_IDLE_ENGINE_STATUS_FAIL';end if;
 select count(*)into n from public.gps_lvn_route(gid,(now()at time zone'Asia/Baghdad')::date);if n<1 then raise exception'GPS_ROUTE_HISTORY_FAIL';end if;
 select count(*)into n from public.gps_lvn_trip_history((now()at time zone'Asia/Baghdad')::date,(now()at time zone'Asia/Baghdad')::date)where departure_id=dep and gps_points>0;if n<>1 then raise exception'GPS_TRIP_CORRELATION_FAIL';end if;
 perform set_config('request.jwt.claim.sub','92100000-0000-0000-0000-000000000006',false);begin perform public.gps_lvn_route(gid,current_date);raise exception'GPS_ROUTE_EMPLOYEE_ACCEPTED';exception when others then if sqlerrm='GPS_ROUTE_EMPLOYEE_ACCEPTED'then raise;end if;if sqlerrm not like'%GPS_FORBIDDEN%'then raise;end if;end;
 raise notice'✅ GPS تشغيلي: المحرك/الألوان/الانطلاقة/الزون/المسار التاريخي/العزل ناجحة';end$$;

rollback;
