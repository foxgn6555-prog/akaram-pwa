-- 20261224000100 — إضافة المسمّى الوظيفي كنطاق تقاطعي مستقل للحضور اليدوي
-- الفرع و/أو القسم يظلان مطلوبين؛ المسمّى اختيار إضافي يضيّق الموظفين ولا يُمرّر كقسم.
-- يطبّق القيد نفسه على المعاينة والتفعيل والكشف والأيام المعلّقة وإيقاف التفعيل.

do $pre$
begin
  if to_regclass('public.attendance_manual_activations') is null
     or to_regclass('public.employees') is null
     or to_regclass('public.departments') is null then
    raise exception 'ATT_MANUAL_JOB_TITLE_PRECHECK: جداول الحضور أو الموظفين أو الهيكل غير موجودة';
  end if;
  if to_regprocedure('app.hr_department_tree(uuid)') is null
     or to_regprocedure('app.manual_att_is_contractor(uuid)') is null
     or to_regprocedure('app.attendance_manual_activate__raw(text,uuid,uuid,boolean,text,date)') is null
     or to_regprocedure('app.attendance_manual_deactivate__raw(uuid,date,text)') is null
     or to_regprocedure('app.manual_att_pending_days(date,date,uuid)') is null
     or to_regprocedure('app.manual_att_sheet_rows(uuid,date)') is null
     or to_regprocedure('public.attendance_manual_activate(text,uuid,uuid,boolean,text,date,uuid[])') is null
     or to_regprocedure('public.attendance_manual_scope_preview(uuid,uuid,boolean)') is null
     or to_regprocedure('public.attendance_manual_list(boolean)') is null
     or to_regprocedure('public.manual_att_sheet_get(uuid,date)') is null
     or to_regprocedure('public.manual_att_my_activations()') is null then
    raise exception 'ATT_MANUAL_JOB_TITLE_PRECHECK: دالة أساسية للحضور اليدوي غير موجودة';
  end if;
end $pre$;

-- يبقى شرط الفرع/القسم (لا يُسمح بتفعيل المسمّى وحده).
alter table public.attendance_manual_activations
  add column if not exists job_title_id uuid references public.departments(id);
comment on column public.attendance_manual_activations.job_title_id is
  'مسمّى وظيفي اختياري من departments.is_job_title؛ مرشح إضافي مستقل عن القسم والفرع';

-- يسمح بتفعيلين للبوابة والنطاق التنظيمي نفسيهما إذا اختلف المسمّى، مع منع التكرار المطابق.
drop index if exists public.attendance_manual_active_scope_uq;
create unique index attendance_manual_active_scope_uq on public.attendance_manual_activations
  (portal,
   coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(job_title_id, '00000000-0000-0000-0000-000000000000'::uuid),
   include_sub_departments)
  where status = 'active';
create index if not exists attendance_manual_activations_job_title_idx
  on public.attendance_manual_activations(job_title_id) where job_title_id is not null;

-- وصف النطاق: المسمّى عنصر ثالث مستقل، لا يُعامل كعقدة قسم.
create or replace function app.manual_att_scope_label(
  p_branch uuid, p_department uuid, p_include boolean, p_job_title uuid
) returns text
language sql stable security definer set search_path = public, app as $$
  select concat_ws(' · ',
    (select 'فرع ' || b.name from public.branches b where b.id = p_branch),
    (select 'قسم ' || d.name || case when p_include then ' وما تحته' else '' end
       from public.departments d where d.id = p_department and not d.is_job_title),
    (select 'مسمى ' || t.name
       from public.departments t where t.id = p_job_title and t.is_job_title))
$$;

-- إبقاء استدعاءات المساعدة القديمة آمنة؛ المسارات الحالية تستخدم النسخة ذات الأربعة معاملات.
create or replace function app.manual_att_scope_label(p_branch uuid, p_department uuid, p_include boolean)
returns text language sql stable security definer set search_path = public, app as $$
  select app.manual_att_scope_label(p_branch, p_department, p_include, null::uuid)
