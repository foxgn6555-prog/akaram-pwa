-- مشترك لاختبارات GPS المستقلة: يُحمّل داخل معاملة الاختبار ويُرجع معها.
insert into auth.users(id,email) values
 ('92100000-0000-0000-0000-000000000009','gps-independent-ops@example.invalid'),
 ('92100000-0000-0000-0000-000000000010','gps-independent-employee@example.invalid');
insert into public.user_roles(user_id,role) values
 ('92100000-0000-0000-0000-000000000009','ops_room'),
 ('92100000-0000-0000-0000-000000000010','employee');
do $$
declare p uuid; d uuid; v uuid;
begin
 select id into p from public.gps_providers where type='vendor_api' limit 1;
 if p is null then raise exception 'GPS_TEST_PROVIDER_MISSING'; end if;
 insert into public.gps_devices(provider_id,external_id,name,online_status)
 values(p,'isolated-gps-independent','جهاز اختبار','online') returning id into d;
 insert into public.gps_device_positions(device_id,latitude,longitude,speed,fix_time)
 values(d,33.31,44.36,0,now());
 insert into public.garage_vehicles(vehicle_name,db_number,plate_number,chassis_number,image_path,shift,driver_name,sector_id,created_by)
 values('آلية اختبار GPS','GPS-INDEPENDENT','GPS-INDEPENDENT','GPS-INDEPENDENT','test/gps.png','morning','سائق اختبار',1,'92100000-0000-0000-0000-000000000009') returning id into v;
 insert into public.gps_vehicle_bindings(device_id,garage_vehicle_id,match_method) values(d,v,'manual');
 insert into public.garage_vehicle_shift_assignments(vehicle_id,shift,driver_name,sector_id,starts_at,created_by)
 values(v,'morning','سائق اختبار',1,now()-interval '2 hours','92100000-0000-0000-0000-000000000009');
 insert into public.garage_departures(vehicle_id,driver_name,shift,sector_id,departed_by,departed_at)
 values(v,'سائق اختبار','morning',1,'92100000-0000-0000-0000-000000000009',now()-interval '1 hour');
end $$;
