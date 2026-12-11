import { describe, expect, it } from 'vitest'
import { garageAssignmentSchema, garageVehicleSchema } from '@features/central-garage/schemas'

/**
 * 20261224000000: القطاعات صارت تُقرأ من القاعدة (sectors_tree) لا من قائمة ثابتة.
 * أُضيف قاطع «المحطة التحويلية» (mt1) بمنطقتين: S9 «المحطة التحويلية» و S10 «المكبس».
 * الحد الأعلى للقطاع معرّف بالمفتاح الأجنبي `garage_vehicles_sector_id_fkey` في القاعدة،
 * فلا يجوز تثبيت رقم في مخطط الواجهة — وإلا ظهر الخيار في القائمة ورُفض عند الحفظ.
 */
const baseVehicle = {
  vehicleName: 'قلاب اختبار',
  dbNumber: 'DB-9001',
  plateNumber: 'PL-9001',
  chassisNumber: 'CH-9001-XXXX',
  vehicleCategory: 'tanker' as const,
  ownershipType: 'owned' as const,
  shift: 'morning',
  image: null,
  driverKind: 'employee' as const,
  driverEmployeeId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
}

describe('مخططات الكراج — القطاعات من القاعدة لا رقم ثابت', () => {
  it('يقبل منطقة تابعة للقاطع الجديد (S9 = المحطة التحويلية)', () => {
    const parsed = garageVehicleSchema.safeParse({ ...baseVehicle, sectorId: '9' })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.sectorId).toBe(9)
  })

  it('يقبل منطقة S10 (المكبس)', () => {
    const parsed = garageVehicleSchema.safeParse({ ...baseVehicle, sectorId: 10 })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.sectorId).toBe(10)
  })

  it('يقبل قطاعاً يتجاوز أرقام المناطق الحالية (الحد في القاعدة لا في الكود)', () => {
    const parsed = garageVehicleSchema.safeParse({ ...baseVehicle, sectorId: 42 })
    expect(parsed.success).toBe(true)
  })

  it('يرفض القطاع الصفري أو السالب', () => {
    expect(garageVehicleSchema.safeParse({ ...baseVehicle, sectorId: 0 }).success).toBe(false)
    expect(garageVehicleSchema.safeParse({ ...baseVehicle, sectorId: -3 }).success).toBe(false)
  })

  it('يرفض القطاع غير الرقمي', () => {
    expect(garageVehicleSchema.safeParse({ ...baseVehicle, sectorId: 'abc' }).success).toBe(false)
  })

  it('إسناد السائق يقبل أيضاً منطقة تحت القاطع الجديد', () => {
    const parsed = garageAssignmentSchema.safeParse({
      driverKind: 'employee',
      driverEmployeeId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
      shift: 'morning',
      sectorId: '9',
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.sectorId).toBe(9)
  })
})
