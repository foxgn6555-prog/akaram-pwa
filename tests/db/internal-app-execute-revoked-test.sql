begin;
\ir db-test-auth-helper.sql
-- Internal implementation helpers must not be directly callable through PostgREST.
do $$
declare
  v_signature text;
begin
  foreach v_signature in array array[
    'app.approval_my_tasks_chain_00367()',
    'app.disclosure_get_scoped_00367(uuid)',
    'app.attendance_edit_apply(uuid)',
    'app.attendance_edit_notify_hr(uuid)',
    'app.attendance_edit_apply_day_00351_raw(uuid,date,timestamptz,timestamptz,text,text)',
    'app.hr_apply_punch_correction(uuid,date,timestamptz,timestamptz,text,text,boolean)',
    'app.attendance_edit_apply_day(uuid,date,timestamptz,timestamptz,text,text)',
    'app.hr_missing_punch_context(uuid,date,boolean)'
  ] loop
    if to_regprocedure(v_signature) is null then
      raise exception 'APP_INTERNAL_FUNCTION_MISSING: %', v_signature;
    end if;
    if has_function_privilege('authenticated', v_signature, 'EXECUTE') then
      raise exception 'APP_INTERNAL_FUNCTION_EXECUTE_GRANTED: authenticated: %', v_signature;
    end if;
    if has_function_privilege('anon', v_signature, 'EXECUTE') then
      raise exception 'APP_INTERNAL_FUNCTION_EXECUTE_GRANTED: anon: %', v_signature;
    end if;
  end loop;
  raise notice '✅ كل دوال app الداخلية محجوبة عن authenticated وanon';
end $$;
rollback;
