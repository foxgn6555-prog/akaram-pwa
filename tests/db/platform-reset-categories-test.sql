-- 00398-ج: كل فئة على حدة على مخطط حقيقي وبذوره، مع تراجع كل تجربة لعزلها
set client_min_messages=warning;
insert into auth.users(id,email) values('98200000-0000-0000-0000-000000000001','cat-reset@test.iq');
insert into public.user_roles(user_id,role) values('98200000-0000-0000-0000-000000000001','it_admin');
select set_config('auth.user_id','98200000-0000-0000-0000-000000000001',false);
insert into public.gps_warehouse_link (id,last_ping_at,last_ping_ok,ping)
values (1,now(),true,'{"reset_rows":9,"reset_files":2,"reset_settings_rows":1}'::jsonb)
on conflict (id) do update set last_ping_at=excluded.last_ping_at,last_ping_ok=excluded.last_ping_ok,ping=excluded.ping;
-- Simulate the optional legacy account archive so reset_backups is exercised as a real category.
create table public.removed_accounts_archive (
  id uuid primary key,
  context jsonb not null default '{}'::jsonb,
  dumped_at timestamptz not null default now()
);
insert into public.removed_accounts_archive (id, context)
values ('98200000-0000-0000-0000-000000000002', '{"reason":"reset category test"}'::jsonb);
do $$ declare r record; j jsonb; c text; t text; n bigint; before_units int; passed int:=0; begin
 if app.platform_reset_category_of('removed_accounts_archive') is distinct from 'reset_backups' then
   raise exception 'removed_accounts_archive must belong only to reset_backups';
 end if;
 select count(*) into before_units from public.permission_units;
 for r in select key from app.platform_reset_catalog() order by sort loop
   -- fleet_settings resets gps_warehouse_link; seed a fresh healthy count before each
   -- external warehouse category so test order and preceding full-reset tests cannot leak state.
   if r.key in ('gps_warehouse','gps_warehouse_settings') then
     insert into public.gps_warehouse_link (id,last_ping_at,last_ping_ok,ping)
     values (1,now(),true,jsonb_build_object('reset_rows',9,'reset_files',2,'reset_settings_rows',1))
     on conflict (id) do update set last_ping_at=excluded.last_ping_at,
       last_ping_ok=excluded.last_ping_ok,ping=excluded.ping;
   end if;
   begin
     j:=public.platform_reset_request(array[r.key],'تصفير');
     if j->>'status'<>'done' then raise exception 'unexpected status for %: %',r.key,j; end if;
     for c in select jsonb_array_elements_text(j->'categories') loop
       foreach t in array app.platform_reset_tables(array[c]) loop
         if t not in ('audit_logs','notifications','space_reclaim_log','user_roles','user_permission_overrides','user_permission_template','user_page_overrides','notification_preferences','notification_push_subscriptions','manager_profiles','sector_manager_profiles','garage_user_profiles','follow_up_profiles','maintenance_workshop_accounts') then
           n:=app.platform_reset_table_count(t);
           if n<>0 then raise exception 'category % table % not empty: %',r.key,t,n; end if;
         end if;
       end loop;
     end loop;
     if r.key = 'accounts' then
       select count(*) into n from public.removed_accounts_archive;
       if n <> 1 then raise exception 'removed_accounts_archive must survive accounts-only reset: %',n; end if;
     elsif r.key = 'reset_backups' then
       select count(*) into n from public.removed_accounts_archive;
       if n <> 0 then raise exception 'reset_backups must clear removed_accounts_archive: %',n; end if;
     end if;
     if (select count(*) from public.permission_units) <> before_units then raise exception 'permissions erased: %',r.key; end if;
     raise exception using errcode='P0098',message='rollback test case';
   exception when sqlstate 'P0098' then passed:=passed+1;
   when others then raise exception 'category % failed: %',r.key,sqlerrm;
   end;
 end loop;
 assert passed=(select count(*) from app.platform_reset_catalog()), 'must test every available category';
end $$;
