import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const mock = vi.hoisted(() => ({
  zones: [{ id: 'zone-1', code: 'Z1', name: 'الكرادة' }],
  alleys: [
    {
      place_id: 'alley-1',
      place_code: 'ALY-001',
      place_name: 'زقاق النخيل',
      mahalla_id: 'mahalla-1',
      mahalla_code: 'MHL-01',
      mahalla_number: '101',
      mahalla_name: 'النخيل',
      out_of_scope_reason: 'الممر ضيق',
      out_of_scope_at: '2026-11-24T09:00:00.000Z',
    },
  ],
  mutate: vi.fn(),
}))

vi.mock('@features/map-planning/hooks/useMapPlanning', () => ({
  useMapZones: () => ({ data: mock.zones, isLoading: false }),
  useClosedMapAlleys: () => ({ data: mock.alleys, isLoading: false, isError: false }),
  useSetPlaceScope: () => ({ mutate: mock.mutate, isPending: false }),
}))

vi.mock('@features/permissions/my-permissions', () => ({ useCanI: () => true }))

import OpsMapClosedAlleysPage from '@portals/ops-room/pages/MapPlanning/OpsMapClosedAlleysPage'

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/ops-room/map-planning/closed-alleys']}>
      <OpsMapClosedAlleysPage />
    </MemoryRouter>,
  )
}

describe('غرفة العمليات — إدارة الأزقة المغلقة', () => {
  beforeEach(() => mock.mutate.mockClear())

  it('يعرض الزقاق والمحلة وسبب الإيقاف القابل للتحرير', () => {
    renderPage()

    expect(screen.getByText('ALY-001')).toBeInTheDocument()
    expect(screen.getByText('النخيل')).toBeInTheDocument()
    expect(screen.getByTestId('closed-alley-reason-alley-1')).toHaveValue('الممر ضيق')
  })

  it('يحفظ السبب المعدّل عبر نطاق الزقاق مع الإبقاء عليه موقوفاً', () => {
    renderPage()
    fireEvent.change(screen.getByTestId('closed-alley-reason-alley-1'), {
      target: { value: '  لا يمكن للكابسة دخول الممر  ' },
    })
    fireEvent.click(screen.getByTestId('closed-alley-save-alley-1'))

    expect(mock.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'alley',
        id: 'alley-1',
        zoneId: 'zone-1',
        stop: true,
        reason: 'لا يمكن للكابسة دخول الممر',
        reasonOnly: true,
      }),
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    )
  })
})
