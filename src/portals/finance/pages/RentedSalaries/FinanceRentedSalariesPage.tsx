/**
 * المالية — رواتب الآليات المؤجرة (20261203000100–000820)
 *
 * ⓪ أسعار الشحنة/الوردية: كل رقم هنا يُدخل من هذه الصفحة ولا يوجد أي مبلغ مكتوب في الكود.
 *    السعر يسري من الشهر المختار، ولا يمسّ الشهور الماضية (السعر الفعّال لأول الشهر).
 * ① تحديد أجر كل سائق بأربعة أوضاع:
 *    شهري · يومي · بالشحنة · بالوردية.
 *    في وضع الشحنة/الوردية: ترك المبلغ صفراً يعني «استخدم سعر المالية العام».
 * ② الكشف: الشحنات · الورديات · السعر المستخدم · الأساسي · الغياب · الضريبة · الصافي.
 * ③ الصرف بعد اعتماد معاون المدير المفوض.
 * ④ تصدير Excel احترافي.
 *
 * الحساب:
 *   شهري  ⇒ الأساسي = الراتب × (أيام الحضور ÷ أيام الشهر)
 *   يومي  ⇒ الأساسي = الأجر اليومي × أيام الحضور
 *   ومتى حُدّد للآلية أجر يومي في قسم «الأجر اليومي للآليات» (20261203000840) فهو الأساس
 *   مهما كان الوضع، ويُحسب بأيام الحضور فقط — عدد زيارات المحطة لا يزيده ولا ينقصه.
 *   شحنة  ⇒ الأساسي = calc(عدد الشحنات، سعر الشحنة، سعر الإضافية، المجاني، الأرضية)
 *   وردية ⇒ الأساسي = calc(عدد الورديات، سعر الوردية، …)
 *   calc: تُطرح الشحنات المجانية، الأولى بالسعر الأساسي، وما زاد بسعر الإضافية، ثم الأرضية.
 */
import { useMemo, useState } from 'react'
import { CheckCircle2, Coins, Download, RefreshCw, Save, Wallet } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
import { EmptyState } from '@components/feedback/EmptyState'
import { Button } from '@components/ui'
import {
  useClearRentedVehicleRate,
  usePayRentedMonth,
  useRentedPayroll,
  useRentedRates,
  useRentedVehicleRates,
  useSaveRentedRates,
  useSaveRentedSalary,
  useSaveRentedVehicleRate,
  useSyncRentedStation,
} from '@features/rented-vehicles/hooks'
import { downloadRentedPayrollExcel } from '@features/rented-vehicles/excel'
import {
  groupRentedFixedTaxConflicts,
  hasDriverMonthlyFixedTaxPolicy,
} from '@features/rented-vehicles/fixed-tax-conflicts'
import { useCanCall } from '@features/permissions/my-permissions'
import type {
  RentedSalaryMode,
  RentedSettlementRow,
  RentedVehicleRateRow,
} from '@sdk/rented-vehicles.sdk'

const input =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none'
const btnLight =
  'inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-50'
