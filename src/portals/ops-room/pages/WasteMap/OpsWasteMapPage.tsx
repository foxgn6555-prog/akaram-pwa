/**
 * 00384 — وحدة «خريطة النفايات (بقع التوقف)» — غرفة العمليات.
 * تعرض الشهر السابق افتراضياً من النسخة الليلية (gps_hotspots). فلاتر: الشهر، القاطع (متعدد)، الصنف (الخفيف مخفي افتراضياً)،
 * التكرار، عدد الآليات؛ عدّاد وملخص؛ إطار ثابت؛ ملء الشاشة؛ قائمة أعلى البقع (أسفل الخريطة على الهاتف).
 * الموظفون لا يصلون (RLS + دالة القاعدة). 00385: لوحة تفاصيل البقعة، تصدير Excel/PDF، ومقارنة مع الشهر السابق.
 */
import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ExecPageHeader, HeaderButton } from '@components/executive/ExecPageHeader'
import HotspotDetailPanel from '@features/gps-hotspots/HotspotDetailPanel'
import { downloadHotspotsExcel, filtersLabel, printHotspotsReport } from '@features/gps-hotspots/export'
import { gpsHotspots } from '@sdk/gps-hotspots.sdk'
import { useUiStore } from '@stores/ui.store'
import WasteMap from '@features/gps-hotspots/WasteMap'
import { useGpsHotspotDetail, useGpsHotspots, useGpsHotspotsMonthStats } from '@features/gps-hotspots/hooks'
import type { GpsHotspot, GpsHotspotsMonth } from '@sdk/gps-hotspots.sdk'
import { CLASS_COLOR, CLASS_LABEL, DEFAULT_FILTERS, HOTSPOT_CLASSES, HOTSPOT_RECURRENCES, MIN_VEHICLES_OPTIONS, RECURRENCE_LABEL, applyFilters, spotPlace, classThresholdLabel, defaultMonth, fmtMinutes, monthLabel, radiusLabel, recurrenceThresholdLabel, summarize, toggleIn, compareMonths, deltaLabel, spotSectorIds, locateHotspotsFromGeofences, visibleSectorOptions, type WasteMapFilters } from '@features/gps-hotspots/hotspots.logic'
import { useGpsMapGeofences } from '@features/gps-lvn/hooks'
import { useSectors } from '@features/sector'
import { lvnErrorToast } from '@features/gps-lvn/lvn-errors'

