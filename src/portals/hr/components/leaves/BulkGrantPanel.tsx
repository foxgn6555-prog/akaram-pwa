/**
 * المنح/التعديل الجماعي لأرصدة الإجازات (20261211000300)
 * — نطاق التطبيق: قسم (يشمل أقسامه الفرعية) · قسم فرعي · مسمى وظيفي · شفت · أفراد بعينهم
 * — معاينة إلزامية قبل التنفيذ، واستثناء أفراد من النطاق المختار
 * — نمطَان: تعيين (set) يستبدل الرصيد، أو إضافة (add) تراكم عليه
 */
import { useMemo, useState } from 'react'
import { useDepartments } from '@features/departments'
import { useBulkGrant, useBulkGrantPreview, useHrEmployees, useHrJobTitles, useHrShifts } from '@features/hr'
import type { BulkGrantFilter } from '@features/hr'
import { Button } from '@components/ui'
import { field } from '../../components/hr-format'

type Scope = 'department' | 'sub' | 'jobTitle' | 'shift' | 'people'

const SCOPES: { id: Scope; label: string; hint: string }[] = [
  { id: 'department', label: 'قسم (مع أقسامه الفرعية)', hint: 'يطبَّق على كل موظفي القسم وأقسامه الفرعية' },
  { id: 'sub', label: 'قسم فرعي', hint: 'قسم محدد فقط دون أبنائه' },
  { id: 'jobTitle', label: 'مسمى وظيفي', hint: 'كل من يحمل هذا المسمى' },
  { id: 'shift', label: 'شفت', hint: 'كل من هو على هذا الشفت' },
  { id: 'people', label: 'أفراد محدَّدون', hint: 'اختر الموظفين يدوياً' },
]

