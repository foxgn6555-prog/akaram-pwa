-- اختبار صلاحيات جسر البصمة على قاعدة اختبار فقط.
begin;
do $$
declare f regprocedure; r text;
begin
  foreach f in array array[
    'app.biometric_bridge_authenticate(text,text)'::regprocedure,
    'app.biometric_bridge_import(uuid,jsonb,jsonb,text)'::regprocedure,
    'public.biometric_bridge_authenticate_public(text,text)'::regprocedure,
    'public.biometric_bridge_import_public(uuid,jsonb,jsonb,text)'::regprocedure
  ] loop
    foreach r in array array['anon','authenticated'] loop
      if has_function_privilege(r, f, 'execute') then
        raise exception 'BIOMETRIC_BRIDGE_UNEXPECTED_EXECUTE: % %', r, f;
      end if;
    end loop;
  end loop;
  if not has_function_privilege('service_role', 'public.biometric_bridge_authenticate_public(text,text)', 'execute')
    or not has_function_privilege('service_role', 'public.biometric_bridge_import_public(uuid,jsonb,jsonb,text)', 'execute') then
    raise exception 'BIOMETRIC_BRIDGE_SERVICE_EXECUTE_MISSING';
  end if;
end $$;
-- تحقق بالسلوك لا بالأذونات المعلنة وحدها، بلا أجهزة أو سجلات فعلية.
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    perform set_config('role', r, true);
    begin
      perform public.biometric_bridge_import_public('00000000-0000-0000-0000-000000000001'::uuid, '[]'::jsonb);
      raise exception 'BIOMETRIC_IMPORT_UNEXPECTED_SUCCESS';
    exception when insufficient_privilege then null;
    end;
    execute 'reset role';
  end loop;
  perform set_config('role', 'service_role', true);
  begin
    perform public.biometric_bridge_import_public('00000000-0000-0000-0000-000000000001'::uuid, '[]'::jsonb);
    raise exception 'BIOMETRIC_TEST_DEVICE_UNEXPECTEDLY_FOUND';
  exception when others then
    if sqlerrm <> 'BIO_DEVICE_NOT_FOUND' then raise; end if;
  end;
  execute 'reset role';
end $$;
rollback;