$$;
revoke all on function app.manual_att_scope_label(uuid, uuid, boolean), app.manual_att_scope_label(uuid, uuid, boolean, uuid)
  from public, anon, authenticated;

-- مصدر الحقيقة لكل المستهلكين الذين يوقفون البصمة أو يحتسبون أجور المتعهدين.
create or replace function app.manual_att_in_scope(p_employee uuid, p_date date, p_activation uuid default null)
returns boolean language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1
      from public.attendance_manual_activations a
      join public.employees e on e.id = p_employee
     where (p_activation is null or a.id = p_activation)
       and a.starts_on <= p_date and (a.ends_on is null or p_date <= a.ends_on)
       and (a.branch_id is null or e.branch_id = a.branch_id)
       and (a.department_id is null or e.department_id = a.department_id
            or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))
       and (a.job_title_id is null or e.job_title_id = a.job_title_id))
$$;

-- صفوف الكشف اليومية: الفرع ∩ القسم/فروعه ∩ المسمّى (إذا اختير).
create or replace function app.manual_att_sheet_rows(p_activation uuid, p_date date)
returns table (employee_id uuid, full_name text, employee_number text, job_title text, department_name text, has_shift boolean,
               state text, entry text, entry_note text, entered_by_name text, entered_at timestamptz,
               punch_count int, first_punch timestamptz, last_punch timestamptz, existing_status text, existing_source text)
language sql stable security definer set search_path = public, app as $$
  with a as (select * from public.attendance_manual_activations where id = p_activation),
       lo as (select ((p_date::timestamp - app.hr_tz()) at time zone 'UTC') as t)
  select e.id, e.full_name, e.employee_number, e.job_title, d.name, sh.shift_id is not null,
         case
           when e.user_id is not null and e.user_id = auth.uid() then 'self'
           when exists (select 1 from public.hr_leaves l where l.employee_id = e.id and l.status = 'approved' and l.kind = 'leave' and p_date between l.start_date and l.end_date) then 'leave'
           when sh.shift_id is null then 'no_shift'
           when not (extract(dow from p_date)::int::smallint = any (sh.work_days)) then 'rest'
           when h.source = 'manual' and (en.employee_id is null
                or not ((en.status = 'present' and h.status in ('present', 'time_permit', 'late', 'early_leave', 'incomplete')) or (en.status = 'absent' and h.status = 'absent'))) then 'other'
           else 'open' end,
         case when h.source = 'manual' and en.employee_id is not null then en.status end,
         en.note, case when en.employee_id is not null then app.user_display_name(coalesce(en.updated_by, en.entered_by)) end, en.updated_at,
         pu.n, pu.f, pu.l, h.status, h.source
    from a
    join public.employees e on e.archived_at is null
                           and e.hire_date <= p_date and (e.terminated_at is null or p_date <= e.terminated_at)
                           and (a.branch_id is null or e.branch_id = a.branch_id)
                           and (a.department_id is null or e.department_id = a.department_id
                                or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))
                           and (a.job_title_id is null or e.job_title_id = a.job_title_id)
    left join public.departments d on d.id = e.department_id
    left join lateral app.hr_effective_shift(e.id, p_date) sh on true
    left join public.attendance_manual_entries en on en.employee_id = e.id and en.work_date = p_date
    left join public.hr_attendance_days h on h.employee_id = e.id and h.work_date = p_date
    cross join lo
    left join lateral (select count(distinct bp.punched_at)::int as n, min(bp.punched_at) as f, max(bp.punched_at) as l
                         from public.biometric_punches bp where bp.employee_id = e.id and bp.punched_at >= lo.t and bp.punched_at < lo.t + interval '1 day') pu on true
   where not app.manual_att_is_contractor(e.id)
   order by d.name nulls last, e.full_name
$$;

