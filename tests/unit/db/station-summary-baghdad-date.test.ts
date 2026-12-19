import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const migration = readFileSync(
  'supabase/migrations/20261124000700_station_summary_baghdad_date.sql',
  'utf8',
)
let db: PGlite

beforeEach(async () => {
  db = new PGlite()
  await db.exec(`
    create schema app;
    create function app.has_role(p_roles text[]) returns boolean
      language sql stable as $$ select current_setting('test.summary_allow', true) = 'yes' $$;
    create table public.ts_weight_records (
      log_date date not null,
      status text not null,
      net_weight numeric not null default 0,
      archived_at timestamptz
    );
    create table public.ts_violations (violated_at timestamptz not null);
  `)
  await db.exec(migration)
})

afterEach(async () => {
  await db.close()
})

describe('20261124000700 station summary Baghdad day', () => {
  it('uses one Baghdad business date for records and violations', async () => {
    await db.exec(`
      select set_config('test.summary_allow', 'yes', false);
      insert into public.ts_weight_records (log_date, status, net_weight)
      select today, 'draft', 10 from (select (now() at time zone 'Asia/Baghdad')::date today) d;
      insert into public.ts_weight_records (log_date, status, net_weight)
      select today, 'submitted_to_ops', 15 from (select (now() at time zone 'Asia/Baghdad')::date today) d;
      insert into public.ts_weight_records (log_date, status, net_weight, archived_at)
      select today - 10, 'archived', 7, now()
        from (select (now() at time zone 'Asia/Baghdad')::date today) d;
      insert into public.ts_violations (violated_at) values (now()), (now() - interval '2 days');
    `)

    const { rows } = await db.query<{ summary: Record<string, number> }>(
      'select app.ts_weight_summary(7) as summary',
    )
    expect(rows[0]?.summary).toMatchObject({
      total_records: 2,
      today_records: 2,
      pending_ops: 1,
      submitted_ops: 1,
      archived: 1,
      total_net_tons: 25,
      today_net_tons: 25,
      today_violations: 1,
      total_violations: 2,
    })
  })

  it('keeps the existing role gate', async () => {
    await db.exec("select set_config('test.summary_allow', 'no', false)")
    const { rows } = await db.query<{ summary: Record<string, unknown> }>(
      'select app.ts_weight_summary(7) as summary',
    )
    expect(rows[0]?.summary).toEqual({})
  })
})
