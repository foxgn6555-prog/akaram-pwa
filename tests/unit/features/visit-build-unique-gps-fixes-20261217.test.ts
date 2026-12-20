/**
 * عقود إصلاح صفوف المقاطع وتغطية الشارع في 20261217000700.
 *
 * هذه اختبارات محلية ساكنة/سلوكية للنموذج؛ لا تستدعي المحرك ولا تتصل بقاعدة البيانات.
 * اختبار PostgreSQL على قاعدة معزولة يبقى بوابةً لازمة قبل تطبيق الترحيل.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const MIGRATION = 'supabase/migrations/20261217000700_map_visit_unique_gps_fixes.sql'
const SOURCE = 'supabase/migrations/20261202000500_visit_pipeline_audit_fixes.sql'
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')

function functionBody(): string {
  const source = read(SOURCE)
  const start = source.indexOf('create or replace function app.map_build_visits(')
  const end = source.indexOf('\nend $$;', start)
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end + '\nend $$;'.length)
}

/** يحاكي مراسي الترحيل على جسم جديد وعلى تنسيق pg_get_functiondef الحي. */
function simulateMigration(definition: string): string {
  const sql = read(MIGRATION)
  const nearEndTag = 'where m.depth <= s.radius_m + 55.0;'
  const insertColumns =
    'insert into _map_near (device_id, vehicle_id, place_kind, place_id, place_code, place_name, fix_time, depth_m, radius_m, inside_n, pos_id)'

  let patched = definition
  const truncate = patched.indexOf('truncate _map_near;')
  expect(truncate).toBeGreaterThan(-1)
  patched =
    patched.slice(0, truncate) +
    'alter table pg_temp._map_near add column if not exists pos_id bigint;\n' +
    patched.slice(truncate)

  const nearStart = patched.indexOf('insert into _map_near')
  const nearEndAt = patched.indexOf(nearEndTag, nearStart)
  expect(nearStart).toBeGreaterThan(-1)
  expect(nearEndAt).toBeGreaterThan(nearStart)
  let near = patched.slice(nearStart, nearEndAt + nearEndTag.length)
  near = near.replace('insert into _map_near', insertColumns)
  near = near.replace(
    'h.fix_time, m.depth, s.radius_m, m.depth <= s.radius_m',
    'h.fix_time, min(m.depth), min(s.radius_m), min(m.depth) <= min(s.radius_m), h.pos_id',
  )
  near = near.replace(
    nearEndTag,
    'where m.depth <= s.radius_m + 55.0\n' +
      '   group by h.pos_id, h.device_id, h.vehicle_id, s.place_kind, s.place_id,\n' +
      '            s.place_code, s.place_name, h.fix_time;',
  )
  patched = patched.slice(0, nearStart) + near + patched.slice(nearEndAt + nearEndTag.length)

  const placeIndex =
    'create index if not exists _map_near_place on _map_near (place_kind, place_id, vehicle_id, fix_time);'
  expect(patched).toContain(placeIndex)
  patched = patched.replace(
    placeIndex,
    placeIndex +
      '\n  create index if not exists _map_near_fix on _map_near (vehicle_id, pos_id, place_kind, place_id);',
  )

  const islandStart = patched.indexOf('insert into _map_island')
  const islandEnd = patched.indexOf('  create temp table if not exists _map_merged', islandStart)
  expect(islandStart).toBeGreaterThan(-1)
  expect(islandEnd).toBeGreaterThan(islandStart)
  let island = patched.slice(islandStart, islandEnd)
  expect(island.match(/order by m\.fix_time/g)).toHaveLength(3)
  expect(island.match(/order by n\.fix_time/g)).toHaveLength(1)
  island = island
    .replaceAll('order by m.fix_time', 'order by m.fix_time, m.pos_id')
    .replaceAll('order by n.fix_time', 'order by n.fix_time, n.pos_id')
    .replace(
      /array_agg\(device_id\s+order by fix_time\)/,
      'array_agg(device_id order by fix_time, pos_id)',
    )
    .replace(
      'count(*) filter (where inside_n)::int,',
      'count(distinct pos_id) filter (where inside_n)::int,',
    )
    .replace(
      'having count(*) filter (where inside_n) > 0;',
      'having count(distinct pos_id) filter (where inside_n) > 0;',
    )
  patched = patched.slice(0, islandStart) + island + patched.slice(islandEnd)

  const candidateStart = patched.indexOf('  with cand as (')
  const candidateSelect =
    '  select place_kind, place_id, place_code, place_name, vehicle_id, device_id,'
  const candidateEnd = patched.indexOf(candidateSelect, candidateStart)
  const replacement = sql.match(/v_new_cand := \$candidate\$([\s\S]*?)\$candidate\$;/)?.[1]
  expect(candidateStart).toBeGreaterThan(-1)
  expect(candidateEnd).toBeGreaterThan(candidateStart)
  expect(replacement).toBeDefined()
  return patched.slice(0, candidateStart) + replacement + patched.slice(candidateEnd)
}