-- كل احتساب للأيام المعلّقة وبوابة اعتماد الشهر يستخدم مرشح المسمّى نفسه.
create or replace function app.manual_att_pending_days(p_from date, p_to date, p_activation uuid default null)
returns table (activation_id uuid, portal text, employee_id uuid, work_date date)
language sql stable security definer set search_path = public, app as $$
  select a.id, a.portal, e.id, g.d::date
    from public.attendance_manual_activations a
    cross join lateral generate_series(greatest(a.starts_on, p_from)::timestamp, least(coalesce(a.ends_on, p_to), p_to)::timestamp, interval '1 day') g(d)
    join public.employees e on e.archived_at is null
                           and e.hire_date <= g.d::date and (e.terminated_at is null or g.d::date <= e.terminated_at)
                           and (a.branch_id is null or e.branch_id = a.branch_id)
                           and (a.department_id is null or e.department_id = a.department_id
                                or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))
                           and (a.job_title_id is null or e.job_title_id = a.job_title_id)
    left join lateral app.hr_effective_shift(e.id, g.d::date) sh on true
   where (p_activation is null or a.id = p_activation)
     and not app.manual_att_is_contractor(e.id)
     and sh.shift_id is not null
     and extract(dow from g.d)::int::smallint = any (sh.work_days)
     and not exists (select 1 from public.hr_leaves l where l.employee_id = e.id and l.status = 'approved' and l.kind = 'leave' and g.d::date between l.start_date and l.end_date)
     and not exists (
       select 1
         from public.hr_attendance_days h
         join public.attendance_manual_entries en
           on en.employee_id = h.employee_id and en.work_date = h.work_date
          and ((en.status = 'present' and h.status in ('present', 'time_permit', 'late', 'early_leave', 'incomplete'))
               or (en.status = 'absent' and h.status = 'absent'))
        where h.employee_id = e.id and h.work_date = g.d::date and h.source = 'manual'
     )
$$;

-- Raw activation with explicit job-title UUID; branch or department remains mandatory.
create or replace function app.attendance_manual_activate__raw(
  p_portal text, p_branch uuid, p_department uuid, p_include_sub boolean, p_reason text, p_starts_on date, p_job_title uuid
) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare today date := app.hr_local_date(now()); v_start date; v_id uuid; v_reason text := btrim(coalesce(p_reason, '')); v_emp int; v_cleared int := 0; m date; r record; v_other jsonb;
begin
  if not app.has_role(array['it_admin']) then raise exception 'PERMISSION_DENIED'; end if;
  perform app.require_can('it.integrations.attendance-manual', 'execute');
  if p_portal is null or p_portal = 'employee' or not exists (select 1 from public.permission_portal_roles where portal = p_portal)
     or not exists (select 1 from public.permission_units u where u.key = p_portal || '.manual-attendance') then raise exception 'ATT_MANUAL_PORTAL_INVALID'; end if;
  if p_branch is null and p_department is null then raise exception 'ATT_MANUAL_SCOPE_REQUIRED'; end if;
  if (p_branch is not null and not exists (select 1 from public.branches b where b.id = p_branch and b.archived_at is null))
     or (p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.archived_at is null and not d.is_job_title))
     or (p_job_title is not null and not exists (select 1 from public.departments t where t.id = p_job_title and t.is_job_title and t.is_active and t.archived_at is null)) then
    raise exception 'ATT_MANUAL_SCOPE_INVALID';
  end if;
  if length(v_reason) < 3 then raise exception 'ATT_MANUAL_REASON_REQUIRED'; end if;
  v_start := coalesce(p_starts_on, today);
  if v_start > today or v_start < today - 31 then raise exception 'ATT_MANUAL_START_INVALID'; end if;
  for m in select g::date from generate_series(date_trunc('month', v_start), date_trunc('month', today), interval '1 month') g loop
    perform app.hr_payroll_lock_range(m, m);
    if app.hr_month_locked(m) then raise exception 'HR_MONTH_LOCKED'; end if;
    if app.hr_month_confirmed(m) then raise exception 'HR_ATTENDANCE_CONFIRMED'; end if;
  end loop;
  select count(*) into v_emp from public.employees e
   where e.archived_at is null and (e.terminated_at is null or e.terminated_at >= v_start)
     and (p_branch is null or e.branch_id = p_branch)
     and (p_department is null or e.department_id = p_department or (coalesce(p_include_sub, true) and e.department_id in (select app.hr_department_tree(p_department))))
     and (p_job_title is null or e.job_title_id = p_job_title)
     and not app.manual_att_is_contractor(e.id);
  if v_emp = 0 then raise exception 'ATT_MANUAL_SCOPE_EMPTY'; end if;
  begin
    insert into public.attendance_manual_activations (portal, branch_id, department_id, job_title_id, include_sub_departments, starts_on, reason, activated_by)
    values (p_portal, p_branch, p_department, p_job_title, coalesce(p_include_sub, true), v_start, v_reason, auth.uid()) returning id into v_id;
  exception when unique_violation then raise exception 'ATT_MANUAL_DUPLICATE_ACTIVE';
  end;
  for r in select distinct d.employee_id, d.work_date from public.hr_attendance_days d
            where d.source = 'auto' and d.work_date between v_start and today and app.manual_att_blocks_auto(d.employee_id, d.work_date) loop
    perform app.hr_evaluate_day(r.employee_id, r.work_date);
    v_cleared := v_cleared + 1;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'portal', o.portal)), '[]'::jsonb) into v_other
    from public.attendance_manual_activations o where o.status = 'active' and o.id <> v_id;
  perform app.manual_att_notify(v_id, 'on');
  return jsonb_build_object('id', v_id, 'portal', p_portal, 'job_title_id', p_job_title, 'starts_on', v_start, 'employees', v_emp, 'cleared_auto_days', v_cleared, 'other_active', v_other);
