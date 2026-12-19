// اختبار محلي معزول فقط: لا يقرأ متغيرات الاتصال ولا يتصل بقاعدة المشروع.
// تجهيز الاعتماديات دون تعديل package.json: npm install --prefix .cache/pg-test --no-save --package-lock=false embedded-postgres pg
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)
const isolatedRequire = createRequire(path.join(root, '.cache/pg-test/package.json'))
let EmbeddedPostgres, pg
try {
  EmbeddedPostgres = (
    await import(pathToFileURL(isolatedRequire.resolve('embedded-postgres')).href)
  ).default
  pg = isolatedRequire('pg')
} catch {
  throw new Error(
    'Install local test dependencies: npm install --prefix .cache/pg-test --no-save --package-lock=false embedded-postgres pg',
  )
}
const port = await new Promise((resolve, reject) => {
  const server = net.createServer()
  server.on('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const address = server.address()
    server.close(() => resolve(address.port))
  })
})
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'unified-tax-test-'))
const db = new EmbeddedPostgres({
  databaseDir: path.join(temp, 'data'),
  user: 'postgres',
  password: 'local-test-only',
  port,
  persistent: false,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
})
let client
try {
  await db.initialise()
  await db.start()
  await db.createDatabase('akram')
  client = new pg.Client({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    password: 'local-test-only',
    database: 'akram',
  })
  await client.connect()
  const run = async (label, sql) => {
    try {
      await client.query(sql)
    } catch (error) {
      throw new Error(`${label}: ${error.message}`, { cause: error })
    }
  }
  await run(
    'roles',
    `create role anon nologin; create role authenticated nologin; create role service_role nologin; create schema app; create extension pgcrypto;`,
  )
  await run('mock', fs.readFileSync('tests/db/supabase-mock.sql', 'utf8'))
  // supabase-mock.sql already provides an inert cron shim; migrations may register but never execute jobs.
  await run('dedup-off', "select set_config('app.dedup_window_seconds', '0', false)")
  const files = fs
    .readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
  for (const f of files) await run(f, fs.readFileSync(path.join('supabase/migrations', f), 'utf8'))
  console.log('Applied migrations:', files.length)
  for (const f of [
    'tests/db/rented-vehicle-tax-test.sql',
    'tests/db/rented-attendance-test.sql',
    'tests/db/rented-driver-fixed-tax-once-test.sql',
  ]) {
    await run(
      f,
      fs
        .readFileSync(f, 'utf8')
        .split('\n')
        .filter((line) => !/^\\(set|echo|timing)\b/.test(line))
        .join('\n'),
    )
    console.log('Passed:', f)
  }
  const drafts = [
    'draft-unified-driver-tax-foundation.sql',
    'draft-unified-employee-reconcile.sql',
    'draft-unified-finance-reconcile-input.sql',
    'draft-unified-employee-vehicle-evidence.sql',
    'draft-unified-rented-settlement-adapter.sql',
    'draft-unified-employee-export-preview.sql',
    'draft-unified-employee-export-apply.sql',
    'draft-unified-rented-snapshot.sql',
    'draft-unified-finance-reconcile-test.sql',
    'draft-unified-rented-pay-gate.sql',
    'draft-unified-employee-export-batch.sql',
    'draft-unified-rented-sheet-gate.sql',
    'draft-unified-hr-approval-gate.sql',
    'draft-unified-finance-reconcile-gate.sql',
  ]
  for (const f of drafts) await run(f, fs.readFileSync(path.join('scripts/sql', f), 'utf8'))
  const test = 'tests/db/draft-unified-tax-real-db-test.sql'
  await run(test, fs.readFileSync(test, 'utf8'))
  console.log('Passed:', test)
  // تبديل تجريبي داخل معاملة معزولة فقط؛ نتراجع عن الدالة والتصدير معاً.
  await client.query('begin')
  try {
    await run(
      'local cutover draft',
      fs.readFileSync('scripts/sql/draft-unified-employee-export-cutover.sql', 'utf8'),
    )
    await client.query('savepoint cutover_case')
    await run(
      'local real export cutover test',
      fs.readFileSync('tests/db/draft-unified-tax-cutover-test.sql', 'utf8'),
    )
    await client.query('rollback to savepoint cutover_case')
    console.log('Passed: real export cutover, zero default, rule and approvals (rolled back)')
    await run(
      'local matched-entitlement end-to-end test',
      fs.readFileSync('tests/db/draft-unified-tax-end-to-end-test.sql', 'utf8'),
    )
    console.log(
      'Passed: real export, matched entitlement, HR approval and rented payment (rolled back)',
    )
  } finally {
    await client.query('rollback')
  }
  // اختلاف نص دالة المطابقة عن المتوقع يجب أن يرفض تعديلها، ثم نتراجع عن التجربة.
  const definitionSql =
    "select pg_get_functiondef('app.finance_payroll_reconcile__raw(date)'::regprocedure) def"
  const originalDefinition = (await client.query(definitionSql)).rows[0].def
  const changedDefinition = originalDefinition.replace(
    'app.unified_employee_tax_expected_for_row(r.unified_tax_schema, r.id, r.gross_amount, r.rented_tax_pct) as tax_exp',
    '0::numeric as tax_exp',
  )
  if (changedDefinition === originalDefinition)
    throw new Error('Cannot set up reconciliation definition drift test')
  await client.query('begin')
  await client.query(changedDefinition)
  let driftRejected = false
  try {
    await client.query(
      fs.readFileSync('scripts/sql/draft-unified-finance-reconcile-gate.sql', 'utf8'),
    )
  } catch (error) {
    if (!error.message.includes('UNIFIED_TAX_RECONCILE_DEFINITION_CHANGED')) throw error
    driftRejected = true
  }
  await client.query('rollback')
  if (!driftRejected || (await client.query(definitionSql)).rows[0].def !== originalDefinition)
    throw new Error('Reconciliation drift was not rejected atomically')
  console.log('Passed: reconciliation definition drift guard')
  // جلستان محليتان: يُختبر تضارب أقفال أربعة مصادر، لا كل السيناريوهات أو أداء الإنتاج.
  const writer = new pg.Client({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    password: 'local-test-only',
    database: 'akram',
  })
  await writer.connect()
  try {
    await client.query('begin')
    await client.query("select app.unified_tax_test_lock_sources('2026-12-01')")
    const tables = [
      'public.rented_driver_salaries',
      'public.rented_attendance_days',
      'public.hr_month_export_rows',
      'app.unified_rented_tax_rules',
    ]
    for (const table of tables) {
      await writer.query('begin')
      await writer.query("set local lock_timeout='200ms'")
      let blocked = false
      try {
        await writer.query(`lock table ${table} in row exclusive mode`)
      } catch (error) {
        if (error.code !== '55P03') throw error
        blocked = true
      }
      await writer.query('rollback')
      if (!blocked) throw new Error(`Source was not protected by experimental lock: ${table}`)
    }
    await client.query('rollback')
    for (const table of tables) {
      await writer.query('begin')
      await writer.query("set local lock_timeout='200ms'")
      await writer.query(`lock table ${table} in row exclusive mode`)
      await writer.query('rollback')
    }
    console.log('Passed: two-session source-lock smoke test (4 tables)')
    // عكس الاتجاه أيضاً: كاتب سابق يجب أن يمنع الحارس فوراً، ثم ينجح بعد تراجعه.
    await writer.query('begin')
    await writer.query('lock table public.rented_driver_salaries in row exclusive mode')
    await client.query('begin')
    await client.query("set local statement_timeout='2s'")
    let writerConflict = false
    try {
      await client.query("select app.unified_tax_test_lock_sources('2026-12-01')")
    } catch (error) {
      if (error.code !== '55P03') throw error
      writerConflict = true
    }
    await client.query('rollback')
    await writer.query('rollback')
    if (!writerConflict) throw new Error('Existing writer was not detected by source lock')
    await client.query('begin')
    await client.query("select app.unified_tax_test_lock_sources('2026-12-01')")
    await client.query('rollback')
    console.log('Passed: existing writer causes fail-fast and retry succeeds')
    // محاكاة الأقفال السابقة لزناد UPDATE؛ لا يدّعي هذا تنفيذ اعتمادين فعليين.
    // كل معاملة تحتفظ بـRowExclusive قبل طلب قفل الشهر وSHARE الواسع.
    const approveLock = async (session, month) => {
      try {
        await session.query('select app.unified_tax_test_lock_sources($1::date)', [month])
        return 'acquired'
      } catch (error) {
        return error.code
      } finally {
        await session.query('rollback')
      }
    }
    for (const [label, month] of [
      ['same-month', '2026-12-01'],
      ['cross-month', '2026-11-01'],
    ]) {
      for (const session of [client, writer]) {
        await session.query('begin')
        await session.query("set local deadlock_timeout='100ms'; set local statement_timeout='4s'")
        await session.query('lock table public.hr_month_exports in row exclusive mode')
      }
      const outcomes = await Promise.all([
        approveLock(client, month),
        approveLock(writer, '2026-12-01'),
      ])
      if (
        !outcomes.includes('55P03') ||
        outcomes.some((code) => !['55P03', 'acquired'].includes(code))
      )
        throw new Error(`Unexpected ${label} contention outcome: ${outcomes.join(',')}`)
      await client.query('begin')
      await client.query('select app.unified_tax_test_lock_sources($1::date)', [month])
      await client.query('rollback')
      console.log(`Passed: ${label} simulated HR contention fails fast and can retry (55P03)`)
    }
  } finally {
    await client.query('rollback').catch(() => {})
    await writer.end().catch(() => {})
  }
} finally {
  if (client) await client.end().catch(() => {})
  await db.stop().catch(() => {})
  fs.rmSync(temp, { recursive: true, force: true })
}
