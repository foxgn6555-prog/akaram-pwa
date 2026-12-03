/**
 * 20261204000300 — إصلاح الملفات المؤقتة في `lvn_apply_history_points`.
 *
 * ## العطب المقيس على الإنتاج
 *   · الملفات المؤقتة على مستوى القاعدة: **٢٠,١٥٦ ميجا** (٢٠ جيجا) لقاعدة ٢٨٨ ميجا.
 *   · المتصدّر: `lvn_apply_history_points` — ٩٧ نداء · **٨١,٠٣٥ بلوك مؤقت (٦٣٣ ميجا)**
 *     والمقروء ٨٠,٩٧٩ ⇒ كل بايت كُتب أُعيد قراءته — دورة قرص كاملة بلا فائدة.
 *   · `work_mem` = ٣.٥ ميجا ⇒ كل فرز يُدوَّر للقرص. و`cache_pct` = ٩٩.٩٤٪ ⇒ الذاكرة
 *     المؤقتة سليمة، فالعطب في **إنشاء** الملفات المؤقتة لا في القراءة المتكررة.
 *
 * ## ما تحرسه هذه الاختبارات
 *  1. الإصلاحان موجودان (work_mem محلي + تصفية قبل الفرز).
 *  2. **لا تغيير سلوكي**: كل حارس، كل شرط قبول، `distinct on` و`order by`،
 *     و`on conflict` حرفية كما كانت.
 *  3. `work_mem` **محلي للمعاملة** (`true`) لا عام — وإلا ضرب ٣١ اتصالاً × ٣٢ ميجا.
 *  4. لا توسّع في الأذونات.
 *  5. صيغة «الفرز قبل التصفية» لا تعود.
 *
 * ## دليل التكافؤ (قِيس على الإنتاج في معاملة متراجعة)
 *   النسخة القديمة مقابل الجديدة على ٥٣,٨٢٣ نقطة حقيقية:
 *     rows: 53823 = 53823 · sum(lat): 1790225.034761000 متطابق ·
 *     old_only = 0 · new_only = 0
 *   أي **صفر اختلاف**. هذا الاختبار يحرس أن يبقى المنطق كذلك.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const MIGRATION = 'supabase/migrations/20261204000300_lvn_apply_history_points_tempfix.sql'
const source = readFileSync(resolve(process.cwd(), MIGRATION), 'utf-8')

/** تعليقات SQL تُسقَط كي لا تُلوّث الفحوص */
const sql = source
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n')

describe('20261204000300 — الإصلاحان موجودان', () => {
  it('ميزانية فرز محلية ٣٢ ميجا', () => {
    expect(sql).toContain("set_config('work_mem', '32MB', true)")
  })

  it('ميزانية الفرز **محلية للمعاملة** لا عامة', () => {
    // الوسيط الثالث `true` = transaction-local. لو صار false أو حُذف،
    // صار 31 اتصالاً × 32 ميجا ≈ 1 جيجا ⇒ يُجهز على ذاكرة الخادم.
    const match = sql.match(/set_config\('work_mem',\s*'([^']+)',\s*(true|false)\)/)
    expect(match).not.toBeNull()
    expect(match?.[2]).toBe('true')
  })

  it('التفكيك مفصول عن التصفية في مرحلة مستقلة', () => {
    expect(sql).toContain('with windowed as (')
    expect(sql).toContain('normalized as (')
    // windowed تأتي قبل normalized
    expect(sql.indexOf('windowed as (')).toBeLessThan(sql.indexOf('normalized as ('))
  })
})