const n = (v: number) => v.toLocaleString('en-US')
const chip = (on: boolean, color?: string) => clsx('rounded-xl border px-2.5 py-1.5 text-[11px] font-black transition', on ? 'border-transparent text-white' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50', on && !color && 'bg-slate-900')

/** readOnly (00386-أ): المدير المفوض/النائب — بلا تصدير */
/** 00405: دمج التفاصيل الكاملة (vehicles/days/hours) في صفوف القائمة عند التصدير فقط */
async function withFullDetails(rows: GpsHotspot[]): Promise<GpsHotspot[]> {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const detail = await gpsHotspots.details(rows.map((r) => r.id)).catch(() => [])
  for (const d of detail) { const base = byId.get(d.id); if (base) byId.set(d.id, { ...base, ...d }) }
  return rows.map((r) => byId.get(r.id) ?? r)
}

export default function OpsWasteMapPage({ readOnly = false, testId = 'ops-waste-map-page' }: { readOnly?: boolean; testId?: string } = {}) {
  const [month, setMonth] = useState<string | null>(null)
  const [filters, setFilters] = useState<WasteMapFilters>(DEFAULT_FILTERS)
  const [selected, setSelected] = useState<number | null>(null)
  const statsQ = useGpsHotspotsMonthStats()
  // 00390: الشهر الافتراضي يُحسب من ملخّص الأشهر (٦٠٠ بايت) قبل الطلب الثقيل ⇒ طلب واحد بدل طلبين
  const statsMonths = useMemo<GpsHotspotsMonth[]>(() => (statsQ.data ?? []).map((m) => ({ month: m.month, rows: m.spots, synced_at: m.updated_at })), [statsQ.data])
  const autoMonth = useMemo(() => month ?? defaultMonth(statsMonths), [month, statsMonths])
  const q = useGpsHotspots(autoMonth, Boolean(autoMonth) || statsQ.isFetched)
  const toast = useUiStore((st) => st.addToast)
  const [exporting, setExporting] = useState(false)
  const sectorsQ = useSectors()
  const geofencesQ = useGpsMapGeofences()
  const months = useMemo(() => q.data?.months ?? statsMonths, [q.data, statsMonths])
  // احتياط: لو جاءت قائمة الأشهر من الطلب مختلفة عن الملخّص ننتقل للشهر الافتراضي الجديد
  useEffect(() => { if (month === null && q.data?.months?.length) { const d = defaultMonth(q.data.months); if (d && d !== autoMonth) setMonth(d) } }, [month, q.data?.months, autoMonth])
  const all = useMemo(() => locateHotspotsFromGeofences(q.data?.rows ?? [], geofencesQ.data ?? [], sectorsQ.data ?? []), [q.data, geofencesQ.data, sectorsQ.data])
  const rows = useMemo(() => applyFilters(all, filters), [all, filters])
  const sum = useMemo(() => summarize(rows), [rows])
  const shownMonth = q.data?.month ?? autoMonth
  const thresholds = q.data?.sync?.thresholds ?? null
  const sectorOptions = useMemo(() => {
    const inData = new Map<number, string>()
    for (const h of all) { if (h.geo_sector_id != null) inData.set(h.geo_sector_id, h.geo_sector_name ?? String(h.geo_sector_id)); else h.sector_ids.forEach((id, i) => inData.set(id, h.sector_names[i] ?? String(id))) }
    for (const s of sectorsQ.data ?? []) if (!inData.has(s.id)) inData.set(s.id, s.name)
    return [...inData.entries()].sort((a, b) => a[1].localeCompare(b[1], 'ar'))
  }, [all, sectorsQ.data])
  const sectorCoverage = useMemo(() => {
    const counts = new Map<number, number>()
    let unlocated = 0
    for (const h of all) {
      const ids = spotSectorIds(h)
      if (!ids.length) { unlocated++; continue }
      for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return { counts, unlocated }
  }, [all])
  const top = useMemo(() => [...rows].sort((a, b) => b.total_minutes - a.total_minutes).slice(0, 30), [rows])
  const set = (patch: Partial<WasteMapFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const selectedSpot = useMemo(() => rows.find((h) => h.id === selected) ?? null, [rows, selected])
  // 00405: تفاصيل البقعة (الآليات/الساعات/الأيام) تُجلب عند فتح اللوحة فقط
  const detailQ = useGpsHotspotDetail(selected)
  /** التصدير يحتاج الحقول الكاملة: تُجلب مرة واحدة لكل الصفوف المفلترة قبل بناء الملف (نفس محتوى الملف السابق) */
  const withDetails = async () => (rows.length === 0 ? rows : await withFullDetails(rows))
  const sectorNames = useMemo(() => new Map(sectorOptions), [sectorOptions])
  // 00389: لا تُعرض أزرار القواطع التي لا بقع لها (تبقى المختارة ظاهرة)
  const shownSectors = useMemo(() => visibleSectorOptions(sectorOptions, sectorCoverage.counts, filters.sectorIds), [sectorOptions, sectorCoverage, filters.sectorIds])
  const hiddenSectors = sectorOptions.length - shownSectors.length
  const comparison = useMemo(() => (shownMonth ? compareMonths(statsQ.data ?? [], shownMonth) : null), [statsQ.data, shownMonth])
  const exportExcel = async () => {
    if (!shownMonth) return
    setExporting(true)
    try { const fullRows = await withDetails(); await downloadHotspotsExcel(fullRows, shownMonth, filtersLabel(filters, sectorNames), statsQ.data ?? []); toast({ type: 'success', message: `صُدّرت ${n(rows.length)} بقعة إلى Excel` }) }
    catch { toast({ type: 'error', message: 'تعذر إنشاء ملف Excel' }) }
    finally { setExporting(false) }
  }
  const exportPdf = async () => {
    if (!shownMonth) return
    try { printHotspotsReport(await withDetails(), shownMonth, filtersLabel(filters, sectorNames), statsQ.data ?? []) }
    catch { toast({ type: 'error', message: 'المتصفح منع النافذة المنبثقة — اسمح بها ثم أعد المحاولة' }) }
  }

  return (
    <div className="space-y-3" dir="rtl" data-testid={testId}>
      <ExecPageHeader icon="map-pin"
        title="خريطة النفايات — بقع التوقف"
        subtitle={<>أين تتوقف الكابسات فعلاً؟ بقع مجمَّعة من توقفات الشهر كاملاً (10 دقائق – ساعتين) تُنسخ من مستودع GPS كل ليلة. {shownMonth ? <b>الشهر المعروض: {monthLabel(shownMonth)}</b> : null}{q.data?.sync ? <span className="text-blue-100/80"> · آخر نسخ {new Date(q.data.sync.synced_at).toLocaleString('en-GB', { timeZone: 'Asia/Baghdad', hour12: false })}</span> : null}</>}
        stats={[
          { label: 'بقع معروضة', value: n(sum.spots) },
          { label: 'توقفات', value: n(sum.stops) },
          { label: 'إجمالي التوقف', value: fmtMinutes(sum.totalMinutes) },
          { label: 'بقع بأكثر من آلية', value: n(sum.multi) },
        ]}
        actions={readOnly ? undefined : <>
          <HeaderButton onClick={() => void exportExcel()} icon="file-spreadsheet" testId="waste-export-excel">{exporting ? 'يُصدَّر…' : 'تصدير Excel'}</HeaderButton>
          <HeaderButton onClick={exportPdf} icon="printer" primary={false} testId="waste-export-pdf">طباعة / PDF</HeaderButton>
        </>}
      />
      {q.data?.warning && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950" data-testid="waste-map-sync-warning" role="status">
          <b className="block font-black">البيانات المعروضة ليست أحدث نسخة</b>
          {q.data.warning === 'GPS_HOTSPOTS_STALE' || q.data.warning === 'GPS_HOTSPOTS_INCOMPLETE'
            ? 'آخر نسخة من المستودع لم تكتمل، لذلك نعرض آخر بيانات صحيحة بدل تفريغ الخريطة. النسخ يُعاد تلقائياً بلا أي إجراء منك.'
            : q.data.warning === 'GPS_HOTSPOTS_FALLBACK_MONTH'
              ? `لا توجد نسخة لهذا الشهر بعد؛ نعرض ${shownMonth ? monthLabel(shownMonth) : 'آخر شهر متاح'} بدل عارض فارغ. النسخ يُعاد تلقائياً بلا أي إجراء منك.`
              : 'لم تُسجَّل نسخة مكتملة بعد. البيانات المعروضة من آخر نسخة متاحة، والنسخ يُعاد تلقائياً بلا أي إجراء منك.'}
          {q.data.copy_state && q.data.copy_state.length > 0 && (
            <span className="mt-1 block text-[11px] text-amber-900/80" dir="auto">
              {q.data.copy_state.slice(0, 3).map((c) => `${c.month}: ${c.last_error ?? 'لم تكتمل'}`).join(' · ')}
            </span>
          )}
        </div>
      )}
      {comparison && (
        <div className="rounded-2xl border bg-white p-3 text-xs" data-testid="waste-map-comparison">
          <div className="mb-2 font-black text-slate-800">مقارنة {monthLabel(comparison.month)} مع {monthLabel(comparison.previous)}{!comparison.available && <span className="mr-2 font-normal text-slate-500">— لا تتوفر بيانات الشهر السابق بعد (تُحفظ إحصاءات كل شهر عند نسخه)</span>}</div>
          {comparison.available && (
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-9">
              {comparison.rows.map((d) => <div key={d.label} className="rounded-xl bg-slate-50 p-2 text-center"><b className="block text-sm text-slate-900">{n(d.current)}</b><span className="block text-[10px] text-slate-500">{d.label}</span><span className={clsx('text-[10px] font-black', (d.delta ?? 0) > 0 ? 'text-rose-700' : (d.delta ?? 0) < 0 ? 'text-emerald-700' : 'text-slate-400')}>{deltaLabel(d)}</span></div>)}
            </div>
          )}
        </div>
      )}
      <div className="grid gap-2 rounded-2xl border bg-white p-3 text-xs" data-testid="waste-map-filters">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 font-bold text-slate-600">الشهر
            <select value={shownMonth ?? ''} onChange={(e) => { setMonth(e.target.value || null); setSelected(null) }} className="rounded-xl border px-2 py-1.5 text-xs" data-testid="waste-map-month">
              {months.length === 0 && <option value="">— لا أشهر منسوخة بعد —</option>}
              {months.map((m) => <option key={m.month} value={m.month}>{monthLabel(m.month)} ({n(m.rows)} بقعة)</option>)}
            </select>
          </label>
          <span className="font-bold text-slate-600">الصنف:</span>
          {HOTSPOT_CLASSES.map((c) => <button key={c} type="button" aria-pressed={filters.classes.includes(c)} data-testid={`waste-filter-class-${c}`} onClick={() => set({ classes: toggleIn(filters.classes, c) })} className={chip(filters.classes.includes(c), CLASS_COLOR[c])} style={filters.classes.includes(c) ? { background: CLASS_COLOR[c] } : undefined}>{CLASS_LABEL[c]} ({n(all.filter((h) => h.dominant_class === c).length)})</button>)}
          <span className="font-bold text-slate-600">التكرار:</span>
          {HOTSPOT_RECURRENCES.map((r) => <button key={r} type="button" aria-pressed={filters.recurrence.includes(r)} data-testid={`waste-filter-rec-${r}`} onClick={() => set({ recurrence: toggleIn(filters.recurrence, r) })} className={chip(filters.recurrence.includes(r))}>{RECURRENCE_LABEL[r]} ({n(all.filter((h) => h.recurrence === r).length)})</button>)}
          <label className="flex items-center gap-1 font-bold text-slate-600">الآليات
            <select value={filters.minVehicles} onChange={(e) => set({ minVehicles: Number(e.target.value) })} className="rounded-xl border px-2 py-1.5 text-xs" data-testid="waste-filter-vehicles">
              {MIN_VEHICLES_OPTIONS.map((v) => <option key={v} value={v}>{v === 1 ? 'الكل' : `${v}+ آليات`}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => { setFilters(DEFAULT_FILTERS); setSelected(null) }} className="rounded-xl border px-2.5 py-1.5 text-[11px] font-black text-slate-600" data-testid="waste-filter-reset">إعادة الضبط</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" data-testid="waste-filter-sectors">
          <span className="font-bold text-slate-600">القاطع:</span>
          <button type="button" aria-pressed={filters.sectorIds.length === 0 && !filters.unlocated} onClick={() => set({ sectorIds: [], unlocated: false })} className={chip(filters.sectorIds.length === 0 && !filters.unlocated)}>الكل ({n(all.length)})</button>
          <button type="button" aria-pressed={filters.unlocated} data-testid="waste-filter-sector-unlocated" disabled={sectorCoverage.unlocated === 0} onClick={() => set({ unlocated: !filters.unlocated })} className={`${chip(filters.unlocated)} disabled:cursor-not-allowed disabled:opacity-45`}>غير محدد ({n(sectorCoverage.unlocated)})</button>
          {shownSectors.map(([id, name]) => {
            const count = sectorCoverage.counts.get(id) ?? 0
            return <button key={id} type="button" aria-pressed={filters.sectorIds.includes(id)} data-testid={`waste-filter-sector-${id}`} disabled={count === 0} onClick={() => set({ sectorIds: toggleIn(filters.sectorIds, id) })} className={`${chip(filters.sectorIds.includes(id))} disabled:cursor-not-allowed disabled:opacity-45`}>{name} ({n(count)})</button>
          })}
        </div>
        {hiddenSectors > 0 && <span className="text-[10px] text-slate-400" data-testid="waste-map-sectors-hidden">قواطع بلا بقع: {n(hiddenSectors)} — يظهر تلقائياً عند إضافة زون لها أو وصول بقع</span>}
        {geofencesQ.isError && <p role="status" data-testid="waste-map-geofences-error" className="text-[10px] font-bold text-amber-700">تعذر تحميل حدود القواطع؛ قد تكون أعداد الإسناد الجغرافي ناقصة.</p>}
        <p className="text-[10px] text-slate-500" data-testid="waste-map-thresholds">{radiusLabel(thresholds)} · {classThresholdLabel(thresholds)} · {recurrenceThresholdLabel(thresholds)} · الخفيف مخفي افتراضياً · مستبعد: أقل من 10 دقائق، أكثر من ساعتين، والمتوقف أكثر من يوم (عطل).</p>
      </div>
      {q.isError && <div className="rounded-xl bg-rose-50 p-2 text-center text-xs font-bold text-rose-900" data-testid="waste-map-error">{lvnErrorToast((q.error as Error).message)}</div>}
      <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
        <WasteMap allRows={all} rows={rows} fitKey={shownMonth ?? ''} selectedId={selected} onSelect={(h) => setSelected(h?.id ?? null)} />
        {selectedSpot ? <HotspotDetailPanel spot={selectedSpot} detail={detailQ.data} loading={detailQ.isFetching} onClose={() => setSelected(null)} /> : (
        <aside className="max-h-[72vh] overflow-auto rounded-2xl border bg-white" data-testid="waste-map-list">
          <div className="sticky top-0 border-b bg-white px-3 py-2 text-xs font-black text-slate-800">أعلى البقع ({n(Math.min(30, rows.length))} من {n(rows.length)}) — بإجمالي التوقف</div>
          {q.isLoading && <div className="p-3 text-center text-xs text-slate-500">يُحمَّل…</div>}
          {!q.isLoading && top.length === 0 && <div className="p-3 text-center text-xs text-slate-500">لا بقع بهذه الفلاتر.</div>}
          <ul className="divide-y text-[11px]">
            {top.map((h, i) => (
              <li key={h.id}>
                <button type="button" onClick={() => setSelected(h.id)} data-testid={`waste-list-${h.id}`} className={clsx('flex w-full items-center gap-2 px-3 py-2 text-right hover:bg-slate-50', selected === h.id && 'bg-cyan-50')}>
                  <span className="w-5 text-center text-[10px] font-black text-slate-400">{i + 1}</span>
                  <span className="size-3 shrink-0 rounded-full" style={{ background: CLASS_COLOR[h.dominant_class] }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-black text-slate-800">{spotPlace(h)}</span>
                    <span className="block text-[10px] text-slate-500">{RECURRENCE_LABEL[h.recurrence]} · {h.stops_count} توقف · {h.days_count} يوم · {h.vehicles_count} آلية</span>
                  </span>
                  <b className="shrink-0 text-slate-900">{fmtMinutes(h.total_minutes)}</b>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        )}
      </div>
    </div>
  )
}
