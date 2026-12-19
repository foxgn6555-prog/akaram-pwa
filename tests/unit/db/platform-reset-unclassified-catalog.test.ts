import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const attendance = readFileSync(
  'supabase/migrations/20261216000100_platform_reset_attendance_recorders.sql',
  'utf8',
)
const catalog = readFileSync(
  'supabase/migrations/20261216000200_platform_reset_unclassified_catalog.sql',
  'utf8',
)
const protection = readFileSync(
  'supabase/migrations/20261216000300_platform_reset_preserve_named_employees.sql',
  'utf8',
)
const mappings = [
  ...catalog.split('$catalog$;')[0]!.matchAll(/\('([a-z_]+)','([a-z0-9_]+)'\)/g),
].map((m) => ({ category: m[1]!, table: m[2]! }))
const optionalLegacyBackups = [
  '_backup_test_vehicles_employees_20261205',
  '_bak_dup_employees_00377',
  '_bak_employees_dup_20261211',
  '_bak_test_employees_20261211',
  'removed_accounts_archive',
] as const
let db: PGlite

beforeEach(async () => {
  db = new PGlite()
  await db.exec(`
    create schema app;
    create role anon; create role authenticated;
    create table public.employees (id int primary key, employee_number text);
    create table public._def_snapshot (tag text primary key, d text);
    insert into public.employees values (1,'E-0006'),(2,'F-000022000001');
    create function app.platform_reset_catalog_attmanual() returns table(key text,label text,grp text,sort integer,tables text[],buckets text[])
    language sql immutable as $$
      select k,k,'g'::text,1,case when k='employees' then array['employees'] else array[]::text[] end,array[]::text[]
      from unnest(array['attendance','accounts','citizen','system_settings','letters','gps_hotspots','org_sectors','employees']) k
    $$;
    create function app.platform_reset_catalog() returns table(key text,label text,grp text,sort integer,tables text[],buckets text[])
    language sql immutable as $$
      select c.key,c.label,c.grp,c.sort,
        case when c.key='attendance' then c.tables || array['unmatched_archive_device_users', 'unmatched_archive_punches']
             when c.key='accounts' then c.tables || array['unmatched_unit_permissions'] else c.tables end, c.buckets
      from app.platform_reset_catalog_attmanual() c
    $$;
    create function app.platform_reset_never_tables() returns text[] language sql immutable as $$
      select array['permission_units','permission_write_bindings','permission_portal_roles','platform_reset_requests']::text[]
    $$;
    create function app.platform_reset_tables(p_categories text[]) returns text[] language sql immutable as $$
      select coalesce(array_agg(distinct t),'{}') from app.platform_reset_catalog() c, unnest(c.tables) t where c.key=any(p_categories)
    $$;
    create function app.platform_reset_execute(p_id uuid) returns jsonb language plpgsql as $$
      declare tabs text[]; q record; begin
        select array['employees']::text[] as categories into q;
        tabs := app.platform_reset_tables(q.categories);
        delete from public.employees;
        return '{}'::jsonb;
      end
    $$;
  `)
  for (const { table } of mappings)
    await db.exec(`create table public."${table}" (id int primary key)`)
})
afterEach(async () => {
  await db.close()
})

describe('تصنيف الجداول وحماية الموظفين أثناء التصفير', () => {
  it('يصنف كل الإضافات مرة واحدة ويحافظ على البيانات وحارس الموظفين', async () => {
    expect(mappings).toHaveLength(43)
    await db.exec(attendance)
    await db.exec(catalog)
    await db.exec(protection)
    await db.exec(catalog)
    await db.exec(protection)
    const volatility = await db.query<{ proname: string; provolatile: string }>(`
      select p.proname, p.provolatile
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'app'
         and p.proname in ('platform_reset_extra_tables', 'platform_reset_catalog',
                           'platform_reset_category_of', 'platform_reset_tables')
       order by p.proname
    `)
    expect(volatility.rows).toEqual([
      { proname: 'platform_reset_catalog', provolatile: 's' },
      { proname: 'platform_reset_category_of', provolatile: 's' },
      { proname: 'platform_reset_extra_tables', provolatile: 's' },
      { proname: 'platform_reset_tables', provolatile: 's' },
    ])
    const { rows } = await db.query<{ table_name: string; category: string; cnt: number }>(`
      select e.table_name, e.category, count(c.key)::int cnt from app.platform_reset_extra_tables() e
      left join app.platform_reset_catalog() c on e.table_name=any(c.tables) and e.category=c.key
      group by e.table_name,e.category order by e.table_name
    `)
    expect(rows).toHaveLength(43)
    expect(rows.every((r) => r.cnt === 1)).toBe(true)
    expect(rows.find((r) => r.table_name === 'map_visits')?.category).toBe('reset_maps')
    const maps = await db.query<{ buckets: string[] }>(
      "select buckets from app.platform_reset_catalog() where key='reset_maps'",
    )
    expect(maps.rows[0]?.buckets).toEqual(['map-reports'])
    expect(rows.find((r) => r.table_name === 'security_events')?.category).toBe('reset_security')
    expect(rows.find((r) => r.table_name === 'removed_accounts_archive')?.category).toBe(
      'reset_backups',
    )
    const archiveLabel = await db.query<{ label: string }>(
      "select label from app.platform_reset_catalog() where key='reset_backups'",
    )
    expect(archiveLabel.rows[0]?.label).toBe('النسخ والأرشيفات المحفوظة في قاعدة البيانات')
    const protectedTables = await db.query<{ tables: string[] }>(
      'select app.platform_reset_never_tables() tables',
    )
    expect(protectedTables.rows[0]?.tables).toContain('_def_snapshot')
    expect(rows.map((r) => r.table_name)).not.toContain('_def_snapshot')
    await expect(
      db.query("select app.platform_reset_execute('00000000-0000-4000-8000-000000000001')"),
    ).rejects.toThrow('RESET_PROTECTED_EMPLOYEE')
    const remaining = await db.query<{ n: number }>('select count(*)::int n from public.employees')
    expect(remaining.rows[0]?.n).toBe(2)
  })

  it('يتجاوز النسخ القديمة الاختيارية الغائبة في تثبيت جديد مع إبقاء الجداول المطلوبة مصنّفة', async () => {
    for (const table of optionalLegacyBackups) await db.exec(`drop table public."${table}"`)
    await db.exec(attendance)
    await db.exec(catalog)

    const extras = await db.query<{ table_name: string }>(
      'select table_name from app.platform_reset_extra_tables()',
    )
    expect(extras.rows).toHaveLength(38)
    expect(extras.rows.map((r) => r.table_name)).not.toEqual(
      expect.arrayContaining([...optionalLegacyBackups]),
    )
    const backups = await db.query<{ tables: string[] }>(
      "select tables from app.platform_reset_catalog() where key='reset_backups'",
    )
    expect(backups.rows).toHaveLength(0)
    const protectedTables = await db.query<{ tables: string[] }>(
      'select app.platform_reset_never_tables() tables',
    )
    expect(protectedTables.rows[0]?.tables).toContain('_def_snapshot')
  })

  it('يفشل الترحيل بأمان عند غياب جدول مطلوب من القائمة', async () => {
    await db.exec(attendance)
    await db.exec('drop table public.map_visits')
    await expect(db.exec(catalog)).rejects.toThrow('RESET_CATALOG_EXTRA_TABLES_INVALID')
    const remaining = await db.query<{ n: number }>('select count(*)::int n from public.employees')
    expect(remaining.rows[0]?.n).toBe(2)
  })
})
