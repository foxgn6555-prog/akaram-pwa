/**
 * المالية — الأجر اليومي للآليات المؤجرة (20261203000840/843)
 *
 * طلب المستخدم بالحرف:
 *   «الأجر اليومي للآلية أريده قابلاً للتخصيص — كل آلية نحدد أجرها اليومي، وليس أجراً ثابتاً للجميع.
 *    لا نحتاج موضوع الشحنات بل سيكون حسب الشفت.»
 *   «الأجر يتغيّر بوقت ولا يغيّر شهراً ماضياً.»
 *
 * القاعدة التي تُطبَّق في القاعدة (لا في الواجهة):
 *   الأساسي = الأجر اليومي × أيام الحضور.
 *   عدد الزيارات للمحطة **لا يزيد ولا ينقص** — آلية زارت مرة واحدة يوماً واحداً تُدفع أجراً كاملاً.
 *   الشفت (مرن صباحي 5ص→5م · مرن مسائي 5م→5ص) يحدّد اليوم، لا عدد الورديات: اليوم = وردية واحدة.
 *
 * 20261203000843: الأجر **سجل تاريخي** لا صف واحد. رفع الأجر بتاريخ سريان جديد يضيف سطراً
 * ولا يمحو السعر السابق، فيبقى كشف الشهر الماضي على سعره.
 */
import { useMemo, useState } from 'react'
import { Coins, Eraser, History, Save } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
import { EmptyState } from '@components/feedback/EmptyState'
import { Button } from '@components/ui'
import {
  useClearRentedDailyRate,
  useRentedDailyRates,
  useRentedVehicleRates,
  useSaveRentedDailyRate,
} from '@features/rented-vehicles/hooks'
import { useShiftOptions } from '@features/hr-shifts/hooks'
import { useCanCall } from '@features/permissions/my-permissions'
import type { RentedDailyRateRow } from '@sdk/rented-vehicles.sdk'