describe('20261204000300 — لا تغيير سلوكي', () => {
  it('التوقيع والأنواع والمخرجات كما هي', () => {
    expect(sql).toContain('p_provider_id  uuid')
    expect(sql).toContain('p_device_id    uuid')
    expect(sql).toContain('p_points       jsonb')
    expect(sql).toContain('p_range_from   timestamptz')
    expect(sql).toContain('p_range_to     timestamptz')
    expect(sql).toContain('valid_count    integer')
    expect(sql).toContain('inserted_count integer')
    expect(sql).toContain('stored_count   integer')
    expect(sql).toContain('rejected_count integer')
  })

  it('كل الحمايات الأصلية باقية', () => {
    expect(sql).toContain("auth.role() <> 'service_role'")
    expect(sql).toContain('GPS_SERVICE_ROLE_REQUIRED')
    expect(sql).toContain('GPS_HISTORY_RANGE_INVALID')
    expect(sql).toContain('GPS_HISTORY_POINTS_INVALID')
    expect(sql).toContain('GPS_DEVICE_NOT_FOUND')
    expect(sql).toContain("interval '72 hours'")
  })

  it('إزالة التكرار بترتيبها محفوظة (لا يتغيّر أي صف يُختار)', () => {
    expect(sql).toContain('distinct on (fix_time)')
    expect(sql).toContain('order by fix_time')
  })

  it('شروط القبول حرفية', () => {
    expect(sql).toContain('between -90 and 90')
    expect(sql).toContain('between -180 and 180')
  })

  it('سلوك التضارب لم يتغيّر', () => {
    expect(sql).toContain('on conflict (device_id, fix_time) do nothing')
  })

  it('التطبيع عبر app.lvn_num بنفس تعبيرات الحقول', () => {
    expect(sql).toContain("app.lvn_num(coalesce(x->>'latitude',  x->>'lat'))")
    expect(sql).toContain("app.lvn_num(coalesce(x->>'longitude', x->>'lng'))")
    expect(sql).toContain("app.lvn_num(x->>'speed')")
    expect(sql).toContain("app.lvn_num(x->>'course')")
    expect(sql).toContain("app.lvn_num(x->>'altitude')")
  })

  it('صيغة المخرجات الأربعة محفوظة', () => {
    expect(sql).toContain('greatest(source_count - valid, 0)')
    expect(sql).toContain('select valid, inserted, stored')
  })

  it('security definer وsearch_path كما هما', () => {
    expect(sql.toLowerCase()).toContain('security definer')
    expect(sql).toContain("set search_path to 'public', 'app'")
  })
})

describe('20261204000300 — لا توسّع في الأذونات', () => {
  it('revoke صريح لغير المالك', () => {
    expect(sql).toMatch(/revoke all on function public\.lvn_apply_history_points[\s\S]{0,120}from public, anon, authenticated/)
  })

  it('لا grant execute لأي دور عام', () => {
    expect(sql).not.toMatch(/grant execute on function public\.lvn_apply_history_points/i)
  })
})

describe('20261204000300 — صيغة العطب لا تعود', () => {
  it('لا تفكيك ثم فرز ثم تصفية (السبب الأصلي للملفات المؤقتة)', () => {
    // كان: jsonb_array_elements ثم where على الناتج ثم order by
    // الآن: windowed (تفكيك) ثم normalized (تصفية + ترتيب)
    const windowedAt = sql.indexOf('windowed as (')
    const normalizedAt = sql.indexOf('normalized as (')
    const elementsAt = sql.indexOf('jsonb_array_elements(p_points)')
    const rangeFilterAt = sql.indexOf('where fix_time >= p_range_from')

    expect(elementsAt).toBeGreaterThan(windowedAt)
    expect(elementsAt).toBeLessThan(normalizedAt)
    // التصفية الزمنية داخل normalized لا في windowed
    expect(rangeFilterAt).toBeGreaterThan(normalizedAt)
  })

  it('الفحص الذاتي داخل الترحيل يغطي الحمايات والإصلاحين', () => {
    expect(sql).toContain('LVN_FIX_CHECK')
    expect(sql).toContain('work_mem')
    expect(sql).toContain('distinct on')
    expect(sql).toContain('has_function_privilege')
  })
})
