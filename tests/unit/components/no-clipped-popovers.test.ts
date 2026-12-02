/**
 * حارس تراجعي: لا قوائم منبثقة تُقصّ على الهاتف.
 *
 * الشاشة الفعلية أثبتت أن أي لوحة تُرسم بـ`absolute` داخل الصفحة تُقصّ عندما
 * تفتح قرب أسفل الشاشة (‏`overflow: clip` على `#root`/`html/body`) أو داخل سلف
 * بـ`transform`/`backdrop-filter` (‏اللوحة تُحسب نسبةً إليه لا إلى الشاشة).
 * العلاج المعتمد هو `AnchoredPanel` (portal إلى `document.body`).
 *
 * هذا الاختبار يفحص **مصدر المكونات** لا نصّاً واحداً: يمنع عودة النمط القديم
 * في الملفات التي أُصلحت، ويمنع إضافة قائمة منسدلة جديدة بالشكل نفسه.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** الملفات التي أُصلحت — يجب ألا تحتوي أي نمط قصّ بعد اليوم */
const FIXED_FILES = [
  'src/portals/media/pages/Designs/DesignExportMenu.tsx',
  'src/portals/hr/components/ExportButton.tsx',
  'src/portals/transfer-station/pages/Weights/WeightsPage.tsx',
  'src/portals/hr/pages/Employees/EmployeeDetail.tsx',
  'src/portals/ops-room/pages/Gps/TripRouteMapPage.tsx',
  'src/features/disclosures/components/DisclosureForm.tsx',
  'src/portals/central-garage/components/DriverPicker.tsx',
  'src/portals/executive/pages/Treasury/ExecRewardsPage.tsx',
  'src/portals/ops-room/pages/Advances/OpsAdvancesPage.tsx',
]

/** أنماط اللوحات المنبثقة القديمة: absolute + z-index عالٍ، أو absolute end/start-0 */
const FORBIDDEN = [
  /className="absolute z-\d+/,
  /className="absolute (end|start)-0 (top-full|mt-1)/,
  /className="absolute[^"]*z-\[?\d+\]?[^"]*"\s+data-testid="[^"]*(menu|options|results|picker)/,
]

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (full.endsWith('.tsx')) out.push(full)
  }
  return out
}

describe('لا لوحات منبثقة تُقصّ على الهاتف', () => {
  it('الملفات المُصلحة خالية من نمط absolute المنبثق', () => {
    const offenders: string[] = []
    for (const file of FIXED_FILES) {
      const src = readFileSync(file, 'utf8')
      for (const re of FORBIDDEN) {
        if (re.test(src)) offenders.push(`${file} → ${re}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('كل لوحة فيها data-testid لقائمة/خيارات ترتكز على AnchoredPanel', () => {
    const offenders: string[] = []
    for (const file of walk('src')) {
      const src = readFileSync(file, 'utf8')
      // لوحة نتائج/قائمة منسدلة = testid يحوي menu|options|results|picker|panel
      for (const re of FORBIDDEN) {
        if (!re.test(src)) continue
        const usesPanel = src.includes('AnchoredPanel')
        if (!usesPanel) offenders.push(`${file} → ${re}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('AnchoredPanel نفسه يرسم في document.body بـposition:fixed', () => {
    const src = readFileSync('src/components/ui/AnchoredPanel.tsx', 'utf8')
    expect(src).toContain('createPortal')
    expect(src).toContain('document.body')
    expect(src).toContain("position: 'fixed'")
    expect(src).toContain('maxHeight')
    expect(src).toContain('overflow-y-auto')
    expect(src).toContain('overscroll-contain')
  })
})
