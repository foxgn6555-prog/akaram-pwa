/**
 * ملف الموظف الكامل (HR): البيانات (قابلة للتعديل) · المستمسكات · الشفت وتاريخه · حضور الشهر · الإجازات المعتمدة · حالة الراتب (بلا أرقام).
 */
import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useBranches } from '@features/branches'
import { useDepartments } from '@features/departments'
import {
  ATTENDANCE_STATUS_LABELS, CONTRACT_LABELS, EMPLOYMENT_STATUS_LABELS, TERMINATION_LABELS, WEEKDAYS_AR,
  useAssignShift, useAttendance, useHrEmployee, useHrLeaves, useHrShifts, useShiftAssignments, useUpdateEmployee, useHrJobTitles, useManagerCandidates,
} from '@features/hr'
import type { AttendanceStatus } from '@features/hr'
import { Button } from '@components/ui'
import { AnchoredPanel } from '@components/ui/AnchoredPanel'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
import clsx from 'clsx'
import { DocumentsPanel } from '../../components/DocumentsPanel'
import { ExportButton } from '../../components/ExportButton'
import { buildEmployeeProfileWorkbook, downloadWorkbook } from '@features/hr/lib/hrExcel'
import { hr } from '@sdk/hr.sdk'
import { useDevices, usePushEmployeeToDevices } from '@features/integrations'
import { Field, MonthPicker, StatCard, StatusBadge } from '../../components/hr-ui'
import { field, fmtMinutes, fmtTime, hhmm, isoDay, monthStart } from '../../components/hr-format'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'

type Tab = 'data' | 'docs' | 'shift' | 'attendance' | 'leaves'
const GENDER: Record<string, string> = { male: 'ذكر', female: 'أنثى' }
const MARITAL: Record<string, string> = { single: 'أعزب/عزباء', married: 'متزوج/ة', divorced: 'مطلق/ة', widowed: 'أرمل/ة' }

export default function EmployeeDetail() {
  const { employeeId = '' } = useParams()
  const { data: e, isLoading } = useHrEmployee(employeeId)
  const [tab, setTab] = useState<Tab>('data')
  if (isLoading || !e) return <LoadingSpinner />

  return (
    <div className="space-y-4" data-testid="employee-detail">
      <ExecPageHeader icon="user" title={e.full_name} subtitle={`${e.employee_number} · ${e.job_title ?? '—'} · ${e.department_name ?? 'بلا قسم'} · ${e.branch_name ?? 'بلا فرع'}`} actions={
        <div className="flex items-center gap-2">
          <PushToDevicesButton employeeId={e.id} pin={e.biometric_pin} branchId={e.branch_id} terminated={e.employment_status === 'terminated'} />
          <ExportButton label="تصدير الملف Excel" testId="emp-profile-export" onExport={async () => {
            const [assignments, shifts, attendance] = await Promise.all([hr.listAssignments(e.id), hr.listShifts(true), hr.listAttendance({ from: monthStart(), to: isoDay(), search: e.employee_number })])
            await downloadWorkbook(await buildEmployeeProfileWorkbook(e, assignments, shifts, attendance.filter((r) => r.employee_id === e.id)), `ملف-${e.employee_number}.xlsx`)
          }} />
          <Link to="/hr/employees" className="inline-flex h-9 items-center gap-1 rounded-xl bg-white/10 px-3 text-xs font-black text-white ring-1 ring-white/25 hover:bg-white/20">← كل الموظفين</Link>
        </div>
      } />
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <Avatar name={e.full_name} />
            <div className="flex flex-wrap gap-1">
              <Chip>{CONTRACT_LABELS[e.contract_type]}</Chip>
              <Chip>{e.shift_name ? `شفت ${e.shift_name}` : 'بلا شفت'}</Chip>
              <Chip tone={e.salary_status === 'defined' ? 'emerald' : 'amber'} testId="salary-status">{e.salary_status === 'defined' ? 'الراتب مُعرَّف لدى المالية' : 'الراتب بانتظار المالية'}</Chip>
              {e.employment_status === 'terminated' && <Chip tone="red" testId="terminated-chip">منتهية خدمته — {e.termination_type ? TERMINATION_LABELS[e.termination_type] : ''} {e.terminated_at}</Chip>}
            </div>
      </div>

      <nav className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {([['data', 'البيانات'], ['docs', 'المستمسكات'], ['shift', 'الشفت'], ['attendance', 'الحضور'], ['leaves', 'الإجازات المعتمدة']] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} data-testid={`etab-${k}`} className={clsx('rounded-lg px-3 py-1.5 text-xs font-bold', tab === k ? 'bg-white text-brand-700 shadow' : 'text-slate-600')}>{l}</button>
        ))}
      </nav>

      {tab === 'data' && <DataTab e={e} />}
      {tab === 'docs' && <DocumentsPanel employeeId={e.id} />}
      {tab === 'shift' && <ShiftTab employeeId={e.id} />}
      {tab === 'attendance' && <AttendanceTab employeeId={e.id} search={e.employee_number} />}
      {tab === 'leaves' && <LeavesTab employeeId={e.id} />}
    </div>
  )
}

