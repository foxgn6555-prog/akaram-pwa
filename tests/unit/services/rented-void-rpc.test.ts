/**
 * انحدار ٢٠٢٦-١٢-٠٦: «لم تُعد العملية أي بيانات» في بوابة المالية/الأجر اليومي.
 *
 * `sdkGuard` يشترط `data` غير فارغة ويرفع EMPTY_RESULT. دوال `rented_*` للكتابة
 * تُرجع `void` ⇒ كل حفظ/إلغاء كان ينجح في القاعدة ثم يعرض خطأً في الوجه.
 * الفحص هنا بنيوي على المصدر: كل استدعاء RPC كتابة في rented-vehicles.sdk.ts
 * يجب أن يمرّ بـ`sdkVoid` لا `sdkGuard`.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const src = readFileSync(join(process.cwd(), 'src/services/rented-vehicles.sdk.ts'), 'utf8')

/** دوال الكتابة المؤكَّدة أنها `returns void` في قاعدة الإنتاج (pg_proc) */
const VOID_WRITE_FNS = [
  'rented_attendance_set_day',
  'rented_daily_rate_save',
  'rented_daily_rate_clear',
  'rented_day_units_set',
  'rented_day_units_release',
  'rented_discharge_save',
  'rented_month_decide_deputy',
  'rented_month_pay',
  'rented_month_submit',
  'rented_rates_save',
  'rented_salary_save',
  'rented_tax_clear',
  'rented_tax_save',
  'rented_vehicle_rate_clear',
  'rented_vehicle_rate_save',
]

describe('rented-vehicles — RPC الكتابة تُرجع void', () => {
  it('لا يوجد أي `rpc<void>` باقٍ — كلها يجب أن تكون rpcVoid', () => {
    expect(src).not.toContain('rpc<void>')
  })

  it.each(VOID_WRITE_FNS)('%s يُستدعى عبر rpcVoid لا rpc', (fn) => {
    const at = src.indexOf(`'${fn}'`)
    expect(at, `${fn} غير موجود في الملف`).toBeGreaterThan(-1)
    // المصدر: آخر 120 حرفاً قبل اسم الدالة يجب أن يحتوي rpcVoid
    const before = src.slice(Math.max(0, at - 120), at)
    expect(before, `${fn} يُستدعى بـrpc/sdkGuard — سيرفع EMPTY_RESULT`).toContain('rpcVoid')
  })

  it('الدوال التي تُرجع بيانات تبقى على rpc (لا نُحوّلها بلا داعٍ)', () => {
    for (const fn of ['rented_daily_rates_list', 'rented_payroll_sheet', 'rented_attendance_month']) {
      const at = src.indexOf(`'${fn}'`)
      expect(at).toBeGreaterThan(-1)
      const before = src.slice(Math.max(0, at - 120), at)
      expect(before).toContain('rpc')
      expect(before).not.toContain('rpcVoid')
    }
  })
})