end$$;

-- Raw legacy signature: no title means the original, unfiltered title scope.
create or replace function app.attendance_manual_activate__raw(
  p_portal text, p_branch uuid, p_department uuid, p_include_sub boolean, p_reason text, p_starts_on date
) returns jsonb language plpgsql security definer set search_path = public, app as $$
begin
  return app.attendance_manual_activate__raw(p_portal, p_branch, p_department, p_include_sub, p_reason, p_starts_on, null::uuid);
end$$;
revoke all on function app.attendance_manual_activate__raw(text, uuid, uuid, boolean, text, date),
  app.attendance_manual_activate__raw(text, uuid, uuid, boolean, text, date, uuid)
  from public, anon, authenticated;

-- Patch the existing deactivation loop rather than replacing its audit/recalculation behavior.
create or replace function pg_temp.att_manual_replace(p_sig regprocedure, p_anchor text, p_replacement text, p_marker text)
returns void language plpgsql as $$
declare v_def text; v_changed text; v_hits int;
begin
  v_def := pg_get_functiondef(p_sig);
  if p_marker is not null and position(p_marker in v_def) > 0 then return; end if;
  v_hits := (length(v_def) - length(replace(v_def, p_anchor, ''))) / length(p_anchor);
  if v_hits <> 1 then
    raise exception 'ATT_MANUAL_JOB_TITLE_PATCH: % — المرجع وُجد % مرة (المطلوب مرة واحدة)', p_sig::text, v_hits;
  end if;
  v_changed := replace(v_def, p_anchor, p_replacement);
  execute v_changed;
end$$;

select pg_temp.att_manual_replace(
  'app.attendance_manual_deactivate__raw(uuid,date,text)'::regprocedure,
  $a$and (a.department_id is null or e.department_id = a.department_id or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))$a$,
  $r$and (a.department_id is null or e.department_id = a.department_id or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))
              and (a.job_title_id is null or e.job_title_id = a.job_title_id)$r$,
  'a.job_title_id is null or e.job_title_id = a.job_title_id');