const money = (n: number | null | undefined) =>
  Number(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num = (s: string) => (s.trim() === '' ? null : Number(s))

const baghdadYm = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Baghdad' }).slice(0, 7)
const lastClosedYm = () => {
  const parts = baghdadYm().split('-')
  const y = Number(parts[0])
  const m = Number(parts[1])
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}
const monthStart = (ym: string) => `${ym}-01`
const monthEnd = (ym: string) => {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7))
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${ym}-${String(last).padStart(2, '0')}`
}

const MODE_LABEL: Record<RentedSalaryMode, string> = {
  monthly: 'شهري',
  daily: 'يومي',
  per_shipment: 'بالشحنة',
  per_shift: 'بالوردية',
}

/** حقول الأسعار — مفاتيحها تطابق RentedRatesInput */
type RateForm = {
  shipmentPrice: string
  extraShipmentPrice: string
  freeShipments: string
  shipmentMinimum: string
  shiftPrice: string
  extraShiftPrice: string
  freeShifts: string
  shiftMinimum: string
  note: string
}
const emptyRate: RateForm = {
  shipmentPrice: '',
  extraShipmentPrice: '',
  freeShipments: '0',
  shipmentMinimum: '0',
  shiftPrice: '',
  extraShiftPrice: '',
  freeShifts: '0',
  shiftMinimum: '0',
  note: '',
}

export default function FinanceRentedSalariesPage() {
  const [month, setMonth] = useState(lastClosedYm())
  const q = useRentedPayroll(month)
  const rates = useRentedRates()
  const vehicleRates = useRentedVehicleRates()
  const saveSalary = useSaveRentedSalary()
  const payMonth = usePayRentedMonth()
  const saveRates = useSaveRentedRates()
  const saveVehicleRate = useSaveRentedVehicleRate()
  const clearVehicleRate = useClearRentedVehicleRate()
  const syncStation = useSyncRentedStation()

  // 00350-D: تعطيل أزرار الكتابة حسب الصلاحية قبل النقر
  const canSaveSalary = useCanCall('rented_salary_save')
  const canPay = useCanCall('rented_month_pay')
  const canSaveRates = useCanCall('rented_rates_save')
  const canSaveVehicleRate = useCanCall('rented_vehicle_rate_save')
  const canClearVehicleRate = useCanCall('rented_vehicle_rate_clear')

  const [editing, setEditing] = useState<RentedSettlementRow | null>(null)
  const [mode, setMode] = useState<RentedSalaryMode>('monthly')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')

  const [showRates, setShowRates] = useState(false)
  const [rateForm, setRateForm] = useState<RateForm>(emptyRate)
  const [rateMonth, setRateMonth] = useState(month)
  const [override, setOverride] = useState<RentedVehicleRateRow | null>(null)
  const [ovForm, setOvForm] = useState<RateForm>(emptyRate)

  const d = q.data
  const rows = d?.rows ?? []
  const status = d?.status ?? 'draft'
  const totals = useMemo(
    () => d?.totals ?? { base: 0, absence: 0, tax: 0, net: 0, drivers: 0, rows_with_salary: 0 },
    [d],
  )
  const missingSalary = rows.filter((r) => !r.has_salary && r.present_days > 0).length
  const rowsWithoutTaxRule = rows.filter((r) => r.has_salary && !r.tax_set).length
  const fixedTaxOnceEnabled = hasDriverMonthlyFixedTaxPolicy(d)
  const fixedTaxConflicts = useMemo(
    () => (fixedTaxOnceEnabled ? groupRentedFixedTaxConflicts(d?.rows ?? []) : []),
    [d?.rows, fixedTaxOnceEnabled],
  )

  /** السعر الفعّال للشهر المعروض — للعرض فقط، الحساب في القاعدة */
  const activeRate = useMemo(() => {
    const list = rates.data ?? []
    return list.find((r) => r.effective_from <= monthStart(month)) ?? null
  }, [rates.data, month])

  const open = (r: RentedSettlementRow) => {
    setEditing(r)
    setMode(r.salary_mode ?? 'monthly')
    setAmount(
      String(r.monthly_amount || r.daily_amount || r.shipment_amount || r.shift_amount || ''),
    )
    setNote('')
  }

  const submit = async () => {
    if (!editing) return
    const v = Number(amount || 0)
    const piece = mode === 'per_shipment' || mode === 'per_shift'
    if (!Number.isFinite(v) || v < 0 || (!piece && v <= 0)) {
      window.alert('المبلغ غير صالح — للشهري واليومي يجب أن يكون أكبر من صفر')
      return
    }
    try {
      await saveSalary.mutateAsync({
        driverId: editing.driver_external_id,
        vehicleId: editing.vehicle_id,
        month: monthStart(month),
        mode,
        amount: v,
        note: note.trim() || null,
      })
      setEditing(null)
    } catch {
      /* toast */
    }
  }

  const loadRateInto = (setter: (f: RateForm) => void, src: Record<string, unknown> | null) => {
    if (!src) return setter(emptyRate)
    const s = (k: string) => (src[k] === null || src[k] === undefined ? '' : String(src[k]))
    setter({
      shipmentPrice: s('shipment_price'),
      extraShipmentPrice: s('extra_shipment_price'),
      freeShipments: s('free_shipments') || '0',
      shipmentMinimum: s('shipment_minimum') || '0',
      shiftPrice: s('shift_price'),
      extraShiftPrice: s('extra_shift_price'),
      freeShifts: s('free_shifts') || '0',
      shiftMinimum: s('shift_minimum') || '0',
      note: s('note'),
    })
  }

  const ratePayload = (f: RateForm) => ({
    shipmentPrice: Number(f.shipmentPrice || 0),
    extraShipmentPrice: num(f.extraShipmentPrice),
    freeShipments: Number(f.freeShipments || 0),
    shipmentMinimum: Number(f.shipmentMinimum || 0),
    shiftPrice: Number(f.shiftPrice || 0),
    extraShiftPrice: num(f.extraShiftPrice),
    freeShifts: Number(f.freeShifts || 0),
    shiftMinimum: Number(f.shiftMinimum || 0),
    note: f.note.trim() || null,
  })

  const submitRates = async () => {
    const v = ratePayload(rateForm)
    if (v.shipmentPrice <= 0 && v.shiftPrice <= 0) {
      window.alert('أدخل سعر الشحنة أو سعر الوردية على الأقل')
      return
    }
    try {
      await saveRates.mutateAsync({ effectiveFrom: monthStart(rateMonth), ...v })
    } catch {
      /* toast */
    }
  }

  const submitOverride = async () => {
    if (!override) return
    const v = ratePayload(ovForm)
    try {
      await saveVehicleRate.mutateAsync({
        vehicleId: override.vehicle_id,
        // الحقل الفارغ = اتبع السعر العام، فلا نرسل صفراً مكانه
        shipmentPrice: ovForm.shipmentPrice.trim() === '' ? undefined : v.shipmentPrice,
        extraShipmentPrice: v.extraShipmentPrice,
        freeShipments: ovForm.freeShipments.trim() === '' ? undefined : v.freeShipments,
        shipmentMinimum: ovForm.shipmentMinimum.trim() === '' ? undefined : v.shipmentMinimum,
        shiftPrice: ovForm.shiftPrice.trim() === '' ? undefined : v.shiftPrice,
        extraShiftPrice: v.extraShiftPrice,
        freeShifts: ovForm.freeShifts.trim() === '' ? undefined : v.freeShifts,
        shiftMinimum: ovForm.shiftMinimum.trim() === '' ? undefined : v.shiftMinimum,
        note: v.note,
      })
      setOverride(null)
    } catch {
      /* toast */
    }
  }

  const clearOverride = async () => {
    if (!override) return
    const why = window.prompt('سبب إلغاء تجاوز السعر (٣ أحرف على الأقل):') ?? ''
    if (why.trim().length < 3) return
    try {
      await clearVehicleRate.mutateAsync({ vehicleId: override.vehicle_id, reason: why.trim() })
      setOverride(null)
    } catch {
      /* toast */
    }
  }

  const sync = async () => {
    try {
      await syncStation.mutateAsync({ from: monthStart(month), to: monthEnd(month) })
    } catch {
      /* toast */
    }
  }

  const pay = async () => {
    if (status !== 'deputy_approved') {
      window.alert('لا صرف قبل اعتماد معاون المدير المفوض')
      return
    }
    if (missingSalary > 0) {
      window.alert(`سائقون لهم حضور بلا راتب: ${missingSalary}`)
      return
    }
    if (fixedTaxConflicts.length > 0) {
      window.alert(
        'تختلف مبالغ الضريبة الثابتة لبعض السائقين؛ وحّدها أو ألغِ الإعداد الزائد قبل الصرف',
      )
      return
    }
    const why = window.prompt('ملاحظة الصرف (اختياري):') ?? ''
    try {
      await payMonth.mutateAsync({ month: d?.month ?? monthStart(month), note: why.trim() || null })
    } catch {
      /* toast */
    }
  }

  const pieceTotal = rows.reduce((a, r) => a + Number(r.piece_amount ?? 0), 0)

  return (
    <section dir="rtl" className="space-y-4" data-testid="finance-rented-salaries-page">
      <ExecPageHeader
        icon="wallet"
        title="رواتب الآليات المؤجرة"
        subtitle="كل زيارة مكتملة الوزن = شحنة. الأسعار تُدخل هنا وتُعدَّل هنا. أربعة أوضاع أجر: شهري · يومي · بالشحنة · بالوردية."
        stats={[
          { label: 'سائقون', value: rows.length, tone: 'plain', testId: 'frs-st-drivers' },
          {
            label: 'بلا راتب',
            value: missingSalary,
            tone: missingSalary > 0 ? 'red' : 'plain',
            testId: 'frs-st-missing',
          },
          {
            label: 'مستحق الشحنات',
            value: money(pieceTotal),
            tone: 'plain',
            testId: 'frs-st-piece',
          },
          { label: 'صافي المستحق', value: money(totals.net), tone: 'green', testId: 'frs-st-net' },
        ]}
      />

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-bold text-slate-600">
          الشهر
          <input
            aria-label="الشهر"
            type="month"
            className={`${input} max-w-44`}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            data-testid="frs-month"
          />
        </label>
        <button
          type="button"
          className={btnLight}
          data-testid="frs-rates-toggle"
          aria-expanded={showRates}
          onClick={() => {
            setShowRates((s) => !s)
            setRateMonth(month)
            if (!showRates)
              loadRateInto(setRateForm, activeRate as unknown as Record<string, unknown>)
          }}
        >
          <Coins size={14} /> أسعار الشحنات
        </button>
        <button
          type="button"
          className={btnLight}
          data-testid="frs-sync"
          disabled={syncStation.isPending || !canSaveSalary.allowed}
          title="يعيد قراءة الشحنات من المحطة التحويلية، ولا يمسّ الأيام المعدَّلة يدوياً"
          onClick={() => void sync()}
        >
          <RefreshCw size={14} /> مزامنة الشحنات من المحطة
        </button>
        <span className="grow" />
        {d && (
          <span
            className={`rounded-lg px-2 py-1 text-[11px] font-black ${
              status === 'deputy_approved'
                ? 'bg-emerald-100 text-emerald-800'
                : status === 'finance_paid'
                  ? 'bg-sky-100 text-sky-800'
                  : status === 'rejected'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-slate-100 text-slate-600'
            }`}
            data-testid="frs-status"
          >
            {status === 'deputy_approved'
              ? 'معتمد — جاهز للصرف'
              : status === 'finance_paid'
                ? 'مدفوع'
                : status === 'rejected'
                  ? 'مرفوض من المعاون'
                  : 'بانتظار إرسال غرفة العمليات واعتماد المعاون'}
          </span>
        )}
        <button
          type="button"
          className={btnLight}
          data-testid="frs-export"
          disabled={!d || rows.length === 0}
          onClick={() => d && void downloadRentedPayrollExcel(d)}
        >
          <Download size={14} /> تصدير Excel
        </button>
        <Button
          data-testid="frs-pay"
          disabled={
            !d ||
            rows.length === 0 ||
            status !== 'deputy_approved' ||
            payMonth.isPending ||
            fixedTaxConflicts.length > 0 ||
            !canPay.allowed
          }
          title={
            fixedTaxConflicts.length > 0 ? 'وحّد مبالغ الضريبة الثابتة قبل الصرف' : canPay.title
          }
          onClick={() => void pay()}
        >
          <CheckCircle2 size={14} /> صرف وإغلاق الشهر
        </Button>
      </div>

      {/* ══ ⓪ أسعار الشحنات — المصدر الوحيد للسعر ══ */}
      {showRates && (
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50 p-3"
          data-testid="frs-rates-card"
        >
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-xs font-black text-slate-800">أسعار الشحنات والورديات</p>
            {activeRate && (
              <span className="rounded-lg bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">
                النافذ حالياً ({activeRate.effective_from.slice(0, 7)}): شحنة{' '}
                {money(activeRate.shipment_price)} · وردية {money(activeRate.shift_price)}
              </span>
            )}
            <span className="grow" />
            <label className="text-[11px] font-bold text-slate-600">
              يسري من
              <input
                aria-label="شهر سريان السعر"
                type="month"
                className={`${input} max-w-40`}
                value={rateMonth}
                onChange={(e) => setRateMonth(e.target.value)}
                data-testid="frs-rate-month"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <label className="text-[10px] font-bold text-slate-600">
              سعر الشحنة (د.ع)
              <input
                aria-label="سعر الشحنة"
                className={input}
                inputMode="decimal"
                value={rateForm.shipmentPrice}
                onChange={(e) => setRateForm({ ...rateForm, shipmentPrice: e.target.value })}
                data-testid="frs-rate-shipment"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              سعر الشحنة الزائدة
              <input
                aria-label="سعر الشحنة الزائدة"
                className={input}
                inputMode="decimal"
                placeholder="اتركه فارغاً = نفس سعر الشحنة"
                value={rateForm.extraShipmentPrice}
                onChange={(e) => setRateForm({ ...rateForm, extraShipmentPrice: e.target.value })}
                data-testid="frs-rate-shipment-extra"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              شحنات مجانية
              <input
                aria-label="شحنات مجانية"
                className={input}
                inputMode="numeric"
                value={rateForm.freeShipments}
                onChange={(e) => setRateForm({ ...rateForm, freeShipments: e.target.value })}
                data-testid="frs-rate-free"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              أرضية المستحق
              <input
                aria-label="أرضية المستحق"
                className={input}
                inputMode="decimal"
                value={rateForm.shipmentMinimum}
                onChange={(e) => setRateForm({ ...rateForm, shipmentMinimum: e.target.value })}
                data-testid="frs-rate-min"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              سعر الوردية (د.ع)
              <input
                aria-label="سعر الوردية"
                className={input}
                inputMode="decimal"
                value={rateForm.shiftPrice}
                onChange={(e) => setRateForm({ ...rateForm, shiftPrice: e.target.value })}
                data-testid="frs-rate-shift"
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              سعر الوردية الزائدة
              <input
                aria-label="سعر الوردية الزائدة"
                className={input}
                inputMode="decimal"
                placeholder="فارغ = نفس سعر الوردية"
                value={rateForm.extraShiftPrice}
                onChange={(e) => setRateForm({ ...rateForm, extraShiftPrice: e.target.value })}
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              ورديات مجانية
              <input
                aria-label="ورديات مجانية"
                className={input}
                inputMode="numeric"
                value={rateForm.freeShifts}
                onChange={(e) => setRateForm({ ...rateForm, freeShifts: e.target.value })}
              />
            </label>
            <label className="text-[10px] font-bold text-slate-600">
              أرضية الوردية
              <input
                aria-label="أرضية الوردية"
                className={input}
                inputMode="decimal"
                value={rateForm.shiftMinimum}
                onChange={(e) => setRateForm({ ...rateForm, shiftMinimum: e.target.value })}
              />
            </label>
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="grow text-[10px] font-bold text-slate-600">
              ملاحظة
              <input
                aria-label="ملاحظة السعر"
                className={input}
                value={rateForm.note}
                onChange={(e) => setRateForm({ ...rateForm, note: e.target.value })}
              />
            </label>
            <Button
              data-testid="frs-rate-save"
              onClick={() => void submitRates()}
              disabled={saveRates.isPending || !canSaveRates.allowed}
              title={canSaveRates.title}
            >
              <Save size={14} /> حفظ السعر
            </Button>
          </div>
          <p className="mt-2 text-[10px] font-bold text-slate-500">
            السعر يسري من الشهر المختار وما بعده، ولا يغيّر شهراً ماضياً. مثال: شحنتان بسعر 25,000 =
            50,000. «شحنات مجانية = 2» يعني أن أول شحنتين بلا أجر.
          </p>

          {/* أسعار الوحدة لآلية واحدة — الشحنة/الوردية. الأجر اليومي انتقل لقسمه المستقل. */}
          <div className="mt-3 border-t border-amber-200 pt-2">
            <p className="mb-1 text-[11px] font-black text-slate-700">
              سعر الشحنة/الوردية لآلية واحدة (اختياري)
            </p>
            {(vehicleRates.data ?? []).length === 0 ? (
              <p className="text-[10px] font-bold text-slate-500">
                لا آليات مؤجرة مسجَّلة بعد — تُضاف الآليات من إعدادات الآليات.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1">
                {(vehicleRates.data ?? []).map((v) => (
                  <button
                    key={v.vehicle_id}
                    type="button"
                    className={`${btnLight} ${v.is_overridden ? 'border-amber-400 bg-amber-100' : ''}`}
                    data-testid={`frs-vrate-${v.db_number}`}
                    onClick={() => {
                      setOverride(v)
                      loadRateInto(setOvForm, v as unknown as Record<string, unknown>)
                    }}
                  >
                    {v.db_number}
                    {v.is_overridden ? ` · ${money(v.shipment_price)}` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* لوحة تجاوز سعر آلية */}
      {override && (
        <div
          className="rounded-2xl border border-amber-300 bg-white p-3"
          data-testid="frs-vrate-panel"
        >
          <p className="mb-2 text-xs font-black text-slate-800">
            سعر خاص: {override.db_number} — {override.vehicle_name}
          </p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {(
              [
                ['shipmentPrice', 'سعر الشحنة'],
                ['extraShipmentPrice', 'سعر الشحنة الزائدة'],
                ['freeShipments', 'شحنات مجانية'],
                ['shipmentMinimum', 'أرضية الشحنة'],
                ['shiftPrice', 'سعر الوردية'],
                ['extraShiftPrice', 'سعر الوردية الزائدة'],
                ['freeShifts', 'ورديات مجانية'],
                ['shiftMinimum', 'أرضية الوردية'],
              ] as Array<[keyof RateForm, string]>
            ).map(([k, label]) => (
              <label key={k} className="text-[10px] font-bold text-slate-600">
                {label}
                <input
                  aria-label={label}
                  className={input}
                  inputMode="decimal"
                  placeholder="فارغ = السعر العام"
                  value={ovForm[k]}
                  onChange={(e) => setOvForm({ ...ovForm, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              data-testid="frs-vrate-save"
              onClick={() => void submitOverride()}
              disabled={saveVehicleRate.isPending || !canSaveVehicleRate.allowed}
              title={canSaveVehicleRate.title}
            >
              <Save size={14} /> حفظ السعر
            </Button>
            <button
              type="button"
              className={btnLight}
              data-testid="frs-vrate-clear"
              disabled={
                !override.is_overridden ||
                clearVehicleRate.isPending ||
                !canClearVehicleRate.allowed
              }
              title={canClearVehicleRate.title}
              onClick={() => void clearOverride()}
            >
              إلغاء السعر الخاص (رجوع للسعر العام)
            </button>
            <button type="button" className={btnLight} onClick={() => setOverride(null)}>
              إغلاق
            </button>
          </div>
        </div>
      )}

      {q.isLoading && <LoadingSpinner />}
      {!q.isLoading && rows.length === 0 && (
        <EmptyState
          title="لا مستحقات لهذا الشهر"
          hint="تظهر المستحقات بعد تسجيل انطلاقات لآليات مؤجرة في هذا الشهر."
        />
      )}

      {missingSalary > 0 && (
        <p
          className="rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700"
          data-testid="frs-warn-missing"
        >
          {missingSalary} سائقاً لهم حضور بلا راتب محدَّد — حدّد رواتبهم كي يُسمح بالصرف.
        </p>
      )}
      {rowsWithoutTaxRule > 0 && (
        <p
          className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-800"
          data-testid="frs-warn-tax"
        >
          {rowsWithoutTaxRule} سطر آلية بلا إعداد ضريبة خاص.
          {fixedTaxOnceEnabled
            ? ' يظل أي مبلغ ثابت مضبوط على آلية أخرى محسوباً مرة واحدة على مستوى السائق.'
            : ' تحقّق من إعدادات الضرائب على بقية الآليات؛ قاعدة البيانات لم تُفعّل الخصم الموحد بعد.'}
        </p>
      )}
      {fixedTaxConflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-900"
          data-testid="frs-tax-conflict"
        >
          <p>
            تعذّر صرف الشهر: مبالغ الضريبة الثابتة متعارضة للسائقين التاليين. وحّدها أو ألغِ الإعداد
            الزائد من إعدادات المعاون؛ لن يُحتسب لهم مبلغ ثابت حتى الحل.
          </p>
          <ul className="mt-1 list-inside list-disc">
            {fixedTaxConflicts.map((conflict) => (
              <li key={conflict.driver_external_id}>
                {conflict.driver_name}: {conflict.fixed_tax_values.map(money).join(' و ')} د.ع
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[10px] font-bold text-slate-500" data-testid="frs-fixed-tax-note">
        {fixedTaxOnceEnabled
          ? 'مبلغ الضريبة الثابت يُحسم مرة واحدة شهرياً على مستوى السائق، وقد يوزّع على أسطر الآليات في الكشف. النسبة المئوية تبقى محسوبة على كل آلية.'
          : 'قاعدة البيانات الحالية تحتسب الضريبة الثابتة بحسب إعداد كل آلية؛ توحيد الخصم مرة واحدة ينتظر تطبيق ترحيل قاعدة البيانات.'}
      </p>

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[1150px] text-xs" data-testid="frs-table">
            <thead>
              <tr className="bg-slate-950 text-white">
                {[
                  'السائق',
                  'الآلية',
                  'حاضر',
                  'غائب',
                  'شحنات',
                  'ورديات',
                  'نوع الأجر',
                  'السعر',
                  'الأساسي',
                  'خصم الغياب',
                  'الضريبة',
                  'الصافي',
                  '',
                ].map((h) => (
                  <th key={h} className="whitespace-nowrap px-2 py-2 font-black">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={`${r.driver_external_id}:${r.vehicle_id}`}
                  className={`border-t border-slate-100 text-center ${!r.has_salary ? 'bg-rose-50' : ''}`}
                >
                  <td className="px-2 py-1.5 text-right">
                    <div className="font-black text-slate-900">{r.driver_name}</div>
                    <div className="text-[10px] text-slate-500">{r.contractor_name}</div>
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-[11px] text-slate-600">
                    {r.db_number}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums text-emerald-700">{r.present_days}</td>
                  <td className="px-2 py-1.5 tabular-nums text-rose-700">{r.absent_days}</td>
                  <td
                    className="px-2 py-1.5 tabular-nums font-bold text-sky-800"
                    data-testid={`frs-shipments-${r.driver_external_id}`}
                  >
                    {money(r.shipments_counted)}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums font-bold text-violet-800">
                    {money(r.shifts_counted)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-[11px] font-bold text-slate-600">
                    {r.salary_mode ? MODE_LABEL[r.salary_mode] : '— بلا راتب —'}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-[11px] tabular-nums text-slate-600">
                    {r.salary_mode === 'per_shipment'
                      ? money(r.shipment_price)
                      : r.salary_mode === 'per_shift'
                        ? money(r.shift_price)
                        : '—'}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums">{money(r.base_amount)}</td>
                  <td className="px-2 py-1.5 tabular-nums text-rose-700">
                    {money(r.absence_deduction)}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums text-amber-700">{money(r.tax_amount)}</td>
                  <td className="px-2 py-1.5 font-black tabular-nums text-slate-900">
                    {money(r.net_amount)}
                  </td>
                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      className={btnLight}
                      data-testid={`frs-edit-${r.driver_external_id}`}
                      disabled={status === 'finance_paid' || !canSaveSalary.allowed}
                      title={canSaveSalary.title}
                      onClick={() => open(r)}
                    >
                      <Wallet size={12} /> {r.has_salary ? 'تعديل' : 'تحديد'}
                    </button>
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-300 bg-slate-50 font-black">
                <td className="px-2 py-2 text-right" colSpan={4}>
                  المجموع
                </td>
                <td className="px-2 py-2 tabular-nums">
                  {money(rows.reduce((a, r) => a + Number(r.shipments_counted ?? 0), 0))}
                </td>
                <td className="px-2 py-2 tabular-nums">
                  {money(rows.reduce((a, r) => a + Number(r.shifts_counted ?? 0), 0))}
                </td>
                <td />
                <td />
                <td className="px-2 py-2 tabular-nums">{money(totals.base)}</td>
                <td className="px-2 py-2 tabular-nums text-rose-700">{money(totals.absence)}</td>
                <td className="px-2 py-2 tabular-nums text-amber-700">{money(totals.tax)}</td>
                <td className="px-2 py-2 tabular-nums">{money(totals.net)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3" data-testid="frs-panel">
          <p className="mb-2 text-xs font-black text-slate-800">
            راتب {editing.driver_name} — {editing.db_number}
            <span className="mr-2 text-[10px] font-bold text-slate-500">
              (شحنات الشهر: {money(editing.shipments_counted)} · ورديات:{' '}
              {money(editing.shifts_counted)})
            </span>
            {editing.daily_rate !== null && editing.daily_rate !== undefined && (
              <span
                className="mr-2 rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                data-testid="frs-daily-rate-note"
              >
                الأجر اليومي المحتسب {money(editing.daily_rate)} · من {editing.day_rate_from ?? '—'}{' '}
                · {money(editing.present_days_for_day_rate)} يوم حضور — الزيارات لا تزيده ولا تنقصه
              </span>
            )}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <select
              aria-label="نوع الأجر"
              className={`${input} max-w-48`}
              value={mode}
              data-testid="frs-mode"
              onChange={(e) => setMode(e.target.value as RentedSalaryMode)}
            >
              <option value="monthly">أجر شهري</option>
              <option value="daily">أجر يومي</option>
              <option value="per_shipment">أجر بالشحنة</option>
              <option value="per_shift">أجر بالوردية</option>
            </select>
            <label className="text-[11px] font-bold text-slate-600">
              {mode === 'monthly'
                ? 'الراتب الشهري (د.ع)'
                : mode === 'daily'
                  ? 'الأجر اليومي (د.ع)'
                  : mode === 'per_shipment'
                    ? 'سعر الشحنة الخاص (0 = سعر المالية)'
                    : 'سعر الوردية الخاص (0 = سعر المالية)'}
              <input
                aria-label="المبلغ"
                className={input}
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                data-testid="frs-amount"
              />
            </label>
            <label className="text-[11px] font-bold text-slate-600">
              ملاحظة
              <input
                aria-label="ملاحظة"
                className={`${input} max-w-sm`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <Button
              onClick={() => void submit()}
              disabled={saveSalary.isPending || !canSaveSalary.allowed}
              title={canSaveSalary.title}
              data-testid="frs-save"
            >
              حفظ
            </Button>
            <button type="button" className={btnLight} onClick={() => setEditing(null)}>
              إلغاء
            </button>
          </div>
          <p className="mt-2 text-[10px] font-bold text-slate-500">
            شهري: الراتب × (أيام الحضور ÷ أيام الشهر) · يومي: الأجر × أيام الحضور ·
            بالشحنة/بالوردية: العدد المحتسب من المحطة × السعر (صفر = السعر العام أعلاه). الغياب لا
            يُخصم في وضعي الشحنة والوردية لأن الأجر يكون عمّا وُجد فعلاً.
          </p>
        </div>
      )}
    </section>
  )
}
