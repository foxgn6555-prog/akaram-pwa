/**
 * غرفة العمليات — «تعديل جماعي» (00397-ب): طلب واحد = نطاق × أيام × نوع التعديل.
 *   ① النطاق: موظفون محددون / فرع / قسم / قسم وأقسامه الفرعية.
 *   ② الأيام: من–إلى (حتى 62 يوماً) مع إمكانية استثناء أيام بالنقر.
 *   ③ تحديد الطرف الناقص: اقتراح بداية أو نهاية الشفت دون مس البصمة الحقيقية.
 *   ④ معاينة إلزامية ثم تنفيذ الناقص مباشرة، أو طلب الموافقة عند عدم وجود بصمة.
 *   أسفلها: سجل طلبات التعديل (الكل) مع التفاصيل والإلغاء.
 */
import { useMemo, useRef, useState } from 'react'
import { baghdadDayKey } from '@lib/utils/baghdad-day'
import clsx from 'clsx'
import { Button } from '@components/ui'
import { Icon } from '@components/ui/Icon/Icon'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
import { useBranches } from '@features/branches'
import { useDepartments } from '@features/departments'
import { field } from '@portals/hr/components/hr-format'
import {
  ATTENDANCE_EDIT_SCOPE_LABELS, enumerateDays, hmBaghdad,
  useAttendanceEditCancel, useAttendanceEditCreate, useAttendanceEditEmployeeSearch, useAttendanceEditList, useAttendanceEditPreview,
  type AttendanceEditDraft, type AttendanceEditMode, type AttendanceEditPreview, type AttendanceEditScopeKind,
} from '@features/attendance-edits'
import { ListFilters, ReasonDialog, RequestDetailDialog, RequestsTable, fmtDate, useListFilters } from '@features/attendance-edits/components/AttendanceEditShared'

const todayIso = () => baghdadDayKey()   // تاريخ بغداد — من Intl لا بإضافة ساعات

