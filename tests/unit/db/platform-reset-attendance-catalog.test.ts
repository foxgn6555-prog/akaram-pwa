import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261216000100_platform_reset_attendance_recorders.sql', 'utf8')
const original = readFileSync('supabase/migrations/00344_platform_reset.sql', 'utf8')
const dependencyFunctions = original.slice(
  original.indexOf('create or replace function app.platform_reset_category_of('),
  original.indexOf('grant execute on function public.platform_reset_closure(text[])'),
)

let db: PGlite
beforeEach(async () => {
  db = new PGlite()
  await db.exec(`
    create schema app;
    create table public.attendance_manual_activations(id integer primary key);
    create table public.attendance_manual_recorders(id integer primary key, activation_id integer not null references public.attendance_manual_activations(id) on delete cascade);
    insert into public.attendance_manual_activations values (1);
    insert into public.attendance_manual_recorders values (1, 1);
    create function app.platform_reset_catalog_attmanual() returns table(key text,label text,grp text,sort integer,tables text[],buckets text[])
    language sql immutable as $$ values ('attendance'::text,'attendance'::text,'hr'::text,1,array['attendance_manual_activations']::text[],array[]::text[]) $$;
    create function app.platform_reset_catalog() returns table(key text,label text,grp text,sort integer,tables text[],buckets text[])
    language sql immutable as $$
      select c.key,c.label,c.grp,c.sort,
        case when c.key = 'attendance' then c.tables || array[
          'unmatched_archive_device_users', 'unmatched_archive_punches',
          'unmatched_unit_people_edits'] else c.tables end, c.buckets
      from app.platform_reset_catalog_attmanual() c
    $$;
    create function app.platform_reset_never_tables() returns text[] language sql immutable as $$ select array[]::text[] $$;
    create schema auth;
  `)
  await db.exec(dependencyFunctions)
})
afterEach(async () => { await db.close() })

describe('كتالوج تصفير الحضور', () => {
  it('يعالج الاعتمادية الفعلية بلا حذف، ويحافظ على بقية الكتالوج ويقبل إعادة الترحيل', async () => {
    await expect(db.query("select public.platform_reset_closure(array['attendance'])")).rejects.toThrow('RESET_TABLE_UNMAPPED: attendance_manual_recorders')
    await db.exec(migration)
    await db.exec(migration)
    const { rows } = await db.query<{ category: string; n: number; categories: string[] }>(`
      select app.platform_reset_category_of('attendance_manual_recorders') as category,
             (select count(*)::int from public.attendance_manual_recorders) as n,
             array(select jsonb_array_elements_text(public.platform_reset_closure(array['attendance'])->'categories')) as categories
    `)
    expect(rows[0]).toEqual({ category: 'attendance', n: 1, categories: ['attendance'] })
    const old = await db.query<{ category: string }>("select app.platform_reset_category_of('unmatched_archive_punches') as category")
    expect(old.rows[0]?.category).toBe('attendance')
  })

  it('يرفض التعديل إذا اختلف تعريف الكتالوج ولا يحذف بيانات', async () => {
    await db.exec(`create or replace function app.platform_reset_catalog() returns table(key text,label text,grp text,sort integer,tables text[],buckets text[])
      language sql immutable as $$ select * from app.platform_reset_catalog_attmanual() $$`)
    await expect(db.exec(migration)).rejects.toThrow('RESET_CATALOG_DEFINITION_CHANGED')
    const { rows } = await db.query<{ n: number }>('select count(*)::int as n from public.attendance_manual_recorders')
    expect(rows[0]?.n).toBe(1)
  })
})
