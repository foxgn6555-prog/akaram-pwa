import { useCallback, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, FileSpreadsheet, FileText, LoaderCircle } from 'lucide-react'
import { AnchoredPanel } from '@components/ui/AnchoredPanel'
import { PERMISSION_DENIED_TITLE } from '@features/permissions/my-permissions'
import { buildExcelReport } from '@lib/export/excel-report'
import { exportTablePdf } from '@lib/export/table-pdf'
import { downloadCsv } from '../lib/download-csv'
import {
  buildAmanahExportRows,
  resolveAmanahExportColumns,
  safeAmanahFileBase,
  selectAmanahTotalRow,
  type AmanahExportColumn,
  type AmanahExportPreset,
} from '../lib/report-export'

type ExportFormat = 'csv' | 'xlsx' | 'pdf'

export interface AmanahExportMenuProps<Row> {
  testId: string
  canExport: boolean
  disabled?: boolean
  columns: readonly AmanahExportColumn<Row>[]
  rows: readonly Row[]
  title: string
  sheetName: string
  fileBase: string
  meta: string
  totalRow?: Readonly<Record<string, unknown>>
  presets?: readonly AmanahExportPreset[]
}

/** CSV, styled XLSX, and Arabic-safe paginated PDF from the same selected columns. */
export function AmanahExportMenu<Row>({
  testId,
  canExport,
  disabled = false,
  columns,
  rows,
  title,
  sheetName,
  fileBase,
  meta,
  totalRow,
  presets = [],
}: AmanahExportMenuProps<Row>) {
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<ExportFormat | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() =>
    columns.map((column) => column.key),
  )
  const close = useCallback(() => setOpen(false), [])
  const selectedColumns = useMemo(
    () => resolveAmanahExportColumns(columns, selectedKeys),
    [columns, selectedKeys],
  )
  const enabled = canExport && !disabled && rows.length > 0 && columns.length > 0

  const selectPreset = (keys: readonly string[]) => {
    const wanted = new Set(keys)
    const next = columns.filter((column) => wanted.has(column.key)).map((column) => column.key)
    setSelectedKeys(next.length > 0 ? next : columns.map((column) => column.key))
  }

  const toggleColumn = (key: string) => {
    setSelectedKeys((current) => {
      if (current.includes(key)) {
        return current.length <= 1 ? current : current.filter((item) => item !== key)
      }
      return [...current, key]
    })
  }

  const runExport = async (format: ExportFormat) => {
    if (!enabled || busy || selectedColumns.length === 0) return
    setBusy(format)
    setError(null)

    try {
      const base = safeAmanahFileBase(fileBase)
      const reportRows = buildAmanahExportRows(rows, selectedColumns)
      const reportTotal = selectAmanahTotalRow(totalRow, selectedColumns)
      const metaLine = [meta, `${rows.length} صف`, `${selectedColumns.length} عمود`]
        .filter(Boolean)
        .join(' · ')

      if (format === 'csv') {
        downloadCsv(
          `${base}.csv`,
          selectedColumns.map((column) => ({ header: column.header, value: column.value })),
          rows,
        )
      } else if (format === 'xlsx') {
        await buildExcelReport({
          company: null,
          sheetName,
          title,
          meta: metaLine,
          columns: selectedColumns.map((column) => ({
            header: column.header,
            key: column.key,
            width: column.width,
            align: column.align,
            numFmt: column.numFmt,
            wrap: column.wrap,
          })),
          rows: reportRows,
          ...(reportTotal ? { totalRow: reportTotal } : {}),
          fileName: `${base}.xlsx`,
          orientation: 'landscape',
        })
      } else {
        await exportTablePdf({
          title,
          meta: metaLine,
          company: null,
          columns: selectedColumns.map((column) => ({
            header: column.header,
            key: column.key,
            width: column.width,
            align: column.align,
          })),
          rows: reportRows,
          ...(reportTotal ? { totalRow: reportTotal } : {}),
          fileName: `${base}.pdf`,
          accent: '#0e7490',
          rowsPerPage: 20,
        })
      }
      setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء ملف التصدير.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="inline-flex">
      <button
        ref={anchorRef}
        type="button"
        onClick={() => {
          if (!open) setError(null)
          setOpen((current) => !current)
        }}
        disabled={!enabled || busy !== null}
        title={!canExport ? PERMISSION_DENIED_TITLE : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3 text-xs font-black text-cyan-900 shadow disabled:cursor-not-allowed disabled:opacity-50"
        data-testid={testId}
      >
        <Download size={15} />
        تصدير
        <ChevronDown
          size={14}
          className={open ? 'rotate-180 transition-transform' : 'transition-transform'}
        />
      </button>

      <AnchoredPanel
        anchor={anchorRef.current}
        open={open}
        onClose={close}
        width={360}
        role="dialog"
        ariaLabel="صيغ وأعمدة التصدير"
        testId={`${testId}-panel`}
        className="space-y-3 p-3"
      >
        <section aria-label="صيغة التصدير">
          <div className="mb-2">
            <p className="text-xs font-black text-slate-900">اختر صيغة الملف</p>
            <p className="mt-0.5 text-[10px] font-bold text-slate-500">
              التصدير يستخدم النتائج والمرشحات الحالية والأعمدة المحددة أدناه.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            <ExportAction
              format="csv"
              label="CSV — ملف بيانات"
              busy={busy}
              disabled={!enabled}
              onClick={() => void runExport('csv')}
              testId={`${testId}-csv`}
            />
            <ExportAction
              format="xlsx"
              label="Excel احترافي (.xlsx)"
              busy={busy}
              disabled={!enabled}
              onClick={() => void runExport('xlsx')}
              testId={`${testId}-xlsx`}
            />
            <ExportAction
              format="pdf"
              label="PDF للطباعة والمشاركة"
              busy={busy}
              disabled={!enabled}
              onClick={() => void runExport('pdf')}
              testId={`${testId}-pdf`}
            />
          </div>
        </section>

        <section className="border-t border-slate-200 pt-3" aria-label="اختيار أعمدة التصدير">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-black text-slate-900">أعمدة الملف</p>
              <p className="mt-0.5 text-[10px] font-bold text-slate-500">
                {selectedColumns.length} من {columns.length} محددة
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedKeys(columns.map((column) => column.key))}
              className="rounded-lg bg-cyan-50 px-2.5 py-1.5 text-[10px] font-black text-cyan-900 hover:bg-cyan-100"
              data-testid={`${testId}-all-columns`}
            >
              تحديد الكل
            </button>
          </header>

          {presets.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.hint}
                  onClick={() => selectPreset(preset.keys)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-black text-slate-700 hover:bg-slate-100"
                  data-testid={`${testId}-preset-${preset.id}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <ul className="mt-2 grid max-h-52 grid-cols-1 gap-1 overflow-y-auto rounded-xl bg-slate-50 p-2 sm:grid-cols-2">
            {columns.map((column) => {
              const checked = selectedKeys.includes(column.key)
              return (
                <li key={column.key}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-white">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={checked && selectedColumns.length <= 1}
                      onChange={() => toggleColumn(column.key)}
                      className="mt-0.5 accent-cyan-700"
                      data-testid={`${testId}-column-${column.key}`}
                    />
                    <span>{column.header}</span>
                  </label>
                </li>
              )
            })}
          </ul>
        </section>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] font-bold text-rose-800"
            data-testid={`${testId}-error`}
          >
            تعذّر التصدير: {error}
          </p>
        )}
      </AnchoredPanel>
    </div>
  )
}

function ExportAction({
  format,
  label,
  busy,
  disabled,
  onClick,
  testId,
}: {
  format: ExportFormat
  label: string
  busy: ExportFormat | null
  disabled: boolean
  onClick: () => void
  testId: string
}) {
  const icon =
    busy === format ? (
      <LoaderCircle size={14} className="animate-spin" />
    ) : format === 'xlsx' ? (
      <FileSpreadsheet size={14} />
    ) : format === 'pdf' ? (
      <FileText size={14} />
    ) : (
      <Download size={14} />
    )

  const tone =
    format === 'xlsx'
      ? 'bg-emerald-700 hover:bg-emerald-800'
      : format === 'pdf'
        ? 'bg-rose-700 hover:bg-rose-800'
        : 'bg-slate-800 hover:bg-slate-900'

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy !== null}
      aria-busy={busy === format}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-xl px-3 py-2 text-[11px] font-black text-white transition disabled:cursor-not-allowed disabled:opacity-50 ${tone}`}
      data-testid={testId}
    >
      {icon}
      {busy === format ? 'جارٍ تجهيز الملف…' : label}
    </button>
  )
}
