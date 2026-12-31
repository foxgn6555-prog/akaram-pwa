import { useEffect, useMemo, useState } from 'react'
import { MapContainer, Polyline, Tooltip, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { Layers3, Search } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import MapTiles, { MapThemeToggle, useInjectMapThemeStyle } from '@features/map-theme/MapTiles'
import { MAP_MAX_ZOOM } from '@features/map-theme/map-theme'
import { useCanI } from '@features/permissions/my-permissions'
import { useMapTheme } from '@features/map-theme/useMapTheme'
import { useBaghdadAmanahPlaces, useBaghdadAmanahZones } from '@features/baghdad-amanah-map/hooks'
import { PLACE_EXPORT_COLUMNS, PLACE_EXPORT_PRESETS } from '../lib/export-columns'
import { PLACE_KIND_LABEL } from '../lib/presentation'
import { AmanahExportMenu } from '../components/AmanahExportMenu'
import type { BaghdadAmanahPlace, BaghdadAmanahPlaceKind } from '@sdk/baghdad-amanah-map.sdk'

const KIND_COLOR: Record<NonNullable<BaghdadAmanahPlace['street_kind']>, string> = {
  primary: '#dc2626',
  secondary: '#ea580c',
  tertiary: '#ca8a04',
  local: '#0d9488',
}
const ALLEY_COLOR = '#7c3aed'
const DEFAULT_CENTER: [number, number] = [33.3152, 44.3661]

type KindFilter = 'all' | BaghdadAmanahPlaceKind
const EMPTY_PLACES: BaghdadAmanahPlace[] = []

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap()
  useEffect(() => {
    if (!points.length) return
    try {
      map.fitBounds(points, { padding: [24, 24], maxZoom: 16 })
    } catch {
      // أي هندسة غير صالحة لا تمنع بقية الخريطة من العرض.
    }
  }, [map, points])
  return null
}

/** Leaflet لا يلتقط دائماً تغيّر عرض عموده عند طي الشريط الجانبي؛ أعد قياس البلاطات. */
function InvalidateMapSize() {
  const map = useMap()
  useEffect(() => {
    const invalidate = () => map.invalidateSize({ pan: false })
    const container = map.getContainer()
    const observer =
      container && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(invalidate) : null

    invalidate()
    if (container) observer?.observe(container)
    window.addEventListener('resize', invalidate)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', invalidate)
    }
  }, [map])
  return null
}

