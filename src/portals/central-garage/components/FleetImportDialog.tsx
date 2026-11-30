/**
 * استرداد قاعدة بيانات الآليات من Excel — استرداد متعدد الأوراق (20261204000100)
 * ورقة لكل منطقة · 7 أعمدة (5 إلزامية) · معاينة بلا كتابة → تنفيذ.
 * ما ليس في الملف (المؤجّر، العقد، التواريخ، السائق، الموديل، اللون، الملاحظات) لا تمسّه المعاينة ولا التنفيذ.
 */
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react'
import clsx from 'clsx'
import { useFleetExport, useFleetImport, useGarageAreas } from '@features/central-garage/hooks'
import { fleetImportMessage, FLEET_COLUMNS, parseFleetFile, type FleetImportResult, type ParsedFleetImport } from '@features/central-garage/fleet-excel'

const ACTION_AR = { inserted: 'جديد', updated: 'تحديث', skipped: 'تجاوز' } as const

export function FleetImportDialog({ onClose }: { onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [parsed, setParsed] = useState<ParsedFleetImport | null>(null)
  const [fileName, setFileName] = useState('')
  const [parseError, setParseError] = useState<string | null>(null)
  const [updateExisting, setUpdateExisting] = useState(true)
  const [preview, setPreview] = useState<FleetImportResult | null>(null)
  const [done, setDone] = useState<FleetImportResult | null>(null)
  const imp = useFleetImport(), exp = useFleetExport(), areasQ = useGarageAreas()
  const areas = (areasQ.data ?? []).map((a) => ({ id: a.id, name: a.name }))

  const pick = async (f: File | undefined) => {
    if (!f) return
    setParseError(null); setPreview(null); setDone(null); setFileName(f.name)
    try { setParsed(await parseFleetFile(f, { areas })) } catch { setParsed(null); setParseError('تعذر قراءة الملف — تأكد أنه ملف Excel (.xlsx)') }
  }
  const runPreview = () => { if (parsed) imp.mutate({ rows: parsed.rows, dryRun: true, updateExisting, partialUpdate: true }, { onSuccess: setPreview }) }
  const runImport = () => { if (parsed) imp.mutate({ rows: parsed.rows, dryRun: false, updateExisting, partialUpdate: true }, { onSuccess: setDone }) }
  const result = done ?? preview
  const totalErrors = parsed?.localErrors.length ?? 0

  return createPortal(
    <div className="fixed inset-0 z-[2300] flex items-end justify-center bg-slate-950/70 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" data-testid="fleet-import-dialog">
      <div className="flex max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl" dir="rtl">
        <header className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 className="text-lg font-black">استرداد قاعدة بيانات الآليات من Excel</h2>
            <p className="text-xs text-slate-500">ورقة لكل منطقة · 5 أعمدة إلزامية: رقم الآلية، الاسم، التصنيف، الملكية، الشفت · الباقي يُكمل يدوياً</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 hover:bg-slate-100" aria-label="إغلاق"><X size={18} /></button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" data-testid="fleet-import-file" onChange={(e) => void pick(e.target.files?.[0])} />
            <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-xl bg-cyan-700 px-4 text-sm font-black text-white"><Upload size={16} />{fileName ? 'اختيار ملف آخر' : 'اختيار ملف Excel'}</button>
            <button type="button" onClick={() => exp.mutate(true)} disabled={exp.isPending} className="inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-bold"><FileSpreadsheet size={16} />تنزيل القالب</button>
            <label className="ms-auto flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={updateExisting} onChange={(e) => { setUpdateExisting(e.target.checked); setPreview(null); setDone(null) }} data-testid="fleet-import-update" />تحديث الآليات الموجودة (استرداد)</label>
          </div>
          {fileName && <p className="text-xs text-slate-600">الملف: <b>{fileName}</b></p>}
          {parseError && <p className="rounded-xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{parseError}</p>}
          {parsed && (
            <div className="space-y-2" data-testid="fleet-import-summary">
              <div className="rounded-2xl border bg-slate-50 p-4 text-sm">
                <p className="font-black">{parsed.rows.length} آلية في {parsed.sheets.length} ورقة</p>
                {parsed.ignoredSheets.length > 0 && <p className="mt-1 text-xs text-slate-500">أوراق تُجوهلت (لا تُستورد): {parsed.ignoredSheets.join('، ')}</p>}
                {totalErrors > 0 && <p className="mt-1 text-xs font-bold text-rose-700">{totalErrors} صف عليه أخطاء ستُرفض</p>}
                {!parsed.sheets.length && <p className="mt-1 font-bold text-rose-700">لم أجد ورقة فيها عمود «رقم الآلية» — استخدم القالب أو أضف العمود.</p>}
              </div>
              {parsed.sheets.map((s) => (
                <div key={s.sheet} className={clsx('rounded-xl border p-3 text-xs', s.area ? 'bg-white' : 'bg-rose-50')} data-testid={`fleet-sheet-${s.sheet}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black">{s.sheet}</span>
                    {s.area ? <span className="text-slate-500">→ {s.area}</span> : <span className="font-bold text-rose-700">→ اسم الورقة لا يطابق منطقة — صفوفها ستُرفض</span>}
                    <span className="ms-auto tabular-nums">{s.rows} صف</span>
                    {s.skipped > 0 && <span className="text-slate-500">· {s.skipped} بلا رقم</span>}
                    {s.errors.length > 0 && <span className="font-bold text-rose-700">· {s.errors.length} خطأ</span>}
                  </div>
                  {s.missingRequired.length > 0 && <p className="mt-1 font-bold text-rose-700">أعمدة إلزامية مفقودة: {s.missingRequired.join('، ')}</p>}
                  {s.unknownHeaders.length > 0 && <p className="mt-1 text-slate-500">أعمدة تُجوهلت: {s.unknownHeaders.join('، ')}</p>}
                </div>
              ))}
            </div>
          )}
          {result && (
            <div className="space-y-3" data-testid="fleet-import-result">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[['الصفوف', result.total, 'text-slate-900'], ['جديد', result.inserted, 'text-emerald-700'], ['تحديث', result.updated, 'text-sky-700'], ['تجاوز', result.skipped, 'text-slate-500'], ['أخطاء', result.failed, 'text-rose-700']].map(([t, v, c]) => (
                  <div key={String(t)} className="rounded-xl border bg-white p-3"><p className="text-[11px] text-slate-500">{t}</p><p className={clsx('text-xl font-black tabular-nums', c)}>{v}</p></div>
                ))}
              </div>
              <p className={clsx('rounded-xl p-3 text-sm font-bold', done ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>
                {done
                  ? <><CheckCircle2 size={16} className="inline" /> تم التنفيذ. أكمل يدوياً من صفحة كل آلية: المؤجّر، العقد، التواريخ، السائق، اللوحة، الشاصي، الموديل، اللون، الصورة.</>
                  : <><AlertTriangle size={16} className="inline" /> هذه معاينة فقط — لم يُكتب شيء بعد. الصفوف ذات الأخطاء ستُتجاوز وتُنفَّذ البقية.</>}
              </p>
              <div className="max-h-80 overflow-auto rounded-xl border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-100"><tr>{['#', 'رقم الآلية', 'الآلية', 'المنطقة', 'الإجراء', 'ملاحظات'].map((h) => <th key={h} className="px-2 py-2 text-start font-black">{h}</th>)}</tr></thead>
                  <tbody>
                    {result.rows.map((r) => (
                      <tr key={`${r.row}-${r.db_number ?? ''}`} className={clsx('border-t', !r.ok && 'bg-rose-50')} data-testid={`fleet-import-row-${r.row}`}>
                        <td className="px-2 py-1.5 tabular-nums">{r.row}</td>
                        <td className="px-2 py-1.5 font-bold">{r.db_number ?? '—'}</td>
                        <td className="px-2 py-1.5">{r.vehicle_name ?? '—'}</td>
                        <td className="px-2 py-1.5">{r.area ?? '—'}</td>
                        <td className="px-2 py-1.5"><span className={clsx('rounded-full px-2 py-0.5 font-black', r.action === 'inserted' ? 'bg-emerald-100 text-emerald-800' : r.action === 'updated' ? 'bg-sky-100 text-sky-800' : 'bg-slate-200 text-slate-700')}>{ACTION_AR[r.action]}</span></td>
                        <td className="px-2 py-1.5">{[...r.errors.map((e) => <span key={e} className="me-1 text-rose-700">✖ {fleetImportMessage(e)}</span>), ...r.warnings.map((w) => <span key={w} className="me-1 text-amber-700">⚠ {fleetImportMessage(w)}</span>)]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">
          <p className="me-auto text-[11px] text-slate-500">إلزامي: {FLEET_COLUMNS.filter((c) => c.required).map((c) => c.header).join(' · ')}</p>
          <button type="button" onClick={onClose} className="h-11 rounded-xl border px-4 text-sm font-bold">{done ? 'إغلاق' : 'إلغاء'}</button>
          {!done && <button type="button" data-testid="fleet-import-preview" disabled={!parsed || parsed.rows.length === 0 || imp.isPending} onClick={runPreview} className="h-11 rounded-xl bg-slate-800 px-4 text-sm font-black text-white disabled:opacity-40">{imp.isPending && !preview ? 'جارٍ الفحص…' : 'فحص ومعاينة'}</button>}
          {!done && <button type="button" data-testid="fleet-import-confirm" disabled={!preview || imp.isPending || preview.inserted + preview.updated === 0} onClick={runImport} className="h-11 rounded-xl bg-emerald-700 px-4 text-sm font-black text-white disabled:opacity-40">تنفيذ الاستيراد ({preview ? preview.inserted + preview.updated : 0})</button>}
        </footer>
      </div>
    </div>
  , document.body)
}
