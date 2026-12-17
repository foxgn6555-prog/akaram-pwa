-- بيانات مستقلة لتشخيص المسار، تُزال عند نهاية الاختبار.
begin;
insert into auth.users(id,email) values
 ('92100000-0000-0000-0000-000000000007','gps-diagnostics-ops@example.invalid'),
 ('92100000-0000-0000-0000-000000000008','gps-diagnostics-employee@example.invalid');
insert into public.user_roles(user_id,role) values
 ('92100000-0000-0000-0000-000000000007','ops_room'),
 ('92100000-0000-0000-0000-000000000008','employee');
do $$
declare p uuid; d uuid; other_device uuid; v uuid;
begin
 select id into p from public.gps_providers where type='vendor_api' limit 1;
 if p is null then raise exception 'GPS_TEST_PROVIDER_MISSING'; end if;
 insert into public.gps_devices(provider_id,external_id,name) values(p,'isolated-gps-diagnostics','جهاز اختبار') returning id into d;
 insert into public.garage_vehicles(vehicle_name,db_number,plate_number,chassis_number,image_path,shift,driver_name,sector_id,created_by)
 values('آلية اختبار GPS','GPS-DIAGNOSTICS','GPS-DIAGNOSTICS','GPS-DIAGNOSTICS','test/gps.png','morning','سائق اختبار',1,'92100000-0000-0000-0000-000000000007') returning id into v;
 insert into public.gps_vehicle_bindings(device_id,garage_vehicle_id,match_method) values(d,v,'manual');
 insert into public.garage_departures(vehicle_id,driver_name,shift,sector_id,departed_by,departed_at)
 values(v,'سائق اختبار','morning',1,'92100000-0000-0000-0000-000000000007',now()-interval '1 hour');
 insert into public.gps_device_position_history(device_id,latitude,longitude,speed,fix_time)
 values(d,33.31,44.36,0,now()-interval '30 minutes');
 -- حجم واقعي يحفّز المخطّط على اختيار فهرس الجهاز والوقت بدلاً من فهرس الوقت وحده.
 insert into public.gps_devices(provider_id,external_id,name)
 values(p,'isolated-gps-diagnostics-other','جهاز آخر') returning id into other_device;
 insert into public.gps_device_position_history(device_id,latitude,longitude,speed,fix_time)
 select other_device,33.31,44.36,0,now()-make_interval(secs => i)
 from generate_series(1,3000) i;
 analyze public.gps_device_position_history;
end $$;
do $$declare ops uuid:='92100000-0000-0000-0000-000000000007';employee uuid:='92100000-0000-0000-0000-000000000008';dep uuid;device uuid;r record;plan text:='';plan_line text;begin
 execute'reset role';select gd.id,b.device_id into dep,device from public.garage_departures gd join public.gps_vehicle_bindings b on b.garage_vehicle_id=gd.vehicle_id join public.gps_devices d on d.id=b.device_id where d.external_id='isolated-gps-diagnostics'order by gd.departed_at desc limit 1;
 perform set_config('enable_seqscan','off',true);
 for plan_line in execute format('explain select fix_time from public.gps_device_position_history where device_id=%L and fix_time between now()-interval''1 day'' and now()',device)loop plan:=plan||plan_line;end loop;
 if plan not like'%gps_history_route_idx%'and plan not like'%gps_position_history_device_idx%'and plan not like'%gps_device_position_history_device_id_fix_time_key%'then raise exception'GPS_DIAGNOSTIC_HISTORY_INDEX_UNUSED %',plan;end if;
 plan:='';for plan_line in execute format('explain select status from public.gps_history_import_runs where departure_id=%L order by started_at desc limit 1',dep)loop plan:=plan||plan_line;end loop;
 if plan not like'%gps_history_import_departure_idx%'then raise exception'GPS_DIAGNOSTIC_IMPORT_INDEX_UNUSED %',plan;end if;
 perform set_config('role','authenticated',false);perform set_config('request.jwt.claim.sub',ops::text,false);
 select * into r from public.gps_trip_route_diagnostics_bulk(array[dep]);
 if r.departure_id is distinct from dep or coalesce(r.expected_72h_windows,0)<1 or coalesce(r.gps_points,0)<1 or r.diagnosis_code is null or r.diagnosis_code not in('healthy','internal_gaps','late_first_fix','early_last_fix','provider_payload_rejected','storage_deficit','windows_not_fully_imported')then raise exception'GPS_ROUTE_DIAGNOSTIC_FAIL %',r.diagnosis_code;end if;
 begin perform public.gps_trip_route_diagnostics_bulk(array_fill(dep,array[201]));raise exception'GPS_DIAGNOSTIC_LIMIT_ACCEPTED';exception when others then if sqlerrm='GPS_DIAGNOSTIC_LIMIT_ACCEPTED'then raise;end if;if sqlerrm not like'%GPS_DIAGNOSTICS_LIMIT%'then raise;end if;end;
 perform set_config('request.jwt.claim.sub',employee::text,false);begin perform public.gps_trip_route_diagnostics_bulk(array[dep]);raise exception'GPS_DIAGNOSTIC_EMPLOYEE_ACCEPTED';exception when others then if sqlerrm='GPS_DIAGNOSTIC_EMPLOYEE_ACCEPTED'then raise;end if;if sqlerrm not like'%GPS_FORBIDDEN%'then raise;end if;end;
 raise notice'✅ GPS الجولة 12: تشخيص المصدر/التخزين/النوافذ/الحدود/العزل ناجح';end$$;

rollback;
