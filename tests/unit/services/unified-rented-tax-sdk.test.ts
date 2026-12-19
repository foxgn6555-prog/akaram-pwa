import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@sdk/client', () => ({
  supabase: { rpc },
  sdkGuard: async (p: Promise<{ data: unknown; error: Error | null }>) => {
    const r = await p
    if (r.error) throw r.error
    if (r.data == null) throw new Error('EMPTY_RESULT')
    return r.data
  },
  sdkVoid: async (p: Promise<{ error: Error | null }>) => {
    const r = await p
    if (r.error) throw r.error
  },
}))
const { unifiedRentedTax } = await import('@sdk/unified-rented-tax.sdk')

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: null, error: null })
})
describe('عقد مسودة خدمة ضريبة السائق', () => {
  it('يحفظ بلا مطالبة ببيانات في رد void ويرسل الشهر كاملاً', async () => {
    await unifiedRentedTax.setRule('driver', '2026-12', { mode: 'fixed', amount: 50000 }, 'قرار')
    expect(rpc).toHaveBeenCalledWith('deputy_unified_tax_rule_set', {
      p_driver: 'driver',
      p_month: '2026-12-01',
      p_mode: 'fixed',
      p_amount: 50000,
      p_reason: 'قرار',
    })
  })
  it('لا يرسل شهراً غير صالح', () => {
    expect(() => unifiedRentedTax.list('2026-13')).toThrow('UNIFIED_TAX_MONTH_INVALID')
    expect(rpc).not.toHaveBeenCalled()
  })
  it('يعرض أخطاء الحفظ بدلاً من اعتبارها نجاحاً', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('UNIFIED_TAX_MONTH_LOCKED') })
    await expect(unifiedRentedTax.clearRule('driver', '2026-12', 'سبب')).rejects.toThrow(
      'UNIFIED_TAX_MONTH_LOCKED',
    )
  })
  it('يرسل إقرار اختلاف المستحقين صراحةً مع سبب وشهر كامل', async () => {
    rpc.mockResolvedValue({ data: 'review-id', error: null })
    await expect(
      unifiedRentedTax.confirmDistinct('driver', '2026-12', 'مراجعة مستحقين منفصلين'),
    ).resolves.toBe('review-id')
    expect(rpc).toHaveBeenCalledWith('deputy_unified_tax_confirm_distinct', {
      p_driver: 'driver',
      p_month: '2026-12-01',
      p_reason: 'مراجعة مستحقين منفصلين',
    })
  })
  it('يرسل مراجعة الآلية بالمعرف والسبب ويعيد أخطاء الخادم', async () => {
    await unifiedRentedTax.reviewVehicle('driver', '2026-12', 'vehicle', true, 'مراجعة سجل العمل')
    expect(rpc).toHaveBeenCalledWith('deputy_unified_tax_vehicle_review', {
      p_driver: 'driver',
      p_month: '2026-12-01',
      p_vehicle: 'vehicle',
      p_add: true,
      p_basis: 'مراجعة سجل العمل',
    })
    rpc.mockResolvedValue({ data: null, error: new Error('UNIFIED_TAX_MONTH_LOCKED') })
    await expect(
      unifiedRentedTax.reviewVehicle('driver', '2026-12', 'vehicle', false, 'تصحيح المراجعة'),
    ).rejects.toThrow('UNIFIED_TAX_MONTH_LOCKED')
  })
  it('يقرأ معرف الإقرار ولا يختلقه', async () => {
    rpc.mockResolvedValue({ data: 'confirmed-id', error: null })
    await expect(unifiedRentedTax.confirmMatch('driver', '2026-12', 'سبب')).resolves.toBe(
      'confirmed-id',
    )
    expect(rpc).toHaveBeenCalledWith('deputy_unified_tax_confirm_match', {
      p_driver: 'driver',
      p_month: '2026-12-01',
      p_reason: 'سبب',
    })
  })
})
