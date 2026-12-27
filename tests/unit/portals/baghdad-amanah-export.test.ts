import { describe, expect, it } from 'vitest'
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

  it('ينظّف اسم الملف من محارف المسارات مع الإبقاء على الاسم العربي', () => {
    expect(safeAmanahFileBase('تغطية/زون:1 · 2026')).toBe('تغطية-زون-1-·-2026')
    expect(safeAmanahFileBase('  ')).toBe('baghdad-amanah-report')
  })
})
