import { useMemo, useState } from 'react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { useCanI } from '@features/permissions/my-permissions'
import {
  useBaghdadAmanahCoverage,
  useBaghdadAmanahCoverageRollup,
  useBaghdadAmanahZones,
} from '@features/baghdad-amanah-map/hooks'
import type { BaghdadAmanahCoverageRow, BaghdadAmanahPlaceKind } from '@sdk/baghdad-amanah-map.sdk'
import { COVERAGE_EXPORT_COLUMNS, COVERAGE_EXPORT_PRESETS } from '../lib/export-columns'
import { inclusiveDayCount, todayBaghdad } from '../lib/date-range'
import { formatDuration, PLACE_KIND_LABEL } from '../lib/presentation'
import { AmanahExportMenu } from '../components/AmanahExportMenu'

type KindFilter = 'all' | BaghdadAmanahPlaceKind
type StateFilter = 'all' | 'visited' | 'not-visited'
const EMPTY_COVERAGE: BaghdadAmanahCoverageRow[] = []

export default function BaghdadAmanahCoveragePage() {
  const { data: zones = [], isLoading: zonesLoading } = useBaghdadAmanahZones()
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [from, setFrom] = useState(todayBaghdad)
  const [to, setTo] = useState(todayBaghdad)
  const [kind, setKind] = useState<KindFilter>('all')
  const [state, setState] = useState<StateFilter>('all')
  const [search, setSearch] = useState('')
  const activeZoneId = zoneId ?? zones[0]?.id ?? null
  const activeZone = zones.find((zone) => zone.id === activeZoneId)
  const kindParam = kind === 'all' ? null : kind
  const placesQuery = useBaghdadAmanahCoverage(activeZoneId, from, to, kindParam)
  const rollupQuery = useBaghdadAmanahCoverageRollup(activeZoneId, from, to, kindParam)
  const places = placesQuery.data ?? EMPTY_COVERAGE
  const rollup = rollupQuery.data
  const canExport = useCanI('baghdad-amanah.map-planning.coverage', 'export')

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ar-IQ')
    return places.filter((row) => {
      if (state === 'visited' && !row.visited) return false
      if (state === 'not-visited' && row.visited) return false
      return (
        !query ||
        [row.place_code, row.place_name, row.mahalla_code].some((value) =>
          (value ?? '').toLocaleLowerCase('ar-IQ').includes(query),
        )
      )
    })
  }, [places, search, state])

  const rangeDays = inclusiveDayCount(from, to)
  const invalidRange = rangeDays === null
  const periodTooLong = rangeDays !== null && rangeDays > 93
  const totalRow = useMemo(
    () => ({
      place_code: `الإجمالي · ${filtered.length}`,
      coverage_state: `${filtered.filter((row) => row.confirmed).length} مؤكدة · ${filtered.filter((row) => row.visited && !row.confirmed).length} غير مؤكدة`,
      uncertain_visits: filtered.reduce((sum, row) => sum + row.uncertain_visits, 0),
      visits_count: filtered.reduce((sum, row) => sum + row.visits_count, 0),
      total_dwell_seconds: filtered.reduce((sum, row) => sum + row.total_dwell_seconds, 0),
      length_m: filtered.reduce((sum, row) => sum + row.length_m, 0),
    }),
    [filtered],
  )

  return (
    <div className="mx-auto max-w-7xl space-y-4" dir="rtl" data-testid="baghdad-amanah-coverage">
      <ExecPageHeader
        icon="gauge"
        title="التغطية"
        subtitle={`${activeZone?.name ?? 'اختر الزون'} · ${from} ← ${to}`}
        actions={
          <AmanahExportMenu
            testId="amanah-coverage-export"
            canExport={canExport}
            disabled={zonesLoading || placesQuery.isLoading || periodTooLong || invalidRange}
            columns={COVERAGE_EXPORT_COLUMNS}
            rows={filtered}
            title={`تقرير تغطية أمانة بغداد — ${activeZone?.name ?? 'الزون'}`}
            sheetName="التغطية"
            fileBase={`baghdad-amanah-coverage-${activeZone?.code ?? 'zone'}-${from}-${to}`}
            meta={`${activeZone?.name ?? '—'} · ${from} ← ${to} · ${kind === 'all' ? 'كل الأماكن' : PLACE_KIND_LABEL[kind]} · ${state === 'all' ? 'كل الحالات' : state === 'visited' ? 'المزارة' : 'غير المزارة'}`}
            totalRow={totalRow}
            presets={COVERAGE_EXPORT_PRESETS}
          />
        }
      />

      <section
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-5"
        aria-label="مرشحات التغطية"
      >
        <label className="text-xs font-black text-slate-700">
          الزون
          <select
            value={activeZoneId ?? ''}
            onChange={(event) => setZoneId(event.target.value || null)}
            disabled={zonesLoading || zones.length === 0}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-coverage-zone"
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
            data-testid="amanah-coverage-from"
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
            data-testid="amanah-coverage-to"
          />
        </label>
        <label className="text-xs font-black text-slate-700">
          نوع المكان
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as KindFilter)}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-coverage-kind"
          >
            <option value="all">الكل</option>
            <option value="alley">أزقة</option>
            <option value="street">شوارع</option>
          </select>
        </label>
        <label className="text-xs font-black text-slate-700">
          بحث
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="كود أو اسم أو محلة"
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="amanah-coverage-search"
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
      {periodTooLong && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900"
        >
          اختر فترة لا تتجاوز ٩٣ يوماً.
        </p>
      )}
      {(placesQuery.isError || rollupQuery.isError) && !periodTooLong && !invalidRange && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-800"
        >
          تعذر تحميل التغطية. تحقّق من الفترة المختارة ثم أعد المحاولة.
        </p>
      )}

      <section className="grid grid-cols-2 gap-2 md:grid-cols-4" aria-label="ملخص التغطية">
        <Metric label="الأماكن الفعالة" value={rollup?.places_total ?? '—'} />
        <Metric label="تمت زيارتها" value={rollup?.places_visited ?? '—'} tone="emerald" />
        <Metric label="لم تُزر" value={rollup?.places_not_entered ?? '—'} tone="amber" />
        <Metric label="نسبة التغطية" value={rollup ? `${rollup.coverage_pct}%` : '—'} tone="cyan" />
      </section>

      <section
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        aria-label="صفوف التغطية"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <p className="text-xs font-black text-slate-700">
            {filtered.length} من {places.length} مكاناً
          </p>
          <div className="flex gap-1" role="group" aria-label="حالة الزيارة">
            {(['all', 'visited', 'not-visited'] as StateFilter[]).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={state === value}
                onClick={() => setState(value)}
                className={`rounded-lg px-2.5 py-1.5 text-[10px] font-black ${state === value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}
              >
                {value === 'all' ? 'الكل' : value === 'visited' ? 'مزار' : 'لم يُزر'}
              </button>
            ))}
          </div>
        </div>
        {placesQuery.isLoading ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">جارٍ تحميل التغطية…</p>
        ) : filtered.length === 0 ? (
          <p className="p-8 text-center text-sm font-bold text-slate-500">
            لا توجد أماكن مطابقة للمرشحات.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
                <tr>
                  <th className="p-3">الكود / الاسم</th>
                  <th className="p-3">النوع</th>
                  <th className="p-3">المحلة</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3">الزيارات · الأيام</th>
                  <th className="p-3">الآليات</th>
                  <th className="p-3">المكوث</th>
                  <th className="p-3">الطول · العرض</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const label = !row.visited ? 'لم تُزر' : row.confirmed ? 'مؤكدة' : 'غير مؤكدة'
                  const tone = !row.visited
                    ? 'bg-slate-100 text-slate-700'
                    : row.confirmed
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-amber-50 text-amber-800'
                  return (
                    <tr
                      key={`${row.place_kind}-${row.place_id}`}
                      className="border-t border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="p-3">
                        <p className="font-black text-slate-900">{row.place_code}</p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          {row.place_name ?? 'بلا اسم'}
                        </p>
                      </td>
                      <td className="p-3">{PLACE_KIND_LABEL[row.place_kind]}</td>
                      <td className="p-3">{row.mahalla_code ?? '—'}</td>
                      <td className="p-3">
                        <span className={`rounded-full px-2 py-1 text-[10px] font-black ${tone}`}>
                          {label}
                        </span>
                      </td>
                      <td className="p-3 font-bold">
                        {row.visits_count} · {row.days_visited}
                      </td>
                      <td className="p-3 font-bold">{row.vehicles_count}</td>
                      <td className="p-3 font-bold">{formatDuration(row.total_dwell_seconds)}</td>
                      <td className="p-3 font-bold">
                        {row.length_m} م · {row.width_m ?? '—'} م
                      </td>
                    </tr>
                  )
                })}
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
}: {
  label: string
  value: string | number
  tone?: 'slate' | 'emerald' | 'amber' | 'cyan'
}) {
  const styles = {
    slate: 'border-slate-200 bg-white text-slate-900',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    cyan: 'border-cyan-200 bg-cyan-50 text-cyan-900',
  }
  return (
    <div className={`rounded-2xl border p-3 ${styles[tone]}`}>
      <p className="text-[10px] font-bold opacity-70">{label}</p>
      <p className="mt-1 text-xl font-black tabular-nums">{value}</p>
    </div>
  )
}
