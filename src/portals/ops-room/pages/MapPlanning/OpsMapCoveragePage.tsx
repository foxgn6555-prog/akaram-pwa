/**
 * التغطية والإحصاء (المرحلة ⑥).
 *
 * المبدأ: النسبة وحدها تُخفي المشكلة. لذلك الصفحة تعرض **ثلاثة أرقام منفصلة**
 * (مؤكد · غير مؤكد · لم تُدخل) وثلاثة تبويبات، أوّلها «لم تُزر» — لأن سؤال
 * المفتّش الحقيقي هو «أين لم تصل الآلية»، لا «كم النسبة».
 *
 * اليوم يوم بغداد (UTC+3) لا يوم UTC: زيارة الساعة 01:00 تُنسب ليومها الصحيح.
 */
import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  MapPinOff,
  RotateCcw,
  Ban,
  TrendingUp,
} from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { MapFilterBar } from '@features/map-planning/components/MapFilterBar'
import { useUrlChoice, useUrlState } from '@features/map-planning/hooks/useUrlState'
import { baghdadDayKey, isBaghdadDayKey } from '@features/map-planning/lib/baghdad-day'
import {
  KIND_LABEL_AR,
  formatDwell,
  placeCoverageState,
  type PlaceCoverageRow,
  type VehicleCoverageRow,
} from '@sdk/map-planning.sdk'
import { useShiftLabel } from '@features/hr-shifts/hooks'
import {
  useCoverageByPlace,
  useCoverageByPlaceRange,
  useCoverageByVehicle,
  useCoverageRollup,
  useCoverageRollupRange,
  useCoverageTrend,
  useMapZones,
  useOutOfScopePlaces,
  useSetPlaceScope,
} from '@features/map-planning/hooks/useMapPlanning'
import {
  SCOPE_LABEL_AR,
  exportCoverageExcel,
  exportCoveragePdf,
  periodLabel,
  type CoverageScope,
} from '@features/map-planning/coverage-export'
import type { StreetKindFilter } from '@sdk/map-planning.sdk'
import {
  COVERAGE_COLUMN_OPTIONS,
  COVERAGE_PRESETS,
  DEFAULT_COVERAGE_COLUMNS,
  coverageColumns,
  coverageRows,
  coverageTotalFor,
  sanitizeCoverageColumns,
} from '@features/map-planning/coverage-columns'
import { coverageTotalRow } from '@features/map-planning/coverage-export'

type Tab = 'unvisited' | 'uncertain' | 'confirmed' | 'vehicles'

/**
 * نطاق العرض — يوم واحد أم فترة.
 *
 * البلاغ الذي أنشأ هذا الوضع: صاحب المشروع كان يحدّد «من ١ إلى اليوم» فيظنّ
 * الجدول محسوباً على الفترة، بينما كان يُحسب على يوم واحد. النتيجة: «كل شيء
 * غير مزار». لذلك صار للنطاق مفتاح صريح بدل سلوك ضمني مضلِّل.
 */
type CoverageMode = 'day' | 'range'

/** شريط اتجاه بسيط بلا مكتبة رسم — ١٤ عموداً يعرض النسبة عبر الأيام */
function TrendBars({ points }: { points: { day: string; pct: number }[] }) {
  if (points.length === 0) return null
  return (
    <div className="flex items-end gap-1" role="img" aria-label="اتجاه التغطية">
      {points.map((p) => (
        <div
          key={p.day}
          className="flex flex-1 flex-col items-center gap-1"
          title={`${p.day}: ${p.pct}%`}
        >
          <div
            className="w-full rounded-sm bg-indigo-500/80"
            style={{ height: `${Math.max(2, Math.round((p.pct / 100) * 40))}px` }}
          />
          <span className="text-[8px] font-bold text-slate-400">{p.day.slice(5)}</span>
        </div>
      ))}
    </div>
  )
}

