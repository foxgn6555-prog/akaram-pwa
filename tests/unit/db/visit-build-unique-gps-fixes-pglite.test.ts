/**
 * يشغّل نصّ الترحيل الجراحي وقطع SQL الناتجة على Postgres مؤقت داخل الذاكرة.
 * لا يتصل بـSupabase ولا يغيّر قاعدة دائمة، ولا يستدعي دالة بناء الزيارات.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATION = 'supabase/migrations/20261217000700_map_visit_unique_gps_fixes.sql'
const SOURCE = 'supabase/migrations/20261202000500_visit_pipeline_audit_fixes.sql'
const ZONE_BBOX = 'supabase/migrations/20261204000400_visit_build_zone_bbox_prefilter.sql'
const DB_TEST = 'tests/db/visit-pipeline-test.sql'
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

/** يحمل تعريف الدالة الفعلي من سلسلة الترحيلات، من دون تشغيله. */
function sourceFunction(): string {
  const source = read(SOURCE)
  const start = source.indexOf('create or replace function app.map_build_visits(')
  const end = source.indexOf('\nend $$;', start)
  if (start < 0 || end < 0) throw new Error('Could not locate the source visit-builder function')
  return source.slice(start, end + '\nend $$;'.length)
}

/** يستخرج كتلة DO اصطناعية من اختبار قاعدة البيانات القابل للتشغيل محلياً. */
function probeBlock(label: string): string {
  const source = read(DB_TEST)
  const labelAt = source.indexOf(label)
  const start = source.indexOf('do $$', labelAt)
  const end = source.indexOf('end $$;', start)
  if (labelAt < 0 || start < labelAt || end < 0) throw new Error(`Could not locate ${label}`)
  return source.slice(start, end + 'end $$;'.length)
}

const VEHICLE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const DEVICE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const ALLEY_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const STREET_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const STREET_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const FIX_A = '101'
const FIX_B = '102'
const FIX_C = '103'

const NEAR_COLUMNS =
  '(device_id, vehicle_id, place_kind, place_id, place_code, place_name, fix_time, depth_m, radius_m, inside_n, pos_id)'

function pointRow(
  posId: string,
  kind: 'alley' | 'street',
  placeId: string,
  fixTime: string,
): string {
  return `('${DEVICE_ID}', '${VEHICLE_ID}', '${kind}', '${placeId}', 'TEST', 'test', '${fixTime}'::timestamptz, 1, 3, true, '${posId}')`
}

function requiredRow<T>(rows: T[], label: string): T {
  const row = rows[0]
  if (!row) throw new Error(`Expected one row for ${label}`)
  return row
}

