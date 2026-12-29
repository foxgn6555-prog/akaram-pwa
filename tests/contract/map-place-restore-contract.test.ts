/**
 * عقد استعادة الشوارع والأزقة من الأرشيف.
 * الاستعادة تحديث صفّ خاضع لـRLS والمشغّلات، وليست إعادة إدراج أو رفعاً للقيد.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const SDK = read('src/services/map-planning.sdk.ts')
const HOOKS = read('src/features/map-planning/hooks/useMapPlanning.ts')
const TABLE = read('src/portals/ops-room/pages/MapPlanning/OpsMapPlanningTablePage.tsx')
const CORE = read('supabase/migrations/20261122000000_map_planning_core.sql')
const SCOPE = read('supabase/migrations/20261211000100_map_place_out_of_scope.sql')

const functionBody = (source: string, name: string, nextName: string) =>
  source.slice(source.indexOf(name), source.indexOf(nextName, source.indexOf(name)))

describe('استعادة مؤرشفة — لا حذف ولا تجاوز لحراس قاعدة البيانات', () => {
  it('تعيد الشارع والزقاق إلى draft فقط، وبشرط أن الحالة الحالية archived', () => {
    const street = functionBody(SDK, 'async restoreStreet(', 'async restoreAlley(')
    const alley = functionBody(SDK, 'async restoreAlley(', '/** قرار المشرف')
    for (const body of [street, alley]) {
      expect(body).toContain(".update({ status: 'draft' })")
      expect(body).toContain(".eq('status', 'archived')")
      expect(body).toContain('.single()')
      expect(body).not.toMatch(/\.delete\(/)
      expect(body).not.toMatch(/rpc\(/)
    }
  })

  it('تستعمل صلاحيات تحديث الجداول الموجودة وتعرض الأرشيف للقراءة فقط للأدوار الأخرى', () => {
    expect(CORE).toMatch(
      /create policy "map streets write"[\s\S]*?app\.has_role\(array\['ops_room','it_admin','super_admin'\]\)/,
    )
    expect(CORE).toMatch(
      /create policy "map alleys write"[\s\S]*?app\.has_role\(array\['ops_room','it_admin','super_admin'\]\)/,
    )
    expect(TABLE).toContain("can('ops_room', 'it_admin', 'super_admin')")
    expect(TABLE).toContain('صلاحية المراجعة فقط')
  })

  it('يبقى سجل التدقيق فعالاً لكل تحديث في كلا الجدولين', () => {
    expect(CORE).toMatch(
      /create trigger map_streets_audit after insert or update or delete on public\.map_streets\s+for each row execute function app\.audit_trigger\(\)/,
    )
    expect(CORE).toMatch(
      /create trigger map_alleys_audit after insert or update or delete on public\.map_alleys\s+for each row execute function app\.audit_trigger\(\)/,
    )
  })

  it('تعيد الاستعادة تشغيل فحص التداخل وفهارس OSM الجزئية؛ ولا يبتلع التطبيق التعارض', () => {
    expect(CORE).toMatch(/map_streets_overlap_trg before insert or update of path, zone_id, status/)
    expect(CORE).toMatch(/map_alleys_overlap_trg before insert or update of path, zone_id, status/)
    expect(CORE).toMatch(
      /s\.status <> 'archived'[\s\S]*?app\.map_paths_intersect\(new\.path, s\.path\)/,
    )
    expect(CORE).toMatch(
      /a\.status <> 'archived'[\s\S]*?app\.map_paths_intersect\(new\.path, a\.path\)/,
    )
    expect(SCOPE).toMatch(
      /create unique index map_streets_zone_osm_piece_uk[\s\S]*?where osm_way_id is not null and status <> 'archived' and not out_of_scope/,
    )
    expect(SCOPE).toMatch(
      /create unique index map_alleys_zone_osm_piece_uk[\s\S]*?where osm_way_id is not null and status <> 'archived' and not out_of_scope/,
    )
    expect(HOOKS).toContain("source?.code === '23505'")
    expect(HOOKS).toContain("detail.includes('MAP_OVERLAP')")
    expect(HOOKS).toContain('بقي العنصر مؤرشَفاً')
  })

  it('يحذر قبل الاستعادة ويؤكد أن الفشل لا يغير حالة العنصر', () => {
    expect(TABLE).toContain('window.confirm(')
    expect(TABLE).toContain('إذا وُجد تعارض فلن تتغير الحالة')
    expect(TABLE).toContain('استعادة كمسودة')
  })
})
