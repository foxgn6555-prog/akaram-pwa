-- 20261204000500_cron_run_details_retention.sql
--
-- تنظيف سجل المهام المجدولة مع صيانة تلقائية دائمة.
--
-- ## القياس على الإنتاج (2026-12-03)
--   · `cron.job_run_details` = **١٠٥ ميجا = ٣٣٪ من حجم قاعدة ٣١٩ ميجا**.
--   · ١٤٥,٨٤٢ صفاً، منها **١٠٤,٨٩٨ صفاً (٧٢٪) أقدم من ٧ أيام**.
--   · ٢,٣٥٦ صفاً تُضاف يومياً (٢١ مهمة، أربع منها كل دقيقة).
--   · نقطة ألم إضافية: `update cron.job_run_details` = ٣٥٨ م.ث للنداء (٢,١٣٥ نداءً)
--     و`insert` = ٤٧ م.ث — حجم الجدول نفسه يبطّئ كل دورة جدولة.
--
-- ## القرار (بموافقة المستخدم)
--   الاحتفاظ بـ**٧ أيام** كاملة، وتنظيف يومي تلقائي عند ٠٢:٣٠ بتوقيت غرينتش.
--   لا حذف لسجلات المهام الناجحة الحديثة، ولا مساس بـ`cron.job` نفسه.
--
-- ## ما لا يغيّره
--   · لا يعطّل أي مهمة ولا يحذف تعريفاً.
--   · لا يمسّ `net._http_response` (٠.٨ ميجا فقط — لا يستحق).
--   · لا يستخدم `vacuum full` (يقفل الجدول) — يعتمد على autovacuum بعد الحذف.

-- الاحتفاظ ٧ أيام، بحذف على دفعات كي لا يطول القفل
create or replace function app.cron_run_details_prune(p_keep_days integer default 7)
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'cron'
as $function$
declare
  v_cutoff timestamptz;
  v_deleted bigint := 0;
  v_batch bigint;
begin
  if p_keep_days is null or p_keep_days < 1 then
    raise exception 'CRON_PRUNE_KEEP_DAYS_INVALID: %', p_keep_days using errcode = 'invalid_parameter_value';
  end if;
  v_cutoff := now() - make_interval(days => p_keep_days);
  loop
    delete from cron.job_run_details
     where runid in (select runid from cron.job_run_details
                      where start_time < v_cutoff
                      limit 20000);
    get diagnostics v_batch = row_count;
    v_deleted := v_deleted + v_batch;
    exit when v_batch = 0;
  end loop;
  return v_deleted;
end $function$;

comment on function app.cron_run_details_prune(integer) is
  'يحذف سجلات تشغيل المهام الأقدم من p_keep_days على دفعات. يعيد عدد الصفوف المحذوفة.';

revoke all on function app.cron_run_details_prune(integer) from public;
grant execute on function app.cron_run_details_prune(integer) to service_role;

-- جدولة يومية عند ٠٢:٣٠ (بعد مسح المستودع ٠٢:٠٠ وقبل مهام الصباح)
select cron.unschedule('cron-run-details-prune-daily')
 where exists (select 1 from cron.job where jobname = 'cron-run-details-prune-daily');

select cron.schedule(
  'cron-run-details-prune-daily',
  '30 2 * * *',
  $$select app.cron_run_details_prune(7)$$
);

-- ---------------------------------------------------------------------------
-- فحص ذاتي
-- ---------------------------------------------------------------------------
do $$
declare
  v_job int;
  v_def text;
begin
  select count(*) into v_job from cron.job where jobname = 'cron-run-details-prune-daily';
  if v_job <> 1 then
    raise exception 'CRON_PRUNE_CHECK: job not scheduled (found %)', v_job;
  end if;

  v_def := pg_get_functiondef('app.cron_run_details_prune(integer)'::regprocedure);
  if position('security definer' in lower(v_def)) = 0 then
    raise exception 'CRON_PRUNE_CHECK: not security definer';
  end if;
  if position('limit 20000' in v_def) = 0 then
    raise exception 'CRON_PRUNE_CHECK: batching lost';
  end if;
  if position('p_keep_days < 1' in v_def) = 0 then
    raise exception 'CRON_PRUNE_CHECK: keep-days guard lost';
  end if;
  if has_function_privilege('anon', 'app.cron_run_details_prune(integer)', 'execute') then
    raise exception 'CRON_PRUNE_CHECK: anon must not execute';
  end if;

  raise notice 'CRON_PRUNE_CHECK ok';
end $$;
