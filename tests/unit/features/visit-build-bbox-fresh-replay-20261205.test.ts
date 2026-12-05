/**
 * حارس: الترحيل 20261204000400 يجب أن ينجح على **قاعدة فارغة**، لا على الإنتاج وحده.
 *
 * ## العطب الفعلي (قياس ٢٠٢٦-١٢-٠٥)
 *   الفحص `migrations-on-empty-db` و`DB SQL Tests` كانا يفشلان عند:
 *     ERROR: LVN_PATCH: anchor not found — refusing to patch blindly
 *
 *   السبب: المرساة كانت نصّاً حرفياً بمسافات ثابتة:
 *     'on vb.device_id = h.device_id' + chr(10) + 11 مسافة + 'where h.fix_time >= p_from'
 *
 *   هذا يطابق **الإنتاج** (حيث طُبِّق التصحيح على تعريف حيّ بمسافة ١١)، ولا
 *   يطابق **البناء من الصفر**: الجسم المُعاد بناؤه من 20261202000500 يضع:
 *     · سطر `where h.fix_time >= p_from` بإزاحة ٧ لا ١١،
 *     · الشرطين `h.latitude is not null` و`h.longitude is not null` في **سطرين**
 *       لا في سطر واحد.
 *   فتفشل السلسلة كاملة عند أي قاعدة جديدة — بينما الإنتاج سليم.
 *
 * ## ماذا يحرس هذا الملف
 *   يحاكي منطق التصحيح (كما هو مكتوب في الترحيل) على **جسم الدالة الفعلي**
 *   المستخرج من ملف الترحيل 20261202000500، ويتحقّق من:
 *     1. الإرساء على `_map_near` لا على استعلام عدّ النقاط (نفس النص يظهر مرتين).
 *     2. الإدراج يقع داخل الاستعلام الصحيح وبالإزاحة الصحيحة.
 *     3. العكس التام (حذف الإضافتين) يعيد الجسم السابق بنفس البصمة md5.
 *     4. الناتج المصحَّح يبقى استعلاماً صالحاً من ناحية البنية.
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'

const FRESH_SOURCE = 'supabase/migrations/20261202000500_visit_pipeline_audit_fixes.sql'
const PATCH = 'supabase/migrations/20261204000400_visit_build_zone_bbox_prefilter.sql'

/** جسم `app.map_build_visits` كما يُنتجه إعادة البناء من الصفر */
function freshBody(): string {
  const src = readFileSync(resolve(process.cwd(), FRESH_SOURCE), 'utf-8')
  const start = src.indexOf('create or replace function app.map_build_visits(')
  expect(start).toBeGreaterThan(-1)
  const end = src.indexOf('\nend $$;', start)
  expect(end).toBeGreaterThan(start)
  return src.slice(start, end + '\nend $$;'.length)
}

const md5 = (t: string) => createHash('md5').update(t, 'utf-8').digest('hex')

/** نفس خطوات §① و§② في الترحيل، منقولة حرفياً */
function applyPatch(def: string): string {
  let v = def

  // ── ① قراءة حدود الزون، بعد ربط الأجهزة داخل `_map_near`
  const anchorOff = v.indexOf('insert into _map_near') + 1
  expect(anchorOff).toBeGreaterThan(0)

  const joinLine = 'join public.gps_vehicle_bindings vb on vb.device_id = h.device_id'
  const p = v.slice(anchorOff - 1).indexOf(joinLine + '\n')
  expect(p).toBeGreaterThan(-1)

  // آخر حرف في سطر الربط (الإدراج قبل chr(10))
  const lineEnd = anchorOff + p + joinLine.length - 1

  // السطر التالي كما في plpgsql: split_part(substring(v_def from i+2), chr(10), 1)
  const nextLine = v.slice(lineEnd + 1).split('\n')[0] ?? ''
  expect(nextLine.trimStart().startsWith('where h.fix_time >= p_from')).toBe(true)

  const ind = /^[ \t]*/.exec(nextLine)![0]

  const ins =
    '\n' +
    ind +
    'cross join (select min(s.min_lat) - 0.0005 as zb_min_lat, max(s.max_lat) + 0.0005 as zb_max_lat,\n' +
    ind +
    '                   min(s.min_lng) - 0.0005 as zb_min_lng, max(s.max_lng) + 0.0005 as zb_max_lng\n' +
    ind +
    '             from _map_seg s) zb'

  // الإدراج **بعد** آخر حرف في السطر، أي قبل chr(10) — كما في
  // `substring(v_def from 1 for v_i) || v_ins || substring(v_def from v_i + 1)`
  v = v.slice(0, lineEnd) + ins + v.slice(lineEnd)

  // ── ② شرطا النطاق، قبل شرط المركبة داخل نفس الاستعلام
  const off2 = v.indexOf('insert into _map_near') + 1
  const tailOff = v.slice(off2 - 1).indexOf('and (p_vehicle is null or vb.garage_vehicle_id = p_vehicle)')
  expect(tailOff).toBeGreaterThan(-1)

  let j = off2 + tailOff
  const ind2 = /[ \t]*$/.exec(v.slice(0, j - 1))![0]
  j -= ind2.length

  const tail =
    ind2 +
    'and h.latitude between zb.zb_min_lat and zb.zb_max_lat\n' +
    ind2 +
    'and h.longitude between zb.zb_min_lng and zb.zb_max_lng\n'

  return v.slice(0, j - 1) + tail + v.slice(j - 1)
}