function Avatar({ name }: { name: string }) {
  return <div className="flex size-14 items-center justify-center rounded-full bg-brand-100 text-xl font-black text-brand-700">{name.trim().charAt(0)}</div>
}
function Chip({ children, tone = 'slate', testId }: { children: React.ReactNode; tone?: 'slate' | 'emerald' | 'amber' | 'red'; testId?: string }) {
  const t = { slate: 'bg-slate-100 text-slate-700', emerald: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700' }
  return <span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-bold', t[tone])} data-testid={testId}>{children}</span>
}

// ── 00390: اختيار المدير المباشر بالبحث (الخادم يستثني الموظف نفسه ومرؤوسيه والمنتهين) ──
function ManagerPicker({ employeeId, value, currentName, onChange }: { employeeId: string; value: string; currentName: string | null; onChange: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const { data: candidates = [], isLoading } = useManagerCandidates(employeeId, q, open)
  const [pickedName, setPickedName] = useState<string | null>(null)
  const pickerRef = useRef<HTMLDivElement>(null)
  const label = value ? (pickedName ?? currentName ?? '…') : 'بلا مدير مباشر'
  return (
    <div className="relative" data-testid="manager-picker" ref={pickerRef}>
      <div className="flex gap-1">
        <button type="button" className={clsx(field, 'flex items-center justify-between text-start')} onClick={() => setOpen((v) => !v)} data-testid="manager-toggle"><span className="truncate">{label}</span><span className="text-slate-400">▾</span></button>
        {value && <Button size="sm" variant="ghost" onClick={() => { onChange(''); setPickedName(null) }} data-testid="manager-clear">إزالة</Button>}
      </div>
      <AnchoredPanel
        open={open}
        anchor={pickerRef.current}
        onClose={() => setOpen(false)}
        width="anchor"
        role="dialog"
        ariaLabel="اختيار المدير المباشر"
        testId="manager-picker-panel"
        className="p-2 text-start"
      >
          <input autoFocus className={field} placeholder="ابحث بالاسم أو الرقم الوظيفي" value={q} onChange={(ev) => setQ(ev.target.value)} data-testid="manager-search" />
          <ul className="mt-1 text-xs">
            {isLoading ? <li className="p-2 text-slate-400">جارٍ البحث…</li> : candidates.length === 0 ? <li className="p-2 text-slate-400">لا نتائج</li> : candidates.map((c) => (
              <li key={c.id}><button type="button" className="w-full rounded-lg px-2 py-1.5 text-start hover:bg-slate-50" onClick={() => { onChange(c.id); setPickedName(c.full_name); setOpen(false) }} data-testid={`manager-opt-${c.employee_number}`}>
                <span className="font-semibold">{c.full_name}</span><span className="ms-2 text-[10px] text-slate-500" dir="ltr">{c.employee_number}</span>{c.job_title && <span className="block text-[10px] text-slate-500">{c.job_title}{c.department_name ? ` · ${c.department_name}` : ''}</span>}
              </button></li>
            ))}
          </ul>
          <p className="mt-1 border-t pt-1 text-[10px] text-slate-400">لا يُعرض الموظف نفسه ولا مرؤوسوه ولا منتهو الخدمة (منع الحلقات).</p>
      </AnchoredPanel>
    </div>
  )
}

// ── البيانات ──
type Full = NonNullable<ReturnType<typeof useHrEmployee>['data']>

/**
 * 20261205000200: الأعمدة الأربعة NOT NULL في `public.employees` والمسموح
 * تعديلها من هذه الشاشة. الفراغ فيها لا يعني «امسح» بل «اتركه كما هو» —
 * ووإلا رفضت قاعدة البيانات الطلب كله (وهو ما حدث: hire_date = null).
 */
const NON_NULLABLE = new Set<string>(['full_name', 'hire_date', 'contract_type', 'employment_status'])

function DataTab({ e }: { e: Full }) {
  const [editing, setEditing] = useState(false)
  const [p, setP] = useState<Record<string, string>>({})
  const { data: departments = [] } = useDepartments()
  const { data: jobTitles = [] } = useHrJobTitles()
  const { data: branches = [] } = useBranches()
  const update = useUpdateEmployee()
  const val = (k: keyof Full) => (p[k as string] ?? (e[k] as string | null) ?? '')
  const set = (k: string, v: string) => setP((s) => ({ ...s, [k]: v }))
  const save = async () => {
    // 20261205000200: لا نرسل إلا الحقول التي **تغيّرت فعلاً**.
    // قبل الإصلاح كان يُرسَل كل مفتاح في `p` ولو بقيمة null، والخادم يكتب NULL
    // فوق العمود ⇒ عمود NOT NULL يرفض الطلب كله ⇒ «لم يُحفظ شيء» بلا سبب واضح.
    // وقاعدة ثانية: الحقول غير القابلة للتفريغ لا تُرسَل فارغة أبداً.
    const patch: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(p)) {
      const before = (e[k as keyof Full] as string | null) ?? ''
      if (v === before) continue                       // لم يتغيّر — لا ترسله
      if (v === '' && NON_NULLABLE.has(k)) continue    // لا تمسح عموداً إلزامياً
      patch[k] = v === '' ? null : v                    // الحقول الأخرى تُمسَح بـnull عمداً
    }
    if (Object.keys(patch).length === 0) { setEditing(false); setP({}); return }
    await update.mutateAsync({ id: e.id, patch }); setEditing(false); setP({})
  }
  const rows: Array<[string, keyof Full, 'text' | 'date' | 'select-dept' | 'select-branch' | 'select-title' | 'select-gender' | 'select-marital' | 'select-manager' | 'select-contract' | 'select-status' | 'readonly']> = [
    ['الرقم الوظيفي', 'employee_number', 'readonly'], ['الاسم الرباعي', 'full_name', 'text'], ['اسم الأم', 'mother_name', 'text'], ['الجنس', 'gender', 'select-gender'],
    ['تاريخ الولادة', 'birth_date', 'date'], ['محل الولادة', 'birth_place', 'text'], ['الحالة الاجتماعية', 'marital_status', 'select-marital'], ['التحصيل الدراسي', 'education', 'text'],
    ['فصيلة الدم', 'blood_type', 'text'], ['البطاقة الموحدة', 'national_id_number', 'text'], ['بطاقة السكن', 'residence_card_number', 'text'], ['المحافظة', 'governorate', 'text'],
    ['العنوان', 'address', 'text'], ['الهاتف 1', 'phone', 'text'], ['الهاتف 2', 'phone2', 'text'], ['البريد', 'email', 'text'],
    ['قريب الطوارئ', 'emergency_contact_name', 'text'], ['هاتف الطوارئ', 'emergency_contact_phone', 'text'], ['المسمى الوظيفي', 'job_title_id', 'select-title'],
    ['القسم', 'department_id', 'select-dept'], ['الفرع', 'branch_id', 'select-branch'], ['تاريخ المباشرة', 'hire_date', 'date'], ['رقم البصمة', 'biometric_pin', 'text'],
    // 00390: كانت غير قابلة للتعديل من الشاشة رغم أن الخادم يقبلها
    ['المدير المباشر', 'manager_id', 'select-manager'], ['نوع العقد', 'contract_type', 'select-contract'], ['حالة التوظيف', 'employment_status', 'select-status'],
  ]
  const display = (k: keyof Full) => {
    const v = e[k] as string | null
    if (k === 'department_id') return e.department_name ?? '—'
    if (k === 'job_title_id') return e.job_title ? <>{e.job_title}{e.is_driver && <span className="ms-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800" data-testid="driver-badge">🚛 يقود آليات</span>}</> : <span className="text-amber-700" data-testid="no-title">بلا مسمى — عيّنه من الهيكل</span>
    if (k === 'branch_id') return e.branch_name ?? '—'
    if (k === 'manager_id') return e.manager_id ? (e.manager_name ?? '—') : <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800" data-testid="no-manager-badge">غير محدد — طلبات الإجازة تحتاج مديرًا مباشرًا أو سلسلة موافقة</span>
    if (k === 'contract_type') return v ? CONTRACT_LABELS[v as keyof typeof CONTRACT_LABELS] : '—'
    if (k === 'employment_status') return v ? EMPLOYMENT_STATUS_LABELS[v as keyof typeof EMPLOYMENT_STATUS_LABELS] : '—'
    if (k === 'gender') return v ? GENDER[v] : '—'
    if (k === 'marital_status') return v ? MARITAL[v] : '—'
    return v || '—'
  }
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="data-tab">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold">البيانات الشخصية والوظيفية</h3>
        {e.employment_status !== 'terminated' && (
          editing
            ? <div className="flex gap-2"><Button size="sm" onClick={() => void save()} isLoading={update.isPending} data-testid="edit-save">حفظ</Button><Button size="sm" variant="ghost" onClick={() => { setEditing(false); setP({}) }}>إلغاء</Button></div>
            : <Button size="sm" variant="secondary" onClick={() => setEditing(true)} data-testid="edit-toggle">تعديل</Button>
        )}
      </div>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(([l, k, kind]) => (
          <div key={k as string} data-testid={`fld-${k as string}`}>
            <dt className="text-[11px] text-slate-500">{l}</dt>
            <dd className="text-sm font-semibold">
              {!editing || kind === 'readonly' ? display(k)
                : kind === 'select-title' ? <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)} data-testid="edit-title"><option value="">— بلا مسمى —</option>{jobTitles.map((t) => <option key={t.id} value={t.id}>{t.department_name} › {t.name}{t.drives_vehicles ? ' 🚛' : ''}</option>)}</select>
                : kind === 'select-dept' ? (val('job_title_id') ? <span className="text-xs text-slate-500">يُشتق من المسمى</span> : <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)}><option value="">—</option>{departments.filter((d) => !d.is_job_title).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>)
                : kind === 'select-branch' ? <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)}><option value="">—</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                : kind === 'select-gender' ? <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)}><option value="">—</option><option value="male">ذكر</option><option value="female">أنثى</option></select>
                : kind === 'select-manager' ? <ManagerPicker employeeId={e.id} value={val(k)} currentName={e.manager_name ?? null} onChange={(id) => set('manager_id', id)} />
                : kind === 'select-contract' ? <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)} data-testid="edit-contract">{Object.entries(CONTRACT_LABELS).map(([kk, ll]) => <option key={kk} value={kk}>{ll}</option>)}</select>
                : kind === 'select-status' ? <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)} data-testid="edit-status">{(['active', 'on_leave', 'suspended'] as const).map((kk) => <option key={kk} value={kk}>{EMPLOYMENT_STATUS_LABELS[kk]}</option>)}</select>
                : kind === 'select-marital' ? <select className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)}><option value="">—</option>{Object.entries(MARITAL).map(([kk, ll]) => <option key={kk} value={kk}>{ll}</option>)}</select>
                : <input type={kind === 'date' ? 'date' : 'text'} className={field} value={val(k)} onChange={(ev) => set(k as string, ev.target.value)} data-testid={`inp-${k as string}`} />}
            </dd>
          </div>
        ))}
      </dl>
      {e.employment_status === 'terminated' && (
        <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-800" data-testid="termination-box">
          <p className="font-bold">إنهاء الخدمة: {e.termination_type ? TERMINATION_LABELS[e.termination_type] : '—'} · آخر يوم {e.terminated_at}</p>
          <p className="mt-1">{e.termination_reason}</p>
        </div>
      )}
    </section>
  )
}

