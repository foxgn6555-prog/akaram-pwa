-- Test-only session identity helper for real Supabase SQL tests.
-- auth.set_test_user exists only in supabase-mock.sql; live Supabase uses auth.uid().
create or replace function pg_temp.as_user(p_user_id uuid) returns void
language plpgsql as $$
declare
  claims jsonb;
begin
  if p_user_id is null then
    claims := '{}'::jsonb;
  else
    claims := jsonb_build_object('sub', p_user_id::text, 'role', 'authenticated');
  end if;

  perform set_config('auth.user_id', coalesce(p_user_id::text, ''), false);
  perform set_config('request.jwt.claim.sub', coalesce(p_user_id::text, ''), false);
  perform set_config('request.jwt.claim.role', case when p_user_id is null then '' else 'authenticated' end, false);
  perform set_config('request.jwt.claims', claims::text, false);
end;
$$;
