/**
 * 00412 — الزونات تصل **بعد** التركيب، ويجب أن تُرسم.
 *
 * ## لماذا هذا الاختبار موجود
 * الشاشة الحقيقية قالت: «زونات الحاويات لا تظهر شيء». وكل اختبارات ما قبل هذا
 * الملف كانت تمرّر الزونات **جاهزة في أول رسم**، فلم تُختبر الحالة الواقعية:
 * `react-query` تُركّب الصفحة بـ`data === undefined` ثم تصل البيانات بعد أجزاء
 * من الثانية.
 *
 * هذا الاختبار يرسم الخريطة بلا زونات، **ثم** يدفع الزونات ويطالب بأن تظهر
 * مساراتها. لو اعتمد الرسم على لقيمة محسوبة قبل وصول البيانات لسقط هنا.
 */
import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'

vi.mock('react-leaflet', () => ({
  useMap: () => ({ flyTo: vi.fn(), getPane: vi.fn(() => ({ style: {} })), createPane: vi.fn(() => ({ style: {} })) }),
  useMapEvents: () => null,
  MapContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TileLayer: () => null,
  Marker: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CircleMarker: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Polygon: ({ children, pathOptions }: { children: ReactNode; pathOptions?: { className?: string } }) => (
    <div data-testid="zone-shape" data-class={pathOptions?.className ?? ''}>
      {children}
    </div>
  ),
  Popup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

import GbsMap from '@features/gbs/GbsMap'
import type { GbsZone } from '@features/gbs/types'

const polygon: [number, number][] = [
  [33.3, 44.4],
  [33.3, 44.5],
  [33.4, 44.5],
]

const platformZone: GbsZone = { id: 'p1', name: 'قاطع الكرادة', source: 'platform', color: '#0e7490', polygon }
const providerZone: GbsZone = { id: 'l1', name: 'منطقة مزوّد', source: 'lvn', color: '#2563eb', polygon }

describe('00412 — الزونات المتأخرة تُرسم', () => {
  it('تُرسم بعد أن تصل، لا في أول رسم فقط', () => {
    const { rerender } = render(<GbsMap containers={[]} zones={[]} heightClass="h-[400px]" />)
    expect(screen.queryAllByTestId('zone-shape')).toHaveLength(0)

    // البيانات وصلت — نفس الشجرة، props جديدة (بالضبط ما يفعله react-query)
    rerender(<GbsMap containers={[]} zones={[platformZone, providerZone]} heightClass="h-[400px]" />)

    // قاطع المنصة فقط افتراضياً
    expect(screen.getAllByTestId('zone-shape')).toHaveLength(1)
    expect(screen.getByTestId('zone-shape').getAttribute('data-class')).toContain('zone-layer--platform')
  })

  it('العدد في الزر يتحدّث مع وصول البيانات', () => {
    const { rerender } = render(<GbsMap containers={[]} zones={[]} heightClass="h-[400px]" />)
    expect(screen.getByTestId('gbs-toggle-zones').textContent).toContain('(0)')
    rerender(<GbsMap containers={[]} zones={[platformZone, providerZone]} heightClass="h-[400px]" />)
    expect(screen.getByTestId('gbs-toggle-zones').textContent).toContain('(1)')
    expect(screen.getByTestId('gbs-provider-zones').textContent).toContain('1')
  })

  it('زون بلا حقل polygon لا يُسقط الخريطة (حماية من بيانات ناقصة)', () => {
    const broken = { ...platformZone, id: 'bad', polygon: undefined as unknown as GbsZone['polygon'] }
    // لا يجب أن يرمي — البيانات الناقصة تُتجاهل أو تُرسم فارغة
    expect(() => render(<GbsMap containers={[]} zones={[broken, platformZone]} heightClass="h-[400px]" />)).not.toThrow()
  })
})