type SegmentMatch = {
  posId: string
  vehicleId: string
  placeKind: 'alley' | 'street'
  placeId: string
  fixTime: number
  depthM: number
  radiusM: number
}

type NormalizedFix = {
  posId: string
  vehicleId: string
  placeKind: 'alley' | 'street'
  placeId: string
  fixTime: number
  depthM: number
  radiusM: number
  inside: boolean
}

/** مرجع سلوكي للتجميع الذي تنفذه GROUP BY pos_id + المعلم في الترحيل. */
function normalizeSegmentMatches(rows: SegmentMatch[]): NormalizedFix[] {
  const byFixAndPlace = new Map<string, SegmentMatch[]>()
  for (const row of rows) {
    const key = [row.vehicleId, row.posId, row.placeKind, row.placeId].join('|')
    const group = byFixAndPlace.get(key) ?? []
    group.push(row)
    byFixAndPlace.set(key, group)
  }

  return [...byFixAndPlace.values()]
    .map((group) => {
      const nearest = group.reduce((best, row) => (row.depthM < best.depthM ? row : best))
      return {
        posId: nearest.posId,
        vehicleId: nearest.vehicleId,
        placeKind: nearest.placeKind,
        placeId: nearest.placeId,
        fixTime: nearest.fixTime,
        depthM: nearest.depthM,
        radiusM: nearest.radiusM,
        inside: nearest.depthM <= nearest.radiusM,
      }
    })
    .sort((a, b) => a.fixTime - b.fixTime || a.posId.localeCompare(b.posId))
}

type TrackFix = {
  posId: string
  time: number
  alleyInside: boolean
  streetIdsInside: string[]
}

function unionSeconds(intervals: Array<[number, number]>): number {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let total = 0
  let current: [number, number] | undefined

  for (const interval of sorted) {
    if (!current) {
      current = [...interval]
      continue
    }
    if (interval[0] <= current[1]) {
      current[1] = Math.max(current[1], interval[1])
    } else {
      total += current[1] - current[0]
      current = [...interval]
    }
  }

  if (current) total += current[1] - current[0]
  return total
}

/**
 * مرجع محافظ: لا يُغطّى الزقاق إلا بالفترة بين إصلاحين متتاليين يدعمان
 * الزقاق والشارع نفسيهما، وبفجوة لا تتجاوز الحد؛ وتُوحّد الفترات المتداخلة.
 */
function supportedStreetCoverSeconds(
  fixes: TrackFix[],
  maxGapSeconds: number,
  dwellSeconds: number,
): number {
  const ordered = [...fixes].sort((a, b) => a.time - b.time || a.posId.localeCompare(b.posId))
  const streetIds = new Set(ordered.flatMap((fix) => fix.streetIdsInside))
  const supported: Array<[number, number]> = []

  for (const streetId of streetIds) {
    for (let index = 0; index < ordered.length - 1; index += 1) {
      const left = ordered[index]
      const right = ordered[index + 1]
      if (!left || !right) continue
      const gap = right.time - left.time
      if (
        left.alleyInside &&
        right.alleyInside &&
        left.streetIdsInside.includes(streetId) &&
        right.streetIdsInside.includes(streetId) &&
        gap > 0 &&
        gap <= maxGapSeconds
      ) {
        supported.push([left.time, right.time])
      }
    }
  }

  return Math.min(dwellSeconds, unionSeconds(supported))
}