-- معاينة دقيقة للتقاطع: التسمية الوظيفية مستقلة عن الفرع والقسم، وتظهر فقط إذا وُجد موظف مشترك.
create or replace function public.attendance_manual_scope_preview(
  p_branch uuid, p_department uuid, p_include_sub boolean, p_job_title uuid
) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v_all int; v_nopin int; v_contr int; v_sample jsonb; v_over jsonb; today date := app.hr_local_date(now());
begin
  perform app.require_can('it.integrations.attendance-manual', 'view');
  if p_branch is null and p_department is null then raise exception 'ATT_MANUAL_SCOPE_REQUIRED'; end if;
  if (p_branch is not null and not exists (select 1 from public.branches b where b.id = p_branch and b.archived_at is null))
     or (p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.archived_at is null and not d.is_job_title))
     or (p_job_title is not null and not exists (select 1 from public.departments t where t.id = p_job_title and t.is_job_title and t.is_active and t.archived_at is null)) then
    raise exception 'ATT_MANUAL_SCOPE_INVALID';
  end if;
  with sc as (
    select e.id, e.full_name, e.biometric_pin, e.branch_id, e.department_id, e.job_title_id,
           app.manual_att_is_contractor(e.id) as is_contr
      from public.employees e
     where e.archived_at is null and (e.terminated_at is null or e.terminated_at >= today)
       and (p_branch is null or e.branch_id = p_branch)
       and (p_department is null or e.department_id = p_department or (coalesce(p_include_sub, true) and e.department_id in (select app.hr_department_tree(p_department))))
       and (p_job_title is null or e.job_title_id = p_job_title)
  )
  select count(*) filter (where not is_contr),
         count(*) filter (where biometric_pin is null and not is_contr),
         count(*) filter (where is_contr),
         coalesce(jsonb_agg(full_name order by full_name) filter (where not is_contr), '[]'::jsonb),
         (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'portal', o.portal, 'portal_label', app.manual_att_portal_label(o.portal))), '[]'::jsonb)
            from public.attendance_manual_activations o
           where o.status = 'active'
             and exists (
               select 1 from sc e
                where (o.branch_id is null or e.branch_id = o.branch_id)
                  and (o.department_id is null or e.department_id = o.department_id
                       or (o.include_sub_departments and e.department_id in (select app.hr_department_tree(o.department_id))))
                  and (o.job_title_id is null or e.job_title_id = o.job_title_id)
             ))
    into v_all, v_nopin, v_contr, v_sample, v_over
    from sc;
  return jsonb_build_object('employees', coalesce(v_all, 0), 'no_pin', coalesce(v_nopin, 0), 'contractors', coalesce(v_contr, 0),
    'sample', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select jsonb_array_elements(v_sample) x limit 8) s), 'overlapping', v_over);
end$$;

-- RPC القديم يبقى صالحاً كاختصار بلا مسمى؛ جميع الاستدعاءات الجديدة ترسل UUID المسمّى صراحةً.
create or replace function public.attendance_manual_scope_preview(
  p_branch uuid default null, p_department uuid default null, p_include_sub boolean default true
) returns jsonb language plpgsql stable security definer set search_path = public, app as $$
begin
  return public.attendance_manual_scope_preview(p_branch, p_department, p_include_sub, null::uuid);
end$$;

