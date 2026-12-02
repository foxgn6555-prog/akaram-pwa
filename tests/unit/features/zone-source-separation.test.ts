/**
 * 00411 — زونات المنصة ≠ زونات المزوّد، في **كل** خريطة.
 *
 * ## لماذا اختبار على المصدر لا على الرسم وحده
 * العطل الأصلي لم يكن في مكوّن واحد بل في **نسيان** شاشات: خريطة البيانات
 * الحيّة عُولجت، وستّ شاشات أخرى بقيت ترسم الجدول كله. اختبار يرسم شاشة واحدة
 * كان سيمرّ والعطل قائم. لذلك:
 *   ① اختبارات سلوكية للدوال النقية (الفصل، النمط، الإثراء)
 *   ② حارس مصدري يفشل إن عادت أي خرائط ترسم `zones.data` مباشرةً بلا فصل
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  isPlatformZone,
  splitZones,
  visibleZones,
  zoneLayerStyle,
  zoneSourceLabel,
  providerZoneToggleLabel,
  PLATFORM_ZONE_COLOR,
  PROVIDER_ZONE_COLOR,
} from '@features/gps-lvn/zone-source'
import { zoneSourceToggleStyle } from '@features/gps-lvn/components/zone-toggle.style'
import { tagZoneSources } from '@features/live-tracking/live-map.logic'

const platform = { id: 'p1', name: 'قاطع الكرادة', source: 'platform', color: null }
const provider = { id: 'l1', name: 'منطقة الكرادة', source: 'lvn', color: null }

describe('فصل الزونات', () => {
  it('يميّز قاطع المنصة عن منطقة المزوّد', () => {
    expect(isPlatformZone(platform)).toBe(true)
    expect(isPlatformZone(provider)).toBe(false)
  })

  it('يفصل القائمة إلى صنفين بلا فقدان أي زون', () => {
    const { platform: p, provider: v } = splitZones([platform, provider])
    expect(p).toEqual([platform])
    expect(v).toEqual([provider])
    expect(p.length + v.length).toBe(2)
  })

  it('الافتراضي يعرض زونات المنصة فقط', () => {
    expect(visibleZones([platform, provider], false)).toEqual([platform])
    expect(visibleZones([platform, provider], true)).toHaveLength(2)
  })

  it('زون بلا حقل source يُعدّ منصةً — لا صنف ثالث مخترَع', () => {
    expect(isPlatformZone({ id: 'x', name: 'x' })).toBe(true)
  })
})

describe('الشكل البصري يمنع الالتباس', () => {
  it('قاطع المنصة: خط صلب مع تعبئة', () => {
    const s = zoneLayerStyle(platform)
    expect(s.dashArray).toBeUndefined()
    expect(s.fillOpacity).toBeGreaterThan(0)
    expect(s.weight).toBeGreaterThan(2)
    expect(s.color).toBe(PLATFORM_ZONE_COLOR)
  })

  it('منطقة المزوّد: متقطّعة بلا تعبئة — «مرجع» لا «حديقة أخرى»', () => {
    const s = zoneLayerStyle(provider)
    expect(s.dashArray).toBe('6 5')
    expect(s.fillOpacity).toBe(0)
    expect(s.color).toBe(PROVIDER_ZONE_COLOR)
  })

  it('لون الزون المخصّص يُحترم في الصنفين', () => {
    expect(zoneLayerStyle({ ...platform, color: '#ff0000' }).color).toBe('#ff0000')
    expect(zoneLayerStyle({ ...provider, color: '#00ff00' }).color).toBe('#00ff00')
  })

  it('نصّ المفتاح والوصف موحّد', () => {
    expect(providerZoneToggleLabel(41)).toBe('إظهار زونات المزوّد (41)')
    expect(providerZoneToggleLabel(0)).toBe('إظهار زونات المزوّد')
    expect(zoneSourceLabel(platform)).toBe('قاطع منصة')
    expect(zoneSourceLabel(provider)).toContain('مرجع للمراجعة')
  })
})

describe('نمط مفتاح الزونات', () => {
  it('مشتعل = أزرق، مطفأ = شريحة الخريطة', () => {
    expect(zoneSourceToggleStyle({ compact: false, shown: true, chipClass: 'chip' }).className).toContain('bg-blue-700')
    expect(zoneSourceToggleStyle({ compact: false, shown: false, chipClass: 'chip' }).className).toContain('chip')
  })

  it('المصغّر أصغر فعلاً', () => {
    const small = zoneSourceToggleStyle({ compact: true, shown: false, chipClass: 'c' }).className
    const big = zoneSourceToggleStyle({ compact: false, shown: false, chipClass: 'c' }).className
    expect(small).toContain('text-[10px]')
    expect(big).toContain('text-[11px]')
  })
})

describe('إثراء زونات البث المباشر بالصنف (بلا ترحيل)', () => {
  const liveZones = [{ id: 'p1', name: 'أ' }, { id: 'l1', name: 'ب' }, { id: 'zz', name: 'ج' }]
  const fences = [{ id: 'p1', source: 'platform' }, { id: 'l1', source: 'lvn' }]

  it('يطابق بالمعرّف لا بالاسم', () => {
    const out = tagZoneSources(liveZones, fences)
    expect(out.map((z) => z.source)).toEqual(['platform', 'lvn', 'platform'])
  })

  it('زون مجهول المصدر يبقى منصةً — لا نخفي ما لا نعرف أصله', () => {
    expect(tagZoneSources([{ id: 'zz', name: 'ج' }], fences)[0]!.source).toBe('platform')
  })
})

describe('حارس: لا خريطة ترسم زونات بلا فصل', () => {
  /** كل شاشة ترسم مضلّعات زونات — يجب أن تستعمل نظام `zone-source` */
  const MAP_SCREENS = [
    'src/portals/ops-room/pages/Gps/GpsLiveMap.tsx',
    'src/portals/ops-room/pages/Gps/TripRoutesPage.tsx',
    'src/portals/ops-room/pages/StationFleet/OpsStationOutboundPage.tsx',
    'src/features/gbs/GbsMap.tsx',
    'src/features/live-tracking/LiveMap.tsx',
  ]

  it.each(MAP_SCREENS)('%s يستخدم zoneLayerStyle', (file) => {
    const src = readFileSync(file, 'utf8')
    expect(src).toContain('zoneLayerStyle')
  })

  it.each(MAP_SCREENS.filter((f) => !f.includes('StationOutbound')))('%s يوفّر مفتاح زونات المزوّد', (file) => {
    const src = readFileSync(file, 'utf8')
    expect(src).toMatch(/ProviderZoneToggle|provider-zones/)
  })

  it('لا شاشة خريطة ترسم zones.data مباشرةً بنمط لون ثابت', () => {
    const offenders: string[] = []
    for (const file of MAP_SCREENS) {
      const src = readFileSync(file, 'utf8')
      // النمط القديم: pathOptions={{ color: z.color || ... }}
      if (/pathOptions=\{\{ color: z(one)?\.color \|\|/.test(src)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
