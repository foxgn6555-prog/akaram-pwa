-- A null manager_id made `NOT ( ... OR manager_id = me ...)` evaluate to NULL;
-- PL/pgSQL treats IF NULL as false, exposing diagnostics for employees without managers.
alter function public.approval_diagnose(uuid, text, text, jsonb) rename to approval_diagnose_00356_raw;
revoke all on function public.approval_diagnose_00356_raw(uuid, text, text, jsonb) from public, anon, authenticated;

create function public.approval_diagnose(
  p_employee uuid,
  p_type text,
  p_subtype text default null,
  p_context jsonb default '{}'::jsonb
) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  me uuid := app.current_employee_id();
  manager_id uuid;
begin
  select e.manager_id into manager_id
  from public.employees e
  where e.id = p_employee and e.archived_at is null;
  if not found then raise exception 'HR_NOT_FOUND'; end if;

  if not coalesce(
    app.has_role(array['it_admin','hr_officer','ops_room','super_admin'])
    or p_employee = me
    or (me is not null and manager_id is not null and manager_id = me)
    or app.garage_can_act_on(p_employee),
    false
  ) then
    raise exception 'HR_FORBIDDEN';
  end if;

  return public.approval_diagnose_00356_raw(p_employee, p_type, p_subtype, p_context);
end$$;
revoke all on function public.approval_diagnose(uuid, text, text, jsonb) from public, anon;
grant execute on function public.approval_diagnose(uuid, text, text, jsonb) to authenticated;