-- تعداد الموظفين في البطاقة والكشف، والأيام المعلّقة، كلها تستخدم مرشح المسمّى المخزّن بالتفعيل.
create or replace function public.attendance_manual_list(p_only_active boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare today date := app.hr_local_date(now()); out jsonb := '[]'::jsonb; a record; v_pending int; v_dates int; v_entries int; v_emp int;
begin
  perform app.require_can('it.integrations.attendance-manual', 'view');
  for a in select * from public.attendance_manual_activations x where (not coalesce(p_only_active, false)) or x.status = 'active' order by (x.status = 'active') desc, x.activated_at desc limit 200 loop
    select count(distinct (p.employee_id, p.work_date)), count(distinct p.work_date) into v_pending, v_dates
      from app.manual_att_pending_days(a.starts_on, least(coalesce(a.ends_on, today), today), a.id) p;
    select count(*) into v_entries from public.attendance_manual_entries en where en.activation_id = a.id;
    select count(*) into v_emp from public.employees e
     where e.archived_at is null and (e.terminated_at is null or e.terminated_at >= a.starts_on)
       and (a.branch_id is null or e.branch_id = a.branch_id)
       and (a.department_id is null or e.department_id = a.department_id or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))
       and (a.job_title_id is null or e.job_title_id = a.job_title_id)
       and not app.manual_att_is_contractor(e.id);
    out := out || jsonb_build_array(jsonb_build_object('id', a.id, 'portal', a.portal, 'portal_label', app.manual_att_portal_label(a.portal), 'status', a.status,
      'branch_id', a.branch_id, 'department_id', a.department_id, 'job_title_id', a.job_title_id, 'include_sub_departments', a.include_sub_departments,
      'scope_label', app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id),
      'starts_on', a.starts_on, 'ends_on', a.ends_on, 'reason', a.reason, 'activated_by_name', app.user_display_name(a.activated_by), 'activated_at', a.activated_at,
      'ended_by_name', case when a.ended_by is null then null else app.user_display_name(a.ended_by) end, 'ended_at', a.ended_at, 'end_note', a.end_note,
      'employees', v_emp, 'entries', v_entries, 'pending_days', v_pending, 'pending_dates', v_dates));
  end loop;
  return out;
end$$;

-- Existing reads use the same title-aware helper and return the stored ID to clients.
select pg_temp.att_manual_replace(
  'public.manual_att_sheet_get(uuid,date)'::regprocedure,
  $a$'branch_id', a.branch_id, 'department_id', a.department_id, 'include_sub_departments', a.include_sub_departments$a$,
  $r$'branch_id', a.branch_id, 'department_id', a.department_id, 'job_title_id', a.job_title_id, 'include_sub_departments', a.include_sub_departments$r$,
  $m$'job_title_id', a.job_title_id$m$);
select pg_temp.att_manual_replace(
  'public.manual_att_sheet_get(uuid,date)'::regprocedure,
  $a$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments)$a$,
  $r$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)$r$,
  'app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)');
select pg_temp.att_manual_replace(
  'public.manual_att_sheet_get(uuid,date)'::regprocedure,
  $a$and (a.department_id is null or e.department_id = a.department_id or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))));$a$,
  $r$and (a.department_id is null or e.department_id = a.department_id or (a.include_sub_departments and e.department_id in (select app.hr_department_tree(a.department_id))))
     and (a.job_title_id is null or e.job_title_id = a.job_title_id);$r$,
  'and (a.job_title_id is null or e.job_title_id = a.job_title_id)');

select pg_temp.att_manual_replace(
  'public.manual_att_my_activations()'::regprocedure,
  $a$'starts_on', a.starts_on, 'ends_on', a.ends_on, 'pending', v_n, 'scope_label'$a$,
  $r$'starts_on', a.starts_on, 'ends_on', a.ends_on, 'job_title_id', a.job_title_id, 'pending', v_n, 'scope_label'$r$,
  $m$'job_title_id', a.job_title_id$m$);
select pg_temp.att_manual_replace(
  'public.manual_att_my_activations()'::regprocedure,
  $a$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments)$a$,
  $r$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)$r$,
  'app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)');

-- حافظ على مستلمي إشعار الإنتاج (20261127000500) والتذكير، مع تحديث وصف النطاق فقط.
select pg_temp.att_manual_replace(
  'app.manual_att_notify(uuid,text)'::regprocedure,
  $a$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments)$a$,
  $r$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)$r$,
  'app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)');
select pg_temp.att_manual_replace(
  'app.manual_att_remind()'::regprocedure,
  $a$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments)$a$,
  $r$app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)$r$,
  'app.manual_att_scope_label(a.branch_id, a.department_id, a.include_sub_departments, a.job_title_id)');

