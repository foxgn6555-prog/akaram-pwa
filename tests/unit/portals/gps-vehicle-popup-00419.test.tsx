/**
 * 00419 — نافذة الآلية على الخريطة الحية: مدة التوقف اللحظية + السائق + زر التفاصيل.
 *
 * العطل الأصلي (مقيس على الإنتاج): النافذة كانت نصاً متسلسلاً بلا بنية،
 * و`driver_name` يصل `"-"` دائماً (حقل المزوّد الفارغ) بينما السائق الحقيقي
 * موجود في قاعدة الآليات — فكانت تعرض «-» مكان السائق.
 *
 * هذا الملف يحمي: الحساب (حركة/توقف/إشارة قديمة)، صياغة المدة، حجب النصوص
 * البديلة، وجود رابط التفاصيل، وتقييد الأنماط بفئة النافذة وحدها.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  GpsVehiclePopupBody,
  humanDuration,
  vehicleLiveState,
  STALE_MINUTES,
} from '@portals/ops-room/pages/Gps/GpsVehiclePopupBody'
import { isStaleFix, STALE_ICON_MINUTES } from '@portals/ops-room/pages/Gps/GpsLiveMap'
import { isRealMovement, MOVE_THRESHOLD_KPH } from '@portals/ops-room/pages/Gps/gpsMovement'
import type { GpsLiveDevice } from '@sdk/gps-lvn.sdk'

const NOW = new Date('2026-12-13T17:00:00Z')
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60000).toISOString()

const row = (over: Partial<GpsLiveDevice> = {}) =>
  ({
    device_id: 'd1',
    device_name: 'ميتسوبيشي فوسو _ 35945',
    external_id: '3362',
    latitude: 33.3,
    longitude: 44.4,
    speed: 0,
    course: 90,
    address: null,
    fix_time: ago(1),
    online_status: 'online',
    engine_status: 'on',
    operational_status: 'idle',
    garage_vehicle_id: 'v1',
    vehicle_name: 'ميتسوبيشي حاويات نفايات',
    db_number: '33',
    driver_name: 'علي محمد عبد الزهرة',
    departure_id: null,
    trip_stage: 'none',
    assigned_zone_count: 0,
    inside_assigned_zone: false,
    stopped_since: null,
    driver_linked: true,
    ...over,
  }) as GpsLiveDevice

const renderBody = (over: Partial<GpsLiveDevice> = {}, href: string | null = '/ops-room/vehicles-database/v1') =>
  render(
    <MemoryRouter>
      <GpsVehiclePopupBody row={row(over)} now={NOW} vehicleHref={href} />
    </MemoryRouter>,
  )

describe('00419 · حساب الحالة اللحظية', () => {
  it('سرعة > 0 ⇒ «تتحرك الآن» مع السرعة', () => {
    const s = vehicleLiveState(row({ speed: 5 }), NOW)
    expect(s.kind).toBe('moving')
    expect(s.label).toContain('تتحرك الآن')
    expect(s.label).toContain('5')
  })

  it('متوقفة منذ ٣٠ دقيقة — الطلب الأساسي', () => {
    const s = vehicleLiveState(row({ speed: 0, stopped_since: ago(30) }), NOW)
    expect(s.kind).toBe('stopped')
    expect(s.label).toBe('متوقفة منذ 30 دقيقة')
  })

  it('متوقفة ساعة وعشر دقائق ⇒ صياغة ساعات ودقائق', () => {
    const s = vehicleLiveState(row({ speed: 0, stopped_since: ago(70) }), NOW)
    expect(s.label).toBe('متوقفة منذ 1 ساعة و10 دقيقة')
  })

  it('لا حركة في نافذة السجل ⇒ لا ندّعي رقماً', () => {
    const s = vehicleLiveState(row({ speed: 0, stopped_since: null }), NOW)
    expect(s.label).toBe('متوقفة — لا حركة مسجّلة')
  })

  it('إشارة قديمة ⇒ «آخر إشارة قبل…» وليست «متوقفة» (فرق المعنى)', () => {
    const s = vehicleLiveState(row({ speed: 0, fix_time: ago(120), stopped_since: ago(300) }), NOW)
    expect(s.kind).toBe('stale')
    expect(s.label).toBe('آخر إشارة قبل 2 ساعة')
    expect(s.label).not.toContain('متوقفة')
  })

  it('جهاز بلا إشارة إطلاقاً ⇒ «لا إشارة مسجّلة»', () => {
    const s = vehicleLiveState(row({ fix_time: null as unknown as string }), NOW)
    expect(s.label).toBe('لا إشارة مسجّلة')
  })

  it('الحركة تغلب التوقف: سرعة > 0 مع stopped_since قديم', () => {
    expect(vehicleLiveState(row({ speed: 12, stopped_since: ago(45) }), NOW).kind).toBe('moving')
  })

  it('عتبة الإشارة القديمة ١٠ دقائق', () => {
    expect(STALE_MINUTES).toBe(10)
    expect(vehicleLiveState(row({ fix_time: ago(9) }), NOW).kind).not.toBe('stale')
    expect(vehicleLiveState(row({ fix_time: ago(11) }), NOW).kind).toBe('stale')
  })
})

describe('00420 · عتبة الحركة الحقيقية (إصلاح DB-110)', () => {
  // العطل: نبضة اهتزاز (عينتان، 60 ثانية، 1 كم/س) كانت تصفر مدة التوقف
  // فظهر «37 دقيقة» بدل 01:01:08 عند المزوّد — فرق 24 دقيقة بالضبط.
  it('العتبة 3 كم/س والقيمة 0 ليست حركة', () => {
    expect(MOVE_THRESHOLD_KPH).toBe(3)
    expect(isRealMovement(0)).toBe(false)
    expect(isRealMovement(1)).toBe(false) // ← النبضة المسببة للعطل
    expect(isRealMovement(2.9)).toBe(false)
    expect(isRealMovement(3)).toBe(true)
    expect(isRealMovement(null)).toBe(false)
  })

  it('سرعة 1 كم/س مع توقف منذ ساعة تُعرض «متوقفة» لا «تتحرك»', () => {
    // هذه هي الحالة الواقعية لـ DB-110 عند 17:13
    const s = vehicleLiveState(row({ speed: 1, fix_time: ago(1), stopped_since: ago(61) }), NOW)
    expect(s.kind).toBe('stopped')
    expect(s.label).toBe('متوقفة منذ 1 ساعة و1 دقيقة')
  })

  it('سرعة 1 كم/س لا تُظهر «تتحرك الآن» إطلاقاً', () => {
    const s = vehicleLiveState(row({ speed: 1, stopped_since: ago(30) }), NOW)
    expect(s.label).not.toContain('تتحرك')
  })

  it('سرعة 3 كم/س فما فوق تُعرض «تتحرك الآن»', () => {
    const s = vehicleLiveState(row({ speed: 3, stopped_since: ago(30) }), NOW)
    expect(s.kind).toBe('moving')
    expect(s.label).toContain('تتحرك الآن')
  })

  it('قاعدة البيانات تستخدم نفس العتبة في الوضع والحساب معاً', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261213000200_gps_move_threshold.sql'),
      'utf8',
    )
    // (١) الحالة التشغيلية
    expect(sql).toMatch(/coalesce\(p\.speed, 0\) >= 3 then 'moving'/)
    // (٢) حساب وقت آخر حركة
    expect(sql).toMatch(/coalesce\(h\.speed, 0\) >= 3/)
    // (٣) لا يبقى أي اعتبار للسرعة الموجبة الضئيلة كحركة
    expect(sql).not.toMatch(/coalesce\(p\.speed, 0\) > 0 then 'moving'/)
    expect(sql).not.toMatch(/coalesce\(h\.speed, 0\) > 0/);
  })
})

describe('00419 · صياغة المدة', () => {
  it('أقل من دقيقة / دقائق / ساعات / أيام', () => {
    expect(humanDuration(0.4)).toBe('أقل من دقيقة')
    expect(humanDuration(1)).toBe('1 دقيقة')
    expect(humanDuration(45)).toBe('45 دقيقة')
    expect(humanDuration(60)).toBe('1 ساعة')
    expect(humanDuration(125)).toBe('2 ساعة و5 دقيقة')
    expect(humanDuration(60 * 26)).toBe('1 يوم')
  })

  it('لا تُنتج قيماً سالبة', () => {
    expect(humanDuration(-30)).toBe('أقل من دقيقة')
  })
})

describe('00419 · جسم النافذة', () => {
  it('يعرض الاسم ورقم الآلية سطرين منفصلين', () => {
    renderBody()
    expect(screen.getByText('ميتسوبيشي حاويات نفايات')).toBeTruthy()
    expect(screen.getByText('DB 33')).toBeTruthy()
  })

  it('يعرض سطر الحالة منفصلاً عن بقية التفاصيل', () => {
    renderBody({ speed: 0, stopped_since: ago(30) })
    const state = screen.getByTestId('gps-vehicle-state')
    expect(state.textContent).toContain('متوقفة منذ 30 دقيقة')
    expect(state.getAttribute('data-state')).toBe('stopped')
  })

  it('يعرض اسم السائق الحقيقي', () => {
    renderBody()
    expect(screen.getByText('علي محمد عبد الزهرة')).toBeTruthy()
  })

  it('سائق null ⇒ «غير مرتبط بسائق» ولا «-»', () => {
    renderBody({ driver_name: null, driver_linked: false })
    expect(screen.getByText('غير مرتبط بسائق')).toBeTruthy()
    expect(document.body.textContent).not.toContain('- ')
  })

  it('العنوان الفارغ يفسّره بدل «العنوان غير متوفر» المبهم', () => {
    renderBody({ address: null })
    expect(screen.getByText(/الجهاز لا يرسل عنواناً/)).toBeTruthy()
  })

  it('العنوان النصي «-» لا يُعرض كعنوان', () => {
    renderBody({ address: '-' })
    expect(screen.getByText(/الجهاز لا يرسل عنواناً/)).toBeTruthy()
  })

  it('يعرض العنوان عند وجوده', () => {
    renderBody({ address: 'شارع أبو نواس، بغداد' })
    expect(screen.getByText('شارع أبو نواس، بغداد')).toBeTruthy()
  })

  it('زر التفاصيل يظهر عندما تكون الآلية مرتبطة ويحمل مسارها', () => {
    renderBody()
    const link = screen.getByTestId('gps-vehicle-details') as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('/ops-room/vehicles-database/v1')
    expect(link.textContent).toContain('تفاصيل الآلية')
  })

  it('لا زر تفاصيل لجهاز غير مرتبط بأي آلية', () => {
    renderBody({ garage_vehicle_id: null, db_number: null }, null)
    expect(screen.queryByTestId('gps-vehicle-details')).toBeNull()
  })

  it('جهاز غير مرتبط يعرض معرّف LVN بدل DB', () => {
    renderBody({ garage_vehicle_id: null, db_number: null, vehicle_name: null }, null)
    expect(screen.getByText('LVN 3362')).toBeTruthy()
  })

  it('يعلن الحالة اليدوية للزون والانطلاقية بصدق', () => {
    renderBody()
    expect(screen.getByText('لا توجد انطلاقة')).toBeTruthy()
    expect(screen.getByText('لا يوجد زون مخصص')).toBeTruthy()
  })
})

describe('00419 · أيقونة الإشارة الميتة', () => {
  it('عتبة الرمادي ٦٠ دقيقة وأكبر من عتبة «متوقفة»', () => {
    expect(STALE_ICON_MINUTES).toBe(60)
    expect(STALE_ICON_MINUTES).toBeGreaterThan(STALE_MINUTES)
  })

  it('يصنّف الإشارات القديمة', () => {
    const now = NOW.getTime()
    expect(isStaleFix(ago(5), now)).toBe(false)
    expect(isStaleFix(ago(59), now)).toBe(false)
    expect(isStaleFix(ago(61), now)).toBe(true)
    expect(isStaleFix(null, now)).toBe(true)
    expect(isStaleFix('غير صالح', now)).toBe(true)
  })
})

describe('00419 · عزل الأنماط (لا إتلاف لخرائط أخرى)', () => {
  const mapSrc = readFileSync(join(process.cwd(), 'src/portals/ops-room/pages/Gps/GpsLiveMap.tsx'), 'utf8')

  it('كل قاعدة نافذة الآلية مقيّدة بـ.gps-veh-popup أو .gps-veh-card', () => {
    const css = mapSrc.slice(mapSrc.indexOf('/* 00419'), mapSrc.indexOf('`', mapSrc.indexOf('/* 00419')))
    // كل مُحدِّد ينتهي بـ"{" — نتحقق أن كل واحد منها يبدأ بفئة النافذة
    const selectors = css
      .split('}')
      .map((chunk) => chunk.split('{')[0]!.trim())
      .filter((sel) => sel.startsWith('.'))
      .flatMap((sel) => sel.split(',').map((part) => part.trim()))
    expect(selectors.length).toBeGreaterThan(5)
    for (const sel of selectors) {
      expect(sel, `قاعدة غير معزولة: ${sel}`).toMatch(/^(\.akaram-map-dark )?\.gps-veh-/)
      // وأيضاً: لا تُطبَّق على نافذة غير نافذة الآلية
      if (sel.includes('leaflet-popup')) expect(sel).toContain('.gps-veh-popup')
    }
  })

  it('لا يعدّل قواعد leaflet-popup العامة', () => {
    expect(mapSrc).not.toMatch(/^\.leaflet-popup-content-wrapper/m)
    expect(mapSrc).not.toMatch(/\n\.leaflet-popup-content\s*\{/)
  })

  it('النافذة تستخدم جسم المكوّن وتحمل الفئة الخاصة', () => {
    expect(mapSrc).toContain('<GpsVehiclePopupBody')
    expect(mapSrc).toContain('className="gps-veh-popup"')
    expect(mapSrc).not.toContain('<b>{row.vehicle_name ?? row.device_name}</b>')
  })

  it('00420: الحجم أصغر وأنعم (212px بدل 244px)', () => {
    expect(mapSrc).toContain('maxWidth={232}')
    expect(mapSrc).toContain('minWidth={212}')
  })
})

describe('00419 · عقد الدالة في قاعدة البيانات', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261213000100_gps_live_map_stopped_and_driver.sql'),
    'utf8',
  )

  it('يضيف stopped_since و driver_linked في الذيل (لا يغيّر الأعمدة القديمة)', () => {
    expect(sql).toMatch(/stopped_since timestamptz,\s*\n\s*driver_linked boolean/)
    expect(sql).toMatch(/inside_assigned_zone boolean,/)
  })

  it('stopped_since = آخر لحظة سرعة > 0', () => {
    expect(sql).toMatch(/max\(h\.fix_time\)[\s\S]{0,200}coalesce\(h\.speed, 0\) > 0/)
  })

  it('لا يعرض السائق إلا إذا كان حقيقياً (يحجب النصوص البديلة)', () => {
    expect(sql).toMatch(/not in \('-'[\s\S]{0,60}'غير مسنَد'[\s\S]{0,30}'غير مسند'\)/)
  })

  it('يقرأ driver_employee_id للتحقق من الربط', () => {
    expect(sql).toContain('driver_linked')
    expect(sql).toMatch(/v\.driver_employee_id is not null or dep\.driver_employee_id is not null/)
  })

  it('يحذف الدالة قبل إعادة إنشائها (تغيّر توقيع RETURNS TABLE)', () => {
    expect(sql).toContain('drop function if exists public.gps_lvn_live_map();')
  })
})

describe('وضوح نافذة الآلية في وضعي الخريطة', () => {
  const mapSrc = readFileSync(join(process.cwd(), 'src/portals/ops-room/pages/Gps/GpsLiveMap.tsx'), 'utf8')

  it('يميّز قيم الصفوف العادية وغير المتوفرة', () => {
    renderBody()
    expect(screen.getByText('علي محمد عبد الزهرة')).toHaveClass('gps-veh-card__value')
    expect(screen.getByText('لا توجد انطلاقة')).toHaveClass('gps-veh-card__value--muted')
    expect(screen.getByText('السائق')).toHaveClass('gps-veh-card__label')
  })

  it('يحدد ألوان النصوص في الوضعين ويتغلب على قاعدة روابط Leaflet', () => {
    expect(mapSrc).toContain('.gps-veh-card__label, .gps-veh-card__value--muted { color: #475569; }')
    expect(mapSrc).toContain('.gps-veh-card__value:not(.gps-veh-card__value--muted) { color: #0f172a; }')
    expect(mapSrc).toContain('.akaram-map-dark .gps-veh-card__value--muted { color: #cbd5e1; }')
    expect(mapSrc).toContain('.akaram-map-dark .gps-veh-card__value:not(.gps-veh-card__value--muted) { color: #f1f5f9; }')
    expect(mapSrc).toContain('.gps-veh-popup .gps-veh-card__cta {')
    expect(mapSrc).toContain('.akaram-map-dark .gps-veh-popup .gps-veh-card__cta { background: #164e63; color: #e0f2fe; }')
  })

  it('ألوان النصوص والأزرار تحقق تبايناً لا يقل عن 4.5 إلى 1', () => {
    const luminance = (hex: string) => {
      const rgb = hex.match(/[\da-f]{2}/gi)!.map((part) => parseInt(part, 16) / 255)
      const [r, g, b] = rgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2)
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    for (const [text, background] of [
      ['475569', 'ffffff'], ['0f172a', 'ffffff'],
      ['cbd5e1', '0f172a'], ['f1f5f9', '0f172a'],
      ['ffffff', '0b647c'], ['e0f2fe', '164e63'],
    ]) {
      const values = [luminance(text!), luminance(background!)].sort((a, b) => b - a)
      expect((values[0]! + 0.05) / (values[1]! + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })
})
