import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// اختبار استعلام المطابقة الحقيقي بنسخة تجريبية محدودة؛ بقية المخطط مصغّر.
const foundation = readFileSync('scripts/sql/draft-unified-driver-tax-foundation.sql', 'utf8')
const amountFunction = foundation.match(
  /create or replace function app\.unified_employee_rented_tax_amount\(p_mode text, p_amount numeric, p_gross numeric, p_vehicle_count integer\)[\s\S]*?\$fn\$;/,
)?.[0]
if (!amountFunction) throw new Error('TAX_AMOUNT_FUNCTION_NOT_FOUND')
let db: PGlite
beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create schema app; create role anon; create role authenticated;
    create function app.has_role(text[]) returns boolean language sql stable as $$ select true $$;
    create function app.hr_hour_bank(uuid,date) returns table(deduction_minutes int) language sql stable as $$ select 0 $$;
    create function app.hr_incomplete_payable(uuid,date) returns boolean language sql stable as $$ select false $$;
    create function app.hr_policy_bool(text,boolean) returns boolean language sql stable as $$ select $2 $$;
    create function app.hr_employee_sort_key(text) returns text language sql immutable as $$ select $1 $$;
    create table public.hr_month_exports(id uuid primary key,period_month date,status text,version int);
    create table public.hr_month_export_rows(
      id uuid primary key,export_id uuid,employee_id uuid,employee_number text,full_name text,department_name text,branch_name text,pay_type text,
      gross_amount numeric, deductions_total numeric, proposed_net numeric, final_net numeric,
      daily_rate numeric default 0,payable_days numeric default 0,allowances_total numeric default 0,
      salary_model text,base_salary numeric default 0,day_rate numeric default 0,proration_ratio numeric default 1,covered_days numeric default 0,
      fixed_deductions_total numeric default 0,ops_deduction_amount numeric default 0,ops_deduction_days_amount numeric default 0,
      auto_deduction_amount numeric default 0,advance_installment numeric default 0,rented_tax_amount numeric default 0,rented_tax_pct numeric default 0,rented_tax_vehicle text,
      overtime_amount numeric default 0,overtime_paid_minutes integer default 0,working_days integer default 0,days_present integer default 0,days_absent integer default 0,
      days_incomplete integer default 0,days_leave integer default 0,unevaluated_days integer default 0,hour_bank_enabled boolean default false,
      auto_deduction_minutes numeric default 0,auto_deduction_days numeric default 0,auto_deduction_basis text,ops_deduction_days numeric default 0,days_in_month integer default 30
    );
    create table public.hr_attendance_days(employee_id uuid,work_date date,is_rest_day boolean,status text,proposed_deduction_minutes numeric,proposed_deduction_days numeric,deduction_waived boolean);
    create table public.hr_leave_types(id uuid,is_paid boolean);
    create table public.hr_leaves(employee_id uuid,leave_type_id uuid,status text,kind text,start_date date,end_date date);
    create table public.hr_attendance_deductions(employee_id uuid,period_month date,amount numeric,days numeric);
    create table public.hr_overtime_payouts(employee_id uuid,payroll_month date,amount numeric,status text);
  `)
  await db.exec(amountFunction)
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-reconcile.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-finance-reconcile-input.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-finance-reconcile-test.sql', 'utf8'))
  await db.exec(`
    insert into public.hr_month_exports values('00000000-0000-0000-0000-000000000001','2026-12-01','exported',1);
    insert into public.hr_month_export_rows(id,export_id,employee_id,employee_number,full_name,pay_type,gross_amount,base_salary,deductions_total,proposed_net,final_net,rented_tax_amount,rented_tax_pct,unified_tax_schema) values
      ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000010','E1','قديم','monthly',100000,100000,3000,97000,97000,3000,3,'legacy'),
      ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000011','E2','ثابت','monthly',1000000,1000000,40000,960000,960000,40000,0,'unified');
    insert into app.unified_employee_tax_reconcile_inputs(row_id,gross,mode,amount,vehicle_ids,destination,match_id) values (
      '00000000-0000-0000-0000-000000000003',1000000,'fixed',20000,
      array['00000000-0000-0000-0000-000000000020','00000000-0000-0000-0000-000000000021']::uuid[], 'employee', null);
  `)
}, 30000)
afterAll(async () => {
  await db?.close()
})
describe('نسخة مطابقة المالية التجريبية', () => {
  it('تحافظ على استعلام المالية من الترحيل عدا اسم الاختبار ومعادلة الضريبة', () => {
    const source = readFileSync('supabase/migrations/00298_paid_overtime.sql', 'utf8')
    const original = source.match(
      /create or replace function app\.finance_payroll_reconcile__raw\(p_month date\)[\s\S]*?\$\$;/,
    )?.[0]
    expect(original).toBeTruthy()
    const expected = original
      ?.replace(
        'app.finance_payroll_reconcile__raw(p_month date)',
        'app.unified_finance_payroll_reconcile__test(p_month date)',
      )
      .replace(
        'round(coalesce(r.gross_amount, 0) * coalesce(r.rented_tax_pct, 0) / 100, 2) as tax_exp',
        'app.unified_employee_tax_expected_for_row(r.unified_tax_schema, r.id, r.gross_amount, r.rented_tax_pct) as tax_exp',
      )
    expect(readFileSync('scripts/sql/draft-unified-finance-reconcile-test.sql', 'utf8')).toContain(
      expected,
    )
  })
  it('تبقي كشف النسبة القديم وتطابق الثابت على آليتين', async () => {
    const result = await db.query<{ employee_number: string; money_ok: boolean; issues: string[] }>(
      "select employee_number,money_ok,issues from app.unified_finance_payroll_reconcile__test('2026-12-01') order by employee_number",
    )
    expect(result.rows).toMatchObject([
      { employee_number: 'E1', money_ok: true, issues: [] },
      { employee_number: 'E2', money_ok: true, issues: [] },
    ])
  })
  it('تطابق استقطاعاً صفرياً للموظف عند تحويل المستحق المطابق للآليات في بيانات الاختبار', async () => {
    await db.exec('begin')
    await db.exec(
      "update public.hr_month_export_rows set rented_tax_amount=0,deductions_total=0,proposed_net=1000000,final_net=1000000 where employee_number='E2'; update app.unified_employee_tax_reconcile_inputs set destination='rented',match_id='00000000-0000-0000-0000-000000000030' where row_id='00000000-0000-0000-0000-000000000003'",
    )
    const result = await db.query<{ money_ok: boolean; issues: string[] }>(
      "select money_ok,issues from app.unified_finance_payroll_reconcile__test('2026-12-01') where employee_number='E2'",
    )
    expect(result.rows[0]).toMatchObject({ money_ok: true, issues: [] })
    await db.exec('rollback')
  })
  it('تكشف اختلاف الضريبة ولا تخفيه', async () => {
    await db.exec(
      "update public.hr_month_export_rows set rented_tax_amount=39000 where employee_number='E2'",
    )
    const result = await db.query<{ money_ok: boolean; issues: string[] }>(
      "select money_ok,issues from app.unified_finance_payroll_reconcile__test('2026-12-01') where employee_number='E2'",
    )
    expect(result.rows[0]?.money_ok).toBe(false)
    expect(result.rows[0]?.issues).toContain('RENTED_TAX_MISMATCH')
    await db.exec(
      "update public.hr_month_export_rows set rented_tax_amount=40000 where employee_number='E2'",
    )
  })
  it('توقف المطابقة إذا غابت اللقطة أو تغير الإجمالي بدلاً من معاملتها ككشف قديم', async () => {
    await db.exec('begin')
    await db.exec('delete from app.unified_employee_tax_reconcile_inputs')
    await expect(
      db.query("select * from app.unified_finance_payroll_reconcile__test('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_SNAPSHOT_REQUIRED')
    await db.exec('rollback')
    await db.exec('begin')
    await db.exec(
      "update public.hr_month_export_rows set gross_amount=1100000 where employee_number='E2'",
    )
    await expect(
      db.query("select * from app.unified_finance_payroll_reconcile__test('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_SNAPSHOT_GROSS_CHANGED')
    await db.exec('rollback')
  })
})
