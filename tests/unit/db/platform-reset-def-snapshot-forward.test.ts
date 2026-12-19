import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const migration = readFileSync(
  'supabase/migrations/20261217000400_platform_reset_protect_def_snapshot.sql',
  'utf8',
)

let db: PGlite

beforeEach(async () => {
  db = new PGlite()
  await db.exec(`
    create schema app;
    create table public._def_snapshot (tag text primary key, d text);
    create table public.removed_accounts_archive (id int primary key);
    insert into public._def_snapshot values ('safety-test', 'keep this evidence');
    insert into public.removed_accounts_archive values (1);

    -- Model the deployed catalog: both tables are in reset_backups and the snapshot is not protected.
    create function app.platform_reset_extra_tables()
    returns table(category text, table_name text)
    language sql immutable as $$
      values ('reset_backups','_def_snapshot'), ('reset_backups','removed_accounts_archive')
    $$;
    create function app.platform_reset_catalog()
    returns table(key text, label text, grp text, sort integer, tables text[], buckets text[])
    language sql immutable as $$
      select 'reset_backups'::text, 'Backups'::text, 'Logs'::text, 241,
             array_agg(e.table_name order by e.table_name), array[]::text[]
        from app.platform_reset_extra_tables() e
       where e.category = 'reset_backups'
    $$;
    create function app.platform_reset_category_of(p_table text)
    returns text language sql immutable as $$
      select c.key from app.platform_reset_catalog() c where p_table = any(c.tables) limit 1
    $$;
    create function app.platform_reset_never_tables()
    returns text[] language sql immutable as $$
      select array['permission_units','permission_write_bindings','permission_portal_roles','platform_reset_requests']::text[]
    $$;
  `)
})

afterEach(async () => {
  await db.close()
})

describe('forward migration: protect _def_snapshot from platform reset', () => {
  it('removes only the snapshot from reset_backups, protects it, and is idempotent', async () => {
    const before = await db.query<{ category: string; protected_tables: string[] }>(`
      select app.platform_reset_category_of('_def_snapshot') as category,
             app.platform_reset_never_tables() as protected_tables
    `)
    expect(before.rows[0]?.category).toBe('reset_backups')
    expect(before.rows[0]?.protected_tables).not.toContain('_def_snapshot')

    await db.exec(migration)
    await db.exec(migration)

    const after = await db.query<{
      snapshot_category: string | null
      archive_category: string | null
      protected_tables: string[]
      snapshot_rows: number
    }>(`
      select app.platform_reset_category_of('_def_snapshot') as snapshot_category,
             app.platform_reset_category_of('removed_accounts_archive') as archive_category,
             app.platform_reset_never_tables() as protected_tables,
             (select count(*)::int from public._def_snapshot where tag = 'safety-test') as snapshot_rows
    `)
    expect(after.rows[0]?.snapshot_category).toBeNull()
    expect(after.rows[0]?.archive_category).toBe('reset_backups')
    expect(after.rows[0]?.protected_tables).toContain('_def_snapshot')
    expect(after.rows[0]?.snapshot_rows).toBe(1)
  })
})
