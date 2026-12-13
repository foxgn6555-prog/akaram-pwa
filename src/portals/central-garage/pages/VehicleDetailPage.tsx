import { useShiftLabel } from '@features/hr-shifts/hooks'
import { useState } from 'react'
import {
  Archive,
  ArrowRight,
  CalendarClock,
  Droplets,
  Hash,
  MapPin,
  Pencil,
  Power,
  PowerOff,
  RotateCcw,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  useArchiveGarageVehicle,
  useGarageAreas,
  useGarageAssignments,
  useGarageDepartures,
  useGarageVehicle,
  useGarageVehicleMovements,
  useRestoreGarageVehicle,
  useReturnGarageToService,
  useSetGarageOutOfService,
} from '@features/central-garage/hooks'
import { garageArchiveReasonSchema } from '@features/central-garage/schemas'
import { garageUnitLabel } from '@features/central-garage/fuel-units'
import {
  GARAGE_OWNERSHIP_LABELS,
  GARAGE_VEHICLE_CATEGORY_LABELS,
} from '@features/central-garage/vehicle-details'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
import { AssignmentDialog } from '../components/AssignmentDialog'
import { ShiftDriversPanel } from '../components/ShiftDriversPanel'
import { EditVehicleDialog } from '../components/EditVehicleDialog'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { parentSectorTitle } from '@features/sectors'
import { VehicleThumb } from '@portals/central-garage/components/VehicleThumb'

const arDate = (value: string) =>
  new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Baghdad',
  }).format(new Date(value))
