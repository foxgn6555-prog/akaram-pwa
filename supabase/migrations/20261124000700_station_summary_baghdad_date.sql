-- 20261124000700 — توحيد تاريخ «اليوم» في ملخص المحطة مع تاريخ العمل في بغداد.
-- جلسة PostgreSQL قد تعمل بتوقيت UTC، فيختلف current_date عن تاريخ التشغيل المحلي بعد 21:00 UTC.
create or replace function app.ts_weight_summary(p_days integer default 7)
returns jsonb
language sql stable security definer set search_path = public as $$
  with business_day as materialized (
    select (now() at time zone 'Asia/Baghdad')::date as today
  )
  select case
    when not app.has_role(array['transfer_station','ops_room','super_admin',
                                'executive_director','deputy_director']) then '{}'::jsonb
    else (
      select jsonb_build_object(
        'total_records',  count(*) filter (where r.archived_at is null),
        'today_records',  count(*) filter (where r.log_date = d.today and r.archived_at is null),
        'pending_ops',    count(*) filter (where r.status = 'draft' and r.archived_at is null),
        'submitted_ops',  count(*) filter (where r.status = 'submitted_to_ops' and r.archived_at is null),
        'archived',       count(*) filter (where r.archived_at is not null),
        'total_net_tons', coalesce(sum(r.net_weight) filter (where r.archived_at is null), 0),
        'today_net_tons', coalesce(sum(r.net_weight) filter (where r.log_date = d.today and r.archived_at is null), 0),
        'today_violations', (select count(*) from public.ts_violations v
                              cross join business_day bd
                              where (v.violated_at at time zone 'Asia/Baghdad')::date = bd.today),
        'total_violations', (select count(*) from public.ts_violations)
      )
      from public.ts_weight_records r
      cross join business_day d
      where r.log_date >= d.today - (p_days * interval '1 day') or r.archived_at is not null
    )
  end
$$;