describe('20261217000700 — SQL contract', () => {
  it('تنجح مراسي الترحيل على جسم جديد وعلى تنسيق التعريف الحي المضغوط', () => {
    const fresh = functionBody()
    const fullProjection =
      'select h.device_id, h.vehicle_id, s.place_kind, s.place_id, s.place_code, s.place_name,\n' +
      '         h.fix_time, m.depth, s.radius_m, m.depth <= s.radius_m'
    const compactProjection =
      'select h.device_id, h.vehicle_id, s.place_kind, s.place_id, s.place_code, s.place_name, ' +
      'h.fix_time, m.depth, s.radius_m, m.depth <= s.radius_m'
    const liveFormatted = fresh.replace(fullProjection, compactProjection)
    expect(liveFormatted).not.toBe(fresh)

    for (const body of [fresh, liveFormatted]) {
      const patched = simulateMigration(body)
      expect(patched).toContain('group by h.pos_id, h.device_id, h.vehicle_id')
      expect(patched).toContain('count(distinct pos_id) filter (where inside_n)')
      expect(patched).toMatch(/array_agg\(device_id\s+order by fix_time, pos_id\)/)
      expect(patched).toContain('range_agg(tstzrange(')
      expect(patched).toContain('sf.pos_id = a.pos_id')
    }
  })

  it('يحمل pos_id إلى جدول temp ويعالج جلسةً تحتفظ بالمخطط القديم', () => {
    const sql = read(MIGRATION)
    expect(sql).toContain('alter table pg_temp._map_near add column if not exists pos_id bigint')
    expect(sql).toContain(
      'insert into _map_near (device_id, vehicle_id, place_kind, place_id, place_code, place_name, fix_time, depth_m, radius_m, inside_n, pos_id)',
    )
    expect(sql).toContain('h.pos_id')
    expect(sql).toContain('group by h.pos_id, h.device_id, h.vehicle_id')
    expect(sql).toContain('min(m.depth)')
  })

  it('يرتّب التعادل على pos_id ويعدّ الإصلاحات لا صفوف المقاطع', () => {
    const sql = read(MIGRATION)
    expect(sql).toContain('order by m.fix_time, m.pos_id')
    expect(sql).toContain('order by n.fix_time, n.pos_id')
    expect(sql).toContain('count(distinct pos_id) filter (where inside_n)')
  })

  it('يحسب تغطية شارع مدعومة بإصلاحات مشتركة متتالية واتحاد فترات', () => {
    const sql = read(MIGRATION)
    expect(sql).toContain('range_agg(tstzrange(')
    expect(sql).toContain('sf.pos_id = a.pos_id')
    expect(sql).toContain("sf.place_kind = 'street'")
    expect(sql).toContain('o.alley_inside')
    expect(sql).toContain('o.street_inside')
    expect(sql).toContain('o.next_alley_inside')
    expect(sql).toContain('o.next_street_inside')
    expect(sql).toContain('make_interval(secs => p_max_gap_seconds)')
    expect(sql).toContain('m.dwell_s::numeric')
  })

  it('يبقي حدود المحرك والتوقيع والحراس؛ الترحيل لا يبني زيارات', () => {
    const sql = read(MIGRATION)
    const engine = read(SOURCE)
    expect(sql).toContain('p_min_dwell_seconds integer default 60')
    expect(sql).toContain('p_max_gap_seconds integer default 300')
    expect(sql).toContain('MAP_BUILD_GUARD_INSUFFICIENT_POINTS')
    expect(sql).toContain('MAP_BUILD_WINDOW_INVALID')
    expect(sql).toContain('on conflict (vehicle_id, place_kind, place_id, entered_at) do nothing')
    expect(sql).not.toMatch(/\b(delete|insert)\s+into\s+public\.map_visits\b/i)
    expect(engine).toContain('p_system_call boolean default false')
    expect(engine).toContain('p_max_gap_seconds integer default 300')
  })
})

