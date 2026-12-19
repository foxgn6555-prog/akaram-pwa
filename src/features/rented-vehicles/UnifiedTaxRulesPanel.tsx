import { useState } from 'react'
import { DriverTaxRuleEditor } from './DriverTaxRuleEditor'
import type { DriverTaxPolicy } from './tax-policy'
import type { UnifiedTaxDriver } from '@sdk/unified-rented-tax.sdk'

/** مكوّن قيد التطوير: لم يُربط بصفحة الإنتاج أو بنظام الكشوف. */
export function UnifiedTaxRulesPanel({
  month,
  rows,
  onSave,
}: {
  month: string
  rows: UnifiedTaxDriver[]
  onSave: (driverId: string, policy: DriverTaxPolicy, reason: string) => void | Promise<void>
}) {
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <section dir="rtl" className="space-y-3">
      <h2 className="font-bold">قواعد ضريبة السائقين</h2>
      {rows.length === 0 && <p>لا توجد هويات سائقين موثقة بعد.</p>}
      {rows.map((row) => {
        const name = row.employee_name ?? row.external_name ?? 'سائق غير مسمى'
        const policy: DriverTaxPolicy | null =
          row.mode && row.amount !== null ? { mode: row.mode, amount: Number(row.amount) } : null
        return (
          <div key={row.driver_id} className="rounded border p-3">
            <div className="flex items-center gap-3">
              <span className="font-bold">{name}</span>
              <span>
                {policy
                  ? policy.mode === 'fixed'
                    ? `ثابت: ${policy.amount}`
                    : `نسبة: ${policy.amount}٪`
                  : 'لم تُحدد ضريبة'}
              </span>
              <button
                type="button"
                disabled={row.locked}
                onClick={() => setEditing(row.driver_id)}
                className="rounded border px-2 py-1 disabled:opacity-50"
              >
                تحديد الضريبة
              </button>
              {row.locked && <span>الشهر مقفل</span>}
            </div>
            {editing === row.driver_id && (
              <DriverTaxRuleEditor
                key={`${row.driver_id}:${month}`}
                driverName={name}
                month={month}
                initialPolicy={policy}
                disabled={row.locked}
                onSave={async (value, reason) => {
                  await onSave(row.driver_id, value, reason)
                  setEditing(null)
                }}
              />
            )}
          </div>
        )
      })}
    </section>
  )
}
