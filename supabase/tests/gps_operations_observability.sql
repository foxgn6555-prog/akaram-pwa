-- اختبار مستقل؛ تُزال بياناته بعد التنفيذ.
begin;
\ir gps_independent_fixture.sql
do $$
declare d uuid; v uuid; dep uuid;
begin
 select x.id,b.garage_vehicle_id into d,v from public.gps_devices x join public.gps_vehicle_bindings b on b.device_id=x.id where x.external_id='isolated-gps-independent';
 select id into dep from public.garage_departures where vehicle_id=v;
 insert into public.gps_device_position_history(device_id,latitude,longitude,speed,fix_time) values
 (d,33.31,44.36,0,now()-interval '50 minutes'),(d,33.31,44.36,0,now()-interval '47 minutes'),
 (d,33.32,44.37,20,now()-interval '44 minutes'),(d,33.34,44.39,25,now()-interval '30 minutes');
 insert into public.gps_operational_alerts(device_id,garage_vehicle_id,departure_id,alert_type,severity,title,details,opened_at)
 values(d,v,dep,'engine_idle','critical','اختبار تصعيد متعدد','{}',now()-interval '5 minutes');
 update public.gps_alert_notification_policies set escalation_minutes=1,escalation_repeat_minutes=1,escalation_levels=3,recipient_roles=array['ops_room'],enabled=true where alert_type='engine_idle';
 perform set_config('role','service_role',false);
 perform set_config('request.jwt.claims','{"role":"service_role"}',false);
 perform public.notification_evaluate_gps_escalations();
 execute 'reset role';
 perform set_config('request.jwt.claims','{}',false);
end $$;
do $$declare ops uuid:='92100000-0000-0000-0000-000000000009';employee uuid:='92100000-0000-0000-0000-000000000010';dep uuid;aid uuid;n bigint;begin
 execute'reset role';select gd.id into dep from public.garage_departures gd join public.gps_vehicle_bindings b on b.garage_vehicle_id=gd.vehicle_id join public.gps_devices d on d.id=b.device_id where d.external_id='isolated-gps-independent'order by gd.departed_at desc limit 1;select a.id into aid from public.gps_operational_alerts a join public.gps_devices d on d.id=a.device_id where d.external_id='isolated-gps-independent' and a.alert_type='engine_idle';
 perform set_config('role','authenticated',false);perform set_config('request.jwt.claim.sub',ops::text,false);
 select count(*)into n from public.gps_trip_route_events_page(dep,null,1,0);if n<>1 then raise exception'GPS_EVENT_PAGE_FAIL';end if;
 select count(distinct level)into n from public.gps_alert_escalation_history(aid);if n<>3 then raise exception'GPS_ESCALATION_HISTORY_FAIL %',n;end if;
 select count(distinct level)into n from public.gps_alert_escalations_bulk(array[aid])where alert_id=aid;if n<>3 then raise exception'GPS_ESCALATION_BULK_FAIL';end if;
 perform set_config('request.jwt.claim.sub',employee::text,false);begin perform public.gps_alert_escalation_history(aid);raise exception'GPS_ESCALATION_HISTORY_EMPLOYEE_ACCEPTED';exception when others then if sqlerrm='GPS_ESCALATION_HISTORY_EMPLOYEE_ACCEPTED'then raise;end if;if sqlerrm not like'%GPS_FORBIDDEN%'then raise;end if;end;
 execute'reset role';select count(*)into n from pg_indexes where schemaname='public'and indexname in('gps_alerts_open_priority_detected_idx','notifications_gps_alert_history_idx','garage_departures_vehicle_window_idx');if n<>3 then raise exception'GPS_OBSERVABILITY_INDEX_FAIL';end if;
 raise notice'✅ GPS الجولة 11: صفحات المحطات/سجل التصعيد/التصدير/الفهارس/العزل ناجحة';end$$;

rollback;
