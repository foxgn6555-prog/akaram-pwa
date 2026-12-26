import { saveText } from '@lib/export/download'

export interface CsvColumn<T> {
  header: string
  value: (row: T) => unknown
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value)
  // منع حقن الصيغ عند فتح الأسماء المستوردة في Excel/Sheets.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

export function downloadCsv<T>(
  fileName: string,
  columns: readonly CsvColumn<T>[],
  rows: readonly T[],
): boolean {
  const lines = [
    columns.map((column) => csvCell(column.header)).join(','),
    ...rows.map((row) => columns.map((column) => csvCell(column.value(row))).join(',')),
  ]
  return saveText(lines.join('\r\n'), fileName, 'text/csv;charset=utf-8', true)
}
