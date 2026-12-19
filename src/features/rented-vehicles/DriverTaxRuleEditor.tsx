import { useState, type FormEvent } from 'react'
import type { DriverTaxPolicy } from './tax-policy'

/** مكوّن مستقل قيد التطوير؛ لا يُوصَل بالكشوف قبل اعتماد طبقة قاعدة البيانات. */
export function DriverTaxRuleEditor({
  driverName,
  month,
  initialPolicy,
  disabled,
  onSave,
}: {
  driverName: string
  month: string
  initialPolicy: DriverTaxPolicy | null
  disabled?: boolean
  onSave: (policy: DriverTaxPolicy, reason: string) => void | Promise<void>
}) {
  const [mode, setMode] = useState<'fixed' | 'percent'>(initialPolicy?.mode ?? 'fixed')
  const [value, setValue] = useState(initialPolicy ? String(initialPolicy.amount) : '')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const amount = Number(value)
  const valid =
    value.trim() !== '' &&
    Number.isFinite(amount) &&
    amount >= 0 &&
    (mode !== 'percent' || amount <= 100) &&
    reason.trim().length >= 3
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (disabled || saving || !valid) return
    setSaving(true)
    setError(false)
    try {
      await onSave({ mode, amount }, reason.trim())
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
      dir="rtl"
    >
      <h3 className="font-bold">ضريبة السائق: {driverName}</h3>
      <p className="text-sm text-slate-600">الشهر: {month}</p>
      <p className="text-sm text-slate-600">
        المبلغ الثابت لكل آلية، والنسبة على الإجمالي الشهري للسائق.
      </p>
      <label className="block text-sm">
        نوع الضريبة
        <select
          aria-label="نوع الضريبة"
          value={mode}
          onChange={(e) => setMode(e.target.value as 'fixed' | 'percent')}
          disabled={disabled}
          className="ms-2 rounded border p-1"
        >
          <option value="fixed">مبلغ ثابت</option>
          <option value="percent">نسبة من المستحق</option>
        </select>
      </label>
      <label className="block text-sm">
        {mode === 'fixed' ? 'المبلغ' : 'النسبة ٪'}
        <input
          aria-label={mode === 'fixed' ? 'المبلغ' : 'النسبة'}
          type="number"
          min="0"
          max={mode === 'percent' ? 100 : undefined}
          step="0.01"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          disabled={disabled}
          className="ms-2 rounded border p-1"
        />
      </label>
      <label className="block text-sm">
        سبب التحديد
        <input
          aria-label="سبب التحديد"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={disabled}
          className="ms-2 rounded border p-1"
        />
      </label>
      {error && <p role="alert">تعذر حفظ الضريبة. لم يُؤكد الحفظ.</p>}
      <button
        type="submit"
        disabled={disabled || saving || !valid}
        className="rounded bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50"
      >
        حفظ
      </button>
    </form>
  )
}
