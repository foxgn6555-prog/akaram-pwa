/**
 * تصدير بصمات موظف — الملخّص اليومي (دخول/خروج/ساعات) وورقة كل بصمة.
 * الأوقات بتوقيت بغداد (UTC+3) كالإنتاج.
 */
import { describe, expect, it } from 'vitest'
import {
  buildEmployeePunchesWorkbook,
  fmtMinutes,
  groupPunchDays,
} from '@features/integrations/lib/employeePunchExcel'
import type { BiometricPunch } from '@features/integrations'

const punch = (iso: string, direction: 'in' | 'out', id = iso): BiometricPunch => ({
  id,
  device_serial: 'ADMS-1',
  pin: '373',
  employee_id: 'e-1',
  employee_name: 'كرار يوسف عبدعلي',
  employee_number: 'F-0000000001',
  punched_at: iso,
  direction,
  person_name: null,
  method: 'adms_push',
})

describe('تجميع بصمات الموظف يوماً بيوم', () => {
  it('أول بصمة = دخول، آخر بصمة = خروج، والساعات بينهما', () => {
    const days = groupPunchDays([
      punch('2026-11-29T10:03:53Z', 'in'), // 13:03 بغداد
      punch('2026-11-29T13:55:16Z', 'in'), // 16:55 بغداد
    ])
    expect(days).toHaveLength(1)
    expect(days[0]).toMatchObject({
      day: '2026-11-29',
      first: '13:03',
      last: '16:55',
      count: 2,
      state: 'full',
    })
    expect(days[0]!.minutes).toBe(231) // 3:52 = 231 دقيقة (فرق 3:52:00)
    expect(fmtMinutes(days[0]!.minutes)).toBe('3:51')
  })
  it('بصمة واحدة في اليوم: تُعرض بلا ساعات (لا نخترع حضوراً)', () => {
    const days = groupPunchDays([punch('2026-11-22T09:00:00Z', 'in')])
    expect(days[0]).toMatchObject({
      first: '12:00',
      last: null,
      count: 1,
      minutes: 0,
      state: 'one',
    })
  })
  it('اليوم يُحدَّد بتوقيت بغداد لا UTC: بصمة 22:00Z يوم 29 هي يوم 30', () => {
    const days = groupPunchDays([
      punch('2026-11-29T22:30:00Z', 'in'),
      punch('2026-11-30T01:00:00Z', 'out'),
    ])
    expect(days.map((d) => d.day)).toEqual(['2026-11-30'])
    expect(days[0]).toMatchObject({ first: '01:30', last: '04:00' })
  })
  it('يرتّب الأيام تنازلياً (الأحدث أولاً)', () => {
    const days = groupPunchDays([
      punch('2026-11-02T09:00:00Z', 'in'),
      punch('2026-11-29T09:00:00Z', 'in'),
    ])
    expect(days.map((d) => d.day)).toEqual(['2026-11-29', '2026-11-02'])
  })
})

describe('المصنّف', () => {
  const punches = [
    punch('2026-11-28T10:00:00Z', 'in', 'a'),
    punch('2026-11-28T16:00:00Z', 'out', 'b'),
    punch('2026-11-29T10:03:53Z', 'in', 'c'),
    punch('2026-11-29T13:03:53Z', 'in', 'd'),
  ]
  const meta = {
    employeeLabel: 'كرار يوسف عبدعلي',
    employeeNumber: 'F-0000000001',
    pin: '373',
    from: '2026-11-01',
    to: '2026-11-30',
  }

  it('ورقتان: الملخص اليومي وكل البصمات، وبترويسة تحمل اسم الموظف', async () => {
    const wb = await buildEmployeePunchesWorkbook(punches, meta)
    expect(wb.worksheets.map((w) => w.name)).toEqual(['الملخص اليومي', 'كل البصمات'])
    expect(wb.getWorksheet('الملخص اليومي')!.getCell('A1').value).toContain('بصمات الموظف')
    expect(String(wb.getWorksheet('الملخص اليومي')!.getCell('A2').value)).toContain(
      'كرار يوسف عبدعلي',
    )
  })
  it('أعمدة الملخّص اليومي تحمل دخولاً وخروجاً وساعات', async () => {
    const wb = await buildEmployeePunchesWorkbook(punches, meta)
    const ws = wb.getWorksheet('الملخص اليومي')!
    expect(ws.getRow(4).values).toEqual([
      undefined,
      'ت',
      'اليوم',
      'اسم اليوم',
      'أول بصمة',
      'آخر بصمة',
      'عدد البصمات',
      'ساعات الحضور',
      'الاتجاهات',
    ])
    // صف 5 = 2026-11-29 (الأحدث): 13:03 → 16:03 = 3:00
    expect(ws.getRow(5).values).toContain('2026-11-29')
    expect(ws.getRow(5).getCell(7).value).toBe('3:00')
    // صف 6 = 2026-11-28: 13:00 → 19:00 = 6:00
    expect(ws.getRow(6).values).toContain('2026-11-28')
    expect(ws.getRow(6).getCell(7).value).toBe('6:00')
  })
  it('ورقة «كل البصمات»: صف لكل بصمة مع الاتجاه بالعربية', async () => {
    const wb = await buildEmployeePunchesWorkbook(punches, meta)
    const ws = wb.getWorksheet('كل البصمات')!
    expect(ws.rowCount).toBeGreaterThanOrEqual(8)
    const dirs = [5, 6, 7, 8].map((r) => ws.getRow(r).getCell(4).value).reverse()
    expect(dirs).toEqual(['دخول', 'خروج', 'دخول', 'دخول'])
    expect(ws.getRow(5).getCell(3).value).toBe('16:03:53') // أحدث بصمة أولاً
  })
  it('بلا بصمات: المصنّف يُبنى بلا انهيار', async () => {
    const wb = await buildEmployeePunchesWorkbook([], meta)
    expect(wb.worksheets).toHaveLength(2)
    expect(wb.getWorksheet('الملخص اليومي')!.rowCount).toBeLessThanOrEqual(6)
  })
})
