import type { ReportColumn } from '@lib/export/excel-report'

export interface AmanahExportColumn<Row> extends ReportColumn {
  value: (row: Row) => unknown
}

export interface AmanahExportPreset {
  id: string
  label: string
  hint?: string
  keys: readonly string[]
}

/** Keep export formats, previews, and selected-column outputs on one column set. */
export function resolveAmanahExportColumns<Row>(
  columns: readonly AmanahExportColumn<Row>[],
  selectedKeys: readonly string[],
): AmanahExportColumn<Row>[] {
  const selected = new Set(selectedKeys)
  const resolved = columns.filter((column) => selected.has(column.key))
  return resolved.length > 0 ? resolved : [...columns]
}

export function buildAmanahExportRows<Row>(
  rows: readonly Row[],
  columns: readonly AmanahExportColumn<Row>[],
): Record<string, unknown>[] {
  return rows.map((row) =>
    Object.fromEntries(columns.map((column) => [column.key, column.value(row)])),
  )
}

export function selectAmanahTotalRow<Row>(
  totalRow: Readonly<Record<string, unknown>> | undefined,
  columns: readonly AmanahExportColumn<Row>[],
): Record<string, unknown> | undefined {
  if (!totalRow) return undefined
  const selected: Record<string, unknown> = {}
  for (const column of columns) {
    if (Object.prototype.hasOwnProperty.call(totalRow, column.key)) {
      selected[column.key] = totalRow[column.key]
    }
  }
  return Object.keys(selected).length > 0 ? selected : undefined
}

export function safeAmanahFileBase(value: string): string {
  return (
    value
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-') || 'baghdad-amanah-report'
  )
}
