import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { PERMISSION_DENIED_TITLE, useCanI } from '@features/permissions/my-permissions'
import { useBaghdadAmanahVisits, useBaghdadAmanahZones } from '@features/baghdad-amanah-map/hooks'
import type {
  BaghdadAmanahPlaceKind,
  BaghdadAmanahVisit,
  BaghdadAmanahVisitStatus,
} from '@sdk/baghdad-amanah-map.sdk'
import { downloadCsv } from '../lib/download-csv'
import { todayBaghdad } from '../lib/date-range'
import {
  formatDuration,
  formatTime,
  PLACE_KIND_LABEL,
  VISIT_STATUS_LABEL,
} from '../lib/presentation'

type KindFilter = 'all' | BaghdadAmanahPlaceKind
type StatusFilter = 'all' | BaghdadAmanahVisitStatus

export default function BaghdadAmanahVisitsPage() {
  const { data: zones = [], isLoading: zonesLoading } = useBaghdadAmanahZones()
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [day, setDay] = useState(todayBaghdad)
  const [kind, setKind] = useState<KindFilter>('all')
  const [status, setStatus] = useState<StatusFilter>('all')
  const activeZoneId = zoneId ?? zones[0]?.id ?? null
  const activeZone = zones.find((zone) => zone.id === activeZoneId)
  const {
    data: visits = [],
    isLoading,
    isError,
  } = useBaghdadAmanahVisits(
    activeZoneId,
    day,
    kind === 'all' ? null : kind,
    status === 'all' ? null : status,
  )
  const canExport = useCanI('baghdad-amanah.map-planning.visits', 'export')
  const counts = useMemo(
    () => ({
      total: visits.length,
      confirmed: visits.filter((visit) => visit.status === 'confirmed').length,
      uncertain: visits.filter((visit) => visit.status === 'uncertain').length,
    }),
    [visits],
  )

  const exportVisits = () => {
    if (!canExport || visits.length === 0) return
    downloadCsv(
      `baghdad-amanah-visits-${activeZone?.code ?? 'zone'}-${day}.csv`,
      [
        { header: 'اليوم', value: (row: BaghdadAmanahVisit) => row.placeday },
        {
          header: 'نوع المكان',
          value: (row: BaghdadAmanahVisit) => PLACE_KIND_LABEL[row.place_kind],
        },
        { header: 'الكود', value: (row: BaghdadAmanahVisit) => row.place_code },
        { header: 'الاسم', value: (row: BaghdadAmanahVisit) => row.place_name },
        { header: 'الحالة', value: (row: BaghdadAmanahVisit) => VISIT_STATUS_LABEL[row.status] },
        { header: 'رقم الآلية', value: (row: BaghdadAmanahVisit) => row.db_number },
        { header: 'اسم الآلية', value: (row: BaghdadAmanahVisit) => row.vehicle_name },
        { header: 'السائق', value: (row: BaghdadAmanahVisit) => row.driver_name },
        { header: 'وقت الدخول', value: (row: BaghdadAmanahVisit) => formatTime(row.entered_at) },
        { header: 'وقت الخروج', value: (row: BaghdadAmanahVisit) => formatTime(row.exited_at) },
        { header: 'المكوث', value: (row: BaghdadAmanahVisit) => formatDuration(row.dwell_seconds) },
      ],
      visits,
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4" dir="rtl" data-testid="baghdad-amanah-visits">
      <ExecPageHeader
        icon="activity"
        title="الزيارات"
        subtitle={`${counts.confirmed} مؤكدة · ${counts.uncertain} غير مؤكدة · ${day}`}
        actions={
          <button
            type="button"
            onClick={exportVisits}
            disabled={!canExport || visits.length === 0}
            title={!canExport ? PERMISSION_DENIED_TITLE : undefined}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3 text-xs font-black text-cyan-900 shadow disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="amanah-visits-export"
          >
            <Download size={15} /> تصدير CSV
          </button>
        }
      />

      <section
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
        aria-label="مرشحات الزيارات"
      >
        <label className="text-xs font-black text-slate-700">
          الزون
          <select
            value={activeZoneId ?? ''}
            onChange={(event) => setZoneId(event.target.value || null)}
            disabled={zonesLoading || zones.length === 0}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-visits-zone"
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
          اليوم
          <input
            type="date"
            value={day}
            onChange={(event) => setDay(event.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="amanah-visits-day"
          />
        </label>
        <label className="text-xs font-black text-slate-700">
          نوع المكان
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as KindFilter)}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-visits-kind"
          >
            <option value="all">الكل</option>
            <option value="alley">أزقة</option>
            <option value="street">شوارع</option>
          </select>
        </label>
        <label className="text-xs font-black text-slate-700">
          حالة التأكيد
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as StatusFilter)}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-visits-status"
          >
            <option value="all">كل الحالات</option>
            <option value="confirmed">مؤكدة</option>
            <option value="uncertain">غير مؤكدة</option>
          </select>
        </label>
      </section>

      <section className="grid grid-cols-3 gap-2" aria-label="ملخص الزيارات">
        <Summary label="الزيارات" value={counts.total} tone="slate" />
        <Summary label="المؤكدة" value={counts.confirmed} tone="emerald" />
        <Summary label="غير المؤكدة" value={counts.uncertain} tone="amber" />
      </section>

      {isError && (
        <p
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-800"
        >
          تعذر تحميل الزيارات المصرح بها.
        </p>
      )}
      <section
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        aria-label="سجل الزيارات"
      >
        {isLoading ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">جارٍ تحميل الزيارات…</p>
        ) : visits.length === 0 ? (
          <p className="p-8 text-center text-sm font-bold text-slate-500">
            لا توجد زيارات مطابقة لهذا اليوم والزون.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
                <tr>
                  <th className="p-3">المكان</th>
                  <th className="p-3">النوع</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3">الآلية / السائق</th>
                  <th className="p-3">الدخول</th>
                  <th className="p-3">الخروج</th>
                  <th className="p-3">المكوث</th>
                </tr>
              </thead>
              <tbody>
                {visits.map((visit) => (
                  <tr
                    key={visit.visit_id}
                    className="border-t border-slate-100 hover:bg-slate-50/70"
                  >
                    <td className="p-3">
                      <p className="font-black text-slate-900">{visit.place_code}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {visit.place_name ?? 'بلا اسم'}
                      </p>
                    </td>
                    <td className="p-3">{PLACE_KIND_LABEL[visit.place_kind]}</td>
                    <td className="p-3">
                      <span
                        className={`rounded-full px-2 py-1 text-[10px] font-black ${visit.status === 'confirmed' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}
                      >
                        {VISIT_STATUS_LABEL[visit.status]}
                      </span>
                    </td>
                    <td className="p-3">
                      <p className="font-black">{visit.db_number ?? visit.vehicle_name ?? '—'}</p>
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {visit.driver_name ?? 'السائق غير محدد'}
                      </p>
                    </td>
                    <td className="p-3 font-bold">{formatTime(visit.entered_at)}</td>
                    <td className="p-3 font-bold">{formatTime(visit.exited_at)}</td>
                    <td className="p-3 font-bold">{formatDuration(visit.dwell_seconds)}</td>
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

function Summary({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone: 'slate' | 'emerald' | 'amber'
}) {
  const styles = {
    slate: 'border-slate-200 bg-white text-slate-900',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
  }
  return (
    <div className={`rounded-2xl border p-3 ${styles[tone]}`}>
      <p className="text-[10px] font-bold opacity-70">{label}</p>
      <p className="mt-1 text-xl font-black tabular-nums">{value}</p>
    </div>
  )
}
