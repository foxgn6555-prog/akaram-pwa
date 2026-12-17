-- كل البيانات محلية للاختبار، وتُلغى مع المعاملة.
begin;
insert into auth.users(id,email) values ('92500000-0000-0000-0000-000000000001','garage-report-ops@example.invalid');
insert into public.user_roles(user_id,role) values ('92500000-0000-0000-0000-000000000001','ops_room'),('92500000-0000-0000-0000-000000000001','central_garage_officer');
insert into public.garage_user_profiles(user_id,parent_sector) values ('92500000-0000-0000-0000-000000000001','karrada');
insert into public.departments(id,name,code) values ('92500000-0000-0000-0000-000000000004','قسم اختبار التقارير','REPORT-TEST-DEP');
insert into public.departments(id,name,code,parent_id,is_job_title,drives_vehicles) values ('92500000-0000-0000-0000-000000000005','سائق اختبار التقارير','REPORT-TEST-TITLE','92500000-0000-0000-0000-000000000004',true,true);
insert into public.employees(id,employee_number,full_name,hire_date,phone,job_title_id) values
 ('92500000-0000-0000-0000-000000000002','REPORT-TEST-1','سائق التقرير الأول','2024-01-01','07700000201','92500000-0000-0000-0000-000000000005'),
 ('92500000-0000-0000-0000-000000000003','REPORT-TEST-2','سائق التقرير الثاني','2024-01-01','07700000202','92500000-0000-0000-0000-000000000005');
-- تقارير آلية واحدة ومجموعة آليات مع عزل الفلتر والتحقق من الحد.
do $$
declare u uuid='92500000-0000-0000-0000-000000000001';v1 uuid;v2 public.garage_vehicles;t public.garage_tanks;r jsonb;single_count int;
begin
  perform set_config('role','authenticated',false);perform set_config('request.jwt.claim.sub',u::text,false);
  v1:=(public.garage_add_vehicle('آلية التقرير الأولى','DB-740','بغداد REPORT-1','CHASSIS-REPORT-1',u::text||'/vehicle-740.webp','morning','92500000-0000-0000-0000-000000000002'::uuid,1::smallint)).id;
  v2:=public.garage_add_vehicle('حوضية اختبار','DB-741','بغداد 54321','CHASSIS-741-LONG',u::text||'/vehicle-741.webp','morning','92500000-0000-0000-0000-000000000003'::uuid,1::smallint);
  t:=public.garage_add_tank('gas_oil','خزان اختبار التقارير','liter',100,50,20);
  perform public.garage_fill_vehicle(t.id,v1,5,null,'اختبار تقرير آليات');
  r:=public.garage_consumption_report(p_vehicle_ids=>array[v1],p_limit=>100);
  single_count:=(r->>'totalCount')::int;
  if single_count is distinct from 1 then raise exception 'SINGLE_VEHICLE_REPORT_MOVEMENT_FAIL %',single_count; end if;
  if jsonb_array_length(r->'selectedVehicles')<>1 or r->'selectedVehicles'->0->>'dbNumber'<>'DB-740' then raise exception 'SINGLE_VEHICLE_REPORT_METADATA_FAIL';end if;
  r:=public.garage_consumption_report(p_vehicle_ids=>array[v1,v2.id],p_limit=>100);
  if jsonb_array_length(r->'selectedVehicles')<>2 or (r->>'totalCount')::int<>single_count then raise exception 'MULTI_VEHICLE_REPORT_FILTER_FAIL';end if;
  r:=public.garage_consumption_report(p_vehicle_ids=>array[]::uuid[],p_limit=>100);
  if (r->>'totalCount')::int<>0 or jsonb_array_length(r->'selectedVehicles')<>0 then raise exception 'EMPTY_SELECTION_MUST_NOT_RETURN_ALL';end if;
  begin perform public.garage_consumption_report(p_vehicle_id=>v1,p_vehicle_ids=>array[v2.id]);raise exception 'CONFLICTING_VEHICLE_FILTER_ACCEPTED';exception when others then if sqlerrm='CONFLICTING_VEHICLE_FILTER_ACCEPTED' then raise;end if;if sqlerrm not like '%GARAGE_REPORT_VEHICLE_FILTER_CONFLICT%' then raise;end if;end;
  begin perform public.garage_consumption_report(p_vehicle_ids=>array(select gen_random_uuid() from generate_series(1,51)));raise exception 'TOO_MANY_VEHICLES_ACCEPTED';exception when others then if sqlerrm='TOO_MANY_VEHICLES_ACCEPTED' then raise;end if;if sqlerrm not like '%GARAGE_REPORT_VEHICLES_INVALID%' then raise;end if;end;
  begin perform public.garage_consumption_report(p_vehicle_ids=>array[gen_random_uuid()]);raise exception 'UNKNOWN_VEHICLE_ACCEPTED';exception when others then if sqlerrm='UNKNOWN_VEHICLE_ACCEPTED' then raise;end if;if sqlerrm not like '%GARAGE_REPORT_VEHICLE_NOT_FOUND%' then raise;end if;end;
  execute 'reset role';raise notice '✅ تقارير آلية واحدة/مجموعة/اختيار فارغ/حد 50 والتحقق من الهوية ناجحة';
end$$;

rollback;