// ── الشفت ──
function ShiftTab({ employeeId }: { employeeId: string }) {
  const { data: shifts = [] } = useHrShifts()
  const { data: history = [] } = useShiftAssignments(employeeId)
  const assign = useAssignShift()
  const [shiftId, setShiftId] = useState('')
  const [from, setFrom] = useState(isoDay())
  const [start, setStart] = useState(''); const [end, setEnd] = useState(''); const [grace, setGrace] = useState(''); const [note, setNote] = useState('')
  const [days, setDays] = useState<number[] | null>(null)
  const byId = useMemo(() => Object.fromEntries(shifts.map((s) => [s.id, s])), [shifts])
  const submit = async () => {
    if (!shiftId) return
    await assign.mutateAsync({ employeeId, shiftId, from, start: start || null, end: end || null, grace: grace === '' ? null : Number(grace), days, note })
    setStart(''); setEnd(''); setGrace(''); setNote(''); setDays(null)
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="shift-tab">
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-bold">تغيير الشفت / تجاوز الأوقات</h3>
        <p className="text-[11px] text-slate-500">يسري من التاريخ المحدد؛ الأيام السابقة تبقى محسوبة بالشفت القديم. اترك التجاوزات فارغة لاعتماد أوقات القالب.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="a-shift" label="الشفت *"><select id="a-shift" className={field} value={shiftId} onChange={(e) => setShiftId(e.target.value)} data-testid="a-shift"><option value="">— اختر —</option>{shifts.map((s) => <option key={s.id} value={s.id}>{s.name} · {hhmm(s.start_time)}–{hhmm(s.end_time)}</option>)}</select></Field>
          <Field id="a-from" label="يسري من *"><input id="a-from" type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="a-from" /></Field>
          <Field id="a-start" label="تجاوز البداية"><input id="a-start" type="time" className={field} value={start} onChange={(e) => setStart(e.target.value)} data-testid="a-start" /></Field>
          <Field id="a-end" label="تجاوز النهاية"><input id="a-end" type="time" className={field} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
          <Field id="a-grace" label="تجاوز السماحية (د)"><input id="a-grace" type="number" min={0} max={180} className={field} value={grace} onChange={(e) => setGrace(e.target.value)} /></Field>
          <Field id="a-note" label="ملاحظة"><input id="a-note" className={field} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-slate-600">تجاوز أيام العمل (اختياري)</p>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS_AR.map((d, i) => { const on = days ? days.includes(i) : (shiftId ? byId[shiftId]?.work_days.includes(i) : false)
              return <button key={d} type="button" aria-pressed={on} onClick={() => setDays((cur) => { const base = cur ?? byId[shiftId]?.work_days ?? [0,1,2,3,4,5,6]; return base.includes(i) ? base.filter((x) => x !== i) : [...base, i].sort() })}
                className={clsx('rounded-full px-3 py-1 text-xs font-bold', on ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500')}>{d}</button> })}
          </div>
        </div>
        <Button size="sm" onClick={() => void submit()} disabled={!shiftId} isLoading={assign.isPending} data-testid="a-save">حفظ الإسناد</Button>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="text-sm font-bold">تاريخ الشفتات</h3>
        <ul className="mt-2 divide-y text-sm" data-testid="shift-history">
          {history.map((h, i) => (
            <li key={h.id} className="flex items-center justify-between py-2" data-testid={`shift-hist-${h.effective_from}`}>
              <div>
                <p className="font-semibold">{byId[h.shift_id]?.name ?? '—'} {i === 0 && <span className="ms-1 rounded-full bg-emerald-50 px-2 text-[10px] text-emerald-700">الحالي</span>}</p>
                <p className="text-[11px] text-slate-500">من {h.effective_from}{h.start_override || h.end_override ? ` · أوقات خاصة ${hhmm(h.start_override) || hhmm(byId[h.shift_id]?.start_time)}–${hhmm(h.end_override) || hhmm(byId[h.shift_id]?.end_time)}` : ''}{h.grace_override != null ? ` · سماحية ${h.grace_override}د` : ''}{h.note ? ` · ${h.note}` : ''}</p>
              </div>
            </li>
          ))}
          {history.length === 0 && <li className="py-4 text-center text-xs text-slate-400">لم يُسند شفت بعد</li>}
        </ul>
      </section>
    </div>
  )
}

// ── الحضور ──
function AttendanceTab({ employeeId, search }: { employeeId: string; search: string }) {
  const [month, setMonth] = useState(monthStart())
  const to = useMemo(() => { const d = new Date(month); d.setMonth(d.getMonth() + 1); d.setDate(0); return isoDay(d) }, [month])
  const { data: rows = [] } = useAttendance({ from: month, to, search })
  const mine = rows.filter((r) => r.employee_id === employeeId)
  const count = (s: AttendanceStatus) => mine.filter((r) => r.status === s).length
  return (
    <div className="space-y-3" data-testid="attendance-tab">
      <div className="flex items-center gap-2"><MonthPicker value={month} onChange={setMonth} /><span className="text-xs text-slate-500">{mine.length} يوماً مسجلاً</span></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {(['present', 'late', 'early_leave', 'absent', 'incomplete', 'leave', 'time_permit'] as AttendanceStatus[]).map((s) => <StatCard key={s} title={ATTENDANCE_STATUS_LABELS[s]} value={count(s)} testId={`att-count-${s}`} />)}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="p-2 text-start">اليوم</th><th className="p-2">الشفت</th><th className="p-2">دخول</th><th className="p-2">خروج</th><th className="p-2">تأخير</th><th className="p-2">مبكر</th><th className="p-2">الحالة</th></tr></thead>
          <tbody>{mine.map((r) => (
            <tr key={r.id} className="border-t border-slate-100" data-testid={`att-row-${r.work_date}`}>
              <td className="p-2 text-xs">{r.work_date} · {WEEKDAYS_AR[new Date(r.work_date).getDay()]}</td><td className="p-2 text-center text-xs">{r.shift_name ?? '—'}</td>
              <td className="p-2 text-center tabular-nums" dir="ltr">{fmtTime(r.check_in)}</td><td className="p-2 text-center tabular-nums" dir="ltr">{fmtTime(r.check_out)}</td>
              <td className="p-2 text-center text-xs text-amber-700">{fmtMinutes(r.late_minutes)}</td><td className="p-2 text-center text-xs text-orange-700">{fmtMinutes(r.early_minutes)}</td>
              <td className="p-2 text-center"><StatusBadge status={r.status} source={r.source} editReason={r.edit_reason} /></td>
            </tr>))}
            {mine.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-xs text-slate-400">لا سجلات لهذا الشهر</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── الإجازات ──
function LeavesTab({ employeeId }: { employeeId: string }) {
  const { data: leaves = [] } = useHrLeaves({ from: '2000-01-01', to: '2100-01-01', approvedOnly: true, employeeId })
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" data-testid="leaves-tab">
      <h3 className="text-sm font-bold">الإجازات والزمنيات المعتمدة</h3>
      <ul className="mt-2 divide-y text-sm">
        {leaves.map((l) => (
          <li key={l.id} className="flex items-center justify-between py-2">
            <span>{l.kind === 'leave' ? `إجازة ${l.leave_type}` : 'زمنية'} · {l.start_date}{l.end_date !== l.start_date ? ` → ${l.end_date}` : ''}{l.start_time ? ` · ${hhmm(l.start_time)}–${hhmm(l.end_time)}` : ''}</span>
            <span className="text-[11px] text-slate-500">{l.notes}</span>
          </li>
        ))}
        {leaves.length === 0 && <li className="py-4 text-center text-xs text-slate-400">لا إجازات معتمدة</li>}
      </ul>
    </section>
  )
}

/** 00174/00176 · إرسال الموظف (رقم البصمة + الاسم) إلى أجهزة يختارها المستخدم — أجهزة فرعه محددة افتراضياً */
function PushToDevicesButton({ employeeId, pin, branchId, terminated }: { employeeId: string; pin: string | null; branchId: string | null; terminated: boolean }) {
  const push = usePushEmployeeToDevices()
  const { data: devices } = useDevices()
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  // مرتكز اللوحة: القياس من زر حقيقي بدل `absolute end-0` الذي يُقصّ أسفل الشاشة
  const anchorRef = useRef<HTMLSpanElement>(null)
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  if (terminated) return null
  const numeric = !!pin && /^[0-9]{1,9}$/.test(pin)
  const adms = (devices ?? []).filter((d) => d.is_active && d.mode === 'adms_push')
  const selected = picked ?? adms.filter((d) => d.branch_id && d.branch_id === branchId).map((d) => d.id)
  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <span className="relative inline-block" ref={anchorRef}>
      <Button size="sm" variant="secondary" data-testid="emp-push-devices" disabled={!numeric}
        title={numeric ? 'اختر أجهزة البصمة التي يُرسل إليها الاسم ورقم البصمة' : 'حدّد «رقم البصمة» (أرقام فقط) في بيانات الموظف أولاً'}
        onClick={(e) => { setMsg(null); setAnchorEl(e.currentTarget); setOpen((v) => !v) }}>
        إرسال إلى أجهزة البصمة
      </Button>
      <AnchoredPanel
        open={open}
        anchor={anchorEl ?? anchorRef.current}
        onClose={() => setOpen(false)}
        width={300}
        role="dialog"
        ariaLabel="أجهزة البصمة"
        testId="emp-push-picker"
        className="p-3 text-start"
      >
          <p className="mb-2 text-xs font-bold text-slate-700">اختر الأجهزة ({selected.length})</p>
          {adms.length === 0 && <p className="text-[11px] text-slate-500">لا أجهزة ADMS نشطة مسجّلة لدى تقنية المعلومات</p>}
          <ul className="max-h-48 space-y-1 overflow-y-auto">
            {adms.map((d) => (
              <li key={d.id}>
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-xs hover:bg-slate-50">
                  <input type="checkbox" checked={selected.includes(d.id)} onChange={() => toggle(d.id)} data-testid={`emp-push-dev-${d.serial_number}`} />
                  <span className="font-semibold">{d.name}</span>
                  <span className="text-[10px] text-slate-400" dir="ltr">{d.serial_number}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center justify-between gap-2">
            <button type="button" className="text-[11px] text-slate-500 hover:underline" onClick={() => setPicked(adms.map((d) => d.id))}>تحديد الكل</button>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button>
              <Button size="sm" isLoading={push.isPending} disabled={selected.length === 0} data-testid="emp-push-confirm"
                onClick={() => push.mutate({ employeeId, deviceIds: selected }, {
                  onSuccess: (n) => { setOpen(false); setMsg(`أُرسل إلى ${n} جهاز — سيظهر على الجهاز عند اتصاله`) },
                  onError: () => setMsg('تعذر الإرسال'),
                })}>
                إرسال
              </Button>
            </div>
          </div>
      </AnchoredPanel>
      {/* رسالة الحالة: كانت `absolute end-0 top-full` فتُقصّ إن كان الزر آخر عنصر في الشاشة.
          الآن عنصر في التدفّق فلا يخرج عن الحاوية أبداً. */}
      {msg && <span role="status" data-testid="emp-push-msg" className="mt-1 block rounded-lg bg-slate-800 px-2 py-1 text-[10px] text-white">{msg}</span>}
    </span>
  )
}
