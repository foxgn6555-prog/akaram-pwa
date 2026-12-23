import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const migration = readFileSync(
  'supabase/migrations/20261223100000_map_plan_template_archive.sql',
  'utf8',
)
const triggerStart = migration.indexOf(
  'create or replace function app.map_plan_assignment_template_active_guard()',
)
const archiveStart = migration.indexOf(
  'create or replace function public.map_plan_template_archive(',
  triggerStart,
)
const generatedGuardsStart = migration.indexOf('-- قائمة دوال الكتابة المحمية', archiveStart)
const functionsSql = migration.slice(triggerStart, generatedGuardsStart)

let db: PGlite

beforeEach(async () => {
  db = new PGlite()
  await db.exec(`
    create schema auth;
    create schema app;
    create role anon;
    create role authenticated;
    create function auth.uid() returns uuid language sql stable as $$
      select '00000000-0000-4000-8000-000000000001'::uuid
    $$;
    create function app.map_baghdad_day(timestamptz) returns date language sql stable as $$
      select $1::date
    $$;
    create function public.map_require_editor() returns void language plpgsql as $$
    begin
      return;
    end $$;
    create table public.map_plan_templates (
      id uuid primary key,
      archived_at timestamptz,
      updated_at timestamptz,
      updated_by uuid
    );
    create table public.map_plan_template_versions (
      id uuid primary key,
      template_id uuid not null references public.map_plan_templates(id)
    );
    create table public.map_plan_assignments (
      version_id uuid not null references public.map_plan_template_versions(id),
      status text not null,
      ends_on date not null
    );
  `)
  await db.exec(functionsSql)
})

afterEach(async () => {
  await db.close()
})

const templateA = '00000000-0000-4000-8000-000000000010'
const versionA = '00000000-0000-4000-8000-000000000011'
const templateB = '00000000-0000-4000-8000-000000000020'
const versionB = '00000000-0000-4000-8000-000000000021'

describe('أرشفة قوالب الخطط في PostgreSQL', () => {
  it('تؤرشف القالب المنتهي دون حذف الإصدارات وتمنع إنشاء تفعيل جديد له', async () => {
    await db.query('insert into public.map_plan_templates (id) values ($1)', [templateA])
    await db.query(
      'insert into public.map_plan_template_versions (id, template_id) values ($1, $2)',
      [versionA, templateA],
    )

    await db.query('select public.map_plan_template_archive($1)', [templateA])

    const archived = await db.query<{ archived_at: string | null; updated_by: string | null }>(
      'select archived_at, updated_by from public.map_plan_templates where id = $1',
      [templateA],
    )
    expect(archived.rows[0]?.archived_at).not.toBeNull()
    expect(archived.rows[0]?.updated_by).toBe('00000000-0000-4000-8000-000000000001')

    const versions = await db.query<{ count: number }>(
      'select count(*)::int as count from public.map_plan_template_versions where template_id = $1',
      [templateA],
    )
    expect(versions.rows[0]?.count).toBe(1)
    await expect(
      db.query(
        "insert into public.map_plan_assignments (version_id, status, ends_on) values ($1, 'active', current_date + 1)",
        [versionA],
      ),
    ).rejects.toThrow('MAP_PLAN_TEMPLATE_NOT_FOUND')
  })

  it('ترفض الأرشفة ما دام هناك تفعيل حالي أو مستقبلي', async () => {
    await db.query('insert into public.map_plan_templates (id) values ($1)', [templateB])
    await db.query(
      'insert into public.map_plan_template_versions (id, template_id) values ($1, $2)',
      [versionB, templateB],
    )
    await db.query(
      "insert into public.map_plan_assignments (version_id, status, ends_on) values ($1, 'active', current_date + 3)",
      [versionB],
    )

    await expect(
      db.query('select public.map_plan_template_archive($1)', [templateB]),
    ).rejects.toThrow('MAP_PLAN_TEMPLATE_HAS_ACTIVE_ASSIGNMENTS')

    const archived = await db.query<{ archived_at: string | null }>(
      'select archived_at from public.map_plan_templates where id = $1',
      [templateB],
    )
    expect(archived.rows[0]?.archived_at).toBeNull()
  })
})