export default function BaghdadAmanahMapEditorPage() {
  useInjectMapThemeStyle()
  const [theme, , toggleTheme] = useMapTheme()
  const { data: zones = [], isLoading: zonesLoading, isError: zonesError } = useBaghdadAmanahZones()
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [kind, setKind] = useState<KindFilter>('all')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const activeZoneId = zoneId ?? zones[0]?.id ?? null
  const activeZone = zones.find((zone) => zone.id === activeZoneId)
  const placesQuery = useBaghdadAmanahPlaces(activeZoneId, kind === 'all' ? null : kind)
  const places = placesQuery.data ?? EMPTY_PLACES
  const canExport = useCanI('baghdad-amanah.map-planning', 'export')

  const shownPlaces = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ar-IQ')
    return places.filter((place) => {
      if (!query) return true
      return [place.place_code, place.place_name, place.mahalla_code, place.mahalla_name].some(
        (value) => (value ?? '').toLocaleLowerCase('ar-IQ').includes(query),
      )
    })
  }, [places, search])

  const boundsPoints = useMemo(() => shownPlaces.flatMap((place) => place.path), [shownPlaces])
  const selected = shownPlaces.find((place) => place.place_id === selectedId) ?? null
  const center = boundsPoints[0] ?? DEFAULT_CENTER
  const totalLengthMeters = useMemo(
    () => shownPlaces.reduce((sum, place) => sum + place.length_m, 0),
    [shownPlaces],
  )

  return (
    <div
      className="mx-auto max-w-[1500px] space-y-4"
      dir="rtl"
      data-testid="baghdad-amanah-map-editor"
    >
      <ExecPageHeader
        icon="map-pin"
        title="محرّر الخريطة"
        subtitle="عرض وتصفية بيانات الخريطة وتصديرها CSV أو Excel احترافي أو PDF حسب الأعمدة المختارة. أدوات تعديل الشوارع والأزقة غير متاحة في هذه البوابة."
        actions={
          <>
            <MapThemeToggle theme={theme} onToggle={toggleTheme} testId="amanah-map-theme-toggle" />
            <AmanahExportMenu
              testId="amanah-map-export"
              canExport={canExport}
              disabled={zonesLoading || placesQuery.isLoading}
              columns={PLACE_EXPORT_COLUMNS}
              rows={shownPlaces}
              title={`خريطة أمانة بغداد — ${activeZone?.name ?? 'كل الزونات'}`}
              sheetName="الخريطة"
              fileBase={`baghdad-amanah-map-${activeZone?.code ?? 'zone'}`}
              meta={`${activeZone?.name ?? '—'} · ${kind === 'all' ? 'الشوارع والأزقة' : PLACE_KIND_LABEL[kind]} · ${shownPlaces.length} مكاناً`}
              totalRow={{
                place_kind: 'الإجمالي',
                place_code: `الإجمالي · ${shownPlaces.length}`,
                length_m: totalLengthMeters,
              }}
              presets={PLACE_EXPORT_PRESETS}
            />
          </>
        }
      />

      <section
        className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2 lg:grid-cols-4"
        aria-label="مرشحات الخريطة"
      >
        <label className="text-xs font-black text-slate-700">
          الزون
          <select
            value={activeZoneId ?? ''}
            onChange={(event) => {
              setZoneId(event.target.value || null)
              setSelectedId(null)
            }}
            disabled={zonesLoading || zones.length === 0}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-map-zone"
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
          نوع المكان
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as KindFilter)
              setSelectedId(null)
            }}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="amanah-map-kind"
          >
            <option value="all">الشوارع والأزقة</option>
            <option value="street">الشوارع فقط</option>
            <option value="alley">الأزقة فقط</option>
          </select>
        </label>
        <label className="text-xs font-black text-slate-700 sm:col-span-2">
          بحث بالكود أو الاسم أو المحلة
          <span className="relative mt-1 block">
            <Search size={15} className="absolute end-3 top-3 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-10 w-full rounded-xl border border-slate-300 pe-9 ps-3 text-sm"
              placeholder="مثال: ALY-0001 أو اسم المحلة"
              data-testid="amanah-map-search"
            />
          </span>
        </label>
      </section>

      {zonesError || placesQuery.isError ? (
        <p
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-800"
        >
          تعذر تحميل بيانات الخريطة المصرح بها.
        </p>
      ) : null}
      {zonesLoading || placesQuery.isLoading ? (
        <p className="rounded-2xl border bg-white p-5 text-sm font-bold text-slate-500">
          جارٍ تحميل بيانات الزون…
        </p>
      ) : null}

      <div className="grid min-h-[560px] min-w-0 gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section
          className="min-h-[500px] min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm"
          aria-label="خريطة الأماكن الفعّالة"
        >
          <MapContainer
            key={`${activeZoneId ?? 'none'}-${theme}`}
            center={center}
            zoom={12}
            maxZoom={MAP_MAX_ZOOM}
            scrollWheelZoom
            className="h-[68vh] min-h-[500px] w-full"
          >
            <InvalidateMapSize />
            <MapTiles theme={theme} />
            <FitBounds points={boundsPoints} />
            {shownPlaces.map((place) => {
              const active = place.place_id === selectedId
              const color =
                place.place_kind === 'alley'
                  ? ALLEY_COLOR
                  : KIND_COLOR[place.street_kind ?? 'local']
              return (
                <Polyline
                  key={`${place.place_kind}-${place.place_id}`}
                  positions={place.path}
                  pathOptions={{
                    color: active ? '#0f172a' : color,
                    weight: active ? 7 : 4,
                    opacity: active ? 1 : 0.78,
                  }}
                  eventHandlers={{ click: () => setSelectedId(place.place_id) }}
                >
                  <Tooltip sticky>
                    {place.place_code}
                    {place.place_name ? ` · ${place.place_name}` : ''}
                  </Tooltip>
                </Polyline>
              )
            })}
          </MapContainer>
        </section>

        <aside
          className="flex min-h-[500px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          aria-label="قائمة الأماكن المعروضة"
        >
          <div className="flex items-center justify-between border-b p-3">
            <div>
              <h2 className="flex items-center gap-2 font-black text-slate-900">
                <Layers3 size={17} className="text-cyan-700" /> الأماكن المعروضة
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {shownPlaces.length} عنصر · {activeZone?.name ?? '—'}
              </p>
            </div>
            <span className="rounded-full bg-cyan-50 px-2 py-1 text-[10px] font-black text-cyan-800">
              عرض فقط
            </span>
          </div>
          {selected && (
            <div
              className="border-b border-cyan-100 bg-cyan-50/70 p-3 text-xs"
              data-testid="amanah-map-selected"
            >
              <p className="font-black text-cyan-950">
                {selected.place_code} · {PLACE_KIND_LABEL[selected.place_kind]}
              </p>
              <p className="mt-1 text-slate-700">
                {selected.place_name ?? 'بلا اسم'}
                {selected.mahalla_name ? ` · ${selected.mahalla_name}` : ''}
              </p>
              <p className="mt-1 text-slate-600">
                الطول {selected.length_m} م · العرض {selected.width_m ?? '—'} م
              </p>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {shownPlaces.length === 0 ? (
              <p className="p-5 text-center text-sm font-bold text-slate-500">
                لا توجد عناصر مطابقة للمرشحات.
              </p>
            ) : (
              shownPlaces.slice(0, 300).map((place) => (
                <button
                  type="button"
                  key={`${place.place_kind}-${place.place_id}`}
                  onClick={() => setSelectedId(place.place_id)}
                  aria-pressed={selectedId === place.place_id}
                  className={`flex w-full items-start justify-between gap-3 border-b px-3 py-2.5 text-right hover:bg-slate-50 ${selectedId === place.place_id ? 'bg-cyan-50' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-black text-slate-900">
                      {place.place_code} · {place.place_name ?? 'بلا اسم'}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] font-bold text-slate-500">
                      {PLACE_KIND_LABEL[place.place_kind]}
                      {place.mahalla_name ? ` · ${place.mahalla_name}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-[10px] font-bold text-slate-500">
                    {place.length_m} م
                  </span>
                </button>
              ))
            )}
          </div>
          {shownPlaces.length > 300 && (
            <p className="border-t p-2 text-center text-[10px] text-slate-500">
              القائمة تعرض أول ٣٠٠ عنصر؛ الخريطة والتصدير يشملان كل العناصر المطابقة.
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}
