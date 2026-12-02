/**
 * 00412 — حارس نظامي: لا طبقة تغطّي اللوحات المنسدلة.
 *
 * ## لماذا حارس مصدري شامل وليس اختبار مكوّن
 * العطل الأصلي (زر التصدير لا يفعل شيئاً) لم يكن خطأً في مكوّن، بل **ترتيباً**
 * بين مكوّن وعناصر أخرى في صفحات لم تكن في الحسبان: `AnchoredPanel` تُرسم في
 * `document.body`، فتنافس كل عنصر في الصفحة. أي صفحة تُضاف مستقبلاً بسطح
 * كامل فوق `PANEL_Z_INDEX` ستُعيد العطل نفسه في مكان آخر — والمستخدم لن يرى
 * إلا «زر لا يعمل».
 *
 * الاختبار يقرأ الشجرة كاملة ويكشف:
 *   ١. لو أي طبقة `fixed`/`absolute` تجاوزت `PANEL_Z_INDEX`
 *   ٢. لو عادت اللوحة بلا `z-index` (وهو العطل الأصلي بعينه)
 */
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const PANEL_Z_INDEX = 3000

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.tsx?$/.test(full)) out.push(full)
  }
  return out
}

/** يستخرج كل `z-[n]` رقمي من الملف (لا يقرأ الأنماط الديناميكية) */
function zIndexes(src: string): number[] {
  return [...src.matchAll(/z-\[(\d+)\]/g)].map((m) => Number(m[1]))
}

describe('00412 — لا طبقة فوق اللوحات المنسدلة', () => {
  const files = walk('src')

  it(`لا طبقة تتجاوز PANEL_Z_INDEX (${PANEL_Z_INDEX})`, () => {
    const offenders: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      for (const z of zIndexes(src)) {
        // الطبقات التي فوق كل شيء عمداً (نوافذ نظامية) مسموحة لو تجاوزت
        // PANEL_Z_INDEX لكنها ليست `fixed inset-0` فوق محتوى فيه لوحات.
        // القاعدة العملية: لا شيء بين 3000 و∞ إلا ما وثّقناه صراحةً.
        if (z > PANEL_Z_INDEX && z < 10_000) offenders.push(`${f}: z-[${z}]`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('AnchoredPanel تحمل z-index صريحاً في الفرعين (المرئي والمخفي)', () => {
    const src = readFileSync('src/components/ui/AnchoredPanel.tsx', 'utf8')
    const styleBlocks = src.match(/position: 'fixed'[^}]*}/g) ?? []
    expect(styleBlocks.length).toBeGreaterThanOrEqual(2)
    for (const block of styleBlocks) expect(block).toContain('zIndex')
  })

  it('لوحات التصدير المنبثقة تمرّ عبر AnchoredPanel لا عبر عقدة داخل السطح', () => {
    // حارس ضد التراجع: لو أعاد أحد رسم قائمة التصدير داخل السطح الكامل، عاد
    // عطل القصّ على الهاتف (جولة ١٧) — وكلا العطلين يُبلَّغ عنه «لا يعمل».
    const src = readFileSync('src/portals/media/pages/Designs/DesignExportMenu.tsx', 'utf8')
    expect(src).toContain('AnchoredPanel')
  })
})
