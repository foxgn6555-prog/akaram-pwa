import { useDeferredValue, useState } from 'react'
import { Download, FileCheck2 } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { PERMISSION_DENIED_TITLE, useCanI } from '@features/permissions/my-permissions'
import {
  useBaghdadAmanahApprovedAlleyReport,
  useBaghdadAmanahZones,
} from '@features/baghdad-amanah-map/hooks'
import type { BaghdadAmanahApprovedAlleyRow } from '@sdk/baghdad-amanah-map.sdk'
import { downloadCsv } from '../lib/download-csv'
import { inclusiveDayCount, todayBaghdad, yesterdayBaghdad } from '../lib/date-range'
import { formatDuration } from '../lib/presentation'

export default function BaghdadAmanahApprovedAlleyReportPage() {
  const { data: zones = [], isLoading: zonesLoading } = useBaghdadAmanahZones()
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [from, setFrom] = useState(yesterdayBaghdad)
  const [to, setTo] = useState(todayBaghdad)
  const [mahalla, setMahalla] = useState('')
  const deferredMahalla = useDeferredValue(mahalla.trim())
  const activeZoneId = zoneId ?? zones[0]?.id ?? null
  const activeZone = zones.find((zone) => zone.id === activeZoneId)
  const {
    data: rows = [],
    isLoading,
    isError,
  } = useBaghdadAmanahApprovedAlleyReport(activeZoneId, from, to, deferredMahalla)
  const canExport = useCanI('baghdad-amanah.map-planning.approved-alley-report', 'export')
  const rangeDays = inclusiveDayCount(from, to)
  const invalidRange = rangeDays === null
  const rangeTooLong = rangeDays !== null && rangeDays > 32
  const visitCount = rows.reduce((sum, row) => sum + row.visits_count, 0)
  const alleyCount = rows.reduce((sum, row) => sum + row.alleys_count, 0)

  const exportReport = () => {
    if (!canExport || rows.length === 0) return
    downloadCsv(
      `baghdad-amanah-approved-alleys-${activeZone?.code ?? 'zone'}-${from}-${to}.csv`,
      [
        { header: 'اليوم', value: (row: BaghdadAmanahApprovedAlleyRow) => row.placeday },
        { header: 'الزون', value: (row: BaghdadAmanahApprovedAlleyRow) => row.zone_code },
        { header: 'رقم الآلية', value: (row: BaghdadAmanahApprovedAlleyRow) => row.db_number },
        { header: 'اسم الآلية', value: (row: BaghdadAmanahApprovedAlleyRow) => row.vehicle_name },
        { header: 'السائق', value: (row: BaghdadAmanahApprovedAlleyRow) => row.driver_name },
        {
          header: 'رقم المحلة',
          value: (row: BaghdadAmanahApprovedAlleyRow) => row.mahalla_number ?? row.mahalla_code,
        },
        { header: 'المحلة', value: (row: BaghdadAmanahApprovedAlleyRow) => row.mahalla_name },
        {
          header: 'أرقام الأزقة',
          value: (row: BaghdadAmanahApprovedAlleyRow) => row.alley_numbers,
        },
        { header: 'أسماء الأزقة', value: (row: BaghdadAmanahApprovedAlleyRow) => row.alley_names },
        { header: 'عدد الأزقة', value: (row: BaghdadAmanahApprovedAlleyRow) => row.alleys_count },
        {
          header: 'عدد الزيارات المعتمدة',
          value: (row: BaghdadAmanahApprovedAlleyRow) => row.visits_count,
        },
        {
          header: 'المكوث',
          value: (row: BaghdadAmanahApprovedAlleyRow) => formatDuration(row.total_dwell_seconds),
        },
      ],
      rows,
    )
  }

  return (
    <div
      className="mx-auto max-w-7xl space-y-4"
      dir="rtl"
      data-testid="baghdad-amanah-approved-alley-report"
    >
      <ExecPageHeader
        icon="file-text"
        title="الأزقة المزارة المعتمدة"
        subtitle="تجميع حسب الآلية واليوم والمحلة؛ يعتمد الخادم الزيارات المؤكدة فقط ويستبعد الأماكن غير النشطة."
        actions={
          <button
            type="button"
            onClick={exportReport}
            disabled={!canExport || rangeTooLong || invalidRange || rows.length === 0}
            title={!canExport ? PERMISSION_DENIED_TITLE : undefined}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3 text-xs font-black text-cyan-900 shadow disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="amanah-approved-report-export"
          >
            <Download size={15} /> تصدير CSV
          </button>
        }
      />

      <section
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
        aria-label="مرشحات التقرير"
      >
        <label className="text-xs font-black text-slate-700">
          الزون
          <select
            value={activeZoneId ?? ''}
            onChange={(event) => setZoneId(event.target.value || null)}
            disabled={zonesLoading || zones.length === 0}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-approved-zone"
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
          من
          <input
            type="date"
            max={to || undefined}
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="amanah-approved-from"
          />
        </label>
        <label className="text-xs font-black text-slate-700">
          إلى
          <input
            type="date"
            min={from}
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="amanah-approved-to"
          />
        </label>
        <label className="text-xs font-black text-slate-700">
          المحلة (اختياري)
          <input
            value={mahalla}
            onChange={(event) => setMahalla(event.target.value)}
            placeholder="الكود أو الرقم"
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="amanah-approved-mahalla"
          />
        </label>
      </section>

      {invalidRange && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900"
        >
          حدد تاريخ البداية والنهاية بصورة صحيحة، وتأكد أن البداية لا تتجاوز النهاية.
        </p>
      )}
      {rangeTooLong && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900"
        >
          اختر فترة لا تتجاوز ٣٢ يوماً.
        </p>
      )}
      {isError && !rangeTooLong && !invalidRange && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-800"
        >
          تعذر تحميل التقرير. تحقّق من الفترة المختارة ثم أعد المحاولة.
        </p>
      )}

      <section className="grid grid-cols-2 gap-2" aria-label="ملخص التقرير">
        <Metric label="مجاميع الآلية × اليوم × المحلة" value={rows.length} />
        <Metric label="أزقة معتمدة مزارة" value={alleyCount} tone="emerald" />
        <Metric label="زيارات مؤكدة" value={visitCount} tone="cyan" />
        <Metric label="الفترة" value={`${from} ← ${to}`} small />
      </section>

      <section
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        aria-label="التقرير المعتمد"
      >
        {isLoading ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">جارٍ تجهيز التقرير…</p>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center">
            <FileCheck2 className="mx-auto text-slate-300" size={28} />
            <p className="mt-2 text-sm font-bold text-slate-500">
              لا توجد أزقة بزيارات مؤكدة ضمن الاختيار.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
                <tr>
                  <th className="p-3">اليوم</th>
                  <th className="p-3">الآلية / السائق</th>
                  <th className="p-3">المحلة</th>
                  <th className="p-3">أرقام الأزقة</th>
                  <th className="p-3">عدد الأزقة</th>
                  <th className="p-3">الزيارات المعتمدة</th>
                  <th className="p-3">المكوث</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr
                    key={`${row.placeday}-${row.db_number ?? 'vehicle'}-${row.mahalla_code ?? 'no-mahalla'}-${index}`}
                    className="border-t border-slate-100 hover:bg-slate-50/70"
                  >
                    <td className="p-3 font-bold">{row.placeday}</td>
                    <td className="p-3">
                      <p className="font-black text-slate-900">
                        {row.db_number ?? row.vehicle_name ?? '—'}
                      </p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {row.driver_name ?? 'السائق غير محدد'}
                      </p>
                    </td>
                    <td className="p-3">
                      <p className="font-black">{row.mahalla_number ?? row.mahalla_code ?? '—'}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {row.mahalla_name ?? 'اسم المحلة غير مسجل'}
                      </p>
                    </td>
                    <td className="max-w-[320px] p-3 font-black text-violet-800">
                      {row.alley_numbers ?? '—'}
                    </td>
                    <td className="p-3 font-bold">{row.alleys_count}</td>
                    <td className="p-3 font-bold text-emerald-800">{row.visits_count}</td>
                    <td className="p-3 font-bold">{formatDuration(row.total_dwell_seconds)}</td>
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

function Metric({
  label,
  value,
  tone = 'slate',
  small = false,
}: {
  label: string
  value: number | string
  tone?: 'slate' | 'emerald' | 'cyan'
  small?: boolean
}) {
  const styles = {
    slate: 'border-slate-200 bg-white text-slate-900',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    cyan: 'border-cyan-200 bg-cyan-50 text-cyan-900',
  }
  return (
    <div className={`rounded-2xl border p-3 ${styles[tone]}`}>
      <p className="text-[10px] font-bold opacity-70">{label}</p>
      <p className={`mt-1 font-black tabular-nums ${small ? 'text-xs' : 'text-xl'}`}>{value}</p>
    </div>
  )
}