export default function VehicleDetailPage({
  managementMode = false,
}: {
  managementMode?: boolean
}) {
  const { vehicleId: id = '' } = useParams()
  const navigate = useNavigate()
  const vehicle = useGarageVehicle(id)
  const history = useGarageAssignments(id)
  const movements = useGarageVehicleMovements(id)
  const departures = useGarageDepartures()
  const areas = useGarageAreas()
  const shiftName = useShiftLabel()
  const archive = useArchiveGarageVehicle()
  const restore = useRestoreGarageVehicle()
  // 00412: خارج الخدمة — يحرّر السائق بلا أرشفة الآلية
  const outOfService = useSetGarageOutOfService()
  const backToService = useReturnGarageToService()
  const [assignOpen, setAssignOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [oosOpen, setOosOpen] = useState(false)
  const [oosReason, setOosReason] = useState('')
  const [backOpen, setBackOpen] = useState(false)
  const [backReason, setBackReason] = useState('')
  const [reason, setReason] = useState('')
  if (vehicle.isLoading)
    return (
      <div className="p-12">
        <LoadingSpinner label="جارٍ تحميل تفاصيل الآلية…" />
      </div>
    )
  if (vehicle.isError || !vehicle.data)
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center font-bold text-red-700">
        تعذر العثور على الآلية المطلوبة.
      </div>
    )
  const v = vehicle.data
  const inField = (departures.data ?? []).some(
    (item) => item.vehicleId === v.id && item.returnedAt === null,
  )
  const submitArchive = (e: React.FormEvent) => {
    e.preventDefault()
    if (!garageArchiveReasonSchema.safeParse(reason).success) return
    archive.mutate(
      { vehicleId: v.id, reason: reason.trim() },
      { onSuccess: () => navigate('/central-garage/vehicles-database') },
    )
  }
  const submitRestore = (e: React.FormEvent) => {
    e.preventDefault()
    if (!garageArchiveReasonSchema.safeParse(reason).success) return
    restore.mutate(
      { vehicleId: v.id, reason: reason.trim() },
      { onSuccess: () => navigate('/central-garage/vehicles-database') },
    )
  }
  // 00412: إخراج من الخدمة / إعادة إليها
  const submitOutOfService = (e: React.FormEvent) => {
    e.preventDefault()
    if (!garageArchiveReasonSchema.safeParse(oosReason).success) return
    outOfService.mutate(
      { vehicleId: v.id, reason: oosReason.trim() },
      { onSuccess: () => setOosOpen(false) },
    )
  }
  const submitBackToService = (e: React.FormEvent) => {
    e.preventDefault()
    if (!garageArchiveReasonSchema.safeParse(backReason).success) return
    backToService.mutate(
      { vehicleId: v.id, reason: backReason.trim() },
      { onSuccess: () => setBackOpen(false) },
    )
  }
  const isOutOfService = Boolean(v.outOfServiceAt)
  return (
    <section className="space-y-5" dir="rtl" data-testid="vehicle-detail-page">
      <ExecPageHeader icon="truck" title={`ملف الآلية — ${v.vehicleName}`} subtitle={<>DB {v.dbNumber} · السائق: {v.driverName}{v.archivedAt ? ' · مؤرشفة' : ''}{isOutOfService ? ' · خارج الخدمة' : ''}</>} actions={
      <Link
        to={
          managementMode
            ? v.archivedAt
              ? '/ops-room/vehicles-archive'
              : '/ops-room/vehicles-database'
            : v.archivedAt
              ? '/central-garage/archive'
              : '/central-garage/vehicles-database'
        }
        className="inline-flex h-9 items-center gap-1 rounded-xl bg-white/10 px-3 text-xs font-black text-white ring-1 ring-white/25 hover:bg-white/20"
      >
        <ArrowRight size={15} />
        {v.archivedAt ? 'العودة إلى الأرشيف' : 'العودة إلى قاعدة الآليات'}
      </Link>
      } />
      {!managementMode && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          <b>بيانات الآلية للقراءة فقط</b>
          <p className="mt-1 text-xs">
            تُدار البيانات والإسنادات من غرفة العمليات، ويقتصر دور الكراج على إجراءات الانطلاق
            والعودة والخدمة التشغيلية.
          </p>
        </div>
      )}
      {inField && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800">
          الآلية في الميدان الآن؛ تغيير الإسناد والأرشفة مقفلان حتى تسجيل العودة.
        </div>
      )}
      {isOutOfService && (
        <div
          data-testid="vehicle-out-of-service-banner"
          className="rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm"
        >
          <b className="text-orange-900">هذه الآلية خارج الخدمة</b>
          <p className="mt-1 text-orange-800">
            السبب: {v.outOfServiceReason ?? 'غير مسجل'} · {arDate(v.outOfServiceAt!)}
          </p>
          <p className="mt-1 text-xs text-orange-700">
            سائقها محرَّر ويمكن إسناده إلى آلية أخرى. أعدها إلى الخدمة بعد إصلاحها.
          </p>
        </div>
      )}
      {v.archivedAt && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm">
          <b className="text-amber-900">هذه الآلية مؤرشفة</b>
          <p className="mt-1 text-amber-800">
            السبب: {v.archiveReason ?? 'غير مسجل'} · {arDate(v.archivedAt)}
          </p>
        </div>
      )}
      <article className="overflow-hidden rounded-3xl border bg-white shadow-xl">
        <div className="grid lg:grid-cols-[380px_1fr]">
          {/* 00410: بديل واضح بدل صورة مكسورة عند غياب الصورة */}
          <VehicleThumb
            imageUrl={v.imageUrl}
            imagePath={v.imagePath}
            name={v.vehicleName}
            className="h-72 w-full object-cover lg:h-full"
            iconSize={38}
            testId={`detail-thumb-${v.id}`}
          />
          <div className="p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-black text-cyan-800">
                  DB {v.dbNumber}
                </span>
                <h2 className="mt-3 text-2xl font-black text-slate-950">{v.vehicleName}</h2>
                <p className="mt-2 flex items-center gap-2 text-sm text-slate-600">
                  <UserRound size={17} />
                  {v.driverName}
                  {v.driverEmployeeId === null && (
                    <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-black text-amber-700" data-testid="driver-unlinked">
                      غير مرتبط بموظف
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {managementMode && !v.archivedAt && !inField && (
                  isOutOfService ? (
                    <button
                      data-testid="open-return-to-service"
                      onClick={() => {
                        setBackReason('')
                        setBackOpen(true)
                      }}
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-black text-white"
                    >
                      <Power size={15} />
                      إعادة للخدمة
                    </button>
                  ) : (
                    <button
                      data-testid="open-out-of-service"
                      title="تُعلن الآلية معطّلة ويُحرَّر سائقها بلا أرشفة"
                      onClick={() => {
                        setOosReason('')
                        setOosOpen(true)
                      }}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 text-xs font-black text-orange-800"
                    >
                      <PowerOff size={15} />
                      خارج الخدمة
                    </button>
                  )
                )}
                {managementMode &&
                  (v.archivedAt ? (
                    <button
                      data-testid="open-restore-vehicle"
                      onClick={() => {
                        setReason('')
                        setRestoreOpen(true)
                      }}
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-black text-white"
                    >
                      <RotateCcw size={15} />
                      استعادة الآلية
                    </button>
                  ) : (
                    <>
                      <button
                        data-testid="open-edit-vehicle"
                        onClick={() => setEditOpen(true)}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 text-xs font-black text-cyan-800"
                      >
                        <Pencil size={15} />
                        تعديل البيانات
                      </button>
                      <button
                        data-testid="detail-change-assignment"
                        disabled={inField}
                        title={inField ? 'سجّل عودة الآلية أولاً' : undefined}
                        onClick={() => setAssignOpen(true)}
                        className="h-10 rounded-xl bg-cyan-700 px-4 text-xs font-black text-white disabled:cursor-not-allowed disabled:bg-slate-300"
                      >
                        تغيير الانطلاقية
                      </button>
                      <button
                        data-testid="open-archive-vehicle"
                        disabled={inField}
                        title={inField ? 'لا يمكن أرشفة آلية في الميدان' : undefined}
                        onClick={() => {
                          setReason('')
                          setArchiveOpen(true)
                        }}
                        className="h-10 rounded-xl border border-red-200 bg-red-50 px-4 text-xs font-black text-red-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                      >
                        أرشفة
                      </button>
                    </>
                  ))}
              </div>
            </div>
            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <Info
                icon={<Hash />}
                label="نوع الآلية"
                value={GARAGE_VEHICLE_CATEGORY_LABELS[v.vehicleCategory] ?? 'أخرى'}
              />
              <Info
                icon={<ShieldCheck />}
                label="الملكية"
                value={GARAGE_OWNERSHIP_LABELS[v.ownershipType] ?? 'آلية ذاتية'}
              />
              <Info icon={<Hash />} label="رقم اللوحة" value={v.plateNumber} />
              <Info icon={<ShieldCheck />} label="رقم الشاصي" value={v.chassisNumber} />
              <Info
                icon={<MapPin />}
                label="موقع العمل"
                value={`${parentSectorTitle(v.parentSector)} · ${v.areaName}`}
              />
              <Info
                icon={<CalendarClock />}
                label="الشفت"
                value={shiftName(v.shift)}
              />
              {v.modelYear && (
                <Info icon={<CalendarClock />} label="سنة الصنع" value={String(v.modelYear)} />
              )}{' '}
              {v.vehicleColor && <Info icon={<Hash />} label="اللون" value={v.vehicleColor} />}{' '}
              {v.ownershipType === 'rented' && (
                <>
                  <Info icon={<UserRound />} label="الجهة المؤجرة" value={v.lessorName ?? '—'} />
                  <Info
                    icon={<Hash />}
                    label="عقد الإيجار"
                    value={v.rentalContractNo ?? 'غير مسجل'}
                  />
                  <Info
                    icon={<CalendarClock />}
                    label="مدة الإيجار"
                    value={`${v.rentalStartDate ?? '—'} — ${v.rentalEndDate ?? 'مفتوح'}`}
                  />
                </>
              )}{' '}
              {v.specifications && (
                <div className="sm:col-span-2">
                  <Info
                    icon={<ShieldCheck />}
                    label="المواصفات والملاحظات"
                    value={v.specifications}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </article>
      <ShiftDriversPanel vehicle={v} areas={areas.data ?? []} canManage={managementMode} />
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-3xl border bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 font-black text-slate-900">
            <UserRound className="text-cyan-700" />
            سجل الانطلاقية
          </h2>
          {history.isLoading ? (
            <LoadingSpinner label="" />
          ) : (
            <div className="mt-4 space-y-3">
              {history.data?.map((entry, index) => (
                <div
                  key={entry.id}
                  className={`rounded-2xl border p-4 ${index === 0 && entry.endsAt === null ? 'border-cyan-200 bg-cyan-50/50' : 'border-slate-200'}`}
                >
                  <div className="flex justify-between gap-3">
                    <b>{entry.driverName}</b>
                    {entry.endsAt === null && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        الحالي
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-slate-600">
                    {(areas.data ?? []).find((a) => a.id === entry.sectorId)?.name ??
                      `منطقة ${entry.sectorId}`}{' '}
                    ·{' '}
                    {shiftName(entry.shift)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    من {arDate(entry.startsAt)}
                    {entry.endsAt ? ` إلى ${arDate(entry.endsAt)}` : ''}
                  </p>
                  {entry.changeReason && (
                    <p className="mt-2 text-xs text-slate-500">السبب: {entry.changeReason}</p>
                  )}
                </div>
              ))}
              {!history.data?.length && (
                <p className="py-6 text-center text-sm text-slate-400">لا يوجد سجل</p>
              )}
            </div>
          )}
        </section>
        <section className="rounded-3xl border bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 font-black text-slate-900">
            <Droplets className="text-amber-700" />
            سجل التعبئة
          </h2>
          {movements.isLoading ? (
            <LoadingSpinner label="" />
          ) : (
            <div className="mt-4 space-y-3">
              {movements.data
                ?.filter((m) => m.movementType === 'vehicle_fill')
                .map((entry) => (
                  <div key={entry.id} className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex justify-between">
                      <b className="text-amber-800">
                        {Math.abs(entry.quantity)} {garageUnitLabel(entry.unit)}
                      </b>
                      <span className="text-[11px] text-slate-400">{arDate(entry.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{entry.tankName ?? 'خزان الكراج'}</p>
                    <p className="mt-2 text-xs text-slate-600">
                      الرصيد: {entry.quantityBefore} ← {entry.quantityAfter}{' '}
                      {garageUnitLabel(entry.unit)}
                    </p>
                    {entry.fuelType !== 'gas_oil' && (
                      <p className="mt-1 text-xs font-bold text-cyan-800">
                        الموعد التالي: {entry.nextRefillDate ?? 'غير محدد'}
                      </p>
                    )}
                  </div>
                ))}
              {!movements.data?.some((m) => m.movementType === 'vehicle_fill') && (
                <p className="py-6 text-center text-sm text-slate-400">لا توجد عمليات تعبئة</p>
              )}
            </div>
          )}
        </section>
      </div>
      {managementMode && assignOpen && (
        <AssignmentDialog
          vehicle={v}
          areas={areas.data ?? []}
          onClose={() => setAssignOpen(false)}
        />
      )}
      {managementMode && editOpen && (
        <EditVehicleDialog vehicle={v} onClose={() => setEditOpen(false)} />
      )}
      {managementMode && archiveOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="أرشفة الآلية"
        >
          <form
            onSubmit={submitArchive}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <Archive className="text-red-600" />
            <h2 className="mt-3 text-xl font-black">أرشفة الآلية</h2>
            <p className="mt-1 text-sm text-slate-500">لن تُحذف البيانات أو السجلات السابقة.</p>
            <textarea
              data-testid="archive-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-4 min-h-28 w-full rounded-xl border p-3 text-sm"
              placeholder="سبب الأرشفة (5 أحرف على الأقل)"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveOpen(false)}
                className="h-10 rounded-xl border px-4 font-bold"
              >
                إلغاء
              </button>
              <button
                data-testid="archive-submit"
                disabled={reason.trim().length < 5 || archive.isPending}
                className="h-10 rounded-xl bg-red-600 px-5 font-black text-white disabled:opacity-40"
              >
                تأكيد الأرشفة
              </button>
            </div>
          </form>
        </div>
      )}
      {managementMode && oosOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="إخراج الآلية من الخدمة"
        >
          <form onSubmit={submitOutOfService} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <PowerOff className="text-orange-700" />
            <h2 className="mt-3 text-xl font-black">إخراج الآلية من الخدمة</h2>
            <p className="mt-1 text-sm text-slate-500">
              تبقى الآلية في قاعدة الآليات ويُحفظ تاريخها، لكن سائقها يُحرَّر فوراً ويمكن إسناده
              إلى آلية أخرى. هذا ليس أرشفة — يمكنك إعادتها للخدمة في أي وقت.
            </p>
            <textarea
              data-testid="out-of-service-reason"
              value={oosReason}
              onChange={(e) => setOosReason(e.target.value)}
              className="mt-4 min-h-28 w-full rounded-xl border p-3 text-sm"
              placeholder="سبب الإخراج من الخدمة (5 أحرف على الأقل) — مثال: عطل في ناقل الحركة"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOosOpen(false)}
                className="h-10 rounded-xl border px-4 font-bold"
              >
                إلغاء
              </button>
              <button
                data-testid="out-of-service-submit"
                disabled={oosReason.trim().length < 5 || outOfService.isPending}
                className="h-10 rounded-xl bg-orange-600 px-5 font-black text-white disabled:opacity-40"
              >
                تأكيد الإخراج من الخدمة
              </button>
            </div>
          </form>
        </div>
      )}
      {managementMode && backOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="إعادة الآلية للخدمة"
        >
          <form onSubmit={submitBackToService} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <Power className="text-emerald-700" />
            <h2 className="mt-3 text-xl font-black">إعادة الآلية للخدمة</h2>
            <p className="mt-1 text-sm text-slate-500">
              تعود الآلية للعمل. لا يُسند لها سائق تلقائياً — أسند لها سائقاً من «تغيير الانطلاقية».
            </p>
            <textarea
              data-testid="return-to-service-reason"
              value={backReason}
              onChange={(e) => setBackReason(e.target.value)}
              className="mt-4 min-h-28 w-full rounded-xl border p-3 text-sm"
              placeholder="سبب الإعادة للخدمة (5 أحرف على الأقل) — مثال: أُصلح العطل"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBackOpen(false)}
                className="h-10 rounded-xl border px-4 font-bold"
              >
                إلغاء
              </button>
              <button
                data-testid="return-to-service-submit"
                disabled={backReason.trim().length < 5 || backToService.isPending}
                className="h-10 rounded-xl bg-emerald-700 px-5 font-black text-white disabled:opacity-40"
              >
                تأكيد الإعادة للخدمة
              </button>
            </div>
          </form>
        </div>
      )}
      {managementMode && restoreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="استعادة الآلية"
        >
          <form
            onSubmit={submitRestore}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <RotateCcw className="text-emerald-700" />
            <h2 className="mt-3 text-xl font-black">استعادة الآلية</h2>
            <p className="mt-1 text-sm text-slate-500">
              ستُعاد إلى قاعدة الآليات وتُنشأ انطلاقة فعالة جديدة مع الاحتفاظ بالسجل السابق.
            </p>
            <textarea
              data-testid="restore-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-4 min-h-28 w-full rounded-xl border p-3 text-sm"
              placeholder="سبب الاستعادة (5 أحرف على الأقل)"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreOpen(false)}
                className="h-10 rounded-xl border px-4 font-bold"
              >
                إلغاء
              </button>
              <button
                data-testid="restore-submit"
                disabled={reason.trim().length < 5 || restore.isPending}
                className="h-10 rounded-xl bg-emerald-700 px-5 font-black text-white disabled:opacity-40"
              >
                تأكيد الاستعادة
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
function Info({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3">
      <span className="text-cyan-700 [&>svg]:size-5">{icon}</span>
      <div>
        <p className="text-[11px] text-slate-400">{label}</p>
        <p className="text-sm font-black text-slate-800">{value}</p>
      </div>
    </div>
  )
}
