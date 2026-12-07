/**
 * اختبار عقد: تطبيع معاملات التاريخ عند حدود RPC للآليات المؤجرة.
 *
 * سبب وجوده: منتقي الشهر في الواجهة يُنتج `YYYY-MM`، والدالة في القاعدة تريد `date`.
 * تمرير `2026-11` كما هو يرفع 22007 (invalid input syntax) قبل دخول الدالة أصلاً ⇒ 400.
 * التطبيع هنا يمنع تكرار العطل الذي أُصلح في 8ed8f19e.
 */
import { describe, expect, it, vi } from 'vitest'

const rpc = vi.fn(async (..._a: unknown[]) => ({ data: null, error: null }) as never)
vi.mock('@sdk/client', () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a) },
  sdkGuard: (p: unknown) => p,
  // المهمة ٢٠أ: دوال الكتابة صارت `rpcVoid`+`sdkVoid` (لأن متغيراتها تُرجع void،
  // و`sdkGuard` يشترط وجود بيانات فيُخطئ على null). المحاكاة تعيد دلالة sdkVoid
  // الحقيقية: تنتظر الوعد وترفع عند الخطأ.
  sdkVoid: async (p: PromiseLike<{ error?: unknown } | null>) => {
    const r = await p
    if (r && r.error) throw new Error(String((r.error as { message?: string }).message ?? r.error))
  },
}))

const { asMonthStart, asDay, rentedAttendance, rentedErrorMessage } = await import(
  '@sdk/rented-vehicles.sdk'
)

describe('asMonthStart — شهر منتقي الواجهة ← أول الشهر', () => {
  it('YYYY-MM يصير أول الشهر', () => {
    expect(asMonthStart('2026-11')).toBe('2026-11-01')
  })
  it('تاريخ كامل يمرّ كما هو', () => {
    expect(asMonthStart('2026-11-15')).toBe('2026-11-15')
  })
  it('الفارغ يبقى فارغاً (الدالة في القاعدة تتولّى الافتراضي)', () => {
    expect(asMonthStart(null)).toBeNull()
    expect(asMonthStart('')).toBeNull()
  })
})

describe('asDay — يوم من الواجهة ← تاريخ كامل', () => {
  it('تاريخ كامل يمرّ كما هو', () => {
    expect(asDay('2026-11-03')).toBe('2026-11-03')
  })
  it('شهر ناقص يكتمل بأول الشهر', () => {
    expect(asDay('2026-11')).toBe('2026-11-01')
  })
  it('الفارغ يبقى فارغاً', () => {
    expect(asDay(null)).toBeNull()
  })
})

describe('rentedAttendance — لا يُرسل شهراً ناقصاً إلى القاعدة', () => {
  it('ratesSave يحوّل effectiveFrom إلى أول الشهر', async () => {
    rpc.mockClear()
    await rentedAttendance.ratesSave({
      effectiveFrom: '2026-12',
      shipmentPrice: 25000,
      extraShipmentPrice: null,
      freeShipments: 0,
      shipmentMinimum: 0,
      shiftPrice: 40000,
      extraShiftPrice: null,
      freeShifts: 0,
      shiftMinimum: 0,
      note: 'سعر',
    })
    const [fn, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(fn).toBe('rented_rates_save')
    expect(args.p_effective_from).toBe('2026-12-01')
    expect(args.p_shipment_price).toBe(25000)
  })

  it('dayUnitsSet يحوّل اليوم الناقص إلى تاريخ كامل', async () => {
    rpc.mockClear()
    await rentedAttendance.dayUnitsSet({
      driverId: 'd1',
      vehicleId: 'v1',
      day: '2026-12',
      shipments: 2,
      shifts: 0,
      reason: 'تصحيح',
    })
    const [fn, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(fn).toBe('rented_day_units_set')
    expect(args.p_day).toBe('2026-12-01')
    expect(args.p_shipments).toBe(2)
  })

  it('payroll يوصل الشهر كاملاً', async () => {
    rpc.mockClear()
    await rentedAttendance.payroll('2026-10')
    const [, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(args.p_month).toBe('2026-10-01')
  })
})

describe('vehicleRateSave — الحقل الفارغ يعني «اتبع السعر العام»', () => {
  it('كل الحقول فارغة ⇒ تُرسل null صريحة لا undefined', async () => {
    rpc.mockClear()
    await rentedAttendance.vehicleRateSave({ vehicleId: 'v1' })
    const [fn, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(fn).toBe('rented_vehicle_rate_save')
    expect(args.p_vehicle_id).toBe('v1')
    for (const k of [
      'p_shipment_price',
      'p_extra_shipment_price',
      'p_free_shipments',
      'p_shipment_minimum',
      'p_shift_price',
      'p_extra_shift_price',
      'p_free_shifts',
      'p_shift_minimum',
      'p_note',
    ]) {
      expect(args[k], k).toBeNull()
    }
  })

  it('الحقول المعطاة تمرّ كما هي', async () => {
    rpc.mockClear()
    await rentedAttendance.vehicleRateSave({
      vehicleId: 'v2',
      shipmentPrice: 30000,
      extraShipmentPrice: 32000,
      freeShipments: 1,
      shipmentMinimum: 5000,
      shiftPrice: 45000,
      extraShiftPrice: 47000,
      freeShifts: 2,
      shiftMinimum: 9000,
      note: 'سعر خاص',
    })
    const [, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(args.p_shipment_price).toBe(30000)
    expect(args.p_extra_shipment_price).toBe(32000)
    expect(args.p_free_shipments).toBe(1)
    expect(args.p_shipment_minimum).toBe(5000)
    expect(args.p_shift_price).toBe(45000)
    expect(args.p_extra_shift_price).toBe(47000)
    expect(args.p_free_shifts).toBe(2)
    expect(args.p_shift_minimum).toBe(9000)
    expect(args.p_note).toBe('سعر خاص')
  })
})

describe('rentedErrorMessage — رسائل عربية مفهومة بدل رموز القاعدة', () => {
  it('يترجم رمز الأسعار', () => {
    expect(rentedErrorMessage(new Error('RENTED_RATES_FORBIDDEN'))).toBe(
      'أسعار الشحنات يقّرها المالية فقط',
    )
  })
  it('يترجم رمز الوحدات', () => {
    expect(rentedErrorMessage(new Error('boom RENTED_UNITS_INVALID boom'))).toBe(
      'عدد الشحنات/الورديات لا يكون سالباً',
    )
  })
  it('رسالة غير معروفة تسقط إلى النص العام', () => {
    expect(rentedErrorMessage(new Error('something else'))).toBe('تعذّر إتمام العملية')
  })
  it('يقبل خطأً غير Error (سلسلة)', () => {
    expect(rentedErrorMessage('RENTED_MONTH_LOCKED')).toBe('الشهر مدفوع — لا تعديل بعده')
    expect(rentedErrorMessage('nope')).toBe('تعذّر إتمام العملية')
  })
})

describe('audit — الحدّ الافتراضي', () => {
  it('بلا وسيط يرسل 200', async () => {
    rpc.mockClear()
    await rentedAttendance.audit()
    const [, args] = rpc.mock.calls[0] as [string, Record<string, unknown>]
    expect(args.p_limit).toBe(200)
  })
})
