/**
 * محرّر التخطيط الجغرافي (المرحلة ③ من الجولة ٢).
 *
 * يعرض شوارع وأزقة كل زون على الخريطة، ويسمح بـ:
 *   ① اختيار زون من الأربعة
 *   ② تصفية بالتصنيف والحالة والبحث بالكود/الاسم
 *   ③ اختيار عنصر لعرض تفاصيله (الكود، الطول، العرض، المحلة)
 *   ④ ربط زقاق بمحلته من قائمة «غير محدّدة» (MHL-0000)
 *   ⑤ مراجعة التقاطعات المسجّلة (قرار المشرف)
 *
 * الحرّاس في القاعدة هي المرجع: أي خطأ يعود بنصّه العربي (MAP_OVERLAP …)
 * ويُعرض كما هو بدل رسالة عامة.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router'
import { MapContainer, Polyline, Marker, Tooltip, useMap } from 'react-leaflet'
import { divIcon, type LeafletMouseEvent } from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  Archive,
  Filter,
  Link2,
  Maximize2,
  Minimize2,
  Pencil,
  Route,
  TriangleAlert,
} from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import MapTiles, { MapThemeToggle, useInjectMapThemeStyle } from '@features/map-theme/MapTiles'
import { MAP_MAX_ZOOM, zoneBorderColor } from '@features/map-theme/map-theme'
import { useMapTheme } from '@features/map-theme/useMapTheme'
import {
  KIND_LABEL_AR,
  STATUS_LABEL_AR,
  STREET_PREFIX,
  nextCode,
  streetCodeForKind,
  type MapAlley,
  type MapPoint,
  type MapStreet,
  type StreetKind,
} from '@sdk/map-planning.sdk'
import { mapImportSdk } from '@sdk/map-import.sdk'
import { useUiStore } from '@stores/ui.store'
import { parseZonePolygonText } from '@features/map-import/lib/zone-polygon'
import {
  ZoneOutlinesLayer,
  type ZoneOutline,
} from '@features/map-import/components/ZoneOutlinesLayer'
import type { LatLng } from '@features/map-import/lib/geometry'
import { EditPanel } from '@features/map-import/components/EditPanel'
import { insertVertexAtNearestSegment, useMapEdit } from '@features/map-import/hooks/useMapEdit'
import {
  useArchiveAlley,
  useArchiveStreet,
  useDecideReview,
  useLinkAlleyMahalla,
  useSaveAlley,
  useSaveStreet,
  useMapAlleys,
  useMapMahallas,
  useMapReviews,
  useMapSkips,
  useMapStreets,
  useMapZones,
  useZoneOutlines,
} from '@features/map-planning/hooks/useMapPlanning'

/** ألوان التصنيف — ثابتة عبر الخريطة والجدول ووسيلة الإيضاح */
const KIND_COLOR: Record<StreetKind, string> = {
  primary: '#dc2626',
  secondary: '#ea580c',
  tertiary: '#ca8a04',
  local: '#0d9488',
}
const ALLEY_COLOR = '#7c3aed'

/**
 * أيقونة نقطة السحب — `CircleMarker` يرث `Path` ولا يدعم السحب في Leaflet،
 * لذا نستخدم `Marker` مع `divIcon` دائري: يبدو كنقطة ويُسحب فعلاً.
 */
const VERTEX_ICON = divIcon({
  className: '',
  html: '<div style="width:14px;height:14px;border-radius:50%;background:#0b3d6b;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:grab"></div>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
})

type Layer = 'streets' | 'alleys' | 'both'
type Selected = { kind: 'street'; row: MapStreet } | { kind: 'alley'; row: MapAlley } | null

/** يضبط الخريطة على حدود العناصر عند تغيير الزون */
function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap()
  useMemo(() => {
    if (!points.length) return
    try {
      map.fitBounds(points as [number, number][], { padding: [24, 24] })
    } catch {
      /* نقاط غير صالحة — لا نكسر الخريطة */
    }
  }, [points, map])
  return null
}

/**
 * «خذني إلى هذا الشارع» — يقرّب الخريطة على **مسار عنصر واحد** بعد وصوله
 * من رابط الجدول (`?focus=street:<id>`).
 *
 * لماذا `flyTo` على المركز لا `fitBounds` على المسار: الملاءمة على مسار قصير
 * (زقاق ٢٠ متراً) تدفع التكبير إلى الحدّ الأقصى فتفقد السياق حول العنصر —
 * والمطلوب «أين يقع» لا «أرِني بكسلاته». لذا نطير إلى منتصف المسار بتكبير
 * محايد يكشف الشارع وجيرانه.
 *
 * `focusRef` يضمن الطيران **مرة واحدة** لكل عنصر: تحديثات المزامنة اللاحقة
 * لا تسحب الخريطة من تحت يد المستخدم بعد أن بدأ يتفحّصها.
 */
function FlyToFocus({ points, focusKey }: { points: [number, number][]; focusKey: string | null }) {
  const map = useMap()
  const doneFor = useRef<string | null>(null)
  useEffect(() => {
    if (!focusKey || doneFor.current === focusKey || !points.length) return
    doneFor.current = focusKey
    const mid = points[Math.floor(points.length / 2)]
    if (!mid) return
    try {
      map.flyTo(mid, 17, { duration: 0.8 })
    } catch {
      /* إحداثيات غير صالحة — لا نكسر الخريطة */
    }
  }, [focusKey, points, map])
  return null
}