describe('نموذج سلوكي — الإصلاح GPS يُحسب مرة لكل معلم', () => {
  const vehicleId = 'vehicle-89'
  const alleyId = 'ALY-0220'

  it('يطوي مطابقة الإصلاح الواحد لعدة مقاطع إلى نقطة واحدة بأقرب مسافة', () => {
    const rows: SegmentMatch[] = [
      {
        posId: 'fix-a',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 100,
        depthM: 4.8,
        radiusM: 3,
      },
      {
        posId: 'fix-a',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 100,
        depthM: 1.2,
        radiusM: 3,
      },
      {
        posId: 'fix-a',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 100,
        depthM: 2.7,
        radiusM: 3,
      },
      {
        posId: 'fix-b',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 160,
        depthM: 2.4,
        radiusM: 3,
      },
      {
        posId: 'fix-c',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 220,
        depthM: 2.9,
        radiusM: 3,
      },
    ]

    const fixes = normalizeSegmentMatches(rows)
    expect(rows).toHaveLength(5)
    expect(fixes).toHaveLength(3)
    expect(fixes.map((fix) => fix.posId)).toEqual(['fix-a', 'fix-b', 'fix-c'])
    expect(fixes[0]).toMatchObject({ depthM: 1.2, inside: true })
  })

  it('لا يدمج الإصلاح نفسه بين معلمين مختلفين، ولا يدمج إصلاحين حقيقيين متزامنين', () => {
    const rows: SegmentMatch[] = [
      {
        posId: 'fix-same-time-a',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 100,
        depthM: 1,
        radiusM: 3,
      },
      {
        posId: 'fix-same-time-a',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 100,
        depthM: 2,
        radiusM: 3,
      },
      {
        posId: 'fix-same-time-a',
        vehicleId,
        placeKind: 'street',
        placeId: 'LOC-0173',
        fixTime: 100,
        depthM: 2,
        radiusM: 3,
      },
      {
        posId: 'fix-same-time-b',
        vehicleId,
        placeKind: 'alley',
        placeId: alleyId,
        fixTime: 100,
        depthM: 1.5,
        radiusM: 3,
      },
    ]

    const fixes = normalizeSegmentMatches(rows)
    expect(fixes).toHaveLength(3)
    expect(fixes.map(({ posId, placeKind }) => `${posId}:${placeKind}`)).toEqual([
      'fix-same-time-a:alley',
      'fix-same-time-a:street',
      'fix-same-time-b:alley',
    ])
  })
})

describe('نموذج سلوكي — التغطية المكانية لا تُستنتج من تزامن زمني وحده', () => {
  it('نقطة مشتركة منفردة مع شارع لا تغطي مدة الزقاق', () => {
    const fixes: TrackFix[] = [
      { posId: 'a', time: 0, alleyInside: true, streetIdsInside: [] },
      { posId: 'b', time: 60, alleyInside: true, streetIdsInside: ['LOC-0173'] },
      { posId: 'c', time: 120, alleyInside: true, streetIdsInside: [] },
    ]
    expect(supportedStreetCoverSeconds(fixes, 300, 120)).toBe(0)
  })

  it('شارع قريب بلا إصلاحات مكانية مشتركة لا يغطي الزقاق', () => {
    const fixes: TrackFix[] = [
      { posId: 'a', time: 0, alleyInside: true, streetIdsInside: [] },
      { posId: 'b', time: 60, alleyInside: true, streetIdsInside: [] },
      { posId: 'c', time: 120, alleyInside: true, streetIdsInside: [] },
    ]
    expect(supportedStreetCoverSeconds(fixes, 300, 120)).toBe(0)
  })

  it('يدمج فترات الشوارع المتراكبة ولا يحتسب الثانية أكثر من مرة', () => {
    const fixes: TrackFix[] = [
      { posId: 'a', time: 0, alleyInside: true, streetIdsInside: ['S1', 'S2'] },
      { posId: 'b', time: 60, alleyInside: true, streetIdsInside: ['S1', 'S2'] },
      { posId: 'c', time: 120, alleyInside: true, streetIdsInside: ['S1', 'S2'] },
    ]
    expect(supportedStreetCoverSeconds(fixes, 300, 120)).toBe(120)
    expect(supportedStreetCoverSeconds(fixes, 300, 90)).toBe(90)
  })

  it('لا يعبر فجوة تتجاوز الحدّ الأقصى بين إصلاحين', () => {
    const fixes: TrackFix[] = [
      { posId: 'a', time: 0, alleyInside: true, streetIdsInside: ['S1'] },
      { posId: 'b', time: 60, alleyInside: true, streetIdsInside: ['S1'] },
      { posId: 'c', time: 480, alleyInside: true, streetIdsInside: ['S1'] },
      { posId: 'd', time: 540, alleyInside: true, streetIdsInside: ['S1'] },
    ]
    expect(supportedStreetCoverSeconds(fixes, 300, 120)).toBe(120)
  })
})
