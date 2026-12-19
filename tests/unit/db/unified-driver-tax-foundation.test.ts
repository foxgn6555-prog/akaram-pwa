import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const draft = readFileSync('scripts/sql/draft-unified-driver-tax-foundation.sql', 'utf8')
let db: PGlite
beforeEach(async () => {
  db = new PGlite()
  await db.exec(`
    create schema auth; create role anon; create role authenticated;
    create table auth.users(id uuid primary key);
    create table public.employees(id uuid primary key, full_name text);
    create table public.station_external_drivers(id uuid primary key, full_name text);
    create table public.garage_vehicles(id uuid primary key, ownership_type text default 'rented');
    create table public.hr_month_exports(id uuid primary key,period_month date,status text,version int);
    create table public.hr_month_export_rows(id uuid primary key,export_id uuid,employee_id uuid,gross_amount numeric);
    create table public.mock_rented_rows(driver_external_id uuid,vehicle_id uuid,month date,base_amount numeric,has_salary boolean);
    create schema app;
    create function app.rented_settlement_rows(p_month date) returns table(driver_external_id uuid,vehicle_id uuid,base_amount numeric,has_salary boolean) language sql stable as $$
      select r.driver_external_id,r.vehicle_id,r.base_amount,r.has_salary from public.mock_rented_rows r where r.month=p_month
    $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user',true),'')::uuid $$;
    create function app.has_role(text[]) returns boolean language sql stable as $$ select coalesce(current_setting('test.allowed',true),'no')='yes' $$;
  `)
  await db.exec(draft)
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-reconcile.sql', 'utf8'))
  await db.exec(readFileSync('scripts/sql/draft-unified-employee-vehicle-evidence.sql', 'utf8'))
})
afterEach(async () => {
  await db.close()
})