/** إعادة قياس Leaflet بعد تكبير حاوية الخريطة أو إعادتها إلى حجم الصفحة. */
function InvalidateMapSize({ fullscreen }: { fullscreen: boolean }) {
  const map = useMap()
  useEffect(() => {
    const invalidate = () => map.invalidateSize({ pan: false })
    const container = map.getContainer()
    const observer =
      container && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(invalidate) : null

    // Portal/viewport transitions may settle a frame after React commits.
    invalidate()
    if (container) observer?.observe(container)
    window.addEventListener('resize', invalidate)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', invalidate)
    }
  }, [fullscreen, map])
  return null
}

/** نقرات الخريطة في وضع الرسم تضيف نقطة إلى المسودة؛ لا يعمل في وضع التصفح. */
function MapClickListener({
  enabled,
  onPoint,
}: {
  enabled: boolean
  onPoint: (point: LatLng) => void
}) {
  const map = useMap()
  useEffect(() => {
    if (!enabled) return
    const handleClick = (event: LeafletMouseEvent) => {
      onPoint([event.latlng.lat, event.latlng.lng])
    }
    map.on('click', handleClick)
    return () => {
      map.off('click', handleClick)
    }
  }, [enabled, map, onPoint])
  return null
}

export default function MapPlanningEditorPage() {
  useInjectMapThemeStyle()
  const [theme, , toggleTheme] = useMapTheme()
  const { data: zones = [], isLoading: zonesLoading } = useMapZones()
  /**
   * الوصول من جدول الشوارع والأزقة: `?zone=<uuid>&focus=street|alley:<uuid>`.
   *
   * `zone` يُفتح **قبل** `zones[0]` كي لا يهبط المستخدم على القاطع الأول
   * بينما هو يستعرض قاطعاً آخر في الجدول. و`focus` يُترجَم لاحقاً إلى
   * اختيار فعلي + تقريب على موضع العنصر.
   */
  const [searchParams] = useSearchParams()
  const zoneParam = searchParams.get('zone')
  const focusParam = searchParams.get('focus')
  const [zoneId, setZoneId] = useState<string | null>(zoneParam)
  const activeZoneId = zoneId ?? zones[0]?.id ?? null
  /** `focus` مُفكَّك إلى (نوع، معرّف) — أو `null` إن جاء مشوّهاً */
  const focus = useMemo(() => {
    if (!focusParam) return null
    const [kind, id] = focusParam.split(':')
    if ((kind !== 'street' && kind !== 'alley') || !id) return null
    return { kind, id } as { kind: 'street' | 'alley'; id: string }
  }, [focusParam])

  const { data: streets = [], isLoading: streetsLoading } = useMapStreets(activeZoneId)
  const { data: alleys = [], isLoading: alleysLoading } = useMapAlleys(activeZoneId)
  const { data: mahallas = [] } = useMapMahallas(activeZoneId)
  const { data: reviews = [] } = useMapReviews(activeZoneId)
  const { data: skips = [] } = useMapSkips(activeZoneId)

  /**
   * «عرض جميع الزونات» — طبقة حدود خفيفة فوق الخريطة.
   *
   * الافتراضي مُطفأ: من يفتح المحرّر يريد زونه، لا خريطة الأزونات الثمانية.
   * الاختيار (`zoneId`) **لا يُصفَّر** عند الإطفاء — من أطفأ الطبقة يجب أن
   * يبقى على زونه، وإلا فقد موضعه عند مجرّد إلقاء نظرة على الجوار.
   */
  const [showAllZones, setShowAllZones] = useState(false)
  const [layer, setLayer] = useState<Layer>('both')
  const [kinds, setKinds] = useState<Set<StreetKind>>(
    new Set(['primary', 'secondary', 'tertiary', 'local']),
  )
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Selected>(null)
  const [linkTo, setLinkTo] = useState<string>('')
  const archivedFocusRef = useRef<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [drawingEnabled, setDrawingEnabled] = useState(false)
  const [insertVertexMode, setInsertVertexMode] = useState(false)

  const decide = useDecideReview()
  const linkAlley = useLinkAlleyMahalla()
  const saveStreet = useSaveStreet()
  const saveAlley = useSaveAlley()
  const archiveStreet = useArchiveStreet()
  const archiveAlley = useArchiveAlley()
  const addToast = useUiStore((s) => s.addToast)

  // ── مضلّع الزون: مصدر التحقق قبل الحفظ ──
  const [zonePolygon, setZonePolygon] = useState<LatLng[]>([])
  const zonePolygonRef = useRef<LatLng[]>([])
  useEffect(() => {
    zonePolygonRef.current = []
    setZonePolygon((current) => (current.length ? [] : current))
    if (!activeZoneId) return
    let alive = true
    const setPolygonIfChanged = (next: LatLng[]) => {
      if (!alive) return
      const current = zonePolygonRef.current
      const unchanged =
        current.length === next.length &&
        current.every((point, index) => point[0] === next[index]?.[0] && point[1] === next[index]?.[1])
      if (unchanged) return
      zonePolygonRef.current = next
      setZonePolygon(next)
    }
    void (async () => {
      try {
        const text = await mapImportSdk.zonePolygonText(activeZoneId)
        setPolygonIfChanged(parseZonePolygonText(text))
      } catch {
        setPolygonIfChanged([])
      }
    })()
    return () => {
      alive = false
    }
  }, [activeZoneId])

  const editor = useMapEdit(zonePolygon)
  const editDraft = editor.draft
  const applyEdit = editor.apply
  const isCreating = Boolean(editDraft && !editDraft.target.id)

  useEffect(() => {
    if (!isFullscreen) return
    const oldOverflow = document.body.style.overflow
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsFullscreen(false)
    }
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = oldOverflow
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isFullscreen])

  const addDrawPoint = useCallback(
    (point: LatLng) => {
      if (!editDraft || editDraft.target.id) return
      applyEdit({ pts: [...editDraft.pts, point] })
    },
    [editDraft, applyEdit],
  )

  const activeZone = zones.find((z) => z.id === activeZoneId)
  const unassigned = mahallas.find((m) => m.code === 'MHL-0000')

  const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase()

  const shownStreets = useMemo(() => {
    if (layer === 'alleys') return []
    const q = norm(query)
    return streets.filter(
      (s) =>
        s.status !== 'archived' &&
        kinds.has(s.kind) &&
        (!q || norm(s.code).includes(q) || norm(s.name).includes(q)),
    )
  }, [streets, layer, kinds, query])

  const shownAlleys = useMemo(() => {
    if (layer === 'streets') return []
    const q = norm(query)
    return alleys.filter(
      (a) =>
        a.status !== 'archived' && (!q || norm(a.code).includes(q) || norm(a.name).includes(q)),
    )
  }, [alleys, layer, query])

  const boundsPoints = useMemo(() => {
    const out: [number, number][] = []
    for (const s of shownStreets) for (const p of s.path) out.push(p)
    for (const a of shownAlleys) for (const p of a.path) out.push(p)
    return out
  }, [shownStreets, shownAlleys])

  /**
   * ترجمة `focus` إلى اختيار فعلي — **بعد** تحميل الشوارع والأزقة.
   *
   * الرابط يحمل معرّفاً فقط؛ والاختيار يحتاج الصفّ كاملاً (المسار، الاسم،
   * الطول) لعرض بطاقة التفاصيل ورسمه مميّزاً. لذا نبحث في البيانات المحمّلة
   * بدل تمرير مسار عبر الرابط — أقصر وأصدق: ما تراه هو ما في القاعدة.
   *
   * لا نُصفّر الاختيار إن لم نجده: ربما حُذف العنصر أو أُرشف — نترك الشاشة
   * على الزون بدل بطاقة فارغة، ولا نكسر الصفحة.
   */
  useEffect(() => {
    if (!focus || archivedFocusRef.current === `${focus.kind}:${focus.id}`) return
    /**
     * المؤرشف لا يُختار: `shownStreets/shownAlleys` تُخفيه، فتصبح بطاقة
     * التفاصيل بلا خطّ يقابلها على الخريطة — تناقض مربك. نبقيه على الزون
     * ورسالة الشاشة تتولّى التوضيح بدل بطاقة معلّقة في الفراغ.
     */
    const hit =
      focus.kind === 'street'
        ? streets.find((s) => s.id === focus.id)
        : alleys.find((a) => a.id === focus.id)
    if (!hit || hit.status === 'archived') return
    /**
     * لا نكتب حالة إلا إن تغيّر العنصر فعلاً.
     *
     * `setSelected({...})` بكائن جديد في كل مرور يُنتج تصييراً جديداً؛ ومع
     * مصفوفة `streets` تتغيّر هويّتها عند إعادة الجلب يصير المرور حلقة
     * تصيير لا تنتهي (لوحظ فعلياً: انفجار ذاكرة في الاختبار). الشرط يجعل
     * الأثر idempotent — يختار مرة واحدة ويبقى ساكناً بعدها.
     */
    if (selected && selected.kind === focus.kind && selected.row.id === hit.id) return
    setSelected(
      focus.kind === 'street'
        ? { kind: 'street', row: hit as MapStreet }
        : { kind: 'alley', row: hit as MapAlley },
    )
  }, [focus, streets, alleys, selected])

  /**
   * هل هذا العنصر هو المطلوب من الجدول؟ يُستخدم للإبراز فقط — لا للاختيار.
   * الاختيار يبقى مستقلاً كي لا يفقد المستخدم ما اختاره بنقرة على الخريطة.
   */
  const isFocused = (kind: 'street' | 'alley', id: string) =>
    focus?.kind === kind && focus.id === id

  /** نقاط العنصر المطلوب — للتقريب على موضعه؛ فارغة حين لا يوجد `focus` */
  const focusPoints = useMemo<[number, number][]>(() => {
    if (!focus) return []
    if (focus.kind === 'street') {
      const s = streets.find((x) => x.id === focus.id)
      return s ? s.path.map((p) => [p[0], p[1]] as [number, number]) : []
    }
    const a = alleys.find((x) => x.id === focus.id)
    return a ? a.path.map((p) => [p[0], p[1]] as [number, number]) : []
  }, [focus, streets, alleys])

  const zoneIds = useMemo(() => zones.map((z) => z.id), [zones])
  const { data: outlinesByZone = {}, isLoading: outlinesLoading } = useZoneOutlines(
    zoneIds,
    showAllZones,
  )

  /** حدود كل زون بالترتيب نفسه — الترتيب هو مصدر اللون (انظر zoneColorAt) */
  const outlines = useMemo<ZoneOutline[]>(
    () =>
      showAllZones
        ? zones.map((zone, index) => ({ zone, index, points: outlinesByZone[zone.id] ?? [] }))
        : [],
    [showAllZones, zones, outlinesByZone],
  )

  /** كم زوناً له مضلّع قابل للرسم — لتنبيه المستخدم بدل صمت مربك */
  const drawnZones = outlines.filter((o) => o.points.length >= 3).length

  const activeStreets = streets.filter((s) => s.status !== 'archived')
  const activeAlleys = alleys.filter((a) => a.status !== 'archived')
  const totalStreets = activeStreets.length
  const totalAlleys = activeAlleys.length
  const totalStreetsKm = activeStreets.reduce((acc, s) => acc + s.length_m, 0) / 1000
  const totalAlleysKm = activeAlleys.reduce((acc, a) => acc + a.length_m, 0) / 1000
  const loading = zonesLoading || streetsLoading || alleysLoading

  const pickZone = (id: string) => {
    if (editor.draft) editor.cancel()
    setDrawingEnabled(false)
    setInsertVertexMode(false)
    setZoneId(id)
    setSelected(null)
    setLinkTo('')
  }

  const cancelEditing = () => {
    editor.cancel()
    setDrawingEnabled(false)
    setInsertVertexMode(false)
    setSelected(null)
  }

  const startDrawing = (kind: 'street' | 'alley') => {
    if (!activeZoneId || editor.draft) return
    const streetKind: StreetKind = 'local'
    const code =
      kind === 'street'
        ? nextCode(
            streets.map((s) => s.code),
            STREET_PREFIX[streetKind],
          )
        : nextCode(
            alleys.map((a) => a.code),
            'ALY',
          )
    editor.begin({
      kind,
      code,
      pts: [],
      name: null,
      kindValue: kind === 'street' ? streetKind : 'alley',
      width_m: kind === 'street' ? 6 : 3,
      mahalla_id: null,
      width_source: 'default',
    })
    setSelected(null)
    setLinkTo('')
    setInsertVertexMode(false)
    setDrawingEnabled(true)
  }

  const handleArchiveSelected = () => {
    if (!selected || !activeZoneId) return
    const label = selected.kind === 'street' ? 'الشارع' : 'الزقاق'
    const message =
      `أرشفة ${label} ${selected.row.code}؟\n\n` +
      'سيختفي من الخريطة والتغطية، مع الاحتفاظ بسجل الزيارات والتدقيق. هذا إجراء أرشفة وليس حذفاً.'
    if (!window.confirm(message)) return

    const archivedKind = selected.kind
    const archivedId = selected.row.id
    const onSuccess = () => {
      if (focus?.kind === archivedKind && focus.id === archivedId) {
        archivedFocusRef.current = `${archivedKind}:${archivedId}`
      }
      setSelected(null)
    }
    if (selected.kind === 'street') {
      archiveStreet.mutate({ id: selected.row.id, zoneId: activeZoneId }, { onSuccess })
    } else {
      archiveAlley.mutate({ id: selected.row.id, zoneId: activeZoneId }, { onSuccess })
    }
  }

  const toggleKind = (k: StreetKind) =>
    setKinds((prev) => {
      const next = new Set(prev)
      if (next.has(k)) next.delete(k)
      else next.add(k)
      return next
    })

  const renderMapWorkspace = () => {
    if (!activeZone) return null
    const hasAsideContent = Boolean(editor.draft || selected || reviews.length > 0)
    return (
      <section
        className={
          isFullscreen
            ? 'fixed inset-0 z-[2999] grid h-[100dvh] w-screen grid-cols-1 grid-rows-1 overflow-hidden bg-white lg:grid-cols-[minmax(0,1fr)_360px]'
            : 'grid gap-3 lg:grid-cols-[1fr_320px]'
        }
        style={isFullscreen ? { height: '100dvh', width: '100vw' } : undefined}
        data-testid={isFullscreen ? 'map-fullscreen-layout' : undefined}
      >
        <div
          className={
            isFullscreen
              ? 'absolute inset-0 min-h-0 overflow-hidden bg-white lg:relative lg:col-start-1 lg:row-start-1 lg:rounded-xl lg:border lg:border-slate-200'
              : 'relative overflow-hidden rounded-2xl border border-slate-200'
          }
          data-testid={isFullscreen ? 'map-fullscreen-canvas' : undefined}
        >
          <div
            className={
              isFullscreen
                ? 'absolute z-[1100] flex max-w-[calc(100%-4.5rem)] items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-lg backdrop-blur'
                : 'flex items-center justify-between gap-2 bg-white px-3 py-2'
            }
            style={
              isFullscreen
                ? {
                    top: 'calc(env(safe-area-inset-top) + 0.5rem)',
                    right: 'calc(env(safe-area-inset-right) + 0.5rem)',
                  }
                : undefined
            }
          >
            <span className="text-[11px] font-black text-slate-600">
              {activeZone.name} · {isCreating ? 'رسم عنصر جديد' : 'تحرير الخريطة'}
            </span>
            <button
              type="button"
              onClick={() => setIsFullscreen((value) => !value)}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'عرض الخريطة بملء الشاشة'}
              data-testid="map-fullscreen-toggle"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-950 px-3 py-2 text-[10px] font-black text-white shadow-sm hover:bg-slate-800"
            >
              {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            </button>
          </div>
          <MapContainer
            center={[33.3, 44.42]}
            zoom={13}
            className={isFullscreen ? 'absolute inset-0 h-full w-full' : 'h-auto w-full'}
            style={
              isFullscreen ? { height: '100%', minHeight: 0, width: '100%' } : { height: '520px' }
            }
            /* نفس سقف الاستيراد — Leaflet الافتراضي ١٨ وليس ١٩ */
            maxZoom={MAP_MAX_ZOOM}
            scrollWheelZoom
          >
            <InvalidateMapSize fullscreen={isFullscreen} />
            <MapClickListener enabled={isCreating && drawingEnabled} onPoint={addDrawPoint} />
            <MapTiles theme={theme} />
            {/* الحدود أولاً: الشوارع والأزقة تُرسم فوقها فتبقى مقروءة */}
            <ZoneOutlinesLayer
              outlines={outlines}
              activeZoneId={activeZoneId}
              onPick={pickZone}
              theme={theme}
            />
            {/* وصول من الجدول: لا ملاءمة عامة — نطير إلى العنصر المطلوب فقط.
                    إبقاء الاثنين معاً كان يترك الخريطة تتقافز: ملاءمة الكل ثم طيران. */}
            {focus ? (
              <FlyToFocus points={focusPoints} focusKey={focusParam} />
            ) : (
              <FitBounds points={boundsPoints} />
            )}
            {shownStreets.map((s) => (
              <Polyline
                key={s.id}
                positions={s.path}
                /* العنصر المطلوب من الجدول يُبرَز بسماكة ووهج — يُرى داخل شبكة الزون لا معزولاً */
                pathOptions={{
                  color: isFocused('street', s.id) ? '#0e7490' : KIND_COLOR[s.kind],
                  weight: isFocused('street', s.id)
                    ? 9
                    : selected?.kind === 'street' && selected.row.id === s.id
                      ? 7
                      : 4,
                  opacity: isFocused('street', s.id) ? 1 : 0.9,
                }}
                eventHandlers={{
                  click: () => {
                    if (!editor.draft) setSelected({ kind: 'street', row: s })
                  },
                }}
              >
                <Tooltip>{`${s.code} · ${s.name ?? 'بلا اسم'} · ${Math.round(s.length_m)} م`}</Tooltip>
              </Polyline>
            ))}
            {shownAlleys.map((a) => (
              <Polyline
                key={a.id}
                positions={a.path}
                pathOptions={{
                  color: isFocused('alley', a.id) ? '#0e7490' : ALLEY_COLOR,
                  weight: isFocused('alley', a.id)
                    ? 8
                    : selected?.kind === 'alley' && selected.row.id === a.id
                      ? 6
                      : 2,
                  opacity: isFocused('alley', a.id) ? 1 : 0.75,
                  dashArray: isFocused('alley', a.id) ? undefined : '4 3',
                }}
                eventHandlers={{
                  click: () => {
                    if (!editor.draft) setSelected({ kind: 'alley', row: a })
                  },
                }}
              >
                <Tooltip>{`${a.code} · ${a.name ?? 'بلا اسم'} · ${Math.round(a.length_m)} م`}</Tooltip>
              </Polyline>
            ))}

            {/* ── وضع التعديل: المسودة + نقاط السحب ── */}
            {editor.draft && (
              <>
                {editor.draft.pts.length >= 2 && (
                  <Polyline
                    positions={editor.draft.pts as [number, number][]}
                    pathOptions={{
                      color: zoneBorderColor(theme),
                      weight: insertVertexMode ? 9 : 6,
                      opacity: 0.95,
                    }}
                    eventHandlers={{
                      click: (event) => {
                        if (isCreating || !insertVertexMode || !editor.draft) return
                        const next = insertVertexAtNearestSegment(editor.draft.pts, [
                          event.latlng.lat,
                          event.latlng.lng,
                        ])
                        editor.apply({ pts: next })
                      },
                    }}
                  />
                )}
                {editor.draft.pts.map((pt, i) => (
                  <Marker
                    key={`v-${i}-${pt[0]}-${pt[1]}`}
                    position={pt as [number, number]}
                    icon={VERTEX_ICON}
                    draggable
                    bubblingMouseEvents={false}
                    eventHandlers={{
                      dragend: (e) => {
                        const { lat, lng } = e.target.getLatLng()
                        const next = editor.draft!.pts.map((p, k) =>
                          k === i ? ([lat, lng] as LatLng) : p,
                        )
                        editor.apply({ pts: next })
                      },
                    }}
                  />
                ))}
              </>
            )}
          </MapContainer>
          {isFullscreen ? (
            <div className="absolute left-3 top-[5.5rem] z-[1000] max-w-[calc(100%-1.5rem)] overflow-hidden rounded-xl shadow-lg">
              <Legend theme={theme} shownLineCount={shownStreets.length + shownAlleys.length} />
            </div>
          ) : (
            <Legend theme={theme} shownLineCount={shownStreets.length + shownAlleys.length} />
          )}
        </div>

        <aside
          data-testid={isFullscreen ? 'map-fullscreen-panel' : undefined}
          className={
            isFullscreen
              ? `absolute inset-x-0 bottom-0 z-[1000] max-h-[min(42dvh,24rem)] space-y-3 overflow-y-auto overscroll-contain border-t border-slate-200 bg-white/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-2xl backdrop-blur lg:relative lg:inset-auto lg:col-start-2 lg:row-start-1 lg:max-h-full lg:rounded-xl lg:border lg:p-3 lg:shadow-none ${
                  hasAsideContent ? '' : 'hidden lg:block'
                }`
              : 'space-y-3'
          }
        >
          {editor.draft ? (
            <EditPanel
              draft={editor.draft}
              errors={editor.errors}
              canUndo={editor.canUndo}
              canRedo={editor.canRedo}
              valid={editor.valid}
              saving={saveStreet.isPending || saveAlley.isPending}
              isNew={isCreating}
              mahallas={mahallas}
              drawingEnabled={drawingEnabled}
              insertVertexMode={insertVertexMode}
              onName={(v) => editor.apply({ name: v })}
              onKind={(value) => {
                const draft = editor.draft
                if (!draft || draft.target.kind !== 'street') return
                const kind = value as StreetKind
                if (draft.kind === kind) return
                editor.apply({
                  kind,
                  target: {
                    ...draft.target,
                    code: streetCodeForKind(kind, streets, draft.target),
                  },
                })
              }}
              onWidth={(v) => editor.apply({ width_m: v, width_source: 'entered' })}
              onMahalla={(v) => editor.apply({ mahalla_id: v || null })}
              onRemovePoint={(index) => {
                if (!editor.draft || editor.draft.pts.length <= 2) return
                editor.apply({ pts: editor.draft.pts.filter((_, i) => i !== index) })
              }}
              onToggleDrawing={() => setDrawingEnabled((value) => !value)}
              onToggleInsertVertex={() => setInsertVertexMode((value) => !value)}
              onUndo={editor.undo}
              onRedo={editor.redo}
              onCancel={cancelEditing}
              onSave={() => {
                const d = editor.prepareSave()
                if (!d || !activeZoneId) return
                const done = cancelEditing
                if (d.target.kind === 'street') {
                  const street = d.target.id ? streets.find((x) => x.id === d.target.id) : undefined
                  saveStreet.mutate(
                    {
                      ...(d.target.id ? { id: d.target.id } : {}),
                      zone_id: activeZoneId,
                      code: d.target.code,
                      name: d.name?.trim() || null,
                      kind: d.kind as StreetKind,
                      path: d.pts as MapPoint[],
                      width_m: d.width_m,
                      ...(street ? { is_bridge: street.is_bridge } : {}),
                    },
                    { onSuccess: done },
                  )
                } else {
                  if (!d.mahalla_id) {
                    addToast({
                      type: 'error',
                      message: 'اختر محلة للزقاق قبل الحفظ.',
                    })
                    return
                  }
                  saveAlley.mutate(
                    {
                      ...(d.target.id ? { id: d.target.id } : {}),
                      zone_id: activeZoneId,
                      mahalla_id: d.mahalla_id,
                      code: d.target.code,
                      name: d.name?.trim() || null,
                      path: d.pts as MapPoint[],
                      width_m: d.width_m,
                      width_source: d.width_source,
                      ...(!d.target.id ? { link_source: 'manual' as const } : {}),
                    },
                    { onSuccess: done },
                  )
                }
              }}
            />
          ) : selected ? (
            <DetailsCard
              selected={selected}
              mahallas={mahallas}
              linkTo={linkTo}
              setLinkTo={setLinkTo}
              onEdit={() => {
                const r = selected.row
                const alley = selected.kind === 'alley' ? (selected.row as MapAlley) : null
                const widthSource = alley?.width_source
                editor.begin({
                  kind: selected.kind,
                  id: r.id,
                  code: r.code,
                  pts: r.path.map((p) => [p[0], p[1]] as LatLng),
                  name: r.name,
                  kindValue:
                    selected.kind === 'street' ? (selected.row as MapStreet).kind : 'alley',
                  width_m: r.width_m,
                  mahalla_id: alley?.mahalla_id,
                  width_source:
                    widthSource === 'measured' ||
                    widthSource === 'entered' ||
                    widthSource === 'default'
                      ? widthSource
                      : 'default',
                })
                setDrawingEnabled(false)
                setInsertVertexMode(false)
              }}
              onArchive={handleArchiveSelected}
              archiving={
                selected.kind === 'street' ? archiveStreet.isPending : archiveAlley.isPending
              }
              onLink={(mahallaId) => {
                if (!activeZoneId || selected.kind !== 'alley') return
                linkAlley.mutate(
                  { alleyId: selected.row.id, mahallaId, zoneId: activeZoneId },
                  { onSuccess: () => setSelected(null) },
                )
              }}
              onClose={() => setSelected(null)}
              linking={linkAlley.isPending}
            />
          ) : (
            <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs font-bold text-slate-500">
              اختر شارعاً أو زقاقاً من الخريطة لعرض تفاصيله
            </p>
          )}

          {reviews.length > 0 && (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <h2 className="flex items-center gap-1 text-xs font-black text-amber-900">
                <TriangleAlert size={14} /> تقاطعات تنتظر المراجعة ({reviews.length})
              </h2>
              <ul className="mt-2 space-y-1">
                {reviews.slice(0, 6).map((r) => (
                  <li key={r.id} className="rounded-xl bg-white/70 p-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-slate-800">
                        {r.record_code} ↔ {r.other_code}
                      </span>
                      <button
                        type="button"
                        disabled={decide.isPending}
                        onClick={() =>
                          activeZoneId &&
                          decide.mutate({ id: r.id, zoneId: activeZoneId, decision: 'ok' })
                        }
                        className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-black text-white disabled:opacity-40"
                      >
                        {decide.isPending ? '…' : 'مقبول'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              {reviews.length > 6 && (
                <p className="mt-1 text-[10px] font-bold text-amber-800">
                  و{reviews.length - 6} أخرى…
                </p>
              )}
            </section>
          )}
        </aside>
      </section>
    )
  }

  return (
    <div className="space-y-4" dir="rtl">
      {/* ── الرأس الموحّد + شريط الزون ── */}
      <ExecPageHeader
        icon="map-pin"

        title="محرّر التخطيط الجغرافي"
        subtitle={
          focus
            ? 'عرض موضع العنصر المطلوب من جدول الشوارع والأزقة — مميّز على الخريطة'
            : 'شوارع وأزقة الزونات — التصنيف والطول والعرض من الاستيراد الحقيقي'
        }
        stats={[
          { label: 'شوارع', value: totalStreets, tone: 'plain' },
          { label: 'أزقة', value: totalAlleys, tone: 'plain' },
          {
            label: 'تقاطعات للمراجعة',
            value: reviews.length,
            tone: reviews.length ? 'gold' : 'plain',
          },
        ]}
        links={[
          {
            to: activeZoneId
              ? `/ops-room/map-planning/table?zone=${encodeURIComponent(activeZoneId)}`
              : '/ops-room/map-planning/table',
            label: 'العودة إلى الجدول',
            icon: 'list',
          },
        ]}
        actions={<MapThemeToggle theme={theme} onToggle={toggleTheme} />}
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowAllZones((v) => !v)}
          aria-pressed={showAllZones}
          data-testid="toggle-all-zones"
          className={`rounded-xl px-3 py-2 text-xs font-black transition ${
            showAllZones
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          {showAllZones ? '✓ عرض جميع الزونات' : 'عرض جميع الزونات'}
        </button>
        {/* حالة التحميل صريحة: بلاها يظنّ المستخدم أن الأزونات بلا حدود */}
        {showAllZones && outlinesLoading && (
          <span className="text-[11px] font-bold text-slate-500" data-testid="outlines-loading">
            تحميل الحدود…
          </span>
        )}
        {showAllZones && !outlinesLoading && drawnZones < zones.length && (
          <span className="text-[11px] font-bold text-amber-700" data-testid="outlines-missing">
            {zones.length - drawnZones} زوناً بلا حدود مرسومة
          </span>
        )}
        <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
        {zones.map((z) => (
          <button
            key={z.id}
            type="button"
            onClick={() => pickZone(z.id)}
            aria-pressed={z.id === activeZoneId}
            data-testid="zone-chip"
            className={`rounded-xl px-3 py-2 text-xs font-black transition ${
              z.id === activeZoneId
                ? 'bg-slate-950 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {z.name}
          </button>
        ))}
      </div>

      {zonesLoading && <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />}

      {!zonesLoading && !zones.length && (
        <p className="rounded-2xl bg-amber-50 p-5 text-sm font-bold text-amber-900">
          لا توجد زونات مخطَّطة بعد. طبّق هجرات التخطيط الجغرافي أولاً.
        </p>
      )}

      {activeZone && (
        <>
          {/* ── البطاقات ── */}
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="الشوارع"
              value={`${totalStreets}`}
              note={`${totalStreetsKm.toFixed(1)} كم`}
            />
            <Stat label="الأزقة" value={`${totalAlleys}`} note={`${totalAlleysKm.toFixed(1)} كم`} />
            <Stat
              label="المحلات"
              value={`${mahallas.length}`}
              note={`${unassigned ? 'منها ١ غير محدّدة' : 'كلها مربوطة'}`}
            />
            <Stat
              label="تقاطعات للمراجعة"
              value={`${reviews.length}`}
              note={skips.length ? `${skips.length} عنصراً متخطّى` : 'لا تخطيات'}
              warn={reviews.length > 0 || skips.length > 0}
            />
          </section>

          {/* ── الفلاتر ── */}
          <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
            <span className="flex items-center gap-1 text-xs font-black text-slate-500">
              <Filter size={14} /> تصفية
            </span>
            <input
              aria-label="بحث بالكود أو الاسم"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بكود أو اسم"
              className="min-w-[160px] flex-1 rounded-xl border px-3 py-2 text-sm"
            />
            {(['both', 'streets', 'alleys'] as Layer[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLayer(l)}
                aria-pressed={layer === l}
                className={`rounded-xl px-3 py-2 text-[11px] font-black ${
                  layer === l ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {l === 'both' ? 'الكل' : l === 'streets' ? 'شوارع' : 'أزقة'}
              </button>
            ))}
            {(['primary', 'secondary', 'tertiary', 'local'] as StreetKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => toggleKind(k)}
                aria-pressed={kinds.has(k)}
                className={`rounded-xl px-3 py-2 text-[11px] font-black ${
                  kinds.has(k) ? 'text-white' : 'bg-slate-100 text-slate-500'
                }`}
                style={kinds.has(k) ? { backgroundColor: KIND_COLOR[k] } : undefined}
              >
                {KIND_LABEL_AR[k]}
              </button>
            ))}
            <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
            <button
              type="button"
              data-testid="draw-new-street"
              disabled={Boolean(editor.draft)}
              onClick={() => startDrawing('street')}
              className="rounded-xl bg-[#0b3d6b] px-3 py-2 text-[11px] font-black text-white hover:bg-[#0b4f8a] disabled:opacity-40"
            >
              رسم شارع جديد
            </button>
            <button
              type="button"
              data-testid="draw-new-alley"
              disabled={Boolean(editor.draft)}
              onClick={() => startDrawing('alley')}
              className="rounded-xl bg-violet-700 px-3 py-2 text-[11px] font-black text-white hover:bg-violet-800 disabled:opacity-40"
            >
              رسم زقاق جديد
            </button>
            {editor.draft && (
              <span className="text-[10px] font-bold text-slate-500">
                أكمل المسودة الحالية أو ألغِها قبل بدء رسم آخر.
              </span>
            )}
          </section>

          {isFullscreen ? createPortal(renderMapWorkspace(), document.body) : renderMapWorkspace()}
        </>
      )}

      {loading && !zonesLoading && (
        <p className="text-center text-xs font-bold text-slate-400">جارٍ تحميل عناصر الزون…</p>
      )}
    </div>
  )
}

function Stat({
  label,
  value,
  note,
  warn,
}: {
  label: string
  value: string
  note: string
  warn?: boolean
}) {
  return (
    <article
      className={`rounded-2xl border p-4 ${
        warn ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'
      }`}
    >
      <p className="text-[11px] font-black text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-black text-slate-900">{value}</p>
      <p className={`text-[11px] font-bold ${warn ? 'text-amber-800' : 'text-slate-500'}`}>
        {note}
      </p>
    </article>
  )
}

function Legend({ theme, shownLineCount }: { theme: 'light' | 'dark'; shownLineCount: number }) {
  const base =
    theme === 'dark'
      ? 'bg-slate-900/85 text-white border-white/10'
      : 'bg-white/95 text-slate-800 border-slate-200'
  return (
    <div
      className={`flex flex-wrap items-center gap-3 border-t px-3 py-2 text-[11px] font-bold ${base}`}
    >
      <span className="flex items-center gap-1">
        <span
          className="inline-block h-1 w-5 rounded"
          style={{ backgroundColor: KIND_COLOR.primary }}
        />
        رئيسي
      </span>
      <span className="flex items-center gap-1">
        <span
          className="inline-block h-1 w-5 rounded"
          style={{ backgroundColor: KIND_COLOR.secondary }}
        />
        ثانوي
      </span>
      <span className="flex items-center gap-1">
        <span
          className="inline-block h-1 w-5 rounded"
          style={{ backgroundColor: KIND_COLOR.tertiary }}
        />
        ثالثة
      </span>
      <span className="flex items-center gap-1">
        <span
          className="inline-block h-1 w-5 rounded"
          style={{ backgroundColor: KIND_COLOR.local }}
        />
        محلي
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block h-0.5 w-5 rounded" style={{ backgroundColor: ALLEY_COLOR }} />
        زقاق
      </span>
      <span className="mr-auto flex items-center gap-1 opacity-70">
        <Route size={12} /> {shownLineCount} خطاً معروضاً
      </span>
    </div>
  )
}

function DetailsCard({
  selected,
  mahallas,
  linkTo,
  setLinkTo,
  onLink,
  onEdit,
  onArchive,
  archiving,
  onClose,
  linking,
}: {
  selected: NonNullable<Selected>
  mahallas: { id: string; code: string; name: string }[]
  linkTo: string
  setLinkTo: (v: string) => void
  onLink: (mahallaId: string) => void
  onEdit: () => void
  onArchive: () => void
  archiving: boolean
  onClose: () => void
  linking: boolean
}) {
  const isStreet = selected.kind === 'street'
  const row = selected.row
  const needsLink = !isStreet && (selected.row as MapAlley).mahalla_code === 'MHL-0000'

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-black text-slate-500">{isStreet ? 'شارع' : 'زقاق'}</p>
          <h2 className="text-lg font-black text-slate-900">{row.code}</h2>
          <p className="text-xs font-bold text-slate-600">{row.name ?? 'بلا اسم'}</p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            data-testid="edit-start"
            className="inline-flex items-center gap-1 rounded-lg bg-[#0b3d6b] px-2 py-1 text-[10px] font-black text-white hover:bg-[#0b4f8a]"
          >
            <Pencil size={11} />
            تعديل
          </button>
          <button
            type="button"
            onClick={onArchive}
            disabled={archiving}
            data-testid="archive-place"
            aria-label={`أرشفة ${row.code}`}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-black text-amber-800 hover:bg-amber-100 disabled:opacity-50"
          >
            <Archive size={11} />
            {archiving ? 'جارٍ…' : 'أرشفة'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-600"
          >
            إغلاق
          </button>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-xl bg-slate-50 p-2">
          <dt className="font-bold text-slate-500">الطول</dt>
          <dd className="font-black text-slate-900">{Math.round(row.length_m)} م</dd>
        </div>
        <div className="rounded-xl bg-slate-50 p-2">
          <dt className="font-bold text-slate-500">العرض</dt>
          <dd className="font-black text-slate-900">
            {row.width_m === null ? 'غير مقيس' : `${row.width_m} م`}
          </dd>
        </div>
        {isStreet ? (
          <>
            <div className="rounded-xl bg-slate-50 p-2">
              <dt className="font-bold text-slate-500">التصنيف</dt>
              <dd className="font-black text-slate-900">
                {KIND_LABEL_AR[(selected.row as MapStreet).kind]}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2">
              <dt className="font-bold text-slate-500">الحالة</dt>
              <dd className="font-black text-slate-900">
                {STATUS_LABEL_AR[(selected.row as MapStreet).status]}
              </dd>
            </div>
          </>
        ) : (
          <>
            <div className="rounded-xl bg-slate-50 p-2">
              <dt className="font-bold text-slate-500">المحلة</dt>
              <dd className="font-black text-slate-900">
                {(selected.row as MapAlley).mahalla_code ?? '—'}
              </dd>
            </div>
            <div className="rounded-xl bg-slate-50 p-2">
              <dt className="font-bold text-slate-500">الحالة</dt>
              <dd className="font-black text-slate-900">
                {STATUS_LABEL_AR[(selected.row as MapAlley).status]}
              </dd>
            </div>
          </>
        )}
      </dl>

      {needsLink && (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-center gap-1 text-[11px] font-black text-amber-900">
            <Link2 size={13} /> زقاق بلا محلة — اربطه
          </p>
          <select
            aria-label="اختر المحلة"
            value={linkTo}
            onChange={(e) => setLinkTo(e.target.value)}
            className="mt-2 w-full rounded-lg border px-2 py-1 text-[11px] font-bold"
          >
            <option value="">— اختر محلة —</option>
            {mahallas
              .filter((m) => m.code !== 'MHL-0000')
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.code} · {m.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!linkTo || linking}
            onClick={() => onLink(linkTo)}
            className="mt-2 w-full rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-black text-white disabled:opacity-40"
          >
            {linking ? 'جارٍ الربط…' : 'ربط'}
          </button>
        </div>
      )}
    </section>
  )
}
