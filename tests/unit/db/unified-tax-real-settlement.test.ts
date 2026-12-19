import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// SQL التسوية من الترحيل الحقيقي؛ الجداول والاعتماديات الأخرى مبسطة للاختبار فقط.
const migration = readFileSync('supabase/migrations/20261203000840_rented_daily_rate.sql', 'utf8')
const settlement = migration.match(
  /create or replace function app\.rented_settlement_rows\(p_month date\)[\s\S]*?\$\$;/,
)?.[0]
if (!settlement) throw new Error('RENTED_SETTLEMENT_FUNCTION_NOT_FOUND')
const legacyTaxMigration = readFileSync('supabase/migrations/00251_rented_vehicle_tax.sql', 'utf8')
const legacyApply = legacyTaxMigration.match(
  /create or replace function app\.rented_tax_apply_to_export\(p_export uuid, p_month date, p_employee uuid default null\) returns int[\s\S]*?end\$\$;/,
)?.[0]
if (!legacyApply) throw new Error('LEGACY_TAX_FUNCTION_NOT_FOUND')
const draft = readFileSync('scripts/sql/draft-unified-driver-tax-foundation.sql', 'utf8')
const payMigration = readFileSync(
  'supabase/migrations/20261203000300_rented_vehicle_attendance_payroll.sql',
  'utf8',
)
const legacyPay = payMigration.match(
  /create or replace function public\.rented_month_pay\(p_month date, p_note text default null\)[\s\S]*?end\$\$;/,
)?.[0]
const legacySheet = payMigration.match(
  /create or replace function public\.rented_payroll_sheet\(p_month date default null\)[\s\S]*?end\$\$;/,
)?.[0]
if (!legacyPay || !legacySheet) throw new Error('RENTED_PAY_FUNCTION_NOT_FOUND')
let db: PGlite
beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create schema app; create schema auth; create role anon; create role authenticated; create role service_role;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
    create function app.has_role(text[]) returns boolean language sql stable as $$ select coalesce(current_setting('test.allow',true),'yes') <> 'no' $$;
    create table public.employees(id uuid primary key, full_name text);
    create table public.station_external_drivers(id uuid primary key, full_name text, contractor_name text);
    create table public.garage_vehicles(id uuid primary key, db_number text, vehicle_name text, garage_parent_sector text, ownership_type text default 'rented');
    create table public.hr_month_exports(id uuid primary key, period_month date, status text, version integer, review_status text);
    create table public.hr_month_export_rows(id uuid primary key, export_id uuid, employee_id uuid, gross_amount numeric, pay_type text default 'monthly', rented_tax_amount numeric default 0, rented_tax_pct numeric default 0, rented_tax_vehicle text, rented_tax_source text, deductions_total numeric default 0, proposed_net numeric, final_net numeric);
    create table public.rented_attendance_days(driver_external_id uuid, vehicle_id uuid, day date, status text, tons_discharged numeric, shipments_counted numeric, trips_count numeric, shifts_counted numeric, departures_count numeric);
    create table public.rented_driver_salaries(driver_external_id uuid,vehicle_id uuid,month date,salary_mode text,monthly_amount numeric,daily_amount numeric,shipment_amount numeric,shift_amount numeric);
    create table public.rented_shipment_rates(effective_from date,shipment_price numeric,extra_shipment_price numeric,free_shipments numeric,shipment_minimum numeric,shift_price numeric,extra_shift_price numeric,free_shifts numeric,shift_minimum numeric);
    create table public.rented_vehicle_rate_overrides(vehicle_id uuid,shipment_price numeric,extra_shipment_price numeric,free_shipments numeric,shipment_minimum numeric,shift_price numeric,extra_shift_price numeric,free_shifts numeric,shift_minimum numeric);
    create table public.rented_vehicle_taxes(vehicle_id uuid,mode text,fixed_amount numeric,pct numeric);
    create table public.rented_vehicle_discharge_settings(vehicle_id uuid,monthly_target_tons numeric,tons_per_trip numeric);
    create table public.rented_vehicle_daily_rates(vehicle_id uuid,effective_from date);
    create table public.rented_attendance_months(month date primary key,status text,finance_by uuid,finance_at timestamptz,finance_note text,updated_at timestamptz);
    create table public.rented_attendance_audit(entity text,entity_id text,action text,after jsonb,reason text,actor uuid, constraint test_no_audit_failure check (reason is distinct from 'force failure'));
    create function app.rented_tax_rate_for(uuid,date) returns jsonb language sql stable as $$ select '{"pct":3,"source":"auto","vehicle":"V1"}'::jsonb $$;
    create function app.rented_daily_rate(uuid,date) returns numeric language sql stable as $$ select null::numeric $$;
    create function app.rented_calc_day_rate(integer,numeric,numeric) returns numeric language sql immutable as $$ select $1*$2 $$;
    create function app.rented_calc_piece_pay(numeric,numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$ select $1*$2 $$;
  `)
  await db.exec(settlement)
  await db.exec(legacyApply)
  await db.exec(draft)
  await db.exec(readFileSync('scripts/sql/draft-unified-rented-settlement-adapter.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-export-preview.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-reconcile.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-finance-reconcile-input.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-vehicle-evidence.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-export-apply.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-rented-snapshot.sql', 'utf8'))
  await db.exec(legacyPay)
  await db.exec(legacySheet)
  await db.exec(readFileSync('scripts/sql/draft-unified-rented-pay-gate.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-rented-sheet-gate.sql', 'utf8'))
  await db.exec(`
    insert into auth.users values ('00000000-0000-0000-0000-000000000001');
    select set_config('test.user','00000000-0000-0000-0000-000000000001',false);
    insert into public.station_external_drivers values ('00000000-0000-0000-0000-000000000002','سائق أول',null),('00000000-0000-0000-0000-000000000003','سائق ثان',null);
    insert into public.garage_vehicles(id,db_number,vehicle_name) values ('00000000-0000-0000-0000-000000000004','V1','آلية');
    insert into public.rented_shipment_rates(effective_from) values ('2026-01-01');
    insert into public.rented_attendance_days(driver_external_id,vehicle_id,day,status) values
      ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004','2026-12-01','present'),
      ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','2026-12-01','present');
    insert into public.rented_driver_salaries(driver_external_id,vehicle_id,month,salary_mode,daily_amount) values
      ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000004','2026-12-01','daily',100000),
      ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','2026-12-01','daily',200000);
    insert into public.rented_vehicle_taxes(vehicle_id,mode,fixed_amount) values ('00000000-0000-0000-0000-000000000004','fixed',5000);
    insert into public.employees(id,full_name) values ('00000000-0000-0000-0000-000000000007','سائق أول');
    insert into app.unified_rented_tax_drivers(id,external_driver_id,employee_id) values
      ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000007'),
      ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000003',null);
    select public.deputy_unified_tax_rule_set('00000000-0000-0000-0000-000000000005','2026-12-01','percent',3,'قرار');
  `)
}, 30000)
afterAll(async () => {
  await db?.close()
})
describe('المسودة مع استعلام التسوية الفعلي وتبعيات محلية مبسطة', () => {
  it('الاستعلام الحالي يطبق ضريبة الآلية على السائقين لاختلاف عمله عن المطلوب', async () => {
    const { rows } = await db.query<{ base_amount: string; tax_amount: string }>(
      "select base_amount,tax_amount from app.rented_settlement_rows('2026-12-01') order by driver_external_id",
    )
    expect(rows.map((r) => Number(r.base_amount))).toEqual([100000, 200000])
    expect(rows.map((r) => Number(r.tax_amount))).toEqual([5000, 5000])
  })
  it('تستبدل المعاينة التجريبية ضريبة الآلية بقاعدة كل سائق وتبقي الصافي متسقاً', async () => {
    const { rows } = await db.query<{
      item: { tax_amount: number; net_amount: number; tax_set: boolean }
    }>(
      "select item from app.unified_tax_preview_rented_rows('2026-12-01') item order by item->>'driver_external_id'",
    )
    expect(rows.map((r) => r.item.tax_amount)).toEqual([3000, 0])
    expect(rows.map((r) => r.item.net_amount)).toEqual([97000, 200000])
    expect(rows.map((r) => r.item.tax_set)).toEqual([true, false])
    const publicSheet = await db.query<{ sheet: { status: string; totals: { tax: number } } }>(
      "select public.rented_payroll_sheet('2026-12-01') sheet",
    )
    expect(publicSheet.rows[0]?.sheet).toMatchObject({ status: 'draft', totals: { tax: 3000 } })
    const original = await db.query<{ tax_amount: string }>(
      "select tax_amount from app.rented_settlement_rows('2026-12-01')",
    )
    expect(original.rows.map((r) => Number(r.tax_amount))).toEqual([5000, 5000])
  })
  it('تتطلب المعاينة مراجعة مطابقة الكشف وتوقف الحساب عند تغير مستحق الآلية الفعلي', async () => {
    await db.exec(`
      insert into public.hr_month_exports(id,period_month,status,version) values ('00000000-0000-0000-0000-000000000008','2026-12-01','exported',1);
      insert into public.hr_month_export_rows(id,export_id,employee_id,gross_amount,proposed_net,final_net) values ('00000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000007',100000,100000,100000);
    `)
    await expect(
      db.query("select * from app.unified_tax_preview_rented_rows('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await expect(db.query("select public.rented_payroll_sheet('2026-12-01')")).rejects.toThrow(
      'UNIFIED_TAX_MATCH_REVIEW_REQUIRED',
    )
    await db.query(
      "select public.deputy_unified_tax_confirm_match('00000000-0000-0000-0000-000000000005','2026-12-01','مراجعة المستحق')",
    )
    const matched = await db.query<{ tax: string }>(
      "select app.unified_tax_quote_employee('00000000-0000-0000-0000-000000000005','2026-12-01',100000,1) tax",
    )
    expect(Number(matched.rows[0]?.tax)).toBe(0)
    const hrPreview = await db.query<{ result: { tax: number; proposed_net_after: number } }>(
      "select app.unified_tax_preview_employee_export('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000008',1) result",
    )
    expect(hrPreview.rows[0]?.result).toMatchObject({ tax: 0, proposed_net_after: 100000 })
    await db.exec('begin')
    await db.query(
      "select app.unified_tax_test_apply_employee('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000008')",
    )
    const applied = await db.query<{
      rented_tax_amount: string
      destination: string
      match_captured: boolean
    }>(
      "select r.rented_tax_amount,s.destination,(s.match_snapshot is not null) match_captured from public.hr_month_export_rows r join app.unified_employee_tax_reconcile_inputs s on s.row_id=r.id where r.id='00000000-0000-0000-0000-000000000009'",
    )
    expect(applied.rows[0]?.destination).toBe('rented')
    expect(Number(applied.rows[0]?.rented_tax_amount)).toBe(0)
    expect(applied.rows[0]?.match_captured).toBe(true)
    await db.exec('rollback')
    // اختلاف المبلغ وحده لا يكفي: يظل متوقفاً إلى أن يقر المعاون أن العملين منفصلان.
    await db.exec('begin')
    await db.exec(
      "update public.rented_driver_salaries set daily_amount=110000 where driver_external_id='00000000-0000-0000-0000-000000000002'",
    )
    await db.query(
      "select public.deputy_unified_tax_confirm_distinct('00000000-0000-0000-0000-000000000005','2026-12-01','تمت مراجعة العملين منفصلين')",
    )
    await db.query(
      "select public.deputy_unified_tax_vehicle_review('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000004',true,'مراجعة عمل الموظف')",
    )
    await db.query(
      "select app.unified_tax_test_apply_employee('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000008')",
    )
    const separate = await db.query<{
      tax: string
      expected: string
      destination: string
      match_captured: boolean
    }>(
      "select r.rented_tax_amount tax,app.unified_employee_tax_expected_for_row(r.unified_tax_schema,r.id,r.gross_amount,r.rented_tax_pct) expected,s.destination,(s.match_snapshot is not null) match_captured from public.hr_month_export_rows r join app.unified_employee_tax_reconcile_inputs s on s.row_id=r.id where r.id='00000000-0000-0000-0000-000000000009'",
    )
    expect(Number(separate.rows[0]?.tax)).toBe(3000)
    expect(Number(separate.rows[0]?.expected)).toBe(3000)
    expect(separate.rows[0]).toMatchObject({ destination: 'employee', match_captured: true })
    const rent = await db.query<{ tax: string }>(
      "select item->>'tax_amount' tax from app.unified_tax_preview_rented_rows('2026-12-01') item where item->>'driver_external_id'='00000000-0000-0000-0000-000000000002'",
    )
    expect(Number(rent.rows[0]?.tax)).toBe(3300)
    await db.exec('rollback')
    await db.query("select * from app.unified_tax_preview_rented_rows('2026-12-01')")
    await db.exec(
      "update public.rented_driver_salaries set daily_amount=110000 where driver_external_id='00000000-0000-0000-0000-000000000002'",
    )
    await expect(
      db.query("select * from app.unified_tax_preview_rented_rows('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await db.exec(
      "update public.rented_driver_salaries set daily_amount=100000 where driver_external_id='00000000-0000-0000-0000-000000000002'",
    )
  })
  it('تعاين كشف موظف مستقل بنسبة مرة واحدة أو ثابت لكل آلية دون تعديل السطر', async () => {
    await db.exec(`
      insert into public.employees(id,full_name) values ('00000000-0000-0000-0000-000000000020','موظف');
      insert into app.unified_rented_tax_drivers(id,employee_id) values ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000020');
      insert into public.hr_month_export_rows(id,export_id,employee_id,gross_amount,deductions_total,proposed_net,final_net)
        values('00000000-0000-0000-0000-000000000022','00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000020',1000000,50000,950000,950000);
      select public.deputy_unified_tax_rule_set('00000000-0000-0000-0000-000000000021','2026-12-01','percent',3,'قرار');
    `)
    const query =
      "select app.unified_tax_preview_employee_export('00000000-0000-0000-0000-000000000021','2026-12-01','00000000-0000-0000-0000-000000000008',2) result"
    // الدالة القديمة تُضاف إلى الإجمالي، لذا لا يجوز تشغيل المحول بعدها دون إزالة أثرها.
    await db.exec('begin')
    await db.query(
      "select app.rented_tax_apply_to_export('00000000-0000-0000-0000-000000000008','2026-12-01','00000000-0000-0000-0000-000000000020')",
    )
    const legacy = await db.query<{ rented_tax_amount: string; deductions_total: string }>(
      "select rented_tax_amount,deductions_total from public.hr_month_export_rows where id='00000000-0000-0000-0000-000000000022'",
    )
    expect(Number(legacy.rows[0]?.rented_tax_amount)).toBe(30000)
    expect(Number(legacy.rows[0]?.deductions_total)).toBe(80000)
    await expect(db.query(query)).rejects.toThrow('UNIFIED_TAX_ROW_ALREADY_TAXED')
    await db.exec('rollback')
    const percent = await db.query<{
      result: { tax: number; deductions_after: number; proposed_net_after: number }
    }>(query)
    expect(percent.rows[0]?.result).toMatchObject({
      tax: 30000,
      deductions_after: 80000,
      proposed_net_after: 920000,
    })
    await db.query(
      "select public.deputy_unified_tax_rule_set('00000000-0000-0000-0000-000000000021','2026-12-01','fixed',20000,'قرار جديد')",
    )
    const fixed = await db.query<{ result: { tax: number; deductions_after: number } }>(query)
    expect(fixed.rows[0]?.result).toMatchObject({ tax: 40000, deductions_after: 90000 })
    const apply =
      "select app.unified_tax_test_apply_employee('00000000-0000-0000-0000-000000000021','2026-12-01','00000000-0000-0000-0000-000000000008')"
    await expect(db.query(apply)).rejects.toThrow('UNIFIED_TAX_EVIDENCE_REQUIRED')
    await db.exec(
      "insert into public.garage_vehicles(id,db_number,vehicle_name) values ('00000000-0000-0000-0000-000000000024','V2','آلية ثانية')",
    )
    await db.query(
      "select public.deputy_unified_tax_vehicle_review('00000000-0000-0000-0000-000000000021','2026-12-01','00000000-0000-0000-0000-000000000004',true,'مراجعة سجل العمل')",
    )
    await db.query(
      "select public.deputy_unified_tax_vehicle_review('00000000-0000-0000-0000-000000000021','2026-12-01','00000000-0000-0000-0000-000000000024',true,'مراجعة سجل العمل')",
    )
    await db.exec('begin')
    await db.query(apply)
    const stored = await db.query<{
      rented_tax_amount: string
      deductions_total: string
      expected: string
      evidence_count: number
    }>(
      "select r.rented_tax_amount,r.deductions_total,app.unified_employee_tax_expected_for_row(r.unified_tax_schema,r.id,r.gross_amount,r.rented_tax_pct) expected,jsonb_array_length(s.evidence) evidence_count from public.hr_month_export_rows r join app.unified_employee_tax_reconcile_inputs s on s.row_id=r.id where r.id='00000000-0000-0000-0000-000000000022'",
    )
    expect(Number(stored.rows[0]?.rented_tax_amount)).toBe(40000)
    expect(Number(stored.rows[0]?.deductions_total)).toBe(90000)
    expect(Number(stored.rows[0]?.expected)).toBe(40000)
    expect(stored.rows[0]?.evidence_count).toBe(2)
    await expect(db.query(apply)).rejects.toThrow('UNIFIED_TAX_ALREADY_APPLIED')
    await db.exec('rollback')
    await db.exec(
      "delete from app.unified_employee_vehicle_evidence_audit where driver_id='00000000-0000-0000-0000-000000000021'; delete from app.unified_employee_vehicle_evidence where driver_id='00000000-0000-0000-0000-000000000021'",
    )
    const row = await db.query<{ rented_tax_amount: string; deductions_total: string }>(
      "select rented_tax_amount,deductions_total from public.hr_month_export_rows where id='00000000-0000-0000-0000-000000000022'",
    )
    expect(Number(row.rows[0]?.rented_tax_amount)).toBe(0)
    expect(Number(row.rows[0]?.deductions_total)).toBe(50000)
    await db.exec(
      "insert into public.hr_month_exports(id,period_month,status,version) values ('00000000-0000-0000-0000-000000000023','2026-12-01','exported',2)",
    )
    await expect(db.query(query)).rejects.toThrow('UNIFIED_TAX_EXPORT_NOT_LATEST')
    await db.exec(
      "delete from public.hr_month_exports where id='00000000-0000-0000-0000-000000000023'",
    )
    await db.exec(
      "update public.hr_month_export_rows set rented_tax_amount=1 where id='00000000-0000-0000-0000-000000000022'",
    )
    await expect(db.query(query)).rejects.toThrow('UNIFIED_TAX_ROW_ALREADY_TAXED')
    await db.exec(
      "delete from app.unified_rented_tax_audit where driver_id='00000000-0000-0000-0000-000000000021'; delete from app.unified_rented_tax_rules where driver_id='00000000-0000-0000-0000-000000000021'; delete from app.unified_rented_tax_drivers where id='00000000-0000-0000-0000-000000000021'; delete from public.hr_month_export_rows where id='00000000-0000-0000-0000-000000000022'",
    )
  })
  it('المعاينة التجريبية تفصل السائقين لكنها لا تغير الاستعلام الحالي', async () => {
    const { rows } = await db.query<{ first: string; second_value: string }>(`select
      app.unified_tax_quote_external('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000004',100000) first,
      app.unified_tax_quote_external('00000000-0000-0000-0000-000000000006','2026-12-01','00000000-0000-0000-0000-000000000004',200000) second_value`)
    expect(Number(rows[0]?.first)).toBe(3000)
    expect(Number(rows[0]?.second_value)).toBe(0)
    await expect(
      db.query(
        "select app.unified_tax_quote_external('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000004',99999)",
      ),
    ).rejects.toThrow('UNIFIED_TAX_RENTED_ROW_CHANGED')
  })
  it('يحرس الصرف العام التجريبي اللقطة ويفشل ذرياً عند الخطأ', async () => {
    await expect(
      db.query("select app.unified_tax_capture_rented_snapshot('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MONTH_NOT_APPROVED')
    await db.exec(
      "insert into public.rented_attendance_months(month,status) values('2026-12-01','deputy_approved')",
    )
    await expect(
      db.query("select app.unified_tax_assert_employee_snapshots_current('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_REQUIRED')
    await db.query(
      "select app.unified_tax_test_apply_employee('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000008')",
    )
    await db.query("select app.unified_tax_assert_employee_snapshots_current('2026-12-01')")
    await db.exec('begin')
    await db.query(
      "select public.deputy_unified_tax_rule_set('00000000-0000-0000-0000-000000000005','2026-12-01','percent',4,'تعديل القاعدة')",
    )
    await expect(db.query("select public.rented_month_pay('2026-12-01','تجربة')")).rejects.toThrow(
      'UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED',
    )
    await db.exec('rollback')
    await db.exec('begin')
    await db.query(
      "select public.deputy_unified_tax_vehicle_review('00000000-0000-0000-0000-000000000005','2026-12-01','00000000-0000-0000-0000-000000000004',true,'مراجعة عمل الموظف')",
    )
    await expect(
      db.query("select app.unified_tax_assert_employee_snapshots_current('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_EMPLOYEE_SNAPSHOT_CHANGED')
    await db.exec('rollback')
    await db.exec("select set_config('test.allow','no',false)")
    await expect(db.query("select public.rented_month_pay('2026-12-01','تجربة')")).rejects.toThrow(
      'UNIFIED_TAX_FINANCE_FORBIDDEN',
    )
    await db.exec("select set_config('test.allow','yes',false)")
    await db.exec(
      "delete from public.rented_driver_salaries where driver_external_id='00000000-0000-0000-0000-000000000003'",
    )
    await expect(db.query("select public.rented_month_pay('2026-12-01','تجربة')")).rejects.toThrow(
      'RENTED_SALARY_MISSING',
    )
    await db.exec(
      "insert into public.rented_driver_salaries(driver_external_id,vehicle_id,month,salary_mode,daily_amount) values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','2026-12-01','daily',200000)",
    )
    // تجربة الذرّية في معاملة واحدة فقط؛ مسار الإنتاج لا يستدعي هذه الدالة.
    await db.exec('begin')
    await db.query("select app.unified_tax_capture_rented_snapshot('2026-12-01')")
    await db.exec('rollback')
    const rolledBack = await db.query<{ snapshots: number; locks: number }>(
      'select (select count(*)::int from app.unified_rented_tax_snapshots) snapshots, (select count(*)::int from app.unified_rented_tax_month_locks) locks',
    )
    expect(rolledBack.rows[0]).toEqual({ snapshots: 0, locks: 0 })
    await expect(
      db.query("select public.rented_month_pay('2026-12-01','force failure')"),
    ).rejects.toThrow('test_no_audit_failure')
    const failed = await db.query<{ snapshots: number; locks: number; status: string }>(
      "select (select count(*)::int from app.unified_rented_tax_snapshots) snapshots, (select count(*)::int from app.unified_rented_tax_month_locks) locks, (select status from public.rented_attendance_months where month='2026-12-01') status",
    )
    expect(failed.rows[0]).toEqual({ snapshots: 0, locks: 0, status: 'deputy_approved' })
    await db.query("select public.rented_month_pay('2026-12-01','تجربة')")
    await expect(
      db.query("select app.unified_tax_capture_rented_snapshot('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MONTH_NOT_APPROVED')
    await expect(
      db.query(
        "select public.deputy_unified_tax_rule_set('00000000-0000-0000-0000-000000000005','2026-12-01','fixed',1,'قرار')",
      ),
    ).rejects.toThrow('UNIFIED_TAX_MONTH_LOCKED')
    const paid = await db.query<{ status: string }>(
      "select status from public.rented_attendance_months where month='2026-12-01'",
    )
    expect(paid.rows[0]?.status).toBe('finance_paid')
    await db.exec('update public.rented_vehicle_taxes set fixed_amount=9000')
    const legacy = await db.query<{ tax_amount: string }>(
      "select tax_amount from app.rented_settlement_rows('2026-12-01')",
    )
    expect(legacy.rows.map((r) => Number(r.tax_amount))).toEqual([9000, 9000])
    const snapshot = await db.query<{ taxes: number[] }>(
      "select array(select (value->>'tax_amount')::numeric from jsonb_array_elements(rows)) taxes from app.unified_rented_tax_snapshots where month='2026-12-01'",
    )
    expect(snapshot.rows[0]?.taxes.map(Number)).toEqual([3000, 0])
    const audit = await db.query<{ action: string }>(
      'select action from public.rented_attendance_audit',
    )
    expect(audit.rows[0]?.action).toBe('finance_pay')
    const sheet = await db.query<{
      sheet: {
        rows: { tax_amount: number; driver_name: string }[]
        totals: { tax: number; net: number; drivers: number }
      }
    }>("select public.rented_payroll_sheet('2026-12-01') sheet")
    expect(sheet.rows[0]?.sheet.rows.map((r) => r.tax_amount)).toEqual([3000, 0])
    expect(sheet.rows[0]?.sheet.totals).toMatchObject({ tax: 3000, net: 297000, drivers: 2 })
    await db.exec(
      "update public.station_external_drivers set full_name='اسم معدل' where id='00000000-0000-0000-0000-000000000002'",
    )
    const history = await db.query<{ sheet: { rows: { driver_name: string }[] } }>(
      "select public.rented_payroll_sheet('2026-12-01') sheet",
    )
    expect(history.rows[0]?.sheet.rows[0]?.driver_name).toBe('سائق أول')
    await db.exec("select set_config('test.allow','no',false)")
    await expect(db.query("select public.rented_payroll_sheet('2026-12-01')")).rejects.toThrow(
      'RENTED_SALARY_FORBIDDEN',
    )
    await db.exec("select set_config('test.allow','yes',false)")
    await db.exec('begin')
    await db.exec("delete from app.unified_rented_tax_snapshots where month='2026-12-01'")
    await expect(db.query("select public.rented_payroll_sheet('2026-12-01')")).rejects.toThrow(
      'UNIFIED_TAX_SNAPSHOT_REQUIRED',
    )
    await db.exec('rollback')
    await db.exec(
      "insert into public.rented_attendance_months(month,status) values('2026-11-01','finance_paid')",
    )
    const old = await db.query<{ sheet: { status: string; rows: unknown[] } }>(
      "select public.rented_payroll_sheet('2026-11-01') sheet",
    )
    expect(old.rows[0]?.sheet).toMatchObject({ status: 'finance_paid', rows: [] })
  })
})