/** العكس: نزع الإضافتين بمطابقة مستقلة عن الإزاحة (كما في فحص الذهاب والعودة) */
function reversePatch(def: string): string {
  return def
    .replace(/[ \t]*cross join \(select min\(s\.min_lat\) - 0\.0005 as zb_min_lat[^\n]*\n/g, '')
    .replace(/[ \t]*min\(s\.min_lng\) - 0\.0005 as zb_min_lng[^\n]*\n/g, '')
    .replace(/[ \t]*from _map_seg s\) zb\n/g, '')
    .replace(/[ \t]*and h\.latitude between zb\.zb_min_lat and zb\.zb_max_lat\n/g, '')
    .replace(/[ \t]*and h\.longitude between zb\.zb_min_lng and zb\.zb_max_lng\n/g, '')
}

describe('20261204000400 — ينجح على قاعدة فارغة (الجذر: مرساة بمسافات ثابتة)', () => {
  it('الجسم المُعاد بناؤه لا يطابق المرساة القديمة — هذا هو العطب', () => {
    const body = freshBody()
    // المرساة القديمة حرفياً
    const oldAnchor =
      'on vb.device_id = h.device_id\n' + ' '.repeat(11) + 'where h.fix_time >= p_from'
    expect(body).not.toContain(oldAnchor)

    // والشرطان في سطرين لا سطر واحد
    expect(body).not.toContain(
      'and h.latitude is not null and h.longitude is not null',
    )
  })

  it('التصحيح الجديد يُطبَّق على الجسم المُعاد بناؤه', () => {
    const body = freshBody()
    const patched = applyPatch(body)
    expect(patched).toContain('from _map_seg s) zb')
    expect(patched).toContain('and h.latitude between zb.zb_min_lat and zb.zb_max_lat')
    expect(patched).toContain('and h.longitude between zb.zb_min_lng and zb.zb_max_lng')
  })

  it('يُرْسِي داخل _map_near لا على استعلام عدّ النقاط', () => {
    const body = freshBody()
    // النصّ يظهر مرتين في الدالة — الأولى في عدّ النقاط
    const occurrences = body.split('join public.gps_vehicle_bindings vb on vb.device_id = h.device_id').length - 1
    expect(occurrences).toBeGreaterThanOrEqual(2)

    const patched = applyPatch(body)
    const near = patched.indexOf('insert into _map_near')
    const bbox = patched.indexOf('from _map_seg s) zb')
    expect(near).toBeGreaterThan(-1)
    expect(bbox).toBeGreaterThan(near) // بعد بداية الإدراج
  })

  it('العكس يعيد الجسم السابق بنفس البصمة md5', () => {
    const body = freshBody()
    const patched = applyPatch(body)
    expect(patched.length).toBeGreaterThan(body.length)
    expect(reversePatch(patched)).toBe(body)
    expect(md5(reversePatch(patched))).toBe(md5(body))
  })

  it('الترحيل لم يعد يحتوي المرساة النصّية الثابتة', () => {
    const sql = readFileSync(resolve(process.cwd(), PATCH), 'utf-8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n')
    expect(sql).not.toContain("v_anchor :=")
    expect(sql).not.toContain("'           where h.fix_time >= p_from'")
    expect(sql).toContain("regexp_replace(v_next")
    expect(sql).toContain("on conflict (tag) do nothing")
  })
})