describe('مسودة أساس قاعدة الضريبة الموحدة', () => {
  it('يحتسب بدقة وبدون ضريبة افتراضية', async () => {
    const result = await db.query<{ zero: string; fixed: string; percent: string }>(`select
      app.unified_rented_tax_amount(null,null,1000) as zero,
      app.unified_rented_tax_amount('fixed',50000,1000000) as fixed,
      app.unified_rented_tax_amount('percent',3,1350000) as percent`)
    expect(Number(result.rows[0]?.zero)).toBe(0)
    expect(Number(result.rows[0]?.fixed)).toBe(50000)
    expect(Number(result.rows[0]?.percent)).toBe(40500)
    await expect(
      db.query("select app.unified_rented_tax_amount('percent',101,100)"),
    ).rejects.toThrow('TAX_POLICY_INVALID')
    await expect(db.query("select app.unified_rented_tax_amount('fixed',1,-1)")).rejects.toThrow(
      'TAX_GROSS_INVALID',
    )
  })
  it('معاينة مطابقة الضريبة تحافظ على القديم وتحسب الثابت والنسبة أو تحول المستحق المطابق', async () => {
    const vehicles =
      "array['00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000014']::uuid[]"
    const sql = (
      schema: string,
      mode: string,
      amount: string,
      destination: string,
      match = 'null',
      ids = vehicles,
    ) =>
      `select app.unified_employee_tax_expected(${schema},1000000,3,${mode},${amount},${ids},${destination},${match}) value`
    const result = async (query: string) =>
      Number((await db.query<{ value: string }>(query)).rows[0]?.value)
    expect(await result(sql("'legacy'", 'null', 'null', 'null'))).toBe(30000)
    expect(await result(sql("'unified'", "'fixed'", '50000', "'employee'"))).toBe(100000)
    expect(await result(sql("'unified'", "'percent'", '3', "'employee'"))).toBe(30000)
    expect(await result(sql("'unified'", 'null', 'null', "'employee'"))).toBe(0)
    expect(
      await result(
        sql(
          "'unified'",
          "'fixed'",
          '50000',
          "'rented'",
          "'00000000-0000-0000-0000-000000000099'::uuid",
        ),
      ),
    ).toBe(0)
    await expect(db.query(sql("'unified'", "'fixed'", '50000', "'rented'"))).rejects.toThrow(
      'UNIFIED_TAX_MATCH_REQUIRED',
    )
    await expect(
      db.query(
        sql(
          "'unified'",
          "'fixed'",
          '50000',
          "'employee'",
          'null',
          "array['00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000013']::uuid[]",
        ),
      ),
    ).rejects.toThrow('TAX_VEHICLE_EVIDENCE_INVALID')
    await expect(db.query(sql('null', 'null', 'null', 'null'))).rejects.toThrow(
      'UNIFIED_TAX_SNAPSHOT_REQUIRED',
    )
  })
  it('يدقق مراجعة آليات الموظف للشهر ويمنع التكرار والتعديل بعد قفل الشهر', async () => {
    await db.exec(`
      insert into auth.users values ('00000000-0000-0000-0000-000000000010');
      insert into public.employees(id) values ('00000000-0000-0000-0000-000000000011');
      insert into app.unified_rented_tax_drivers(id,employee_id) values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011');
      insert into public.garage_vehicles(id,ownership_type) values ('00000000-0000-0000-0000-000000000013','rented'),('00000000-0000-0000-0000-000000000014','owned');
      select set_config('test.user','00000000-0000-0000-0000-000000000010',false);
      select set_config('test.allowed','no',false);
    `)
    const args = [
      '00000000-0000-0000-0000-000000000012',
      '2026-12-01',
      '00000000-0000-0000-0000-000000000013',
      true,
      'مراجعة سجل العمل',
    ]
    const call = 'select public.deputy_unified_tax_vehicle_review($1,$2,$3,$4,$5)'
    await expect(db.query(call, args)).rejects.toThrow('UNIFIED_RENTED_TAX_FORBIDDEN')
    await db.exec("select set_config('test.allowed','yes',false)")
    await expect(
      db.query(call, [...args.slice(0, 2), '00000000-0000-0000-0000-000000000014', true, args[4]]),
    ).rejects.toThrow('UNIFIED_TAX_RENTED_VEHICLE_REQUIRED')
    await expect(db.query(call, [...args.slice(0, 4), 'قصير'])).rejects.toThrow(
      'UNIFIED_TAX_EVIDENCE_REQUIRED',
    )
    await db.query(call, args)
    await expect(db.query(call, args)).rejects.toThrow()
    await db.query(call, [...args.slice(0, 3), false, 'مراجعة إزالة الربط'])
    const audit = await db.query<{ action: string; before_state: unknown; after_state: unknown }>(
      'select action,before_state,after_state from app.unified_employee_vehicle_evidence_audit order by created_at,id',
    )
    expect(audit.rows.map((r) => r.action).sort()).toEqual(['add', 'remove'])
    expect(audit.rows.find((r) => r.action === 'remove')?.before_state).not.toBeNull()
    await db.exec("insert into app.unified_rented_tax_month_locks(month) values('2026-12-01')")
    await expect(db.query(call, args)).rejects.toThrow('UNIFIED_TAX_MONTH_LOCKED')
  })
  it('يحسب نسبة راتب الموظف مرة واحدة والثابت لكل آلية', async () => {
    const result = await db.query<{ pct: string; fixed: string }>(
      "select app.unified_employee_rented_tax_amount('percent',3,1000000,2) pct, app.unified_employee_rented_tax_amount('fixed',50000,1000000,2) fixed",
    )
    expect(Number(result.rows[0]?.pct)).toBe(30000)
    expect(Number(result.rows[0]?.fixed)).toBe(100000)
    await expect(
      db.query("select app.unified_employee_rented_tax_amount('fixed',1,1,-1)"),
    ).rejects.toThrow('TAX_VEHICLE_COUNT_INVALID')
  })
  it('يوزع تقريبات النسبة بين آليتين دون زيادة إجمالي الضريبة', async () => {
    await db.exec(`
      insert into auth.users values ('00000000-0000-0000-0000-000000000010');
      insert into public.station_external_drivers(id) values ('00000000-0000-0000-0000-000000000011');
      insert into public.garage_vehicles(id) values ('00000000-0000-0000-0000-000000000012'),('00000000-0000-0000-0000-000000000013');
      insert into app.unified_rented_tax_drivers(id,external_driver_id) values ('00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000011');
      insert into public.mock_rented_rows values ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012','2026-12-01',0.5,true),('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000013','2026-12-01',0.5,true);
      select set_config('test.user','00000000-0000-0000-0000-000000000010',false);
      select set_config('test.allowed','yes',false);
      select public.deputy_unified_tax_rule_set('00000000-0000-0000-0000-000000000014','2026-12-01','percent',1,'قرار');
    `)
    const result = await db.query<{ first: string; second: string }>(`select
      app.unified_tax_quote_external('00000000-0000-0000-0000-000000000014','2026-12-01','00000000-0000-0000-0000-000000000012',0.5) as first,
      app.unified_tax_quote_external('00000000-0000-0000-0000-000000000014','2026-12-01','00000000-0000-0000-0000-000000000013',0.5) as second`)
    expect(Number(result.rows[0]?.first)).toBe(0.01)
    expect(Number(result.rows[0]?.second)).toBe(0)
  })
  it('يحسب التداخل الجزئي رقمياً دون احتساب النسبة مرتين', async () => {
    const rows = await db.query<{ employee_tax: string; rented_tax: string }>(
      'select * from app.unified_tax_split_percentage(1000000,400000,3)',
    )
    expect(Number(rows.rows[0]?.employee_tax)).toBe(18000)
    expect(Number(rows.rows[0]?.rented_tax)).toBe(12000)
    await expect(
      db.query('select * from app.unified_tax_split_percentage(100,101,3)'),
    ).rejects.toThrow('TAX_OVERLAP_INVALID')
  })
  it('يسمح بالربط الصريح الموثق للمعاون ويرفض استبداله بلا ملاحظة أو ربط هوية مكررة', async () => {
    await db.exec(`
      insert into auth.users values ('00000000-0000-0000-0000-000000000010');
      insert into public.employees(id) values ('00000000-0000-0000-0000-000000000011');
      insert into public.station_external_drivers(id) values ('00000000-0000-0000-0000-000000000012'),('00000000-0000-0000-0000-000000000013');
      select set_config('test.user','00000000-0000-0000-0000-000000000010',false);
      select set_config('test.allowed','no',false);
    `)
    await expect(
      db.query(
        "select public.deputy_unified_tax_identity_create('00000000-0000-0000-0000-000000000011',null,'تحقق')",
      ),
    ).rejects.toThrow('UNIFIED_RENTED_TAX_FORBIDDEN')
    await db.exec("select set_config('test.allowed','yes',false)")
    const result = await db.query<{ id: string }>(
      "select public.deputy_unified_tax_identity_create('00000000-0000-0000-0000-000000000011',null,'تحقق') id",
    )
    const id = result.rows[0]?.id
    expect(id).toBeTruthy()
    await expect(
      db.query('select public.deputy_unified_tax_identity_link($1,null,$2,$3)', [
        id,
        '00000000-0000-0000-0000-000000000012',
        'x',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_REASON_REQUIRED')
    await db.query('select public.deputy_unified_tax_identity_link($1,null,$2,$3)', [
      id,
      '00000000-0000-0000-0000-000000000012',
      'تم التحقق',
    ])
    await expect(
      db.query('select public.deputy_unified_tax_identity_link($1,null,$2,$3)', [
        id,
        '00000000-0000-0000-0000-000000000013',
        'تم التحقق',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_LINK_CONFLICT')
    await expect(
      db.query('select public.deputy_unified_tax_identity_create(null,$1,$2)', [
        '00000000-0000-0000-0000-000000000012',
        'تم التحقق',
      ]),
    ).rejects.toThrow()
    const audit = await db.query<{ n: number }>(
      'select count(*)::int n from app.unified_rented_tax_audit',
    )
    expect(audit.rows[0]?.n).toBe(2)
  })
  it('يدقق قواعد السائق ويمنع تغيير الشهر المقفل ويحظر غير المعاون', async () => {
    await db.exec(`
      insert into auth.users values ('00000000-0000-0000-0000-000000000010');
      insert into public.employees(id) values ('00000000-0000-0000-0000-000000000011');
      insert into public.station_external_drivers(id) values ('00000000-0000-0000-0000-000000000012');
      insert into app.unified_rented_tax_drivers(id,employee_id) values ('00000000-0000-0000-0000-000000000013','00000000-0000-0000-0000-000000000011');
      select set_config('test.user','00000000-0000-0000-0000-000000000010',false);
      select set_config('test.allowed','no',false);
    `)
    const driver = '00000000-0000-0000-0000-000000000013'
    await expect(
      db
        .query('select public.deputy_unified_tax_rule_set($1,$2,$3,$4,$5)', [
          driver,
          '2026-12-01',
          'fixed',
          50000,
          'قرار',
        ])
        .then(() => undefined),
    ).rejects.toThrow('UNIFIED_RENTED_TAX_FORBIDDEN')
    await db.exec("select set_config('test.allowed','yes',false)")
    await expect(
      db.query('select public.deputy_unified_tax_rule_set($1,$2,$3,$4,$5)', [
        driver,
        '2026-12-01',
        'percent',
        101,
        'قرار',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_POLICY_INVALID')
    await db.query('select public.deputy_unified_tax_rule_set($1,$2,$3,$4,$5)', [
      driver,
      '2026-12-01',
      'fixed',
      50000,
      'قرار',
    ])
    await db.query('select public.deputy_unified_tax_rule_set($1,$2,$3,$4,$5)', [
      driver,
      '2026-12-01',
      'percent',
      3,
      'تعديل',
    ])
    await expect(
      db.query('select public.deputy_unified_tax_identity_link($1,null,$2,$3)', [
        driver,
        '00000000-0000-0000-0000-000000000012',
        'تحقق',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_IDENTITY_LOCKED')
    const audit = await db.query<{ n: number }>(
      "select count(*)::int n from app.unified_rented_tax_audit where action='rule_set'",
    )
    expect(audit.rows[0]?.n).toBe(2)
    const listed = await db.query<{ mode: string; locked: boolean }>(
      "select mode,locked from public.deputy_unified_tax_rule_list('2026-12-01')",
    )
    expect(listed.rows[0]).toMatchObject({ mode: 'percent', locked: false })
    await db.exec("insert into app.unified_rented_tax_month_locks(month) values('2026-12-01')")
    await expect(
      db.query('select public.deputy_unified_tax_rule_clear($1,$2,$3)', [
        driver,
        '2026-12-01',
        'سبب',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_MONTH_LOCKED')
    await expect(
      db.query('select public.deputy_unified_tax_rule_set($1,$2,$3,$4,$5)', [
        driver,
        '2026-12-01',
        'fixed',
        100,
        'سبب',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_MONTH_LOCKED')
    const stored = await db.query<{ mode: string }>(
      'select mode from app.unified_rented_tax_rules where driver_id=$1',
      [driver],
    )
    expect(stored.rows[0]?.mode).toBe('percent')
  })
  it('يرفض مطابقة مستحقين مختلفين ويسجل إقرار المطابقة بعد التحقق مع كل الآليات', async () => {
    await db.exec(`
      insert into auth.users values ('00000000-0000-0000-0000-000000000010');
      insert into public.employees(id) values ('00000000-0000-0000-0000-000000000011');
      insert into public.station_external_drivers(id) values ('00000000-0000-0000-0000-000000000012');
      insert into public.garage_vehicles(id) values ('00000000-0000-0000-0000-000000000013'),('00000000-0000-0000-0000-000000000014');
      insert into app.unified_rented_tax_drivers(id,employee_id,external_driver_id) values ('00000000-0000-0000-0000-000000000015','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012');
      insert into public.hr_month_exports values ('00000000-0000-0000-0000-000000000016','2026-12-01','exported',1);
      insert into public.hr_month_export_rows values ('00000000-0000-0000-0000-000000000017','00000000-0000-0000-0000-000000000016','00000000-0000-0000-0000-000000000011',1000000);
      insert into public.mock_rented_rows values ('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000013','2026-12-01',400000,true),('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000014','2026-12-01',500000,true);
      select set_config('test.user','00000000-0000-0000-0000-000000000010',false);
      select set_config('test.allowed','yes',false);
    `)
    const driver = '00000000-0000-0000-0000-000000000015'
    await db.query('select public.deputy_unified_tax_rule_set($1,$2,$3,$4,$5)', [
      driver,
      '2026-12-01',
      'percent',
      3,
      'قرار',
    ])
    await expect(
      db.query("select app.unified_tax_assert_month_ready('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await expect(
      db.query('select app.unified_tax_quote_employee($1,$2,$3,$4)', [
        driver,
        '2026-12-01',
        1000000,
        2,
      ]),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await expect(
      db.query('select app.unified_tax_quote_external($1,$2,$3,$4)', [
        driver,
        '2026-12-01',
        '00000000-0000-0000-0000-000000000013',
        400000,
      ]),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await expect(
      db.query('select public.deputy_unified_tax_confirm_match($1,$2,$3)', [
        driver,
        '2026-12-01',
        'مراجعة يدوية',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_TOTAL_MISMATCH')
    await expect(
      db.query('select public.deputy_unified_tax_confirm_distinct($1,$2,$3)', [
        driver,
        '2026-12-01',
        'غير',
      ]),
    ).rejects.toThrow('UNIFIED_TAX_REASON_REQUIRED')
    await db.query('select public.deputy_unified_tax_confirm_distinct($1,$2,$3)', [
      driver,
      '2026-12-01',
      'تمت مراجعة عملين منفصلين',
    ])
    const distinct = await db.query<{ status: string; employee: string; rented: string }>(
      "select app.unified_rented_tax_match_status($1,$2) status,app.unified_tax_quote_employee($1,$2,1000000,2) employee,app.unified_tax_quote_external($1,$2,'00000000-0000-0000-0000-000000000013',400000) rented",
      [driver, '2026-12-01'],
    )
    expect(distinct.rows[0]?.status).toBe('distinct')
    expect(Number(distinct.rows[0]?.employee)).toBe(30000)
    expect(Number(distinct.rows[0]?.rented)).toBe(12000)
    await db.query("select app.unified_tax_assert_month_ready('2026-12-01')")
    const distinctAudit = await db.query<{ n: number }>(
      "select count(*)::int n from app.unified_rented_tax_audit where action='distinct_confirmed'",
    )
    expect(distinctAudit.rows[0]?.n).toBe(1)
    await db.exec(
      "update public.mock_rented_rows set base_amount=600000 where vehicle_id='00000000-0000-0000-0000-000000000014'",
    )
    await expect(
      db.query("select app.unified_tax_assert_month_ready('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await db.query('select public.deputy_unified_tax_confirm_match($1,$2,$3)', [
      driver,
      '2026-12-01',
      'مراجعة يدوية',
    ])
    const rows = await db.query<{ n: number }>(
      'select count(*)::int n from app.unified_rented_tax_entitlement_vehicles',
    )
    expect(rows.rows[0]?.n).toBe(2)
    const status = await db.query<{ status: string }>(
      'select app.unified_rented_tax_match_status($1,$2) status',
      [driver, '2026-12-01'],
    )
    expect(status.rows[0]?.status).toBe('confirmed')
    await db.query("select app.unified_tax_assert_month_ready('2026-12-01')")
    const quote = await db.query<{ employee: string; first: string; next_value: string }>(
      "select app.unified_tax_quote_employee($1,$2,1000000,2) employee, app.unified_tax_quote_external($1,$2,'00000000-0000-0000-0000-000000000013',400000) first, app.unified_tax_quote_external($1,$2,'00000000-0000-0000-0000-000000000014',600000) next_value",
      [driver, '2026-12-01'],
    )
    expect(Number(quote.rows[0]?.employee)).toBe(0)
    expect(Number(quote.rows[0]?.first) + Number(quote.rows[0]?.next_value)).toBe(30000)
    await expect(
      db.query('select public.deputy_unified_tax_confirm_match($1,$2,$3)', [
        driver,
        '2026-12-01',
        'مراجعة يدوية',
      ]),
    ).rejects.toThrow()
    await db.exec(
      "update public.mock_rented_rows set base_amount=case when vehicle_id='00000000-0000-0000-0000-000000000013' then 500000 else 500000 end",
    )
    const redistributed = await db.query<{ status: string }>(
      'select app.unified_rented_tax_match_status($1,$2) status',
      [driver, '2026-12-01'],
    )
    expect(redistributed.rows[0]?.status).toBe('stale')
    await expect(
      db.query("select app.unified_tax_assert_month_ready('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await db.query('select public.deputy_unified_tax_confirm_match($1,$2,$3)', [
      driver,
      '2026-12-01',
      'مراجعة التوزيع الجديد',
    ])
    const reconfirmed = await db.query<{ status: string }>(
      'select app.unified_rented_tax_match_status($1,$2) status',
      [driver, '2026-12-01'],
    )
    expect(reconfirmed.rows[0]?.status).toBe('confirmed')
    const history = await db.query<{ vehicles: number; previous_gross: string }>(
      "select jsonb_array_length(before_state->'vehicles') vehicles, before_state->'entitlement'->>'employee_gross' previous_gross from app.unified_rented_tax_audit where action='match_confirmed' and before_state is not null and reason='مراجعة التوزيع الجديد'",
    )
    expect(history.rows).toHaveLength(1)
    expect(history.rows[0]?.vehicles).toBe(2)
    expect(Number(history.rows[0]?.previous_gross)).toBe(1000000)
    await db.exec(
      "update public.mock_rented_rows set base_amount=400000 where vehicle_id='00000000-0000-0000-0000-000000000013'",
    )
    const stale = await db.query<{ status: string }>(
      'select app.unified_rented_tax_match_status($1,$2) status',
      [driver, '2026-12-01'],
    )
    expect(stale.rows[0]?.status).toBe('stale')
    await expect(
      db.query("select app.unified_tax_assert_month_ready('2026-12-01')"),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
    await expect(
      db.query('select app.unified_tax_quote_employee($1,$2,$3,$4)', [
        driver,
        '2026-12-01',
        1000000,
        2,
      ]),
    ).rejects.toThrow('UNIFIED_TAX_MATCH_REVIEW_REQUIRED')
  })
  it('يحتفظ بربط كشف واحد بعدة آليات دون منع إعادة بناء صف كشف الرواتب', async () => {
    await db.exec(`
      insert into public.employees(id) values ('00000000-0000-0000-0000-000000000001');
      insert into public.station_external_drivers(id) values ('00000000-0000-0000-0000-000000000002');
      insert into public.garage_vehicles(id) values ('00000000-0000-0000-0000-000000000003'),('00000000-0000-0000-0000-000000000004');
      insert into public.hr_month_export_rows(id) values ('00000000-0000-0000-0000-000000000005');
      insert into app.unified_rented_tax_drivers(id,employee_id,external_driver_id) values ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
      insert into app.unified_rented_tax_entitlements(id,driver_id,month,employee_export_row_id) values ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000006','2026-12-01','00000000-0000-0000-0000-000000000005');
      insert into app.unified_rented_tax_entitlement_vehicles(entitlement_id,vehicle_id,external_driver_id,base_amount) values
        ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002',400000),
        ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002',600000);
      delete from public.hr_month_export_rows where id='00000000-0000-0000-0000-000000000005';
    `)
    const children = await db.query<{ n: number }>(
      'select count(*)::int n from app.unified_rented_tax_entitlement_vehicles',
    )
    expect(children.rows[0]?.n).toBe(2)
  })
  it('يرفض تكرار ربط هوية الموظف والقاعدة لنفس السائق والشهر', async () => {
    await db.exec(`
      insert into public.employees(id) values ('00000000-0000-0000-0000-000000000001');
      insert into public.garage_vehicles(id) values ('00000000-0000-0000-0000-000000000002');
      insert into app.unified_rented_tax_drivers(id,employee_id) values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001');
      insert into app.unified_rented_tax_rules(driver_id,month,mode,amount,reason) values ('00000000-0000-0000-0000-000000000003','2026-12-01','fixed',50000,'قرار');
    `)
    await expect(
      db.exec(
        "insert into app.unified_rented_tax_drivers(employee_id) values ('00000000-0000-0000-0000-000000000001')",
      ),
    ).rejects.toThrow()
    await expect(
      db.exec(
        "insert into app.unified_rented_tax_rules(driver_id,month,mode,amount,reason) values ('00000000-0000-0000-0000-000000000003','2026-12-01','percent',3,'قرار')",
      ),
    ).rejects.toThrow()
  })
})
