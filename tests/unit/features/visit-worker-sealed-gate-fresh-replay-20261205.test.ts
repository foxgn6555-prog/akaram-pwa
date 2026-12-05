/**
 * حارس: الترحيل 20261204000700 يجب أن ينجح على **قاعدة فارغة**.
 *
 * ## العطب الفعلي (قياس ٢٠٢٦-١٢-٠٥، السلسلة الثانية)
 *   بعد إصلاح 20261204000400 ظهر الخطأ التالي على نفس الفحص:
 *     ERROR: SEALED_PATCH: selection WHERE anchor not found (SQLSTATE P0001)
 *
 *   وثلاثة أعطاب من نفس العائلة في هذا الملف:
 *     ① المرساة `$a$     where ( …           )$a$` بمسافات بادئة ثابتة (٥ و١١).
 *        الجسم المُعاد بناؤه من 20261204000200 يستخدم ٦ و١١ **وputs تعليقات
 *        بين أسطر الكتلة** ⇒ لا تطابق.
 *     ② المرساة الثانية كانت سطرين `on conflict … do update set` + `status = 'failed' …`
 *        بمسافة ثابتة، والسطر الفعلي بإزاحة مختلفة.
 *     ③ تحويل الإشعار إلى النسخة المانعة للتكرار `notify_by_role_deduped` **ناقص**:
 *        الحارس يطلبه ولا شيء يحوّل `app.notify_by_role(` إليه. على الإنتاج مرّ
 *        لأن التحويل حدث يدوياً قبل التطبيق؛ وعلى قاعدة فارغة يفشل بـ
 *        `SEALED_PATCH: dedupe call missing before patch`.
 *   وفوقها كان فحص الذهاب والعودة يعكس بقعتين فقط (لا التحويل) بنصّ ثابت الإزاحة.
 *
 * ## ماذا يحرس هذا الملف
 *   يقرأ نصّ الترحيل ويتحقّق أن المراسي صارت **سطرية** (لا تعتمد على مسافات)،
 *   وأن التحويل موجود قبل الحارس، وأن العكس يغطّي البقع الثلاث.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const MIGRATION = 'supabase/migrations/20261204000700_visit_build_sealed_window_and_failure_dedupe.sql'
const source = readFileSync(resolve(process.cwd(), MIGRATION), 'utf-8')

/** تعليقات SQL تُسقَط كي لا تُلوّث الفحوص */
const sql = source
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n')

describe('20261204000700 — مراسٍ سطرية لا تفترض مسافات', () => {
  it('لا تحتوي أي مرساة بمسافة بادئة ثابتة', () => {
    // المراسي القديمة
    expect(sql).not.toContain("v_a_old :=")
    expect(sql).not.toContain("v_b_old :=")
    expect(sql).not.toMatch(/where \(\n {13}\(n\.win_end/)
    expect(sql).not.toContain("'      on conflict (zone_id, day, shift_type) do update set'")
  })

  it('تجد كتلة الاختيار بالسطر لا بالنصّ المتّصل', () => {
    expect(sql).toContain("btrim(v_lines[i]) = 'where ('")
    expect(sql).toContain("btrim(v_lines[i]) = ')'")
    expect(sql).toContain("raise exception 'SEALED_PATCH: selection WHERE anchor not found'")
  })

  it('تتحقّق أن الكتلة الموجودة هي كتلة الاختيار فعلاً (لا تصحيح أعمى)', () => {
    expect(sql).toContain("position('n.win_end <= now()' in array_to_string(v_lines[v_k : v_e], chr(10)))")
    expect(sql).toContain("position('b.status not in' in array_to_string(v_lines[v_k : v_e], chr(10)))")
    expect(sql).toContain("raise exception 'SEALED_PATCH: the block after `where (` is not the selection block'")
  })

  it('تستبدل سطر الـupsert الفاشل عبر المساعد السطري', () => {
    expect(sql).toContain('app._patch_line(v_def,')
    expect(sql).toContain("'status = ''failed'', trigger_kind = ''nightly'''")
    expect(sql).toContain('create or replace function app._patch_line(')
  })

  it('الحارس لا يبقى بلا تنفيذ: تحويل الإشعار مكتوب قبل الحارس', () => {
    const dedupeAt = sql.indexOf("replace(v_def, 'app.notify_by_role(', 'app.notify_by_role_deduped(')")
    const guardAt = sql.indexOf("raise exception 'SEALED_PATCH: dedupe call missing before patch'")
    expect(dedupeAt).toBeGreaterThan(-1)
    expect(guardAt).toBeGreaterThan(-1)
    // التحويل قبل الحارس — وإلا فشل على قاعدة فارغة كما حدث فعلاً
    expect(dedupeAt).toBeLessThan(guardAt)
  })

  it('فحص الذهاب والعودة يعكس البقع الثلاث', () => {
    // ① البوابة ② كتلة CASE ③ إعادة تسمية الإشعار
    expect(sql).toContain("if position('MAP_BUILD_SEALED_GATE' in v_rt) > 0 then")
    expect(sql).toContain("raise exception 'CHECK: gate not reversed — round-trip cannot be trusted'")
    expect(sql).toContain("raise exception 'CHECK: no-downgrade CASE not reversed'")
    expect(sql).toContain("raise exception 'CHECK: notify rename not reversed'")
    expect(sql).toContain("v_rt := replace(v_rt, 'app.notify_by_role_deduped(', 'app.notify_by_role(')")
  })

  it('العكس سطري: لا يعتمد على عدد أسطر ثابت', () => {
    // الحلقة تتخطّى حتى سطر `)` الختامي — لا `i + 8` ولا أي رقم سحري
    expect(sql).not.toMatch(/i := i \+ 8/)
    expect(sql).toMatch(/while i <= v_n and btrim\(v_lines\[i\]\) <> '\)' loop|while i <= v_n and btrim\(v_l\[i\]\) <> '\)' loop/)
  })
})