-- New 8-argument write path (existing 6/7-argument signatures stay compatible with no title).
create or replace function public.attendance_manual_activate(
  p_portal text, p_branch uuid, p_department uuid, p_include_sub boolean, p_reason text, p_starts_on date,
  p_recorders uuid[], p_job_title uuid
) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare result jsonb; v_activation uuid;
begin
  perform app.guard_duplicate('attendance_manual_activate', jsonb_build_object(
    'p_portal', p_portal, 'p_branch', p_branch, 'p_department', p_department, 'p_include_sub', p_include_sub,
    'p_reason', p_reason, 'p_starts_on', p_starts_on, 'p_recorders', p_recorders, 'p_job_title', p_job_title));
  result := app.attendance_manual_activate__raw(p_portal, p_branch, p_department, p_include_sub, p_reason, p_starts_on, p_job_title);
  v_activation := (result ->> 'id')::uuid;
  perform app.attendance_manual_recorders_set__raw(v_activation, p_recorders);
  perform app.manual_att_notify(v_activation, 'on');
  return result;
end$$;

-- Old recorder RPC remains equivalent to an explicit NULL title.
create or replace function public.attendance_manual_activate(
  p_portal text, p_branch uuid, p_department uuid, p_include_sub boolean, p_reason text, p_starts_on date, p_recorders uuid[]
) returns jsonb language plpgsql security definer set search_path = public, app as $$
declare result jsonb; v_activation uuid;
begin
  perform app.guard_duplicate('attendance_manual_activate', jsonb_build_object(
    'p_portal', p_portal, 'p_branch', p_branch, 'p_department', p_department, 'p_include_sub', p_include_sub,
    'p_reason', p_reason, 'p_starts_on', p_starts_on, 'p_recorders', p_recorders, 'p_job_title', null));
  result := app.attendance_manual_activate__raw(p_portal, p_branch, p_department, p_include_sub, p_reason, p_starts_on, null::uuid);
  v_activation := (result ->> 'id')::uuid;
  perform app.attendance_manual_recorders_set__raw(v_activation, p_recorders);
  perform app.manual_att_notify(v_activation, 'on');
  return result;
end$$;

-- Original RPC without recorder list remains safe and creates a broad-by-title activation only.
create or replace function public.attendance_manual_activate(
  p_portal text, p_branch uuid default null, p_department uuid default null,
  p_include_sub boolean default true, p_reason text default null, p_starts_on date default null
) returns jsonb language plpgsql security definer set search_path = public, app as $$
begin
  perform app.guard_duplicate('attendance_manual_activate', jsonb_build_object(
    'p_portal', p_portal, 'p_branch', p_branch, 'p_department', p_department, 'p_include_sub', p_include_sub,
    'p_reason', p_reason, 'p_starts_on', p_starts_on, 'p_job_title', null));
  return app.attendance_manual_activate__raw(p_portal, p_branch, p_department, p_include_sub, p_reason, p_starts_on, null::uuid);
end$$;

-- لا تغيّر صلاحيات وحدة التفعيل ولا قناة البوابة المستقلة.
revoke all on function public.attendance_manual_activate(text, uuid, uuid, boolean, text, date),
  public.attendance_manual_activate(text, uuid, uuid, boolean, text, date, uuid[]),
  public.attendance_manual_activate(text, uuid, uuid, boolean, text, date, uuid[], uuid),
  public.attendance_manual_scope_preview(uuid, uuid, boolean),
  public.attendance_manual_scope_preview(uuid, uuid, boolean, uuid),
  public.attendance_manual_list(boolean) from public, anon;
grant execute on function public.attendance_manual_activate(text, uuid, uuid, boolean, text, date),
  public.attendance_manual_activate(text, uuid, uuid, boolean, text, date, uuid[]),
  public.attendance_manual_activate(text, uuid, uuid, boolean, text, date, uuid[], uuid),
  public.attendance_manual_scope_preview(uuid, uuid, boolean),
  public.attendance_manual_scope_preview(uuid, uuid, boolean, uuid),
  public.attendance_manual_list(boolean) to authenticated;

comment on function public.attendance_manual_activate(text, uuid, uuid, boolean, text, date, uuid[], uuid) is
  'تفعيل الحضور اليدوي بنطاق فرع/قسم مطلوب ومسمّى وظيفي UUID اختياري مستقل؛ يضبط التفويض في المعاملة نفسها.';