export function BulkEditPanel({ frozen, canDirect = true, canRequest = true }: { frozen?: boolean; canDirect?: boolean; canRequest?: boolean }) {
  const [scopeKind, setScopeKind] = useState<AttendanceEditScopeKind>('department_tree')
  const [scopeIds, setScopeIds] = useState<string[]>([])
  const [empSearch, setEmpSearch] = useState('')
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [missingSide, setMissingSide] = useState<'in' | 'out' | null>(null)
  const [reason, setReason] = useState('')
  const [preview, setPreview] = useState<AttendanceEditPreview | null>(null)
  const [confirmMode, setConfirmMode] = useState<AttendanceEditMode | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [cancelId, setCancelId] = useState<string | null>(null)

  const { data: departments = [] } = useDepartments()
  const { data: branches = [] } = useBranches()
  const { data: employees = [], isLoading: empLoading } = useAttendanceEditEmployeeSearch(empSearch, scopeKind === 'employees')
  const previewM = useAttendanceEditPreview(); const createM = useAttendanceEditCreate(); const cancelM = useAttendanceEditCancel()
  const { f, setF, query } = useListFilters()
  const { data: rows = [], isLoading: listLoading } = useAttendanceEditList(query)

  const allDays = useMemo(() => enumerateDays(from, to || from), [from, to])
  const dates = useMemo(() => allDays.filter((d) => !excluded.has(d)), [allDays, excluded])
  const tooMany = allDays.length >= 62 && !!to && enumerateDays(from, to, 400).length > 62
  const draft: AttendanceEditDraft = { scopeKind, scopeIds, dates, action: 'full_presence', payload: { missing_side: missingSide ?? undefined } }
  const ready = scopeIds.length > 0 && dates.length > 0 && !!missingSide && !tooMany
  const reasonOk = reason.trim().length >= 5
  // بصمة المسودة الحالية: أي تغيير بعد طلب المعاينة يجعل نتيجتها المتأخرة قديمة فتُهمل، ولا يُرسل إلا ما عُوين فعلاً
  const draftKey = JSON.stringify(draft)
  const latestDraftKey = useRef(draftKey); latestDraftKey.current = draftKey
  const previewKey = useRef<string | null>(null)
  const invalidate = () => { previewKey.current = null; setPreview(null); setConfirmMode(null) }

  const pickScope = (kind: AttendanceEditScopeKind) => { setScopeKind(kind); setScopeIds([]); invalidate() }
  const toggleEmp = (id: string) => { setScopeIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); invalidate() }
  const toggleDay = (d: string) => { setExcluded((p) => { const n = new Set(p); if (n.has(d)) n.delete(d); else n.add(d); return n }); invalidate() }
  const doPreview = () => {
    const key = draftKey; const requested = draft
    previewM.mutate(requested, { onSuccess: (r) => { if (latestDraftKey.current === key) { previewKey.current = key; setPreview(r) } } })
  }
  const doCreate = (mode: AttendanceEditMode) => {
    if (!preview || previewKey.current !== draftKey) { setConfirmMode(null); setPreview(null); return }
    createM.mutate({ draft, reason: reason.trim(), mode }, {
    onSuccess: () => { setConfirmMode(null); setPreview(null); previewKey.current = null; setReason(''); setScopeIds([]); setExcluded(new Set()) },
    })
  }

  const activeDepts = departments.filter((d) => d.is_active && !d.is_job_title)
  const deptLabel = (id: string) => { const d = departments.find((x) => x.id === id); const p = d?.parent_id ? departments.find((x) => x.id === d.parent_id) : null; return d ? `${d.name}${p ? ` ← ${p.name}` : ''}` : id }

  return (
    <div className="space-y-4" data-testid="ae-bulk-panel">
      {frozen && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" data-testid="ae-frozen">حضورية الشهر المعروض معتمدة/مقفولة — التعديل الجماعي يعمل على الأشهر المفتوحة فقط.</div>}

      <section className="rounded-2xl border border-sky-100 bg-white p-4 shadow-sm shadow-slate-200/50">
        <div className="mb-4 border-b border-slate-100 pb-3"><h3 className="text-sm font-black text-slate-800">طلب تعديل بيانات الحضور</h3><p className="mt-1 text-xs text-slate-500">حدد النطاق والأيام والبصمة الناقصة، ثم راجع المعاينة قبل التنفيذ.</p></div>
        <div className="grid gap-4 lg:grid-cols-3">
          {/* ① النطاق */}
          <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-xs font-bold text-slate-700">① النطاق</div>
            <div className="flex flex-wrap gap-1 text-[11px]">
              {(Object.keys(ATTENDANCE_EDIT_SCOPE_LABELS) as AttendanceEditScopeKind[]).map((k) => (
                <button key={k} type="button" onClick={() => pickScope(k)} className={clsx('min-h-9 rounded-lg px-3 py-1.5 font-bold ring-1 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600', scopeKind === k ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200')} data-testid={`ae-scope-${k}`} aria-pressed={scopeKind === k}>{ATTENDANCE_EDIT_SCOPE_LABELS[k]}</button>
              ))}
            </div>
            {scopeKind === 'branch' && (
              <select className={field} value={scopeIds[0] ?? ''} onChange={(e) => { setScopeIds(e.target.value ? [e.target.value] : []); invalidate() }} data-testid="ae-branch"><option value="">اختر الفرع…</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            )}
            {(scopeKind === 'department' || scopeKind === 'department_tree') && (
              <select className={field} value={scopeIds[0] ?? ''} onChange={(e) => { setScopeIds(e.target.value ? [e.target.value] : []); invalidate() }} data-testid="ae-department"><option value="">اختر القسم…</option>{activeDepts.map((d) => <option key={d.id} value={d.id}>{deptLabel(d.id)}</option>)}</select>
            )}
            {scopeKind === 'employees' && (
              <div className="space-y-1">
                <input className={field} value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} placeholder="ابحث بالاسم أو الرقم الوظيفي…" data-testid="ae-emp-search" />
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 text-xs" data-testid="ae-emp-list">
                  {empLoading ? <LoadingSpinner /> : employees.slice(0, 200).map((e) => (
                    <label key={e.id} className={clsx('flex cursor-pointer items-center gap-2 border-b border-slate-100 px-2 py-1.5', scopeIds.includes(e.id) && 'bg-brand-50')}>
                      <input type="checkbox" checked={scopeIds.includes(e.id)} onChange={() => toggleEmp(e.id)} data-testid={`ae-emp-${e.id}`} />
                      <span className="font-bold">{e.full_name}</span><span className="text-[10px] text-slate-500">{e.employee_number}{e.department_name ? ` · ${e.department_name}` : ''}</span>
                    </label>
                  ))}
                </div>
                <div className="text-[11px] text-slate-500">المختارون: <b data-testid="ae-emp-count">{scopeIds.length}</b>{scopeIds.length > 0 && <button type="button" className="mr-2 text-red-600 underline" onClick={() => { setScopeIds([]); invalidate() }}>مسح</button>}</div>
              </div>
            )}
          </div>

          {/* ② الأيام */}
          <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-xs font-bold text-slate-700">② الأيام <span className="font-normal text-slate-500">(حتى 62 يوماً، لا مستقبل)</span></div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-slate-500">من<input type="date" className={field} max={todayIso()} value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); setExcluded(new Set()); invalidate() }} data-testid="ae-from" /></label>
              <label className="text-[11px] text-slate-500">إلى<input type="date" className={field} max={todayIso()} min={from} value={to} onChange={(e) => { setTo(e.target.value); setExcluded(new Set()); invalidate() }} data-testid="ae-to" /></label>
            </div>
            {tooMany && <div className="text-[11px] text-red-700" data-testid="ae-too-many">المدى يتجاوز 62 يوماً — قسّم الطلب.</div>}
            {allDays.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] text-slate-500">انقر يوماً لاستثنائه — المختار: <b data-testid="ae-days-count">{dates.length}</b> من {allDays.length}</div>
                <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto" data-testid="ae-days">
                  {allDays.map((d) => <button key={d} type="button" onClick={() => toggleDay(d)} className={clsx('rounded px-1.5 py-0.5 text-[10px] tabular-nums ring-1', excluded.has(d) ? 'bg-slate-100 text-slate-400 line-through ring-slate-200' : 'bg-emerald-50 text-emerald-800 ring-emerald-200')} data-testid={`ae-day-${d}`} aria-pressed={!excluded.has(d)}>{fmtDate(d).slice(0, 5)}</button>)}
                </div>
              </div>
            )}
          </div>

          {/* ③ اختر الطرف الناقص؛ البصمة الموجودة لا تتغير */}
          <div className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <div className="text-xs font-bold text-slate-700">③ البصمة الناقصة</div>
            <label className="block text-xs"><input type="radio" name="missing-side" checked={missingSide === 'out'} onChange={() => { setMissingSide('out'); invalidate() }} data-testid="ae-missing-out" /> خروج ناقص — اقترح نهاية الشفت</label>
            <label className="block text-xs"><input type="radio" name="missing-side" checked={missingSide === 'in'} onChange={() => { setMissingSide('in'); invalidate() }} data-testid="ae-missing-in" /> دخول ناقص — اقترح بداية الشفت</label>
            <p className="text-[11px] leading-relaxed text-slate-500">اختر الطرف بعد التحقق؛ الجهاز قد لا يحدد اتجاه البصمة. للأيام بلا بصمة لا يؤثر هذا الاختيار في الطلب. الحالات بلا بصمة تُرسل للموافقة فقط وتُستبعد من التنفيذ المباشر. الأيام المكتملة والإجازات لا تُعدّل.</p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-slate-500">المعاينة لا تغيّر شيئاً — التنفيذ بعدها فقط.</div>
          <Button size="sm" variant="secondary" disabled={!ready} isLoading={previewM.isPending} onClick={doPreview} data-testid="ae-preview"><Icon name="eye" size={14} /> معاينة التأثير</Button>
        </div>
      </section>

      {preview && (
        <section className="rounded-2xl border border-brand-200 bg-brand-50/40 p-4 shadow-sm" data-testid="ae-preview-box">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold">{preview.scope_label}</span><span className="text-slate-400">·</span><span>{preview.action_label}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[['موظف', preview.employees, 'ae-pv-emps'], ['يوم', preview.days, 'ae-pv-days'], ['بنود قابلة للمراجعة', preview.items - preview.skipped, 'ae-pv-items'], ['مستبعد', preview.skipped, 'ae-pv-skipped'], ['دقائق مسجّلة سابقاً', preview.minutes_to_fix, 'ae-pv-minutes']].map(([l, v, t]) => (
              <div key={t as string} className="rounded-xl bg-white p-2 text-center ring-1 ring-slate-200"><div className="text-lg font-black tabular-nums" data-testid={t as string}>{v as number}</div><div className="text-[10px] text-slate-500">{l as string}</div></div>
            ))}
          </div>
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer font-bold text-brand-700">قبل / بعد لكل صف ({preview.rows.length})</summary>
            <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[640px] text-right text-[11px]">
                <thead className="bg-slate-50 text-slate-600"><tr><th className="p-1.5">الموظف</th><th className="p-1.5">اليوم</th><th className="p-1.5">قبل</th><th className="p-1.5">بعد</th></tr></thead>
                <tbody>{preview.rows.map((r) => (
                  <tr key={`${r.employee_id}-${r.work_date}`} className={clsx('border-t border-slate-100', r.skipped && 'opacity-60')}>
                    <td className="p-1.5"><b>{r.full_name}</b> <span className="text-slate-400">{r.employee_number}</span></td>
                    <td className="p-1.5 tabular-nums">{fmtDate(r.work_date)}</td>
                    <td className="p-1.5">{r.before ? <>{r.before.status_label} <span className="tabular-nums text-slate-500">{hmBaghdad(r.before.check_in)}←{hmBaghdad(r.before.check_out)}</span>{(r.before.early_minutes ?? 0) > 0 && <span className="text-amber-700"> مبكر {r.before.early_minutes}د</span>}{(r.before.late_minutes ?? 0) > 0 && <span className="text-amber-700"> تأخير {r.before.late_minutes}د</span>}</> : <span className="text-slate-400">لا صف</span>}</td>
                    <td className="p-1.5">{r.skipped ? <span className="text-slate-500">مستبعد — {r.skipped}</span> : <><b className="text-brand-700">{r.proposed?.needs_approval ? 'بلا بصمة — بطلب وموافقة فقط' : r.proposed?.status === 'auto' ? 'تُشتق من الأوقات' : r.proposed_status_label}</b> <span className="tabular-nums text-slate-500">{hmBaghdad(r.proposed?.check_in)}←{hmBaghdad(r.proposed?.check_out)}</span></>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </details>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <label className="text-[11px] text-slate-600">السبب (إلزامي، يظهر في سجل التدقيق وتبليغ المعاون)
              <textarea className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 p-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: لم تُسجَّل بصمة الخروج بسبب عطل الجهاز" data-testid="ae-reason" />
            </label>
            {canRequest && <Button size="sm" variant="secondary" disabled={!reasonOk || preview.items - preview.skipped === 0} onClick={() => setConfirmMode('hr_request')} data-testid="ae-submit-hr"><Icon name="send" size={14} /> إرسال طلباً إلى الموارد البشرية</Button>}
            {canDirect && <Button size="sm" disabled={!reasonOk || !preview.rows.some((r) => !r.skipped && !r.proposed?.needs_approval)} onClick={() => setConfirmMode('direct')} data-testid="ae-submit-direct"><Icon name="check" size={14} /> تنفيذ مباشر الآن</Button>}
          </div>
        </section>
      )}

      {confirmMode && preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-2" role="dialog" aria-modal="true" data-testid="ae-confirm">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 shadow-xl">
            <h3 className="text-sm font-bold">{confirmMode === 'direct' ? 'تأكيد التنفيذ المباشر' : 'تأكيد الإرسال إلى الموارد البشرية'}</h3>
            <p className="mt-2 text-xs text-slate-600">
              {preview.employees} موظف × {preview.days} يوم؛ <b>{confirmMode === 'direct' ? preview.rows.filter((r) => !r.skipped && !r.proposed?.needs_approval).length : preview.items - preview.skipped}</b> بند قابل للتنفيذ · {preview.action_label}.
              {confirmMode === 'direct' ? ' تُستبعد الأيام بلا بصمة؛ تُنفَّذ الناقصة فقط ويُبلَّغ المعاون والتطوير.' : ' يمرّ بسلسلة الموافقات إن وُجدت، ثم تراجعه الموارد البشرية وتعتمده.'}
            </p>
            <div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="secondary" onClick={() => setConfirmMode(null)}>رجوع</Button><Button size="sm" isLoading={createM.isPending} onClick={() => doCreate(confirmMode)} data-testid="ae-confirm-go">{confirmMode === 'direct' ? 'نفّذ' : 'أرسل'}</Button></div>
          </div>
        </div>
      )}

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">سجل طلبات تعديل الحضور</h3><ListFilters f={f} setF={setF} /></div>
        {listLoading ? <LoadingSpinner /> : <RequestsTable rows={rows} onOpen={(r) => setOpenId(r.id)} extra={(r) => r.can_cancel ? <Button size="sm" variant="ghost" onClick={() => setCancelId(r.id)} data-testid={`ae-cancel-${r.id}`}><Icon name="x" size={14} /> إلغاء</Button> : null} />}
      </section>

      {openId && <RequestDetailDialog id={openId} onClose={() => setOpenId(null)} />}
      {cancelId && <ReasonDialog title="إلغاء الطلب" cta="إلغاء الطلب" min={0} testId="ae-cancel-dialog" tone="danger" busy={cancelM.isPending} onClose={() => setCancelId(null)} onConfirm={(reason) => cancelM.mutate({ id: cancelId, reason }, { onSuccess: () => setCancelId(null) })} />}
    </div>
  )
}
