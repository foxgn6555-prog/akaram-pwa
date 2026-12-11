import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * 20261211000200: تغيير قسم المستخدم من «التطوير المركزية» لم يكن يُحفظ فعلياً.
 *
 * السبب كان في القاعدة (app.derive_employee_job_title يفرض department_id من
 * المسمى الوظيفي)، وأُصلح بهجرة. لكن الواجهة كان فيها عيب ثانٍ: التحديث
 * المتفائل يُحدّث department_id ولا يُحدّث department_name، فتبقى البطاقة
 * تعرض اسم القسم القديم رغم حفظ المعرّف الجديد.
 *
 * هذا الاختبار يحرس ألا يعود العيب: كل تحديث لقسم يجب أن يحدّث اسمه معه.
 */
const hookSource = readFileSync(
  resolve(__dirname, '../../../src/features/user-management/hooks/useUpdateEmployeeProfile.ts'),
  'utf8',
)

describe('useUpdateEmployeeProfile — اسم القسم يتبع معرّفه', () => {
  it('يحدّث department_name إلى جانب department_id', () => {
    expect(hookSource).toContain('department_id:')
    expect(hookSource).toContain('department_name:')
  })

  it('يصفّر الاسم عند اختيار «بدون قسم»', () => {
    expect(hookSource).toMatch(/input\.department_id === ''\s*\?\s*null/)
  })

  it('يقرأ اسم القسم من كاش الأقسام لا من نص ثابت', () => {
    expect(hookSource).toContain('departmentsKeys.list')
  })
})
