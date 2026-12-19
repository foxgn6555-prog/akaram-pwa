import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DriverTaxRuleEditor } from '../../../src/features/rented-vehicles/DriverTaxRuleEditor'

describe('محرر ضريبة السائق', () => {
  it('لا يحفظ افتراضياً، ويتيح للمعاون تحديد نسبة مع سبب', async () => {
    const save = vi.fn()
    render(
      <DriverTaxRuleEditor driverName="سائق" month="2026-12" initialPolicy={null} onSave={save} />,
    )
    const button = screen.getByRole('button', { name: 'حفظ' })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText('نوع الضريبة'), { target: { value: 'percent' } })
    fireEvent.change(screen.getByLabelText('النسبة'), { target: { value: '3' } })
    expect(button).toBeDisabled()
    fireEvent.change(screen.getByLabelText('سبب التحديد'), { target: { value: 'قرار الإدارة' } })
    fireEvent.click(button)
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ mode: 'percent', amount: 3 }, 'قرار الإدارة'),
    )
    await waitFor(() => expect(button).not.toBeDisabled())
  })
  it('يرفض نسبة أكثر من 100 ويسمح بتحديد مبلغ ثابت', async () => {
    const save = vi.fn()
    render(
      <DriverTaxRuleEditor driverName="سائق" month="2026-12" initialPolicy={null} onSave={save} />,
    )
    fireEvent.change(screen.getByLabelText('نوع الضريبة'), { target: { value: 'percent' } })
    fireEvent.change(screen.getByLabelText('النسبة'), { target: { value: '101' } })
    fireEvent.change(screen.getByLabelText('سبب التحديد'), { target: { value: 'قرار الإدارة' } })
    expect(screen.getByRole('button', { name: 'حفظ' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('نوع الضريبة'), { target: { value: 'fixed' } })
    fireEvent.change(screen.getByLabelText('المبلغ'), { target: { value: '50000' } })
    fireEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ mode: 'fixed', amount: 50000 }, 'قرار الإدارة'),
    )
    await waitFor(() => expect(screen.getByRole('button', { name: 'حفظ' })).not.toBeDisabled())
  })
})
