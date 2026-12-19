import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { UnifiedTaxRulesPanel } from '../../../src/features/rented-vehicles/UnifiedTaxRulesPanel'
import type { UnifiedTaxDriver } from '@sdk/unified-rented-tax.sdk'

const row: UnifiedTaxDriver = {
  driver_id: 'driver',
  employee_id: 'employee',
  external_driver_id: null,
  employee_name: 'سائق',
  external_name: null,
  mode: null,
  amount: null,
  reason: null,
  locked: false,
}
describe('لوحة مسودة الضريبة الموحدة', () => {
  it('تُظهر عدم التحديد وتستدعي الحفظ للسائق المختار', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    render(<UnifiedTaxRulesPanel month="2026-12" rows={[row]} onSave={save} />)
    expect(screen.getByText('لم تُحدد ضريبة')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'تحديد الضريبة' }))
    fireEvent.change(screen.getByLabelText('المبلغ'), { target: { value: '50000' } })
    fireEvent.change(screen.getByLabelText('سبب التحديد'), { target: { value: 'قرار الإدارة' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('driver', { mode: 'fixed', amount: 50000 }, 'قرار الإدارة'),
    )
  })
  it('تبقي النموذج مفتوحاً عند فشل الحفظ ولا تمكّن تعديل المقفل', async () => {
    const save = vi.fn().mockRejectedValue(new Error('failure'))
    const { rerender } = render(<UnifiedTaxRulesPanel month="2026-12" rows={[row]} onSave={save} />)
    fireEvent.click(screen.getByRole('button', { name: 'تحديد الضريبة' }))
    fireEvent.change(screen.getByLabelText('المبلغ'), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText('سبب التحديد'), { target: { value: 'سبب الحفظ' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('لم يُؤكد الحفظ')
    rerender(
      <UnifiedTaxRulesPanel month="2026-12" rows={[{ ...row, locked: true }]} onSave={save} />,
    )
    expect(screen.getByRole('button', { name: 'تحديد الضريبة' })).toBeDisabled()
  })
})
