import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import clsx from 'clsx'
import {
  useCreateUser,
  createSuperAdminSchema,
  ASSIGNABLE_ROLES,
  type CreateUserFormInput,
} from '@features/user-management'
import { useDepartments } from '@features/departments'
import { useSectors, SHIFT_LABELS } from '@features/sector'
import { ShiftSelect } from '@features/hr-shifts/ShiftSelect'
import { ROLE_LABELS } from '@lib/constants/roles.constants'
import { PASSWORD_RULE_HINT } from '@features/auth/password-policy'
import { useContractorManagerOptions } from '@features/contractors/hooks'
import { PARENT_AR } from '@features/contractors/format'
import { Button } from '@components/ui'
import { Icon } from '@components/ui/Icon/Icon'
import { useParentSectors } from '@features/sectors'
import { useHrEmployees } from '@features/hr'
import { useUsers } from '@features/user-management'

/** إنشاء مستخدم جديد: حساب auth + دور + ربط سجل موظف (اختياري) */
export default function CreateUser() {
  const navigate = useNavigate()
  // 00377: ربط بسجل موظف قائم — لا يُنشأ سجل مكرَّر ولا يُرفض الطلب
  const { data: hrEmployees = [] } = useHrEmployees({ status: 'active' })
  const [linkEmployeeId, setLinkEmployeeId] = useState('')
  const [empSearch, setEmpSearch] = useState('')
  // الموظفون المرتبطون بحساب = employee_id في list_platform_users (المصدر الموثوق)
  const { data: platformUsers = [] } = useUsers(undefined, true)
  const linkedEmployeeIds = new Set(
    platformUsers.map((u) => u.employee_id).filter((v): v is string => !!v),
  )
  const linkable = hrEmployees.filter((e) => !linkedEmployeeIds.has(e.id))
  const shownLinkable = linkable
    .filter((e) => {
      if (!empSearch.trim()) return true
      const q = empSearch.trim()
      return e.full_name.includes(q) || e.employee_number.includes(q)
    })
    .slice(0, 60)
  const create = useCreateUser()
  const { data: departments } = useDepartments()
  const { data: sectors } = useSectors()
  const { parents } = useParentSectors()
  const [showPassword, setShowPassword] = useState(false)
  const [mgrShift, setMgrShift] = useState<string>('morning')
  const [mgrSectors, setMgrSectors] = useState<number[]>([])

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    trigger,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserFormInput>({
    resolver: zodResolver(createSuperAdminSchema),
    defaultValues: {
      role: 'employee',
      employee_number: '',
      department_id: '',
      job_title: '',
      manager_shift: 'morning',
      manager_sectors: [],
      garage_parent_sector: undefined,
      contractor_manager_id: '',
      contractor_sector_id: null,
      sector_manager_parent_sectors: [],
    },
  })

  const selectedRole = watch('role')
  const isSectorManager = selectedRole === 'admin_ops'
  const smParents = watch('sector_manager_parent_sectors') ?? []
  const isHighPrivilege = selectedRole === 'super_admin' || selectedRole === 'it_admin'
  const isManager = selectedRole === 'department_manager'
  const isGarageOfficer = selectedRole === 'central_garage_officer'
  const isContractor = selectedRole === 'employee'
  const managerOptions = useContractorManagerOptions(isContractor)
  const contractorManagerId = watch('contractor_manager_id') ?? ''
  const contractorSectorId = watch('contractor_sector_id') ?? null
  const chosenManager = (managerOptions.data ?? []).find((m) => m.user_id === contractorManagerId)
  const chosenManagerAreas = chosenManager?.areas ?? []

  const updateManagerAreas = (next: number[]): void => {
    const normalized = [...new Set(next)].sort((a, b) => a - b)
    setMgrSectors(normalized)
    setValue('manager_sectors', normalized)
    void trigger('manager_sectors')
  }

  const toggleSector = (id: number): void => {
    updateManagerAreas(
      mgrSectors.includes(id)
        ? mgrSectors.filter((sectorId) => sectorId !== id)
        : [...mgrSectors, id],
    )
  }

  const toggleSectorGroup = (ids: number[]): void => {
    const allSelected = ids.length > 0 && ids.every((id) => mgrSectors.includes(id))
    updateManagerAreas(
      allSelected ? mgrSectors.filter((id) => !ids.includes(id)) : [...mgrSectors, ...ids],
    )
  }

  // 00394: القطاعات من القاعدة (أي قطاع مضاف من «القطاعات والمناطق» يظهر هنا فوراً)
  const sectorGroups = parents.map((p) => ({
    key: p.code,
    label: p.title,
    areas: (sectors ?? []).filter((sector) => sector.parent_sector === p.code),
  }))

  const onSubmit = async (data: CreateUserFormInput): Promise<void> => {
    if (data.role === 'employee' && chosenManagerAreas.length > 1 && !data.contractor_sector_id) {
      setError('contractor_sector_id', { message: 'اختر منطقة المتعهد' })
      return
    }
    try {
      await create.mutateAsync({
        email: data.email,
        password: data.password,
        full_name: data.full_name,
        role: data.role,
        employee_number: data.employee_number || undefined,
        // 00377: الربط الصريح بسجل قائم يتقدّم على الرقم الوظيفي في الخادم
        link_employee_id: linkEmployeeId || undefined,
        department_id: data.department_id || undefined,
        job_title: data.job_title || undefined,
        ...(data.role === 'department_manager'
          ? { manager_shift: data.manager_shift ?? mgrShift, manager_sectors: mgrSectors }
          : {}),
        ...(data.role === 'central_garage_officer'
          ? { garage_parent_sector: data.garage_parent_sector }
          : {}),
        ...(data.role === 'employee'
          ? { contractor_manager_id: data.contractor_manager_id || undefined, contractor_sector_id: data.contractor_sector_id ?? (chosenManagerAreas.length === 1 ? chosenManagerAreas[0]?.id : null) }
          : {}),
        ...(data.role === 'admin_ops' ? { sector_manager_parent_sectors: data.sector_manager_parent_sectors ?? [] } : {}),
      })
      navigate('/it/user-management')
    } catch {
      /* رسالة الخطأ أُظهرت كتوست من الـ hook — نبقى في الصفحة مع الحفاظ على المدخلات */
    }
  }

  const inputClass = (hasError: boolean): string =>
    clsx(
      'h-11 w-full rounded-xl border px-3.5 text-sm outline-none transition-colors',
      'focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20',
      hasError ? 'border-red-400' : 'border-slate-300',
    )

  return (
    <section aria-labelledby="create-user-title" className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 id="create-user-title" className="text-lg font-bold">
          إنشاء مستخدم جديد
        </h1>
        <p className="text-sm text-slate-500">
          حساب دخول + دور البوابة + ربط بسجل الموظف — كل خطوة تُدقَّن وتُؤرشف على الخادم
        </p>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(onSubmit)(e)}
        noValidate
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        {/* البريد + الاسم */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="البريد الإلكتروني" htmlFor="cu-email" error={errors.email?.message}>
            <input
              id="cu-email"
              type="email"
              aria-required="true"
              dir="ltr"
              autoComplete="off"
              placeholder="name@akram.iq"
              className={inputClass(!!errors.email)}
              {...register('email')}
            />
          </Field>

          <Field label="الاسم الكامل" htmlFor="cu-name" error={errors.full_name?.message}>
            <input
              id="cu-name"
              autoComplete="off"
              aria-required="true"
              placeholder="مثال: أحمد علي حسن"
              className={inputClass(!!errors.full_name)}
              {...register('full_name')}
            />
          </Field>
        </div>

        {/* كلمة المرور */}
        <Field
          label="كلمة المرور المبدئية"
          htmlFor="cu-password"
          error={errors.password?.message}
          hint={PASSWORD_RULE_HINT}
        >
          <div className="relative">
            <input
              id="cu-password"
              aria-required="true"
              type={showPassword ? 'text' : 'password'}
              dir="ltr"
              autoComplete="new-password"
              className={clsx(inputClass(!!errors.password), 'pe-11')}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'إخفاء' : 'إظهار'}
              className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-slate-400"
            >
              <Icon name={showPassword ? 'eye-off' : 'eye'} size={17} />
            </button>
          </div>
        </Field>

        {/* الدور */}
        <Field label="دور البوابة" htmlFor="cu-role" error={errors.role?.message}>
          <select
            id="cu-role"
            data-testid="create-role"
            className={inputClass(!!errors.role)}
            {...register('role')}
          >
            {ASSIGNABLE_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </Field>

        {isHighPrivilege && (
          <p
            role="note"
            className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
          >
            ⚠️ أنت تمنح صلاحية مرتفعة — سيُسجَّل هذا الإجراء باسمك في سجل التدقيق.
          </p>
        )}

        {isGarageOfficer && (
          <fieldset
            data-testid="garage-assignment"
            className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-4"
          >
            <legend className="px-1 text-xs font-semibold text-cyan-800">
              ربط حساب الكراج بقاطع (مطلوب)
            </legend>
            <Field
              label="قاطع الكراج"
              htmlFor="cu-garage-sector"
              error={errors.garage_parent_sector?.message}
              hint="سيشاهد الحساب آليات مناطق هذا القاطع فقط، دون صلاحية تعديل بياناتها."
            >
              <select
                id="cu-garage-sector"
                data-testid="garage-parent-sector"
                className={inputClass(!!errors.garage_parent_sector)}
                {...register('garage_parent_sector')}
              >
                <option value="">اختر القاطع</option>
                {parents.map((p) => <option key={p.code} value={p.code}>كراج {p.title}</option>)}
              </select>
            </Field>
          </fieldset>
        )}

        {/* 00158: حساب المتعهد → مسؤول القسم المسؤول → المنطقة من مناطقه (القاطع والشفت يُشتقان تلقائياً) */}
        {isContractor && (
          <fieldset data-testid="contractor-assignment" className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
            <legend className="px-1 text-xs font-semibold text-emerald-800">إسناد المتعهد إلى مسؤول القسم (مطلوب)</legend>
            <Field label="مسؤول القسم المسؤول" htmlFor="cu-contractor-manager" error={errors.contractor_manager_id?.message}
              hint="القاطع والمنطقة والشفت تُشتق من ملف مسؤول القسم تلقائياً؛ منطقة واحدة = متعهد واحد.">
              <select id="cu-contractor-manager" data-testid="contractor-manager" className={inputClass(!!errors.contractor_manager_id)}
                value={contractorManagerId}
                onChange={(e) => { setValue('contractor_manager_id', e.target.value); setValue('contractor_sector_id', null); void trigger('contractor_manager_id') }}>
                <option value="">اختر مسؤول القسم</option>
                {(managerOptions.data ?? []).map((m) => (
                  <option key={m.user_id} value={m.user_id}>{m.full_name} — {SHIFT_LABELS[m.shift]} — {m.areas.map((a) => a.name).join('، ')}</option>
                ))}
              </select>
            </Field>
            {chosenManager && (
              <div className="mt-3" data-testid="contractor-area">
                <p className="text-xs font-semibold text-slate-700">منطقة المتعهد</p>
                {chosenManagerAreas.length === 1 ? (
                  <p className="mt-1 rounded-lg bg-white px-3 py-2 text-sm" data-testid="contractor-area-auto">
                    {chosenManagerAreas[0]?.name} · {PARENT_AR[chosenManagerAreas[0]?.parent_sector ?? ''] ?? ''} (تلقائياً — منطقة المسؤول الوحيدة)
                    {chosenManagerAreas[0]?.taken_by && <span className="mr-2 text-xs font-bold text-rose-700">— لها متعهد نشط: {chosenManagerAreas[0]?.taken_by}</span>}
                  </p>
                ) : (
                  <div className="mt-1 flex flex-wrap gap-2">
                    {chosenManagerAreas.map((a) => (
                      <button key={a.id} type="button" data-testid={`contractor-area-${a.id}`} disabled={Boolean(a.taken_by)}
                        onClick={() => { setValue('contractor_sector_id', a.id); void trigger('contractor_sector_id') }}
                        className={clsx('rounded-full border px-3 py-1 text-xs font-bold disabled:opacity-40', contractorSectorId === a.id ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white')}
                        title={a.taken_by ? `لها متعهد نشط: ${a.taken_by}` : undefined}>
                        {a.name} · {PARENT_AR[a.parent_sector] ?? a.parent_sector}{a.taken_by ? ' (مشغولة)' : ''}
                      </button>
                    ))}
                  </div>
                )}
                {chosenManagerAreas.length > 1 && !contractorSectorId && <p className="mt-1 text-xs text-amber-700" role="alert">للمسؤول أكثر من منطقة — اختر منطقة المتعهد</p>}
              </div>
            )}
          </fieldset>
        )}

        {/* 00160: مسؤول القاطع — القواطع الأم (متعددة) + ربط HR إلزامي */}
        {isSectorManager && (
          <fieldset data-testid="sector-manager-assignment" className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
            <legend className="px-1 text-xs font-semibold text-indigo-700">قواطع مسؤول القاطع (مطلوب — يمكن اختيار أكثر من قاطع)</legend>
            <p className="mb-2 text-[11px] text-slate-600">سيكون مسؤولاً عن مسؤولي الأقسام في القواطع المختارة، وتصله طلباتهم وتقاريرهم. يلزم إدخال الرقم الوظيفي أدناه لربطه بسجل الموارد البشرية (ليتمكن من تقديم طلباته).</p>
            <div className="flex flex-wrap gap-2">
              {parents.map(({ code: ps }) => {
                const on = smParents.includes(ps)
                return (
                  <button key={ps} type="button" data-testid={`sm-parent-${ps}`} aria-pressed={on}
                    onClick={() => { setValue('sector_manager_parent_sectors', on ? smParents.filter((x) => x !== ps) : [...smParents, ps]); void trigger('sector_manager_parent_sectors') }}
                    className={clsx('rounded-full border px-4 py-1.5 text-sm font-bold', on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white')}>
                    {PARENT_AR[ps]}
                  </button>
                )
              })}
            </div>
            {errors.sector_manager_parent_sectors && <p className="mt-2 text-xs text-rose-700" role="alert">{errors.sector_manager_parent_sectors.message}</p>}
          </fieldset>
        )}

        {/* إسناد مسؤول القسم: الشفت + القواطع */}
        {isManager && (
          <fieldset
            data-testid="manager-assignment"
            className="rounded-xl border border-brand-200 bg-brand-50/40 p-4"
          >
            <legend className="px-1 text-xs font-semibold text-brand-700">
              إسناد مسؤول القسم (مطلوب)
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="الشفت" htmlFor="cu-mshift" error={errors.manager_shift?.message}>
                <ShiftSelect
                  id="cu-mshift"
                  testId="manager-shift"
                  value={mgrShift}
                  onChange={(v) => {
                    setMgrShift(v)
                    setValue('manager_shift', v)
                    void trigger('manager_shift')
                  }}
                  className={inputClass(!!errors.manager_shift)}
                />
              </Field>
            </div>
            <div className="mt-4" data-testid="manager-sectors">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  القواطع والمناطق المسندة
                  <span className="ms-1 text-xs font-normal text-slate-500">
                    (اخترت {mgrSectors.length} من 8 مناطق)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => toggleSectorGroup((sectors ?? []).map((sector) => sector.id))}
                  className="rounded-lg border border-brand-200 bg-white px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-50"
                >
                  {mgrSectors.length === (sectors ?? []).length && mgrSectors.length > 0
                    ? 'إلغاء اختيار الجميع'
                    : 'اختيار جميع القواطع والمناطق'}
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {sectorGroups.map((group) => {
                  const ids = group.areas.map((area) => area.id)
                  const allSelected = ids.length > 0 && ids.every((id) => mgrSectors.includes(id))
                  return (
                    <section
                      key={group.key}
                      className="rounded-xl border border-slate-200 bg-white p-3"
                    >
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-black text-slate-800">{group.label}</h3>
                          <p className="text-[11px] text-slate-500">
                            {ids.filter((id) => mgrSectors.includes(id)).length} من {ids.length}{' '}
                            مناطق
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSectorGroup(ids)}
                          disabled={ids.length === 0}
                          className="rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-bold text-brand-700 disabled:opacity-40"
                        >
                          {allSelected ? 'إلغاء القاطع' : 'اختيار القاطع كاملاً'}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {group.areas.map((area) => {
                          const on = mgrSectors.includes(area.id)
                          return (
                            <label
                              key={area.id}
                              className={clsx(
                                'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors',
                                on
                                  ? 'border-brand-500 bg-brand-600 font-bold text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:border-brand-400',
                              )}
                            >
                              <input
                                type="checkbox"
                                className="sr-only"
                                checked={on}
                                onChange={() => toggleSector(area.id)}
                              />
                              <span
                                aria-hidden="true"
                                className={clsx(
                                  'size-2 rounded-full',
                                  on ? 'bg-white' : 'bg-slate-300',
                                )}
                              />
                              {area.name}
                            </label>
                          )
                        })}
                      </div>
                    </section>
                  )
                })}
              </div>
              {errors.manager_sectors?.message && (
                <p role="alert" className="mt-1.5 text-xs text-red-600">
                  {errors.manager_sectors.message}
                </p>
              )}
              <p className="mt-2 text-[11px] text-slate-500">
                يمكن إسناد منطقة واحدة أو قاطع كامل أو القاطعين معاً. يرى المسؤول المناطق المسندة
                إليه فقط، ويستمر عزل البيانات على مستوى قاعدة البيانات.
              </p>
            </div>
          </fieldset>
        )}

        {/* ربط الموظف */}
        <fieldset className="rounded-xl border border-slate-200 p-4">
          <legend className="px-1 text-xs font-semibold text-slate-500">
            ربط سجل موظف (اختياري — موصى به)
          </legend>
          {/* 00377: اختيار السجل القائم أولاً — يمنع الموظف المكرَّر ورقم MGR-المولَّد */}
          <div className="mb-4 rounded-lg border border-brand-200 bg-brand-50/50 p-3">
            <Field label="اربط بموظف موجود في الموارد البشرية" htmlFor="cu-link-emp">
              <input
                className={clsx(inputClass(false), 'mb-2')}
                placeholder="ابحث بالاسم أو الرقم الوظيفي"
                value={empSearch}
                onChange={(e) => setEmpSearch(e.target.value)}
                data-testid="cu-emp-search"
              />
              <select
                id="cu-link-emp"
                className={inputClass(false)}
                value={linkEmployeeId}
                onChange={(e) => {
                  const v = e.target.value
                  setLinkEmployeeId(v)
                  // نملأ الرقم للعرض فقط؛ الخادم يتحقق من التطابق
                  const pick = linkable.find((x) => x.id === v)
                  setValue('employee_number', pick?.employee_number ?? '')
                }}
                data-testid="cu-link-emp"
              >
                <option value="">— بدون ربط (سأنشئ سجلاً جديداً) —</option>
                {shownLinkable.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} — {e.employee_number}
                  </option>
                ))}
              </select>
            </Field>
            <p className="mt-2 text-[11px] text-slate-600">
              {linkable.length === 0
                ? 'كل موظفي الموارد البشرية النشطين مرتبطون بحسابات بالفعل.'
                : `${linkable.length} موظفاً بلا حساب — اختيار أحدهم يربط حسابه بسجله دون إنشاء نسخة ثانية.`}
            </p>
            {linkEmployeeId && (
              <p className="mt-1 text-[11px] font-bold text-brand-700" data-testid="cu-link-chosen">
                سيُربط الحساب بالسجل الموجود، ولن يُنشأ موظف جديد.
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="الرقم الوظيفي" htmlFor="cu-empno" error={errors.employee_number?.message}>
              <input
                id="cu-empno"
                dir="ltr"
                placeholder="EMP-014"
                readOnly={!!linkEmployeeId}
                className={clsx(inputClass(!!errors.employee_number), linkEmployeeId && 'bg-slate-100')}
                {...register('employee_number')}
              />
            </Field>
            <Field label="القسم" htmlFor="cu-dept" error={errors.department_id?.message}>
              <select
                id="cu-dept"
                className={inputClass(!!errors.department_id)}
                {...register('department_id')}
              >
                <option value="">— بدون قسم —</option>
                {departments?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="mt-4">
            <Field label="المسمى الوظيفي" htmlFor="cu-title" error={errors.job_title?.message}>
              <input
                id="cu-title"
                placeholder="مثال: موظف إداري"
                className={inputClass(!!errors.job_title)}
                {...register('job_title')}
              />
            </Field>
          </div>
        </fieldset>

        <div className="flex gap-3">
          <Button
            type="submit"
            isLoading={isSubmitting || create.isPending}
            data-testid="create-submit"
          >
            إنشاء المستخدم
          </Button>
          <Button type="button" variant="secondary" onClick={() => navigate('/it/user-management')}>
            إلغاء
          </Button>
        </div>
      </form>
    </section>
  )
}

function Field(props: {
  label: string
  htmlFor: string
  error?: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label htmlFor={props.htmlFor} className="mb-1.5 block text-sm font-medium">
        {props.label}
      </label>
      {props.children}
      {props.hint && !props.error && <p className="mt-1.5 text-xs text-slate-400">{props.hint}</p>}
      {props.error && (
        <p role="alert" className="mt-1.5 text-xs text-red-600">
          {props.error}
        </p>
      )}
    </div>
  )
}
