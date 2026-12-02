/**
 * صفحة معاينة للأزونات — **تطوير واختبار فقط**.
 *
 * ## لماذا موجودة في المصدر
 * اختبارات jsdom تبدّل `react-leaflet` بمكوّنات وهمية، فلا تُثبت أي شيء عن
 * الشكل (سماكة الخط، التقطيع، التعبئة) — وهي بالضبط ما تفتقده مشكلة 00411.
 * هذه الصفحة تُركّب `GbsMap` الحقيقي ببيانات ثابتة (٣ زونات: قاطعان + منطقة
 * مزوّد) بلا تسجيل دخول وبلا شبكة، فيستطيع Playwright قراءة الأنماط المحسوبة
 * من `<path>` الفعلي الذي يرسمه Leaflet.
 *
 * ## الأمان
 * لا تُسجَّل في راوتر الإنتاج إلا حين `import.meta.env.DEV` — تُقصى من حزمة
 * الإنتاج بالكامل (Vite يستبدل الشرط بـ`false` فيُحذف الفرع شجرةً).
 */
import GbsMap from '@features/gbs/GbsMap'
import type { GbsZone } from '@features/gbs/types'

const ZONES: GbsZone[] = [
  {
    id: 'platform-1',
    name: 'قاطع الكرادة',
    source: 'platform',
    color: '#0e7490',
    polygon: [
      [33.30, 44.38],
      [33.30, 44.42],
      [33.33, 44.42],
      [33.33, 44.38],
    ],
  },
  {
    id: 'platform-2',
    name: 'قاطع الأعظمية',
    source: 'platform',
    color: '#0e7490',
    polygon: [
      [33.34, 44.36],
      [33.34, 44.40],
      [33.37, 44.40],
      [33.37, 44.36],
    ],
  },
  {
    id: 'provider-1',
    name: 'منطقة الكرادة (LVN)',
    source: 'lvn',
    color: '#2563eb',
    polygon: [
      [33.29, 44.37],
      [33.29, 44.43],
      [33.34, 44.43],
      [33.34, 44.37],
    ],
  },
]

export default function ZonesPreviewPage() {
  return (
    <div dir="rtl" className="min-h-dvh space-y-3 bg-slate-100 p-4" data-testid="zones-preview">
      <h1 className="text-lg font-black text-slate-800">معاينة فصل الزونات — زونات المنصة مقابل زونات المزوّد</h1>
      <p className="max-w-2xl text-xs font-bold text-slate-600">
        قاطعان من المنصة (خط صلب بتعبئة) ومنطقة مزوّد واحدة (خط متقطّع بلا تعبئة).
        المفتاح الأزرق يُظهر/يُخفي زونات المزوّد. هذه الصفحة للتطوير فقط.
      </p>
      <div className="h-[600px]">
        <GbsMap containers={[]} zones={ZONES} heightClass="h-[600px]" testId="gbs-map" />
      </div>
    </div>
  )
}
