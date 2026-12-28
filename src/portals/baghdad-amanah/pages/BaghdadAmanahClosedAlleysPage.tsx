import { useMemo, useState } from 'react'
import { AlertTriangle, LockKeyhole } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { useCanI } from '@features/permissions/my-permissions'
import {
  useBaghdadAmanahClosedAlleys,
  useBaghdadAmanahZones,
} from '@features/baghdad-amanah-map/hooks'
import { CLOSED_ALLEY_EXPORT_COLUMNS, CLOSED_ALLEY_EXPORT_PRESETS } from '../lib/export-columns'
import { formatDateTime } from '../lib/presentation'
import { AmanahExportMenu } from '../components/AmanahExportMenu'

const REPORT_NOTE =
  'آليات الكابسات لا تستطيع دخول هذه الأزقة؛ وتتم معالجتها بآليات أصغر أو بإدخال العمال إليها.'

export default function BaghdadAmanahClosedAlleysPage() {
  const { data: zones = [], isLoading: zonesLoading } = useBaghdadAmanahZones()
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const activeZoneId = zoneId ?? zones[0]?.id ?? null
  const activeZone = zones.find((zone) => zone.id === activeZoneId)
  const { data: alleys = [], isLoading, isError } = useBaghdadAmanahClosedAlleys(activeZoneId)
  const canExport = useCanI('baghdad-amanah.map-planning.closed-alleys', 'export')

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ar-IQ')
    if (!query) return alleys
    return alleys.filter((alley) =>
      [
        alley.place_code,
        alley.place_name,
        alley.mahalla_code,
        alley.mahalla_number,
        alley.mahalla_name,
        alley.out_of_scope_reason,
      ].some((value) => (value ?? '').toLocaleLowerCase('ar-IQ').includes(query)),
    )
  }, [alleys, search])

  const withReasonCount = filtered.filter((alley) =>
    Boolean(alley.out_of_scope_reason?.trim()),
  ).length

  return (
    <div
      className="mx-auto max-w-7xl space-y-4"
      dir="rtl"
      data-testid="baghdad-amanah-closed-alleys"
    >
      <ExecPageHeader
        icon="alert-triangle"
        title="الأزقة المغلقة خارج التغطية"
        subtitle={`${activeZone?.name ?? 'اختر الزون'} · الأزقة المرتبطة بمحلة التي أوقفتها غرفة العمليات`}
        actions={
          <AmanahExportMenu
            testId="amanah-closed-alleys-export"
            canExport={canExport}
            disabled={zonesLoading || isLoading}
            columns={CLOSED_ALLEY_EXPORT_COLUMNS}
            rows={filtered}
            title={`تقرير الأزقة المغلقة — ${activeZone?.name ?? 'الزون'}`}
            sheetName="الأزقة المغلقة"
            fileBase={`baghdad-amanah-closed-alleys-${activeZone?.code ?? 'zone'}`}
            meta={`${activeZone?.name ?? '—'} · ${REPORT_NOTE}`}
            presets={CLOSED_ALLEY_EXPORT_PRESETS}
          />
        }
      />

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2">
        <label className="text-xs font-black text-slate-700">
          الزون
          <select
            value={activeZoneId ?? ''}
            onChange={(event) => setZoneId(event.target.value || null)}
            disabled={zonesLoading || zones.length === 0}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-closed-alleys-zone"
          >
            {zones.length === 0 && <option value="">لا توجد زونات</option>}
            {zones.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {zone.name} · {zone.code}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-black text-slate-700">
          بحث في الزقاق والمحلة والسبب
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="كود أو اسم أو سبب الإيقاف"
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="amanah-closed-alleys-search"
          />
        </label>
      </section>

      <aside
        className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold leading-7 text-amber-950"
        role="note"
      >
        <AlertTriangle className="mt-1 shrink-0 text-amber-700" size={18} />
        <p>{REPORT_NOTE}</p>
      </aside>

      <section className="grid grid-cols-2 gap-2" aria-label="ملخص الأزقة المغلقة">
        <Metric label="أزقة مغلقة مرتبطة بمحلة" value={filtered.length} />
        <Metric label="أسباب مسجلة" value={withReasonCount} />
      </section>

      {isError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-800"
        >
          تعذر تحميل تقرير الأزقة المغلقة المصرح به.
        </p>
      )}

      <section
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        aria-label="تقرير الأزقة المغلقة"
      >
        {zonesLoading || isLoading ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">جارٍ تحميل التقرير…</p>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center">
            <LockKeyhole className="mx-auto text-slate-300" size={28} />
            <p className="mt-2 text-sm font-bold text-slate-500">
              لا توجد أزقة مغلقة مرتبطة بمحلة ضمن الزون والبحث المحددين.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
                <tr>
                  <th className="p-3">الزقاق</th>
                  <th className="p-3">المحلة</th>
                  <th className="p-3">سبب الإيقاف</th>
                  <th className="p-3">تاريخ الإيقاف</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((alley) => (
                  <tr
                    key={alley.place_id}
                    className="border-t border-slate-100 align-top hover:bg-slate-50/70"
                  >
                    <td className="p-3">
                      <p className="font-black text-violet-900">{alley.place_code}</p>
                      <p className="mt-1 text-[10px] text-slate-600">
                        {alley.place_name ?? 'بلا اسم'}
                      </p>
                    </td>
                    <td className="p-3">
                      <p className="font-black">
                        {alley.mahalla_number ?? alley.mahalla_code ?? '—'}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-600">
                        {alley.mahalla_name ?? 'اسم المحلة غير مسجل'}
                      </p>
                    </td>
                    <td className="max-w-[520px] whitespace-pre-wrap p-3 leading-6 text-slate-800">
                      {alley.out_of_scope_reason?.trim() || 'لم يُسجّل سبب الإيقاف بعد'}
                    </td>
                    <td className="p-3 font-bold text-slate-600">
                      {formatDateTime(alley.out_of_scope_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-cyan-200 bg-cyan-50 p-3 text-cyan-950">
      <p className="text-[10px] font-bold opacity-70">{label}</p>
      <p className="mt-1 text-xl font-black tabular-nums">{value}</p>
    </div>
  )
}
