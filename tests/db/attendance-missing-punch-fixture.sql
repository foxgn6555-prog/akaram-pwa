-- Shared, idempotent fixture for missing-punch attendance SQL tests.
-- Load with psql's \ir so temporary helpers and test.mpday live in the caller session.
\ir db-test-auth-helper.sql
set client_min_messages=warning;

insert into auth.users(id,email) values
 ('39940000-0000-0000-0000-000000000001','missing-ops@test.invalid'),
 ('39940000-0000-0000-0000-000000000002','missing-hr@test.invalid'),
 ('39940000-0000-0000-0000-000000000003','missing-dep@test.invalid'),
 ('39940000-0000-0000-0000-000000000004','missing-fin@test.invalid'),
 ('39940000-0000-0000-0000-000000000005','missing-it@test.invalid')
on conflict (id) do nothing;

insert into public.user_roles(user_id,role) values
 ('39940000-0000-0000-0000-000000000001','ops_room'),
 ('39940000-0000-0000-0000-000000000002','hr_officer'),
 ('39940000-0000-0000-0000-000000000003','deputy_director'),
 ('39940000-0000-0000-0000-000000000004','finance_officer'),
 ('39940000-0000-0000-0000-000000000005','it_admin')
on conflict do nothing;

insert into public.employees(id,employee_number,full_name,hire_date,biometric_pin) values
 ('39940000-0000-0000-0000-000000000011','MP-1','ناقص خروج','2024-01-01','399411'),
 ('39940000-0000-0000-0000-000000000012','MP-2','ناقص دخول','2024-01-01','399412'),
 ('39940000-0000-0000-0000-000000000013','MP-3','بلا بصمة','2024-01-01','399413'),
 ('39940000-0000-0000-0000-000000000014','MP-4','ليلي','2024-01-01','399414'),
 ('39940000-0000-0000-0000-000000000015','MP-5','مرن','2024-01-01','399415')
on conflict (id) do nothing;

insert into public.hr_shifts(id,name,start_time,end_time,grace_minutes,work_days,kind,required_hours) values
 ('39940000-0000-0000-0000-000000000020','MP-evening','16:00','22:00',0,'{0,1,2,3,4,5,6}','fixed',null),
 ('39940000-0000-0000-0000-000000000021','MP-night','22:00','06:00',0,'{0,1,2,3,4,5,6}','fixed',null),
 ('39940000-0000-0000-0000-000000000022','MP-flex','08:00','20:00',0,'{0,1,2,3,4,5,6}','flexible',6)
on conflict (id) do nothing;

-- Reset only test fixture assignments so repeated includes remain deterministic.
delete from public.employee_shift_assignments
where employee_id in (
 '39940000-0000-0000-0000-000000000011',
 '39940000-0000-0000-0000-000000000012',
 '39940000-0000-0000-0000-000000000013',
 '39940000-0000-0000-0000-000000000014',
 '39940000-0000-0000-0000-000000000015'
);
insert into public.employee_shift_assignments(employee_id,shift_id,effective_from)
select id,
       case when employee_number='MP-4' then '39940000-0000-0000-0000-000000000021'::uuid
            when employee_number='MP-5' then '39940000-0000-0000-0000-000000000022'::uuid
            else '39940000-0000-0000-0000-000000000020'::uuid end,
       '2024-01-01'
from public.employees where employee_number like 'MP-%';

-- The edit-requests test assigns departments; clear those between test sessions.
update public.employees set department_id=null
where id in ('39940000-0000-0000-0000-000000000011', '39940000-0000-0000-0000-000000000012');

create or replace function pg_temp.expect_err(q text, code text) returns void
language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if position(code in sqlerrm) > 0 then return; end if;
    raise;
  end;
  raise exception 'TEST_FAIL expected % for %', code, q;
end;
$$;

create or replace function pg_temp.bag(d date,t time) returns timestamptz
language sql immutable as $$select ((d+t)::timestamp-interval '3 hours') at time zone 'UTC'$$;

create or replace function pg_temp.punch(e uuid,d date,t time,pin text) returns void
language sql as $$
  insert into public.biometric_punches(device_serial,pin,employee_id,punched_at,method)
  values('mp-test',pin,e,pg_temp.bag(d,t),'manual')
$$;

select set_config('test.mpday',(date_trunc('month',current_date)-interval '2 months'+interval '5 days')::date::text,false);
select pg_temp.as_user('39940000-0000-0000-0000-000000000001'::uuid);
