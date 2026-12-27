import { describe, expect, it } from 'vitest'
import {
  APPROVED_ALLEY_EXPORT_COLUMNS,
  APPROVED_ALLEY_EXPORT_PRESETS,
} from '@portals/baghdad-amanah/lib/export-columns'
import type { BaghdadAmanahApprovedAlleyRow } from '@sdk/baghdad-amanah-map.sdk'
import {
  buildAmanahExportRows,
  resolveAmanahExportColumns,
  safeAmanahFileBase,
  selectAmanahTotalRow,
  type AmanahExportColumn,
} from '@portals/baghdad-amanah/lib/report-export'

type Row = { code: string; visits: number; hidden: string }

const columns: readonly AmanahExportColumn<Row>[] = [
  { key: 'code', header: 'الكود', value: (row) => row.code },
  { key: 'visits', header: 'الزيارات', numFmt: '0', value: (row) => row.visits },
  { key: 'hidden', header: 'مخفي', value: (row) => row.hidden },
]

describe('تصدير بوابة أمانة بغداد', () => {
  it('يقيّد الأعمدة للمختار ويهمل المفاتيح الغريبة والتكرار', () => {
    const resolved = resolveAmanahExportColumns(columns, ['visits', 'unknown', 'code', 'visits'])
    expect(resolved.map((column) => column.key)).toEqual(['code', 'visits'])
  })

  it('يرجع إلى كامل الأعمدة عند اختيار فارغ كي لا يُنتج ملفاً بلا أعمدة', () => {
    expect(resolveAmanahExportColumns(columns, []).map((column) => column.key)).toEqual([
      'code',
      'visits',
      'hidden',
    ])
  })

  it('يبني صفوف CSV وExcel وPDF من تعريف الأعمدة المختارة نفسه', () => {
    const rows: Row[] = [
      { code: 'A-1', visits: 3, hidden: 'x' },
      { code: 'B-2', visits: 0, hidden: 'y' },
    ]
    const resolved = resolveAmanahExportColumns(columns, ['visits', 'code'])
    expect(buildAmanahExportRows(rows, resolved)).toEqual([
      { code: 'A-1', visits: 3 },
      { code: 'B-2', visits: 0 },
    ])
  })

  it('يقصّ صف الإجمالي إلى الأعمدة نفسها فقط', () => {
    const resolved = resolveAmanahExportColumns(columns, ['visits'])
    expect(
      selectAmanahTotalRow({ code: 'الإجمالي', visits: 3, hidden: 'not exported' }, resolved),
    ).toEqual({ visits: 3 })
  })

  it('يُظهر نوع الآلية الحالي في التقرير والتصدير الرسمي مع بديل عند غياب التصنيف', () => {
    const categoryColumn = APPROVED_ALLEY_EXPORT_COLUMNS.find(
      (column) => column.key === 'vehicle_category_label',
    )
    const row = {
      vehicle_category: 'compactor_large',
      vehicle_category_label: 'كابسة كبيرة',
    } as BaghdadAmanahApprovedAlleyRow

    expect(categoryColumn?.header).toBe('نوع الآلية')
    expect(categoryColumn?.value(row)).toBe('كابسة كبيرة')
    expect(categoryColumn?.value({ ...row, vehicle_category_label: null })).toBe('غير محدد')
    expect(APPROVED_ALLEY_EXPORT_PRESETS[0]?.keys).toContain('vehicle_category_label')
  })

  it('ينظّف اسم الملف من محارف المسارات مع الإبقاء على الاسم العربي', () => {
    expect(safeAmanahFileBase('تغطية/زون:1 · 2026')).toBe('تغطية-زون-1-·-2026')
    expect(safeAmanahFileBase('  ')).toBe('baghdad-amanah-report')
  })
})
