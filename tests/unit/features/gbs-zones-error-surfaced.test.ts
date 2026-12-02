/**
 * 00412 — خطأ تحميل الزونات يجب أن يُقال، لا أن يُبتلع.
 *
 * ## العطل
 * الشاشات الثلاث كانت تكتب `zones={zones.data ?? []}`. و`gbs_zones_list()`
 * ترمي `GBS_FORBIDDEN` لأي دور خارج قائمتها، فيصل `data === undefined`
 * و`error` يحمل السبب — لكن الواجهة ترسم خريطة **بلا حدود وبلا تفسير**.
 * المستخدم وصف ذلك: «الزونات لا تظهر شيء».
 *
 * ## القياس في قاعدة البيانات (قراءة فقط)
 * `gps_geofences`: ٨ قواطع منصة نشطة، كلها بمضلّعات صحيحة (٤٤–١٨٦ نقطة) ⇒
 * البيانات سليمة، والعطل في الصلاحية لا في الهندسة.
 * الأدوار المسموحة في الدالة: `ops_room, department_manager, follow_up, super_admin`
 * — ودور `ops_room_manager` (٤ مستخدمين) ليس فيها.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { zonesLoadMessage } from '@features/gps-lvn/zone-source'

describe('zonesLoadMessage — سبب واضح بدل صمت', () => {
  it('لا رسالة بلا خطأ', () => {
    expect(zonesLoadMessage(null)).toBeNull()
    expect(zonesLoadMessage(undefined)).toBeNull()
  })

  it('صلاحية مفقودة ⇒ يذكر الدور والجهة المسؤولة', () => {
    const msg = zonesLoadMessage(new Error('GBS_FORBIDDEN'))
    expect(msg).toContain('صلاحية')
    expect(msg).toContain('تقنية المعلومات')
  })

  it('يعمل مع الخطأ كسلسلة لا كائن Error فقط', () => {
    expect(zonesLoadMessage('GBS_FORBIDDEN')).toContain('صلاحية')
  })

  it('فشل الشبكة ⇒ رسالة مختلفة تذكر أن الخريطة تعمل بلا حدود', () => {
    const msg = zonesLoadMessage(new Error('Failed to fetch'))
    expect(msg).toContain('بلا حدود')
    expect(msg).not.toContain('تقنية المعلومات')
  })
})

describe('حارس: الشاشات الثلاث تمرّر رسالة الخطأ للخريطة', () => {
  const SCREENS = [
    'src/portals/ops-room/pages/Gbs/GbsContainersPage.tsx',
    'src/portals/manager/pages/Gbs/GbsContainersPage.tsx',
    'src/portals/follow-up/pages/FollowUpContainersPage.tsx',
  ]

  it.each(SCREENS)('%s يمرّر zonesError', (file) => {
    const src = readFileSync(file, 'utf8')
    expect(src).toContain('zonesError={zonesLoadMessage(zones.error)}')
  })

  it('الخريطة تعرض التنبيه فعلياً', () => {
    const src = readFileSync('src/features/gbs/GbsMap.tsx', 'utf8')
    expect(src).toContain('data-testid="gbs-zones-error"')
    expect(src).toContain('zonesError')
  })
})

describe('حارس: لا `.map` على مضلّع قد يكون غير معرّف', () => {
  const MAPS = [
    'src/features/gbs/GbsMap.tsx',
    'src/features/live-tracking/LiveMap.tsx',
    'src/portals/ops-room/pages/Gps/GpsLiveMap.tsx',
  ]

  it.each(MAPS)('%s يحمي من polygon غير معرّف', (file) => {
    const src = readFileSync(file, 'utf8')
    // النمط القديم: zone.polygon.map( مباشرةً ⇒ TypeError يُسقط المكوّن كله
    expect(src).not.toMatch(/zone\.polygon\.map\(/)
    expect(src).toMatch(/\(zone\.polygon \?\? \[\]\)\.map\(/)
  })
})
