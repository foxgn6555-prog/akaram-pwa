-- تجربة محلية فقط؛ لا تُنشر ولا تُنشئ ترحيلاً. لا يوجد مسار معتمد لإنشاء
-- مدخلات اللقطة أو إثبات آليات العمل، ولا حماية تكامل أو تزامن كاملة.
alter table public.hr_month_export_rows add column if not exists unified_tax_schema text not null default 'legacy'
  check (unified_tax_schema in ('legacy','unified'));
create table if not exists app.unified_employee_tax_reconcile_inputs (
  row_id uuid primary key references public.hr_month_export_rows(id),
  driver_id uuid,
  gross numeric not null,
  mode text check(mode in ('fixed','percent')),
  amount numeric,
  vehicle_ids uuid[] not null,
  destination text not null check(destination in ('employee','rented')),
  match_id uuid,
  evidence jsonb not null default '[]'::jsonb,
  rule_snapshot jsonb,
  match_snapshot jsonb
);
alter table app.unified_employee_tax_reconcile_inputs enable row level security;
revoke all on app.unified_employee_tax_reconcile_inputs from public,anon,authenticated;

create or replace function app.unified_employee_tax_expected_for_row(p_schema text,p_row uuid,p_gross numeric,p_legacy_pct numeric)
returns numeric language plpgsql stable security definer set search_path=pg_catalog,public,app as $fn$
declare s app.unified_employee_tax_reconcile_inputs;
begin
  if p_schema='legacy' then
    return app.unified_employee_tax_expected('legacy',p_gross,p_legacy_pct,null,null,null,null,null);
  end if;
  if p_schema is distinct from 'unified' then raise exception 'UNIFIED_TAX_SNAPSHOT_REQUIRED'; end if;
  select * into s from app.unified_employee_tax_reconcile_inputs where row_id=p_row;
  if not found then raise exception 'UNIFIED_TAX_SNAPSHOT_REQUIRED'; end if;
  if s.gross is distinct from p_gross then raise exception 'UNIFIED_TAX_SNAPSHOT_GROSS_CHANGED'; end if;
  return app.unified_employee_tax_expected('unified',s.gross,null,s.mode,s.amount,s.vehicle_ids,s.destination,s.match_id);
end
$fn$;
revoke all on function app.unified_employee_tax_expected_for_row(text,uuid,numeric,numeric) from public,anon,authenticated;