export function BulkGrantPanel({ year, onDone }: { year: number; onDone?: () => void }) {
  const { data: departments = [] } = useDepartments()
  const { data: jobTitles = [] } = useHrJobTitles()
  const { data: shifts = [] } = useHrShifts()
  const { data: employees = [] } = useHrEmployees({ status: 'active' })

  const [scope, setScope] = useState<Scope>('department')
  const [departmentId, setDepartmentId] = useState('')
  const [jobTitleId, setJobTitleId] = useState('')
  const [shiftId, setShiftId] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [excluded, setExcluded] = useState<string[]>([])
  const [days, setDays] = useState('12')
  const [mode, setMode] = useState<'set' | 'add'>('set')
  const [note, setNote] = useState('')
  const [empSearch, setEmpSearch] = useState('')

  const filters: BulkGrantFilter = useMemo(() => ({
    year,
    departmentId: scope === 'department' || scope === 'sub' ? departmentId || null : null,
    jobTitleId: scope === 'jobTitle' ? jobTitleId || null : null,
    shiftId: scope === 'shift' ? shiftId || null : null,
    employeeIds: scope === 'people' ? picked : null,
    excludeIds: excluded.length ? excluded : null,
  }), [year, scope, departmentId, jobTitleId, shiftId, picked, excluded])

  const ready = Number(days) >= 0 && days !== '' && (
    ((scope === 'department' || scope === 'sub') && !!departmentId) ||
    (scope === 'jobTitle' && !!jobTitleId) ||
    (scope === 'shift' && !!shiftId) ||
    (scope === 'people' && picked.length > 0)
  )

  const { data: preview = [], isLoading: previewLoading } = useBulkGrantPreview(filters, ready)
  const bulk = useBulkGrant()

  const after = useMemo(
    () => preview.map((r) => ({ ...r, after: mode === 'set' ? Number(days) : Math.min(r.current_grant + Number(days), 365) })),
    [preview, mode, days],
  )
  const totalAfter = after.reduce((s, r) => s + r.after, 0)
  const shownEmployees = useMemo(
    () => employees.filter((e) => !empSearch || e.full_name.includes(empSearch) || e.employee_number.includes(empSearch)).slice(0, 120),
    [employees, empSearch],
  )
  const roots = departments.filter((d) => !d.parent_id)
  const subs = departments.filter((d) => d.parent_id === departmentId)

  const toggle = (arr: string[], set: (v: string[]) => void, id: string) =>
    set(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id])

  return (
    <div className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/40 p-3" data-testid="bulk-grant-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black">منح / تعديل جماعي — {year}</h3>
        <span className="text-[11px] text-slate-600">تُطبَّق فوراً بلا موافقة مدير · تُسجَّل في سجل التدقيق</span>
      </div>

      {/* اختيار النطاق */}
      <div className="flex flex-wrap gap-1">
        {SCOPES.map((s) => (
          <button key={s.id} type="button" title={s.hint}
            className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${scope === s.id ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
            onClick={() => { setScope(s.id); setExcluded([]) }} data-testid={`bulk-scope-${s.id}`}>
            {s.label}
          </button>
        ))}
      </div>

      {/* محدد النطاق */}
      {(scope === 'department' || scope === 'sub') && (
        <div className="grid gap-2 sm:grid-cols-2">
          <select className={field} value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setExcluded([]) }} data-testid="bulk-department">
            <option value="">— اختر القسم —</option>
            {(scope === 'department' ? roots : departments).map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
          {scope === 'department' && subs.length > 0 && (
            <p className="self-center text-[11px] text-slate-600">يشمل {subs.length} قسماً فرعياً: {subs.map((d) => d.name).join(' · ')}</p>
          )}
        </div>
      )}
      {scope === 'jobTitle' && (
        <select className={field} value={jobTitleId} onChange={(e) => { setJobTitleId(e.target.value); setExcluded([]) }} data-testid="bulk-jobtitle">
          <option value="">— اختر المسمى —</option>
          {jobTitles.filter((j) => j.is_active !== false).map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
        </select>
      )}
      {scope === 'shift' && (
        <select className={field} value={shiftId} onChange={(e) => { setShiftId(e.target.value); setExcluded([]) }} data-testid="bulk-shift">
          <option value="">— اختر الشفت —</option>
          {shifts.filter((s) => s.is_active !== false).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>)}
        </select>
      )}
      {scope === 'people' && (
        <div className="space-y-2">
          <input className={field} placeholder="ابحث عن موظف" value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} data-testid="bulk-emp-search" />
          <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1">
            {shownEmployees.map((e) => (
              <label key={e.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[11px] hover:bg-slate-50">
                <input type="checkbox" checked={picked.includes(e.id)} onChange={() => toggle(picked, setPicked, e.id)} data-testid={`bulk-pick-${e.employee_number}`} />
                <span className="font-bold">{e.full_name}</span>
                <span className="text-slate-500">{e.employee_number}</span>
              </label>
            ))}
          </div>
          {picked.length > 0 && <p className="text-[11px] font-bold text-brand-700">اخترت {picked.length} موظفاً</p>}
        </div>
      )}

      {/* المقدار والنمط */}
      <div className="grid gap-2 sm:grid-cols-[7rem_auto_1fr]">
        <input type="number" min={0} max={365} step={0.5} className={field} value={days} onChange={(e) => setDays(e.target.value)} placeholder="أيام" data-testid="bulk-days" />
        <div className="flex gap-1">
          <button type="button" className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${mode === 'set' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600'}`} onClick={() => setMode('set')} data-testid="bulk-mode-set">تعيين</button>
          <button type="button" className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${mode === 'add' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600'}`} onClick={() => setMode('add')} data-testid="bulk-mode-add">إضافة</button>
        </div>
        <input className={field} placeholder="ملاحظة (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} data-testid="bulk-note" />
      </div>

      {/* المعاينة */}
      {ready && (
        <div className="rounded-xl border border-slate-200 bg-white p-2">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-black">معاينة: {after.length} موظفاً · المجموع بعد التطبيق {totalAfter.toFixed(2)} يوماً</span>
            {previewLoading && <span className="text-slate-500">جارٍ الحساب…</span>}
          </div>
          {after.length === 0 ? (
            <p className="py-3 text-center text-[11px] text-slate-500">لا موظفين مطابقين لهذا النطاق</p>
          ) : (
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-1 py-1 text-start">الموظف</th>
                    <th className="px-1 py-1 text-start">القسم</th>
                    <th className="px-1 py-1 text-start">الشفت</th>
                    <th className="px-1 py-1">الحالي</th>
                    <th className="px-1 py-1">بعد</th>
                    <th className="px-1 py-1">استثناء</th>
                  </tr>
                </thead>
                <tbody>
                  {after.map((r) => (
                    <tr key={r.employee_id} className="border-t border-slate-100">
                      <td className="px-1 py-1 font-bold">{r.full_name}<span className="block text-[9px] text-slate-400">{r.employee_number}</span></td>
                      <td className="px-1 py-1 text-slate-600">{r.department_name ?? '—'}</td>
                      <td className="px-1 py-1 text-slate-600">{r.shift_name ?? '—'}</td>
                      <td className="px-1 py-1 text-center">{r.has_grant ? r.current_grant : <span className="text-slate-400">بلا منحة</span>}</td>
                      <td className="px-1 py-1 text-center font-black text-brand-700">{r.after}</td>
                      <td className="px-1 py-1 text-center">
                        <input type="checkbox" title="استثنِ هذا الموظف" checked={excluded.includes(r.employee_id)}
                          onChange={() => toggle(excluded, setExcluded, r.employee_id)} data-testid={`bulk-exclude-${r.employee_number}`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {excluded.length > 0 && <p className="pt-1 text-[11px] text-amber-700">مستثنى: {excluded.length}</p>}
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">التعيين يستبدل الرصيد · الإضافة تراكم عليه (بسقف ٣٦٥)</p>
        <Button size="sm" disabled={!ready || after.length === 0 || bulk.isPending} isLoading={bulk.isPending}
          onClick={() => bulk.mutate({ ...filters, days: Number(days), mode, note: note.trim() || null }, { onSuccess: () => { setNote(''); setExcluded([]); onDone?.() } })}
          data-testid="bulk-apply">
          تطبيق على {after.length} موظفاً
        </Button>
      </div>
    </div>
  )
}