const input =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none'
const money = (n: number | null | undefined) =>
  Number(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** اليوم في بغداد بصيغة YYYY-MM-DD (لا نستخدم toISOString لأنها UTC) */
const baghdadDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Baghdad' })

/**
 * الشفتات من `hr_shifts` حيّاً (00320 — المصدر الوحيد في المنصة).
 * كان هنا قاموس ثابت؛ صار النافذة تُقرأ من الجدول كي لا تنحرف الشاشة عن التعريف المعتمد
 * (صباحي 05:00→17:00 · مسائي 17:00→05:00). الحساب لا يعتمد عليها — اليوم = وردية واحدة.
 */
const hhmm = (t: string | null | undefined) => (t ?? '').slice(0, 5)

type Draft = { amount: string; from: string; note: string }
type VehicleRow = { vehicle_id: string; db_number: string; rates: RentedDailyRateRow[] }

export default function FinanceRentedDailyRatesPage() {
  // الأجور من السجل التاريخي، والآليات من قائمتها (لتظهر الآليات بلا أجر أيضاً)
  const vehicles = useRentedVehicleRates()
  const history = useRentedDailyRates()
  const saveRate = useSaveRentedDailyRate()
  const clearRate = useClearRentedDailyRate()
  // الشفتات المرنة كما هي معرَّفة في الموارد البشرية الآن
  const shiftOptions = useShiftOptions()
  const shifts = useMemo(
    () =>
      (shiftOptions.data ?? [])
        .filter((o) => o.is_active)
        .map((o) => ({
          key: o.code,
          label: o.name,
          window: `${hhmm(o.start_time)} ← ${hhmm(o.end_time)}${
            hhmm(o.end_time) <= hhmm(o.start_time) ? ' من الغد' : ''
          }`,
        })),
    [shiftOptions.data],
  )

  // 00350-D: تعطيل الأزرار قبل النقر عند غياب الصلاحية
  const canSave = useCanCall('rented_daily_rate_save')
  const canClear = useCanCall('rented_daily_rate_clear')

  const [draft, setDraft] = useState<Record<string, Draft>>({})
  const [openHistory, setOpenHistory] = useState<Record<string, boolean>>({})

  /**
   * صف واحد لكل آلية، مع أسطر سجلها مرتّبة تنازلياً بتاريخ السريان.
   * السطر الأول (إن وُجد) هو الأجر المعروض؛ البقية تاريخ يبقى للشهور الماضية.
   */
  const rows: VehicleRow[] = useMemo(() => {
    const byVehicle = new Map<string, RentedDailyRateRow[]>()
    for (const r of history.data ?? []) {
      const list = byVehicle.get(r.vehicle_id) ?? []
      list.push(r)
      byVehicle.set(r.vehicle_id, list)
    }
    const universe = (vehicles.data ?? []).map((v) => ({
      vehicle_id: v.vehicle_id,
      db_number: v.db_number,
      name: v.vehicle_name,
    }))
    // آلية لها أجر لكنها لم تعد في القائمة (مؤرشفة) لا تُعرض هنا
    const merged = universe.map((v) => ({
      vehicle_id: v.vehicle_id,
      db_number: v.db_number,
      rates: (byVehicle.get(v.vehicle_id) ?? []).slice().sort((a, b) =>
        a.effective_from < b.effective_from ? 1 : a.effective_from > b.effective_from ? -1 : 0,
      ),
    }))
    return merged.sort((a, b) => a.db_number.localeCompare(b.db_number, 'en'))
  }, [history.data, vehicles.data])

  const configured = rows.filter((r) => r.rates.length > 0)
  const current = (r: VehicleRow): RentedDailyRateRow | null => r.rates[0] ?? null

  const draftOf = (r: VehicleRow): Draft =>
    draft[r.vehicle_id] ?? { amount: '', from: baghdadDay(), note: '' }

  const patch = (r: VehicleRow, next: Partial<Draft>) =>
    setDraft((d) => ({ ...d, [r.vehicle_id]: { ...draftOf(r), ...next } }))

  const submit = async (r: VehicleRow) => {
    const d = draftOf(r)
    const amount = Number(d.amount)
    if (d.amount.trim() === '' || !Number.isFinite(amount) || amount < 0) {
      window.alert('أدخل الأجر اليومي للآلية (رقم صحيح غير سالب)')
      return
    }
    await saveRate.mutateAsync({
      vehicleId: r.vehicle_id,
      dailyRate: amount,
      effectiveFrom: d.from || baghdadDay(),
      note: d.note.trim() || null,
    })
    setDraft((state) => {
      const next = { ...state }
      delete next[r.vehicle_id]
      return next
    })
  }

  /** إلغاء سطر واحد بتاريخه — الأسطر الأخرى (ومنها السابق) تبقى كما هي */
  const clearOne = async (r: VehicleRow, from: string) => {
    const why = window.prompt(`سبب إلغاء أجر ${r.db_number} الساري من ${from} (٣ أحرف على الأقل):`) ?? ''
    if (why.trim().length < 3) return
    await clearRate.mutateAsync({ vehicleId: r.vehicle_id, reason: why.trim(), effectiveFrom: from })
  }

  /** إلغاء السجل كله — رجوع الآلية إلى أجر وضعها العادي */
  const clearAll = async (r: VehicleRow) => {
    const why = window.prompt(`سبب إلغاء كل سجل أجر ${r.db_number} (٣ أحرف على الأقل):`) ?? ''
    if (why.trim().length < 3) return
    if (!window.confirm('سيُلغى كل سجل الأجر لهذه الآلية، وتعود إلى أجر وضعها العادي. المتابعة؟')) return
    await clearRate.mutateAsync({ vehicleId: r.vehicle_id, reason: why.trim(), effectiveFrom: null })
    setDraft((state) => {
      const next = { ...state }
      delete next[r.vehicle_id]
      return next
    })
  }

  const loading = vehicles.isLoading || history.isLoading

  return (
    <div className="space-y-3" data-testid="frdr-page">
      <ExecPageHeader
        icon="coins"
        iconNode={<Coins size={22} className="text-[#f3d06a]" />}
        title="الأجر اليومي للآليات المؤجرة"
        subtitle="كل آلية لها أجرها اليومي المستقل. الأساسي = الأجر اليومي × أيام الحضور — وعدد الزيارات للمحطة لا يزيده ولا ينقصه."
      />

      {/* الشفتات: توضيح أن اليوم = وردية واحدة */}
      <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3" data-testid="frdr-shifts">
        <p className="mb-2 text-xs font-black text-slate-800">الشفت — اليوم = وردية واحدة</p>
        <div className="grid gap-2 md:grid-cols-2">
          {shifts.map((s) => (
            <div key={s.key} className="rounded-xl bg-white px-3 py-2 text-[11px] font-bold text-slate-700">
              <span className="text-slate-900">{s.label}</span>
              <span className="mx-1 text-slate-400">·</span>
              <span dir="ltr" className="tabular-nums">{s.window}</span>
              <span className="mx-1 text-slate-400">·</span>
              <span className="text-emerald-700">وردية واحدة</span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10px] font-bold text-slate-500">
          هذه الشفتات مقروءة الآن من شفتات النظام نفسها (الموارد البشرية)، فما يُعدَّل هناك يظهر هنا.
          الأجر عن اليوم لا عن الساعة: من يبقى ١٢ ساعة أو يزور المحطة مرة واحدة يستحق الأجر نفسه.
        </p>
      </div>

      {loading && <LoadingSpinner />}

      {!loading && rows.length === 0 && (
        <EmptyState
          title="لا آليات مؤجرة مسجَّلة"
          hint="هذه شاشة إعداد: تظهر الآليات هنا بعد إضافتها في إعدادات الآليات بخيار «مؤجرة». ليست خللاً."
        />
      )}

      {rows.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3" data-testid="frdr-table">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <p className="text-xs font-black text-slate-800">أجر كل آلية</p>
            <span className="rounded-lg bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">
              محدَّد: {configured.length} من {rows.length}
            </span>
          </div>

          <div className="space-y-2">
            {rows.map((r) => {
              const d = draftOf(r)
              const cur = current(r)
              const showHistory = openHistory[r.vehicle_id] ?? false
              return (
                <div
                  key={r.vehicle_id}
                  className="rounded-xl border border-amber-200 bg-white p-2"
                  data-testid={`frdr-row-${r.db_number}`}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-black text-slate-900">{r.db_number}</span>
                    {cur ? (
                      <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        الأجر اليومي {money(cur.daily_rate)} · من {cur.effective_from}
                      </span>
                    ) : (
                      <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
                        لم يُحدَّد أجر يومي
                      </span>
                    )}
                    {r.rates.length > 1 && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200"
                        data-testid={`frdr-history-${r.db_number}`}
                        onClick={() =>
                          setOpenHistory((s) => ({ ...s, [r.vehicle_id]: !showHistory }))
                        }
                      >
                        <History size={11} /> سجل الأسعار ({r.rates.length})
                      </button>
                    )}
                    <span className="grow" />
                  </div>

                  <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
                    <label className="text-[10px] font-bold text-slate-600">
                      الأجر اليومي (د.ع)
                      <input
                        aria-label="الأجر اليومي"
                        className={input}
                        inputMode="decimal"
                        placeholder="مثال: 100000"
                        value={d.amount}
                        onChange={(e) => patch(r, { amount: e.target.value })}
                        data-testid={`frdr-amount-${r.db_number}`}
                      />
                    </label>
                    <label className="text-[10px] font-bold text-slate-600">
                      يسري من
                      <input
                        aria-label="تاريخ سريان الأجر اليومي"
                        type="date"
                        className={input}
                        value={d.from}
                        onChange={(e) => patch(r, { from: e.target.value })}
                        data-testid={`frdr-from-${r.db_number}`}
                      />
                    </label>
                    <label className="text-[10px] font-bold text-slate-600">
                      ملاحظة
                      <input
                        aria-label="ملاحظة الأجر اليومي"
                        className={input}
                        value={d.note}
                        onChange={(e) => patch(r, { note: e.target.value })}
                        data-testid={`frdr-note-${r.db_number}`}
                      />
                    </label>
                    <div className="flex items-end gap-1">
                      <Button
                        data-testid={`frdr-save-${r.db_number}`}
                        onClick={() => void submit(r)}
                        disabled={saveRate.isPending || !canSave.allowed}
                        title={canSave.title}
                      >
                        <Save size={14} /> حفظ
                      </Button>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-50"
                        data-testid={`frdr-clear-${r.db_number}`}
                        disabled={clearRate.isPending || !canClear.allowed || r.rates.length === 0}
                        title={canClear.title}
                        onClick={() => void clearAll(r)}
                      >
                        <Eraser size={14} /> إلغاء السجل
                      </button>
                    </div>
                  </div>

                  {showHistory && (
                    <div className="mt-2 space-y-1" data-testid={`frdr-history-list-${r.db_number}`}>
                      {r.rates.map((h) => (
                        <div
                          key={h.effective_from}
                          className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700"
                        >
                          <span dir="ltr" className="tabular-nums">{h.effective_from}</span>
                          <span className="text-slate-400">·</span>
                          <span dir="ltr" className="tabular-nums text-slate-900">{money(h.daily_rate)}</span>
                          {h.note && <span className="text-slate-500">· {h.note}</span>}
                          <span className="grow" />
                          <button
                            type="button"
                            className="rounded-lg bg-white px-2 py-0.5 text-[10px] font-bold text-rose-600 ring-1 ring-rose-200 disabled:opacity-50"
                            disabled={clearRate.isPending || !canClear.allowed}
                            title={canClear.title}
                            data-testid={`frdr-hclear-${r.db_number}-${h.effective_from}`}
                            onClick={() => void clearOne(r, h.effective_from)}
                          >
                            إلغاء هذا السعر
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <p className="mt-2 text-[10px] font-bold text-slate-500">
            الأجر يسري من التاريخ المختار ولا يغيّر شهراً ماضياً: رفع الأجر يضيف سعراً جديداً ويُبقي
            الأسعار السابقة لكشوفها. عند وجود أجر يومي للآلية يُحسب الكشف به تلقائياً بغض النظر عن
            وضع الأجر المختار في الشهر.
          </p>
        </div>
      )}
    </div>
  )
}
