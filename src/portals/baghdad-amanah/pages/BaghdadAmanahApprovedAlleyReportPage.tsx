import { useDeferredValue, useMemo, useState } from 'react'
import { FileCheck2 } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { useCanI } from '@features/permissions/my-permissions'
import {
  useBaghdadAmanahApprovedAlleyReport,
  useBaghdadAmanahZones,
} from '@features/baghdad-amanah-map/hooks'
import { APPROVED_ALLEY_EXPORT_COLUMNS, APPROVED_ALLEY_EXPORT_PRESETS } from '../lib/export-columns'
import { inclusiveDayCount, todayBaghdad, yesterdayBaghdad } from '../lib/date-range'
import { formatDuration } from '../lib/presentation'
import { AmanahExportMenu } from '../components/AmanahExportMenu'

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
  const totalDwellSeconds = useMemo(
    () => rows.reduce((sum, row) => sum + row.total_dwell_seconds, 0),
    [rows],
  )
  const totalRow = {
    placeday: `الإجمالي · ${rows.length}`,
    alleys_count: alleyCount,
    visits_count: visitCount,
    total_dwell_seconds: totalDwellSeconds,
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
        subtitle="تجميع حسب الآلية واليوم والمحلة؛ يعتمد الخادم الزيارات المؤكدة فقط ويستبعد الأماكن غير النشطة. تصدير CSV أو Excel احترافي أو PDF مع اختيار الأعمدة."
        actions={
          <AmanahExportMenu
            testId="amanah-approved-report-export"
            canExport={canExport}
            disabled={zonesLoading || isLoading || rangeTooLong || invalidRange}
            columns={APPROVED_ALLEY_EXPORT_COLUMNS}
            rows={rows}
            title={`الأزقة المزارة المعتمدة — ${activeZone?.name ?? 'الزون'}`}
            sheetName="الأزقة المعتمدة"
            fileBase={`baghdad-amanah-approved-alleys-${activeZone?.code ?? 'zone'}-${from}-${to}`}
            meta={`${activeZone?.name ?? '—'} · ${from} ← ${to} · ${deferredMahalla ? `المحلة ${deferredMahalla}` : 'كل المحلات'} · ${rows.length} تجميع`}
            totalRow={totalRow}
            presets={APPROVED_ALLEY_EXPORT_PRESETS}
          />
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
            <table className="w-full min-w-[1120px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
                <tr>
                  <th className="p-3">اليوم</th>
                  <th className="p-3">الآلية / السائق</th>
                  <th className="p-3">نوع الآلية</th>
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
                    <td className="p-3 font-bold">{row.vehicle_category_label ?? 'غير محدد'}</td>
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