export default function MapCoveragePage() {
  const { data: zones = [] } = useMapZones()
  // المرشّحات في العنوان — المشاركة والرجوع يعملان بلا كود إضافي
  const [zoneParam, setZoneParam] = useUrlState<string | null>('zone', {
    fallback: null,
    parse: (raw) => raw || undefined,
    serialize: (v) => v ?? '',
  })
  const activeZoneId = zoneParam ?? zones[0]?.id ?? null
  const [day, setDay] = useUrlState<string>('day', {
    fallback: baghdadDayKey(),
    parse: (raw) => (isBaghdadDayKey(raw) ? raw : undefined),
  })
  const [tab, setTab] = useUrlChoice<Tab>('tab', ['unvisited', 'uncertain', 'confirmed', 'vehicles'], 'unvisited')
  /**
   * نوع المكان — الأزرار الأربعة المطلوبة. `scope` في العنوان كي يُشارَك
   * الرابط على «الأزقة فقط» لا على «الكل» الذي رآه المُرسِل.
   */
  const [scope, setScope] = useUrlChoice<CoverageScope>('scope', ['all', 'alley', 'major', 'local'], 'all')
  /**
   * الفترة — تحكم العرض والتصدير معاً (كانت للتصدير وحده، وهو أصل البلاغ).
   * الافتراضي: اليوم نفسه في الطرفين ⇒ وضع «يوم» مطابق لما كان.
   */
  const [from, setFrom] = useUrlState<string>('from', {
    fallback: day,
    parse: (raw) => (isBaghdadDayKey(raw) ? raw : undefined),
  })
  const [to, setTo] = useUrlState<string>('to', {
    fallback: day,
    parse: (raw) => (isBaghdadDayKey(raw) ? raw : undefined),
  })
  /**
   * نطاق العرض. الافتراضي «يوم» كي لا يتغيّر ما اعتاده المفتّش.
   * في وضع «فترة» يصبح الجدول والرأس معاً محسوبين على `from`/`to`.
   */
  const [mode, setMode] = useUrlChoice<CoverageMode>('mode', ['day', 'range'], 'day')
  /**
   * الأعمدة المختارة — في العنوان لا في الحالة المحلية.
   * من يضبط «الكود والاسم والحالة» ثم يشارك الرابط يجب أن يجد زميله نفس الضبط.
   */
  const [pickedCols, setPickedCols] = useUrlState<string>('cols', {
    fallback: DEFAULT_COVERAGE_COLUMNS.join(','),
    parse: (raw) => {
      const clean = sanitizeCoverageColumns(raw.split(',').filter(Boolean))
      return clean.length > 0 ? clean.join(',') : undefined
    },
  })
  const selectedColumns = useMemo(
    () => sanitizeCoverageColumns(pickedCols.split(',').filter(Boolean)),
    [pickedCols],
  )
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  /** الشفت من `hr_shifts` حيّاً — لا من قاموس ثابت مهجور */
  const shiftLabel = useShiftLabel()

  /** مرشّح نوع المكان في شكل تفهمه القاعدة */
  const placeKind = scope === 'all' ? undefined : scope === 'alley' ? 'alley' : 'street'
  const streetKind: StreetKindFilter = scope === 'major' ? 'major' : scope === 'local' ? 'local' : 'any'

  /**
   * مصدرا البيانات: يوم و فترة.
   *
   * `isRange` هو المفتاح — يمنع تكرار شرط `mode === 'range'` في كل سطر،
   * ويمنع بذلك الحالة الأخطر: جدول على الفترة ورأس على اليوم.
   *
   * في وضع «يوم» تُطلب دالتا اليوم فقط (كالسابق تماماً). في وضع «فترة»
   * تُطلب دالتا الفترة. لا يُطلب الاثنان معاً — لا داعي لضِعف الحمل.
   */
  const isRange = mode === 'range'
  const rangeValid = Boolean(from) && Boolean(to) && from <= to
  /** الوضع الفعلي: «فترة» لا تُفعَّل بفترة معكوسة أو ناقصة */
  const useRange = isRange && rangeValid

  const dayQuery = useCoverageByPlace(activeZoneId, day, placeKind, streetKind)
  const dayRollup = useCoverageRollup(activeZoneId, day, placeKind, streetKind)
  /**
   * صفوف الفترة — مصدر العرض **والتصدير** في وضع «فترة».
   * تُجلب مع الصفحة وتُخزَّن في الكاش، فيكون ضغط زرّ التصدير فورياً.
   */
  const rangeQuery = useCoverageByPlaceRange(activeZoneId, from, to, placeKind, streetKind)
  const rangeRollup = useCoverageRollupRange(activeZoneId, from, to, placeKind, streetKind)

  /**
   * `useMemo` لا تجميلاً: بلاها يُنشأ مصفوفة جديدة كل رسم، فيُعاد حساب
   * `grouped` (وتمرير كل الصفوف) مع كل ضغطة زر. والمصفوفة نفسها تُغذّي
   * `placeCoverageState` لكل صف، فالتكلفة تتراكم على الزونات الكبيرة.
   */
  const places = useMemo<PlaceCoverageRow[]>(
    () => (useRange ? rangeQuery.data : dayQuery.data) ?? [],
    [useRange, rangeQuery.data, dayQuery.data],
  )
  const isLoading = useRange ? rangeQuery.isLoading : dayQuery.isLoading
  const rollup = useRange ? rangeRollup.data : dayRollup.data

  const { data: vehicles = [] } = useCoverageByVehicle(activeZoneId, day)
  const { data: trend = [] } = useCoverageTrend(activeZoneId, day, 14)

  /**
   * النطاق: إيقاف مكان لا نخدمه، وإرجاعه.
   *
   * الإيقاف لا يحذف: الصف يبقى والزيارات القديمة تبقى. يخرج من حساب التغطية
   * ومن بناء زيارات جديدة فقط — فالنسبة تصبح صادقة بلا أزقة حكومية تُفسدها.
   */
  const scopeMutation = useSetPlaceScope()
  const { data: stopped = [] } = useOutOfScopePlaces(activeZoneId)
  const scopeBusy = scopeMutation.isPending
  const [scopeError, setScopeError] = useState<string | null>(null)

  const onStop = (r: PlaceCoverageRow) => {
    if (!activeZoneId) return
    setScopeError(null)
    /*
     * `confirm` مقصود: الإيقاف يغيّر محتوى تقرير رسمي. صفّ ينزلق بنقرة
     * خاطئة يجب ألا يكون ممكناً بلا خطوة تأكيد.
     */
    const label = `${r.place_code}${r.place_name ? ` — ${r.place_name}` : ''}`
    if (!window.confirm(`إيقاف ${label}؟\n\nسيختفي من تغطية الأزقة ولا يُحتسب «غير مزار». لا يُحذف شيء، ويمكن إرجاعه من «الموقوفة».`)) {
      return
    }
    scopeMutation.mutate({
      kind: r.place_kind,
      id: r.place_id,
      zoneId: activeZoneId,
      stop: true,
      reason: 'خارج نطاق الخدمة — أُوقف يدوياً',
    })
  }

  const onRestore = (p: { place_kind: 'street' | 'alley'; place_id: string; place_code: string }) => {
    if (!activeZoneId) return
    setScopeError(null)
    scopeMutation.mutate({
      kind: p.place_kind,
      id: p.place_id,
      zoneId: activeZoneId,
      stop: false,
    })
  }

  const grouped = useMemo(() => {
    const rows = places as PlaceCoverageRow[]
    return {
      unvisited: rows.filter((r) => placeCoverageState(r) === 'not_entered'),
      uncertain: rows.filter((r) => placeCoverageState(r) === 'uncertain'),
      confirmed: rows.filter((r) => placeCoverageState(r) === 'confirmed'),
    }
  }, [places])

  const trendPoints = useMemo(
    () =>
      (trend as { day: string; coverage_pct: number }[]).map((t) => ({
        day: t.day,
        pct: t.coverage_pct,
      })),
    [trend],
  )

  const shown: PlaceCoverageRow[] =
    tab === 'unvisited'
      ? grouped.unvisited
      : tab === 'uncertain'
        ? grouped.uncertain
        : tab === 'confirmed'
          ? grouped.confirmed
          : []

  const tabs: { key: Tab; label: string; count: number; tone: string }[] = [
    { key: 'unvisited', label: 'لم تُزر', count: grouped.unvisited.length, tone: 'bg-rose-600' },
    { key: 'uncertain', label: 'غير مؤكد', count: grouped.uncertain.length, tone: 'bg-amber-500' },
    { key: 'confirmed', label: 'مؤكد', count: grouped.confirmed.length, tone: 'bg-emerald-600' },
    {
      key: 'vehicles',
      label: 'الآليات',
      count: (vehicles as VehicleCoverageRow[]).length,
      tone: 'bg-slate-800',
    },
  ]

  /** الأزرار الأربعة — الألوان تطابق الخريطة (الأزقة بنفسجية) */
  const scopeButtons: { key: CoverageScope; label: string; hint: string; tone: string }[] = [
    {
      key: 'all',
      label: 'الكل',
      hint: 'كل الأزقة والشوارع بلا استبعاد',
      tone: 'bg-slate-800',
    },
    {
      key: 'alley',
      label: 'الأزقة',
      hint: 'الأزقة فقط — بنفسجيّة على الخريطة',
      tone: 'bg-violet-600',
    },
    {
      key: 'major',
      label: 'شوارع رئيسية',
      hint: 'الشوارع الرئيسية والثانوية والفرعية — بلا المحلية',
      tone: 'bg-sky-700',
    },
    {
      key: 'local',
      label: 'شوارع محلية',
      hint: 'الشوارع المحلية فقط',
      tone: 'bg-amber-600',
    },
  ]

  /**
   * التصدير يصدّر **الفترة** دائماً — حتى في وضع «يوم».
   *
   * لماذا؟ لأن في وضع «يوم» تكون `from`/`to` هما اليوم نفسه (الافتراضي)،
   * فتكون «الفترة» يوماً واحداً = ما تراه الشاشة. وإن أضاف المستخدم فترة
   * بلا تغيير الوضع، يبقى التصدير صادقاً مع ما يطلبه لا مع ما يراه.
   */
  const runExport = async (format: 'xlsx' | 'pdf') => {
    if (!activeZoneId) return
    setExportError(null)
    setBusy(format)
    try {
      const res = await rangeQuery.refetch()
      const rows = (res.data ?? []) as PlaceCoverageRow[]
      if (rows.length === 0) {
        setExportError('لا أماكن تطابق هذه الفترة وهذه الفلترة — غيّر الفترة أو النطاق.')
        return
      }
      const zoneName = zones.find((z) => z.id === activeZoneId)?.name ?? 'كل الزونات'
      const days = Math.max(
        1,
        Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1,
      )
      const ctx = { zoneName, from, to, scope, streetKind, days }
      /**
       * الأعمدة المختارة تُطبَّق في الصيغتين معاً.
       * المصدر واحد (`coverageColumns`/`coverageRows`) فما يخرج في PDF هو
       * عين ما يخرج في إكسل — لا مسارين ينحرفان.
       */
      const cols = coverageColumns(selectedColumns)
      if (format === 'xlsx') {
        await exportCoverageExcel(rows, ctx, {
          columns: cols,
          rows: coverageRows(rows, selectedColumns),
          totalRow: coverageTotalFor(coverageTotalRow(rows), selectedColumns),
        })
      } else {
        await exportCoveragePdf(rows, ctx, {
          columns: cols,
          keys: cols.map((c) => c.key),
        })
      }
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'تعذّر إنشاء الملف')
    } finally {
      setBusy(null)
    }
  }

  /** الفترة معكوسة أو ناقصة — التصدير يُعطَّل بدل إرسال طلب فاشل */
  const rangeInvalid = !from || !to || from > to
  const rangeDays = rangeInvalid
    ? 0
    : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1

  return (
    <div className="space-y-4" dir="rtl">
      <ExecPageHeader
        icon="gauge"
        title="التغطية والإحصاء"
        subtitle={
          rollup
            ? `${rollup.places_confirmed} مؤكد · ${rollup.places_uncertain} غير مؤكد · ${rollup.places_not_entered} لم تُدخل من ${rollup.places_total}${useRange ? ` — خلال ${periodLabel(from, to)}` : ' — لهذا اليوم'}`
            : useRange
              ? `لا بيانات في ${periodLabel(from, to)}`
              : 'لا بيانات لهذا اليوم'
        }
        stats={
          rollup
            ? [
                { label: 'التغطية', value: `${rollup.coverage_pct}%`, tone: 'gold' },
                { label: 'مؤكد', value: `${rollup.confirmed_pct}%`, tone: 'green' },
                { label: 'غير مؤكد', value: `${rollup.uncertain_pct}%`, tone: 'red' },
                { label: 'آليات نشطة', value: String(rollup.vehicles_active), tone: 'plain' },
              ]
            : undefined
        }
        links={[
          { to: '/ops-room/map-planning/vehicle-visits', label: 'زيارات الآلية', icon: 'truck' },
        ]}
      />

      {/* المرشّحات الموحّدة: الزون + اليوم + التبويب + العدد في شريط واحد */}
      <MapFilterBar
        zones={zones.map((z) => ({ id: z.id, name: z.name }))}
        activeZoneId={activeZoneId}
        onPickZone={setZoneParam}
        day={day}
        onDayChange={setDay}
        shown={tab === 'vehicles' ? (vehicles as unknown[]).length : shown.length}
        total={
          tab === 'vehicles' ? (vehicles as unknown[]).length : places.length
        }
        unitLabel={tab === 'vehicles' ? 'آلية' : 'مكان'}
        dirty={
          zoneParam !== null ||
          day !== baghdadDayKey() ||
          tab !== 'unvisited' ||
          scope !== 'all' ||
          /*
           * الفترة تُحتسب «فلتراً فعّالاً» فقط في وضع «فترة». سابقاً كانت
           * تُحتسب دائماً مع أنها لا تؤثر على العرض ⇒ إشارة تصفية كاذبة.
           */
          mode === 'range' ||
          from !== day ||
          to !== day ||
          /*
           * عطل سابق: اختيار الأعمدة لم يكن يُحتسب «فلتراً فعّالاً»، فزرّ
           * «مسح الكل» لا يظهر أصلاً بعد اختيار الأعمدة — فيبقى المستخدم
           * عالقاً باختيار يريد التراجع عنه بلا زرّ واضح.
           */
          selectedColumns.length !== DEFAULT_COVERAGE_COLUMNS.length
        }
        onClearAll={() => {
          setZoneParam(null)
          setDay(baghdadDayKey())
          setTab('unvisited')
          setScope('all')
          setFrom(baghdadDayKey())
          setTo(baghdadDayKey())
          // عطل سابق: «مسح الكل» كان يترك الأعمدة المختارة كما هي
          setPickedCols(DEFAULT_COVERAGE_COLUMNS.join(','))
        }}
      />

      {/* ── نوع المكان: أربعة أزرار منفصلة ─────────────────────────────────
          المبدأ: «تغطية الأزقة» لا يجوز أن تعرض كل ما على الخريطة. الشوارع
          المحلية وحدها ٧٤٪ من الأماكن، فإدخالها هنا يُغرق الأزقة ويُفقد
          التبويب معناه. الأزرار الثلاثة الأولى **تامة**: أزقة + رئيسية +
          محلية = الكل، فلا يوجد صفّ لا يمكن الوصول إليه. */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-black text-slate-600">نوع المكان</p>
          <p className="text-[11px] font-bold text-slate-400">
            {isLoading
              ? 'جارٍ العدّ…'
              : `${places.length} مكاناً ${useRange ? `في ${periodLabel(from, to)}` : 'في هذا اليوم'}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {scopeButtons.map((b) => {
            const active = scope === b.key
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => setScope(b.key)}
                aria-pressed={active}
                title={b.hint}
                className={`rounded-xl px-3 py-2 text-[11px] font-black transition ${
                  active ? `${b.tone} text-white shadow-sm` : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {b.label}
              </button>
            )
          })}
        </div>
        <p className="mt-2 text-[10px] font-bold text-slate-400">
          الأزقة بنفسجيّة على الخريطة · «الكل» لا يستبعد شيئاً
        </p>
      </section>

      {/* ── النطاق والفترة والتصدير ────────────────────────────────────────
          البلاغ: «حدّدت من ١ إلى اليوم، والزيارات لم تتغيّر — كل شيء غير مزار».
          السبب أن التبويبات كانت تُبنى من يوم واحد بينما الفترة تخصّ التصدير.
          الآن مفتاح صريح: «يوم» أو «فترة». وفي وضع «فترة» يُحسب الجدول
          والرأس معاً من `map_coverage_by_place_range` — فمن زِير ولو يوماً
          واحداً خلال الفترة يخرج من «لم تُزر». */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-[11px] font-black text-slate-600">نطاق العرض</p>
          <div className="flex overflow-hidden rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setMode('day')}
              aria-pressed={mode === 'day'}
              title="حالة الأماكن في يوم واحد — عمل المفتّش اليومي"
              className={`px-3 py-1.5 text-[11px] font-black transition ${
                mode === 'day' ? 'bg-slate-800 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              يوم واحد
            </button>
            <button
              type="button"
              onClick={() => setMode('range')}
              aria-pressed={mode === 'range'}
              title="حالة الأماكن خلال فترة — يخرج من «لم تُزر» كل من زِير ولو مرة"
              className={`px-3 py-1.5 text-[11px] font-black transition ${
                mode === 'range' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              فترة
            </button>
          </div>
          <p className="text-[10px] font-bold text-slate-400">
            {mode === 'range'
              ? '«لم تُزر» = لا زيارة واحدة طوال الفترة'
              : '«لم تُزر» = لا زيارة في هذا اليوم'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="cov-from" className="block text-[11px] font-black text-slate-600">
              من تاريخ
            </label>
            <input
              id="cov-from"
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-800"
            />
          </div>
          <div>
            <label htmlFor="cov-to" className="block text-[11px] font-black text-slate-600">
              إلى تاريخ
            </label>
            <input
              id="cov-to"
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-bold text-slate-800"
            />
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-1.5">
            <p className="text-[10px] font-black text-slate-500">
              {mode === 'range' ? 'نطاق العرض والتصدير' : 'نطاق التصدير'}
            </p>
            <p className="text-[11px] font-bold text-slate-700">
              {rangeInvalid ? 'فترة غير صالحة' : `${periodLabel(from, to)} · ${rangeDays} ${rangeDays === 1 ? 'يوم' : 'أيام'}`}
            </p>
            <p className="text-[10px] font-bold text-slate-400">{SCOPE_LABEL_AR[scope]}</p>
          </div>
          <div className="ms-auto flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null || rangeInvalid || !activeZoneId}
              onClick={() => void runExport('xlsx')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-[11px] font-black text-white disabled:opacity-50"
            >
              {busy === 'xlsx' ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
              إكسل
            </button>
            <button
              type="button"
              disabled={busy !== null || rangeInvalid || !activeZoneId}
              onClick={() => void runExport('pdf')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-[11px] font-black text-white disabled:opacity-50"
            >
              {busy === 'pdf' ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
              PDF
            </button>
          </div>
        </div>
        <p className="mt-2 flex items-start gap-1 text-[10px] font-bold text-slate-400">
          <Download size={11} className="mt-0.5 shrink-0" />
          يُبنى الملف من بيانات الفترة المحدّدة بعد تطبيق النطاق الحالي — لا من صفوف الشاشة.
        </p>

        {/* ── اختيار أعمدة التصدير ────────────────────────────────────────
            طلب صاحب المشروع: اختيار الأعمدة كما في التقرير المعتمد.
            الافتراضي «كل الأعمدة» = ما كان يُصدَّر قبل إضافة الاختيار،
            ومن صدّر أمس يجد اليوم مطابقاً. */}
        <div className="mt-3 border-t border-slate-200 pt-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black text-slate-700">أعمدة التصدير</p>
              <p className="text-[10px] font-bold text-slate-400">
                {selectedColumns.length} من {COVERAGE_COLUMN_OPTIONS.length} — يُصدَّر بها وحدها بترتيب اختيارك
              </p>
            </div>
            <div className="flex flex-wrap gap-1">
              {COVERAGE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.hint}
                  onClick={() => setPickedCols(preset.columns.join(','))}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-black text-slate-700 hover:bg-slate-100"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid max-h-44 grid-cols-2 gap-1 overflow-y-auto rounded-xl bg-slate-50 p-2 sm:grid-cols-3 lg:grid-cols-4">
            {COVERAGE_COLUMN_OPTIONS.map((col) => {
              const on = selectedColumns.includes(col.key)
              return (
                <label
                  key={col.key}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11px] font-bold ${
                    on ? 'bg-indigo-100 text-indigo-900' : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => {
                      const next = on
                        ? selectedColumns.filter((k) => k !== col.key)
                        : [...selectedColumns, col.key]
                      // لا عمود = ملف بلا جدول. نُبقي واحداً على الأقل.
                      if (next.length === 0) return
                      setPickedCols(next.join(','))
                    }}
                  />
                  {col.header}
                </label>
              )
            })}
          </div>
        </div>
        {exportError && (
          <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800">
            {exportError}
          </p>
        )}
      </section>

      {/* ثلاثة أرقام منفصلة — لا نسبة واحدة مخلوطة */}
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="flex items-center gap-1 text-[11px] font-black text-emerald-800">
            <CheckCircle2 size={13} /> مؤكد
          </p>
          <p className="mt-1 text-2xl font-black text-emerald-900">
            {rollup?.places_confirmed ?? '—'}
          </p>
          <p className="text-[11px] font-bold text-emerald-700">
            {rollup?.visits_confirmed ?? 0} زيارة بكل المعايير
          </p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="flex items-center gap-1 text-[11px] font-black text-amber-800">
            <AlertTriangle size={13} /> غير مؤكد
          </p>
          <p className="mt-1 text-2xl font-black text-amber-900">
            {rollup?.places_uncertain ?? '—'}
          </p>
          <p className="text-[11px] font-bold text-amber-700">
            {rollup?.visits_uncertain ?? 0} زيارة ناقصة الشرط
          </p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
          <p className="flex items-center gap-1 text-[11px] font-black text-rose-800">
            <MapPinOff size={13} /> لم تُدخل
          </p>
          <p className="mt-1 text-2xl font-black text-rose-900">
            {rollup?.places_not_entered ?? '—'}
          </p>
          <p className="text-[11px] font-bold text-rose-700">مكان لم تصله أي آلية</p>
        </div>
      </section>

      {/* الاتجاه */}
      {trendPoints.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="mb-2 flex items-center gap-1 text-[11px] font-black text-slate-600">
            <TrendingUp size={13} /> اتجاه التغطية — آخر ١٤ يوماً
          </p>
          <TrendBars points={trendPoints} />
        </section>
      )}

      {/* التبويبات */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            aria-pressed={tab === t.key}
            className={`rounded-xl px-3 py-2 text-[11px] font-black ${tab === t.key ? `${t.tone} text-white` : 'bg-slate-100 text-slate-700'}`}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </section>

      {/* الجدول */}
      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        {isLoading ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">جارٍ التحميل…</p>
        ) : tab === 'vehicles' ? (
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
              <tr>
                <th className="p-3">الآلية</th>
                <th className="p-3">الشفت</th>
                <th className="p-3">السائق</th>
                <th className="p-3">زيارات</th>
                <th className="p-3">مؤكد</th>
                <th className="p-3">غير مؤكد</th>
                <th className="p-3">أماكن</th>
                <th className="p-3">مكوث</th>
                <th className="p-3">النطاق</th>
              </tr>
            </thead>
            <tbody>
              {(vehicles as VehicleCoverageRow[]).map((v) => (
                <tr key={v.vehicle_id} className="border-t border-slate-100">
                  <td className="p-3">
                    <p className="font-black text-slate-900">{v.vehicle_name ?? '—'}</p>
                    <p className="text-[10px] font-bold text-slate-500">
                      {v.db_number ?? ''}
                      {!v.in_fleet && (
                        <span className="ms-1 rounded bg-slate-200 px-1 text-slate-700">
                          خارج الأسطول
                        </span>
                      )}
                    </p>
                  </td>
                  <td className="p-3 font-bold text-slate-700">{shiftLabel(v.shift)}</td>
                  <td className="p-3 font-bold text-slate-700">{v.driver_name ?? '—'}</td>
                  <td className="p-3 font-black text-slate-900">{v.visits_count}</td>
                  <td className="p-3 font-bold text-emerald-700">{v.confirmed_count}</td>
                  <td className="p-3 font-bold text-amber-700">{v.uncertain_count}</td>
                  <td className="p-3 font-bold text-slate-700">{v.places_count}</td>
                  <td className="p-3 font-bold text-slate-700">
                    {formatDwell(v.total_dwell_seconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : shown.length === 0 ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">
            {tab === 'unvisited' ? 'كل الأماكن زِيرت — لا مكان متروك' : 'لا صفوف في هذا التصنيف'}
          </p>
        ) : (
          <table className="w-full text-right text-xs">
            <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
              <tr>
                <th className="p-3">الكود</th>
                <th className="p-3">الاسم</th>
                <th className="p-3">المحلة</th>
                <th className="p-3">الطول</th>
                <th className="p-3">العرض</th>
                <th className="p-3">زيارات</th>
                <th className="p-3">آليات</th>
                <th className="p-3">مكوث</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={`${r.place_kind}-${r.place_id}`} className="border-t border-slate-100">
                  <td className="p-3 font-black text-slate-700">{r.place_code}</td>
                  <td className="p-3">
                    <p className="font-black text-slate-900">{r.place_name ?? '—'}</p>
                    {/* النوع بلون الخريطة: الزقاق بنفسجي — يُطابق ما يراه المفتّش */}
                    <p className="flex items-center gap-1 text-[10px] font-bold">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${
                          r.place_kind === 'alley' ? 'bg-violet-600' : 'bg-sky-700'
                        }`}
                        aria-hidden
                      />
                      <span className={r.place_kind === 'alley' ? 'text-violet-700' : 'text-sky-800'}>
                        {r.place_kind === 'street' ? 'شارع' : 'زقاق'}
                      </span>
                      {/* الأهمية تظهر للشوارع فقط — الأزقة بلا تصنيف أهمية */}
                      {r.place_kind === 'street' && r.street_kind && (
                        <span className="text-slate-500">· {KIND_LABEL_AR[r.street_kind]}</span>
                      )}
                    </p>
                  </td>
                  <td className="p-3 font-bold text-slate-600">{r.mahalla_code ?? '—'}</td>
                  <td className="p-3 font-bold text-slate-700">
                    {r.length_m === null ? '—' : `${r.length_m} م`}
                  </td>
                  <td className="p-3 font-bold text-slate-700">
                    {r.width_m === null ? '—' : `${r.width_m} م`}
                  </td>
                  <td className="p-3 font-black text-slate-900">{r.visits_count}</td>
                  <td className="p-3 font-bold text-slate-700">{r.vehicles_count}</td>
                  <td className="p-3 font-bold text-slate-700">
                    {formatDwell(r.total_dwell_seconds)}
                  </td>
                  <td className="p-3">
                    <button
                      type="button"
                      disabled={scopeBusy}
                      onClick={() => onStop(r)}
                      title={`إيقاف ${r.place_code} — يخرج من حساب التغطية ولا يُحتسب «غير مزار». قابل للإرجاع من زر «الموقوفة».`}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-black text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <Ban size={11} />
                      إيقاف
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* ── الأماكن الموقوفة — باب الرجوع ───────────────────────────────
          بلا هذا القسم يصبح الإيقاف بلا رجعة من الواجهة: المكان يختفي من
          كل جدول، فلا يبقى ما يُضغط عليه لإرجاعه. */}
      {stopped.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1 text-[11px] font-black text-amber-900">
              <Ban size={13} /> خارج نطاق الخدمة ({stopped.length})
            </p>
            <p className="text-[10px] font-bold text-amber-700">
              لا تُحتسب في التغطية · لا تُنشأ لها زيارات جديدة · زياراتها القديمة محفوظة
            </p>
          </div>
          {scopeError && (
            <p className="mb-2 rounded-lg bg-rose-100 p-2 text-[10px] font-black text-rose-800">{scopeError}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {stopped.map((p) => (
              <button
                key={`${p.place_kind}-${p.place_id}`}
                type="button"
                disabled={scopeBusy}
                onClick={() => onRestore(p)}
                title={p.out_of_scope_reason ?? 'إرجاع إلى نطاق الخدمة'}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-2.5 py-1.5 text-[10px] font-black text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100 disabled:opacity-50"
              >
                <RotateCcw size={11} />
                {p.place_code}
                <span className="font-bold text-amber-600">{p.place_name ?? '—'}</span>
                <span className={p.place_kind === 'alley' ? 'text-violet-700' : 'text-sky-800'}>
                  {p.place_kind === 'alley' ? 'زقاق' : 'شارع'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {rollup && rollup.places_total === 0 && (
        <p className="rounded-xl bg-slate-100 p-3 text-center text-[11px] font-bold text-slate-600">
          هذا الزون لا تخطيط فيه بعد — لا شوارع ولا أزقة. التغطية غير قابلة للحساب لا أنها صفر.
        </p>
      )}
    </div>
  )
}