describe('20261217000700 — تطبيق جراحي على Postgres مؤقت (PGlite)', () => {
  let db: PGlite
  const getDefinition = async () => {
    const result = await db.query<{ def: string }>(
      "select pg_get_functiondef('app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)'::regprocedure) as def",
    )
    return requiredRow(result.rows, 'map_build_visits definition').def
  }

  beforeAll(async () => {
    db = new PGlite()
    await db.exec('create role anon; create role authenticated; create role service_role; create schema app;')
    await db.exec(sourceFunction())
    await db.exec(`
      revoke all on function app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)
        from public, anon;
      grant execute on function app.map_build_visits(uuid,timestamptz,timestamptz,uuid,int,int,boolean,boolean)
        to authenticated;
    `)
    await db.exec(read(ZONE_BBOX))
    await db.exec(read(MIGRATION))
  }, 30_000)

  afterAll(async () => {
    await db?.close()
  })

  it('يُبقي التوقيع والحراس ويُدخل تطبيع pos_id وتغطية الشارع المكانية', async () => {
    const def = await getDefinition()
    expect(def).toContain('alter table pg_temp._map_near add column if not exists pos_id bigint')
    expect(def).toContain('zb.zb_min_lat')
    expect(def).toContain('group by h.pos_id, h.device_id, h.vehicle_id')
    expect(def).toContain('create temp table if not exists _map_preserve_confirmed')
    expect(def).toContain("v.status = 'confirmed'")
    expect(def).toContain('pg_temp._map_preserve_confirmed p where p.id = v.id')
    expect(def).toContain('count(distinct pos_id) filter (where inside_n)')
    expect(def).toMatch(/array_agg\(device_id\s+order by fix_time, pos_id\)/)
    expect(def).toContain('range_agg(tstzrange(')
    expect(def).toContain('sf.pos_id = a.pos_id')
    expect(def).toContain('MAP_BUILD_GUARD_INSUFFICIENT_POINTS')
    expect(def).toContain('MAP_BUILD_WINDOW_INVALID')
    expect(def).toContain('p_min_dwell_seconds integer DEFAULT 60')
    expect(def).toContain('p_max_gap_seconds integer DEFAULT 300')
    expect(def).toContain('SECURITY DEFINER')
  })

  it('إعادة تطبيق نصّ الترحيل لا تعيد ترقيع الجسم أو تغيّر بصمته', async () => {
    const before = await getDefinition()
    await db.exec(read(MIGRATION))
    const after = await getDefinition()
    expect(after).toBe(before)
  })

  it('يحفظ confirmed الموجودة ومحتواها وseq عند استبدال نافذة البناء', async () => {
    const def = await getDefinition()
    const preserveStart = def.indexOf('create temp table if not exists _map_preserve_confirmed')
    const preserveEnd = def.indexOf('  if p_replace then', preserveStart)
    const deleteStart = def.indexOf('delete from public.map_visits v', preserveEnd)
    const deleteEnd = def.indexOf(';', deleteStart) + 1
    const sequenceStart = def.indexOf('update public.map_visits v', deleteEnd)
    const sequenceEnd = def.indexOf(';', sequenceStart) + 1
    expect(preserveStart).toBeGreaterThan(-1)
    expect(preserveEnd).toBeGreaterThan(preserveStart)
    expect(deleteStart).toBeGreaterThan(preserveEnd)
    expect(deleteEnd).toBeGreaterThan(deleteStart)
    expect(sequenceStart).toBeGreaterThan(deleteEnd)
    expect(sequenceEnd).toBeGreaterThan(sequenceStart)

    const preserveBlock = def.slice(preserveStart, preserveEnd).trim()
    const deleteStatement = def.slice(deleteStart, deleteEnd)
    const sequenceStatement = def.slice(sequenceStart, sequenceEnd)
    const keptId = '11111111-1111-4111-8111-111111111111'
    const uncertainId = '22222222-2222-4222-8222-222222222222'
    const outsideId = '33333333-3333-4333-8333-333333333333'
    const sameDayConfirmedId = '44444444-4444-4444-8444-444444444444'
    const zoneId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'

    await db.exec(`
      drop table if exists public.map_visits;
      create table public.map_visits (
        id uuid primary key, zone_id uuid, vehicle_id uuid, place_kind text,
        place_id uuid, place_code text, placeday date, entered_at timestamptz,
        status text, seq smallint
      );
      insert into public.map_visits values
        ('${keptId}', '${zoneId}', '${VEHICLE_ID}', 'alley', '${ALLEY_ID}', 'ALY-A',
         '2020-01-15', '2020-01-15 00:00:00+00', 'confirmed', 9),
        ('${uncertainId}', '${zoneId}', '${VEHICLE_ID}', 'alley', '${ALLEY_ID}', 'ALY-A',
         '2020-01-15', '2020-01-15 00:01:00+00', 'uncertain', 10),
        ('${outsideId}', '${zoneId}', '${VEHICLE_ID}', 'street', '${STREET_1_ID}', 'LOC-A',
         '2020-01-16', '2020-01-16 00:00:00+00', 'confirmed', 7),
        ('${sameDayConfirmedId}', '${STREET_2_ID}', '${DEVICE_ID}', 'street', '${STREET_1_ID}', 'LOC-B',
         '2020-01-15', '2020-01-15 05:00:00+00', 'confirmed', 15);
      create or replace function pg_temp.replace_guard_probe(
        p_zone uuid, p_from timestamptz, p_to timestamptz, p_vehicle uuid, p_replace boolean
      ) returns void language plpgsql as $probe$
      declare
        v_day_from date := '2020-01-15';
        v_day_to date := '2020-01-15';
      begin
        ${preserveBlock}
        if p_replace then
          ${deleteStatement}
        end if;
        ${sequenceStatement}
      end
      $probe$;
      select pg_temp.replace_guard_probe(
        '${zoneId}', '2020-01-15 00:00:00+00', '2020-01-15 03:00:00+00', '${VEHICLE_ID}', true
      );
    `)

    const visits = (
      await db.query<{ id: string; status: string; seq: number }>(`
        select id::text, status, seq from public.map_visits order by id
      `)
    ).rows
    const kept = visits.find((visit) => visit.id === keptId)
    const sameDayConfirmed = visits.find((visit) => visit.id === sameDayConfirmedId)
    expect(kept?.status).toBe('confirmed')
    expect(Number(kept?.seq)).toBe(9)
    expect(sameDayConfirmed?.status).toBe('confirmed')
    expect(Number(sameDayConfirmed?.seq)).toBe(15)
    expect(visits.some((visit) => visit.id === uncertainId)).toBe(false)
    expect(visits.some((visit) => visit.id === outsideId)).toBe(true)
  })

  it('يشغّل اختبارات SQL A8/A9/A10 نفسها على قاعدة PGlite معزولة', async () => {
    await db.exec(`
      create or replace function pg_temp.eq(p_got anyelement, p_want anyelement, p_label text)
      returns void language plpgsql as $eq$
      begin
        if p_got is distinct from p_want then
          raise exception 'FAIL % — got % wanted %', p_label, p_got, p_want;
        end if;
      end
      $eq$;
    `)
    await db.exec(probeBlock('-- A8 ·'))
    await db.exec(probeBlock('-- A9 ·'))
    await db.exec(probeBlock('-- A10 ·'))
  })

  it('يشغّل INSERT تطبيع النقاط والجزر الفعليين؛ يطي نقاط المقاطع ويعدّ pos_id فريداً', async () => {
    const def = await getDefinition()
    const nearStart = def.indexOf(
      'insert into _map_near (device_id, vehicle_id, place_kind, place_id, place_code, place_name, fix_time, depth_m, radius_m, inside_n, pos_id)',
    )
    const nearEnd = def.indexOf('create index if not exists _map_near_place', nearStart)
    const islandStart = def.indexOf('insert into _map_island', nearStart)
    const islandEnd = def.indexOf('create temp table if not exists _map_merged', islandStart)
    expect(nearStart).toBeGreaterThan(-1)
    expect(nearEnd).toBeGreaterThan(nearStart)
    expect(islandStart).toBeGreaterThan(nearEnd)
    expect(islandEnd).toBeGreaterThan(islandStart)
    const nearSql = def.slice(nearStart, nearEnd).trim()
    const islandSql = def.slice(islandStart, islandEnd).trim()

    await db.exec(`
      create table public.gps_device_position_history (
        id bigint primary key, device_id uuid, latitude double precision,
        longitude double precision, fix_time timestamptz
      );
      create table public.gps_vehicle_bindings (device_id uuid, garage_vehicle_id uuid);
      create temp table _map_seg (
        place_kind text, place_id uuid, place_code text, place_name text,
        radius_m double precision, min_lat double precision, max_lat double precision,
        min_lng double precision, max_lng double precision,
        lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision
      );
      create temp table _map_near (
        device_id uuid, vehicle_id uuid, place_kind text, place_id uuid,
        place_code text, place_name text, fix_time timestamptz,
        depth_m double precision, radius_m double precision, inside_n boolean, pos_id bigint
      );
      create temp table _map_island (
        place_kind text, place_id uuid, place_code text, place_name text,
        vehicle_id uuid, device_id uuid, entered_at timestamptz, exited_at timestamptz,
        dwell_s integer, pts_n integer, max_depth double precision, min_gap_s integer
      );
      insert into public.gps_vehicle_bindings values ('${DEVICE_ID}', '${VEHICLE_ID}');
      insert into public.gps_device_position_history (id, device_id, latitude, longitude, fix_time) values
        ('${FIX_A}', '${DEVICE_ID}', 35, 35, '2020-01-15 00:00:00+00'),
        ('${FIX_B}', '${DEVICE_ID}', 36, 35, '2020-01-15 00:01:00+00'),
        ('${FIX_C}', '${DEVICE_ID}', 37, 35, '2020-01-15 00:02:00+00');
    `)

    const segments: string[] = []
    const addSegment = (
      placeId: string,
      placeKind: 'alley' | 'street',
      pointLat: number,
      depthM: number,
    ) => {
      const lineLat = pointLat + depthM / 111_320
      segments.push(
        `('${placeKind}', '${placeId}', 'TEST', 'test', 3, ${lineLat}, ${lineLat}, 34.9999, 35.0001, ${lineLat}, 34.9999, ${lineLat}, 35.0001)`,
      )
    }
    // إصلاح A يطابق ثلاثة مقاطع في الزقاق ومقطعاً في الشارع؛ B وC لكل منهما مقطع واحد.
    addSegment(ALLEY_ID, 'alley', 35, 4.8)
    addSegment(ALLEY_ID, 'alley', 35, 1.2)
    addSegment(ALLEY_ID, 'alley', 35, 2.7)
    addSegment(STREET_1_ID, 'street', 35, 2)
    addSegment(ALLEY_ID, 'alley', 36, 2.4)
    addSegment(ALLEY_ID, 'alley', 37, 2.9)
    await db.exec(`insert into _map_seg values ${segments.join(',')};`)

    await db.exec(`
      create or replace function app.near_probe(p_from timestamptz, p_to timestamptz, p_vehicle uuid)
      returns void language plpgsql as $probe$
      begin
        truncate _map_near;
        ${nearSql}
      end
      $probe$;
      create or replace function app.island_probe(p_max_gap_seconds integer)
      returns void language plpgsql as $probe$
      begin
        truncate _map_island;
        ${islandSql}
      end
      $probe$;
      select app.near_probe('2020-01-15 00:00:00+00', '2020-01-15 00:03:00+00', '${VEHICLE_ID}');
    `)

    const normalized = requiredRow(
      (
        await db.query<{
          total: number
          alleys: number
          fix_a_features: number
          nearest_depth: number
          nearest_inside: boolean
        }>(`
          select count(*)::int as total,
                 count(*) filter (where place_kind = 'alley')::int as alleys,
                 count(*) filter (where pos_id = '${FIX_A}')::int as fix_a_features,
                 max(depth_m) filter (where pos_id = '${FIX_A}' and place_kind = 'alley') as nearest_depth,
                 bool_or(inside_n) filter (where pos_id = '${FIX_A}' and place_kind = 'alley') as nearest_inside
            from _map_near
        `)
      ).rows,
      'normalized near fixes',
    )
    expect(Number(normalized.total)).toBe(4)
    expect(Number(normalized.alleys)).toBe(3)
    expect(Number(normalized.fix_a_features)).toBe(2)
    expect(Number(normalized.nearest_depth)).toBeCloseTo(1.2, 4)
    expect(normalized.nearest_inside).toBe(true)

    await db.exec('select app.island_probe(300);')
    const alley = requiredRow(
      (
        await db.query<{ pts_n: number; dwell_s: number; min_gap_s: number }>(`
          select pts_n, dwell_s, min_gap_s from _map_island where place_kind = 'alley'
        `)
      ).rows,
      'alley island',
    )
    expect(Number(alley.pts_n)).toBe(3)
    expect(Number(alley.dwell_s)).toBe(120)
    expect(Number(alley.min_gap_s)).toBe(60)
  })

  it('يشغّل CTE تغطية الشارع الفعلي: اتحاد المتداخل، دعم نقطتين، سقف المكوث وحد الفجوة', async () => {
    const def = await getDefinition()
    const candidateStart = def.lastIndexOf('with cand as (')
    const projection = 'select place_kind, place_id, place_code, place_name, vehicle_id, device_id,'
    const candidateEnd = def.indexOf(projection, candidateStart)
    expect(candidateStart).toBeGreaterThan(-1)
    expect(candidateEnd).toBeGreaterThan(candidateStart)
    const candidate = def.slice(candidateStart, candidateEnd).trim()

    await db.exec(`
      create temp table _map_merged (
        place_kind text, place_id uuid, place_code text, place_name text,
        vehicle_id uuid, device_id uuid, entered_at timestamptz, exited_at timestamptz,
        dwell_s integer, pts_n integer, max_depth double precision,
        min_gap_s integer, has_pair boolean
      );
      create or replace function app.street_cover_probe(p_max_gap_seconds integer)
      returns table(place_id uuid, street_cover_s numeric)
      language sql as $probe$
        ${candidate}
        select place_id, street_cover_s from cand
      $probe$;
      insert into _map_merged values (
        'alley', '${ALLEY_ID}', 'ALY-A', 'Alley A', '${VEHICLE_ID}', '${DEVICE_ID}',
        '2020-01-15 00:00:00+00', '2020-01-15 00:02:00+00',
        120, 3, 2.0, 60, true
      );
    `)

    await db.exec(`truncate _map_near; insert into _map_near ${NEAR_COLUMNS} values
      ${pointRow(FIX_A, 'alley', ALLEY_ID, '2020-01-15 00:00:00+00')},
      ${pointRow(FIX_A, 'street', STREET_1_ID, '2020-01-15 00:00:00+00')},
      ${pointRow(FIX_A, 'street', STREET_2_ID, '2020-01-15 00:00:00+00')},
      ${pointRow(FIX_B, 'alley', ALLEY_ID, '2020-01-15 00:01:00+00')},
      ${pointRow(FIX_B, 'street', STREET_1_ID, '2020-01-15 00:01:00+00')},
      ${pointRow(FIX_B, 'street', STREET_2_ID, '2020-01-15 00:01:00+00')},
      ${pointRow(FIX_C, 'alley', ALLEY_ID, '2020-01-15 00:02:00+00')},
      ${pointRow(FIX_C, 'street', STREET_1_ID, '2020-01-15 00:02:00+00')},
      ${pointRow(FIX_C, 'street', STREET_2_ID, '2020-01-15 00:02:00+00')};`)

    const overlapUnion = requiredRow(
      (
        await db.query<{ street_cover_s: string }>(
          `select street_cover_s from app.street_cover_probe(300) where place_id = '${ALLEY_ID}'`,
        )
      ).rows,
      'overlapping street coverage',
    )
    expect(Number(overlapUnion.street_cover_s)).toBe(120)

    await db.exec(`
      update _map_merged set dwell_s = 90 where place_id = '${ALLEY_ID}';
    `)
    const dwellCapped = requiredRow(
      (
        await db.query<{ street_cover_s: string }>(
          `select street_cover_s from app.street_cover_probe(300) where place_id = '${ALLEY_ID}'`,
        )
      ).rows,
      'dwell-capped street coverage',
    )
    expect(Number(dwellCapped.street_cover_s)).toBe(90)

    await db.exec(`
      update _map_merged set dwell_s = 120 where place_id = '${ALLEY_ID}';
      truncate _map_near;
      insert into _map_near ${NEAR_COLUMNS} values
        ${pointRow(FIX_A, 'alley', ALLEY_ID, '2020-01-15 00:00:00+00')},
        ${pointRow(FIX_A, 'street', STREET_1_ID, '2020-01-15 00:00:00+00')},
        ${pointRow(FIX_B, 'alley', ALLEY_ID, '2020-01-15 00:01:00+00')},
        ${pointRow(FIX_C, 'alley', ALLEY_ID, '2020-01-15 00:02:00+00')};
    `)
    const singleSharedFix = requiredRow(
      (
        await db.query<{ street_cover_s: string }>(
          `select street_cover_s from app.street_cover_probe(300) where place_id = '${ALLEY_ID}'`,
        )
      ).rows,
      'single shared street fix',
    )
    expect(Number(singleSharedFix.street_cover_s)).toBe(0)

    await db.exec(`
      truncate _map_near;
      insert into _map_near ${NEAR_COLUMNS} values
        ${pointRow(FIX_A, 'alley', ALLEY_ID, '2020-01-15 00:00:00+00')},
        ${pointRow(FIX_A, 'street', STREET_1_ID, '2020-01-15 00:00:00+00')},
        ${pointRow(FIX_B, 'alley', ALLEY_ID, '2020-01-15 00:01:00+00')},
        ${pointRow(FIX_B, 'street', STREET_1_ID, '2020-01-15 00:01:00+00')},
        ${pointRow(FIX_C, 'alley', ALLEY_ID, '2020-01-15 00:08:00+00')},
        ${pointRow(FIX_C, 'street', STREET_1_ID, '2020-01-15 00:08:00+00')};
    `)
    await db.exec(
      `update _map_merged set exited_at = '2020-01-15 00:08:00+00' where place_id = '${ALLEY_ID}';`,
    )
    const gapLimitedCover = requiredRow(
      (
        await db.query<{ street_cover_s: string }>(
          `select street_cover_s from app.street_cover_probe(300) where place_id = '${ALLEY_ID}'`,
        )
      ).rows,
      'gap-limited street coverage',
    )
    expect(Number(gapLimitedCover.street_cover_s)).toBe(60)
  })
})
