import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  Check,
  ClipboardCheck,
  ClipboardList,
  FilePlus2,
  ListChecks,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react'
import { ExecPageHeader, ExecTabBar } from '@components/executive/ExecPageHeader'
import { useCanCall } from '@features/permissions/my-permissions'
import {
  useMapAlleys,
  useMapMahallas,
  useMapStreets,
  useMapZones,
} from '@features/map-planning/hooks/useMapPlanning'
import {
  useCancelMapPlanAssignment,
  useCreateMapPlanAssignment,
  useCreateMapPlanTemplate,
  useEvaluateMapPlanDay,
  useMapPlanAssignments,
  useMapPlanDailyItems,
  useMapPlanDailyResults,
  useMapPlanTemplate,
  useMapPlanTemplates,
  useSetMapPlanException,
  useUpdateMapPlanTemplate,
} from '@features/map-planning/hooks/useMapPlans'
import { listPlanDays, summarizePlanPeriod } from '@features/map-planning/plan-metrics'
import {
  filterPlanItems,
  PLAN_OUTCOME_PRESENTATION,
  planOutcomePresentation,
  summarizePlanItems,
  type PlanDetailOutcomeFilter,
  type PlanDetailPlaceKind,
} from '@features/map-planning/plan-detail'
import type { MapPlanAssigneeType, MapPlanAssignment, MapPlanItemInput } from '@sdk/map-plans.sdk'
import { useGarageVehicles, useFleetDriverOptions } from '@features/central-garage/hooks'
import { useStationExternalDrivers } from '@features/station-fleet/hooks'
import type { MapAlley, MapStreet } from '@sdk/map-planning.sdk'
import type { StationExternalDriver } from '@sdk/station-fleet.sdk'
import { baghdadDayKey, baghdadMonthKey } from '@lib/utils/baghdad-day'

type WorkspaceTab = 'templates' | 'activation'
type PlaceKindFilter = 'all' | 'street' | 'alley'
type AssignableType = MapPlanAssigneeType

interface SelectablePlace {
  key: string
  zoneId: string
  placeKind: 'street' | 'alley'
  placeId: string
  code: string
  name: string | null
  mahallaCode: string | null
  streetKind: string | null
}

const INPUT =
  'mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100'
const SMALL_BUTTON =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50'
const PRIMARY_BUTTON =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#0b4f8a] px-4 py-2 text-sm font-black text-white shadow-sm transition hover:bg-[#0b3d6b] disabled:cursor-not-allowed disabled:opacity-50'
const PANEL = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5'

const numberFormat = new Intl.NumberFormat('ar-IQ')
const pct = (value: number | null | undefined) =>
  value == null
    ? '—'
    : `${new Intl.NumberFormat('ar-IQ', { maximumFractionDigits: 1 }).format(value)}٪`
const dateLabel = (value: string) => value
const dayName = (value: string) => {
  const date = new Date(`${value}T00:00:00.000Z`)
  return new Intl.DateTimeFormat('ar-IQ', { weekday: 'long', timeZone: 'UTC' }).format(date)
}
const previousDay = (value: string) => {
  const date = new Date(`${value}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() - 1)
  return date.toISOString().slice(0, 10)
}
const monthBounds = (month: string) => {
  const [year, monthIndex] = month.split('-').map(Number)
  const last = new Date(Date.UTC(year ?? 2026, monthIndex ?? 1, 0)).toISOString().slice(0, 10)
  return { start: `${month}-01`, end: last }
}
const isMonthKey = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
const daysBetween = (from: string, to: string) => listPlanDays(from, to)

function itemKey(zoneId: string, kind: 'street' | 'alley', id: string) {
  return `${zoneId}:${kind}:${id}`
}

function parseItemKey(key: string): MapPlanItemInput | null {
  const [zone_id, place_kind, place_id] = key.split(':')
  if (!zone_id || !place_id || (place_kind !== 'street' && place_kind !== 'alley')) return null
  return { zone_id, place_kind, place_id }
}

function assignmentStatus(assignment: MapPlanAssignment, today: string) {
  if (assignment.status === 'cancelled')
    return { label: 'ملغاة', tone: 'bg-slate-100 text-slate-600' }
  if (assignment.startsOn > today) return { label: 'قادمة', tone: 'bg-blue-50 text-blue-700' }
  if (assignment.endsOn < today) return { label: 'منتهية', tone: 'bg-slate-100 text-slate-600' }
  return { label: 'مفعّلة', tone: 'bg-emerald-50 text-emerald-700' }
}

function MetricCard({
  label,
  value,
  note,
  tone = 'blue',
}: {
  label: string
  value: string
  note?: string
  tone?: 'blue' | 'green' | 'amber' | 'rose' | 'slate'
}) {
  const styles = {
    blue: 'border-blue-100 bg-blue-50/70 text-blue-950',
    green: 'border-emerald-100 bg-emerald-50/70 text-emerald-950',
    amber: 'border-amber-100 bg-amber-50/70 text-amber-950',
    rose: 'border-rose-100 bg-rose-50/70 text-rose-950',
    slate: 'border-slate-200 bg-slate-50 text-slate-800',
  }[tone]
  return (
    <div className={`rounded-2xl border p-3 ${styles}`}>
      <div className="text-[11px] font-bold opacity-75">{label}</div>
      <div className="mt-1 text-xl font-black tabular-nums">{value}</div>
      {note && <div className="mt-1 text-[10px] font-semibold opacity-70">{note}</div>}
    </div>
  )
}

export default function OpsMapPlansPage() {
  const [tab, setTab] = useState<WorkspaceTab>('templates')
  const today = baghdadDayKey()
  const yesterday = previousDay(today)
  const canCreateTemplate = useCanCall('map_plan_template_create')
  const canUpdateTemplate = useCanCall('map_plan_template_update')
  const canCreateAssignment = useCanCall('map_plan_assignment_create')
  const canCancelAssignment = useCanCall('map_plan_assignment_cancel')
  const canEvaluate = useCanCall('map_plan_day_evaluate')
  const canSetException = useCanCall('map_plan_day_exception_set')

  return (
    <div className="space-y-4" dir="rtl">
      <ExecPageHeader
        icon="clipboard"
        title="خطط الشركة"
        subtitle="قوالب محفوظة بإصدارات ثابتة · تفعيل شهري أو لفترة · التزام يومي بنتائج دائمة"
        links={[
          { to: '/ops-room/map-planning/visits', label: 'الزيارات', icon: 'activity' },
          { to: '/ops-room/map-planning/coverage', label: 'التغطية الحالية', icon: 'gauge' },
        ]}
      />

      <section className="rounded-2xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-xs leading-6 text-blue-950">
        <div className="flex items-start gap-2">
          <ShieldAlert size={17} className="mt-1 shrink-0 text-blue-700" />
          <p>
            كل عنصر مخطط يُحتسب فرصة يومية مستقلة. تُعرض الزيارة المؤكدة وغير المؤكدة والمنفّذ/غير
            المنفّذ بوضوح؛ نسبة الفترة الموزونة ومتوسط نسب الأيام مقياسان منفصلان. إذا لم تكتمل
            شهادة GPS لا نعتبر غياب الزيارة إخفاقاً، وتبقى تفاصيل النتائج المحفوظة متاحة بعد حذف
            سجلات الزيارات.
          </p>
        </div>
      </section>

      <ExecTabBar
        value={tab}
        onChange={setTab}
        testId="map-plans-tabs"
        tabs={[
          { key: 'templates', label: 'قوالب الخطط', icon: 'clipboard' },
          { key: 'activation', label: 'التفعيل والنتائج', icon: 'calendar-check' },
        ]}
      />

      {tab === 'templates' ? (
        <TemplatesWorkspace
          canCreate={canCreateTemplate.allowed}
          canUpdate={canUpdateTemplate.allowed}
          permissionTitle={canCreateTemplate.title ?? canUpdateTemplate.title}
          onOpenActivations={() => setTab('activation')}
        />
      ) : (
        <ActivationWorkspace
          today={today}
          yesterday={yesterday}
          canCreate={canCreateAssignment.allowed}
          canCancel={canCancelAssignment.allowed}
          canEvaluate={canEvaluate.allowed}
          canSetException={canSetException.allowed}
          cancelTitle={canCancelAssignment.title}
          evaluateTitle={canEvaluate.title}
          exceptionTitle={canSetException.title}
          onOpenTemplates={() => setTab('templates')}
        />
      )}
    </div>
  )
}

function TemplatesWorkspace({
  canCreate,
  canUpdate,
  permissionTitle,
  onOpenActivations,
}: {
  canCreate: boolean
  canUpdate: boolean
  permissionTitle?: string
  onOpenActivations: () => void
}) {
  const { data: zones = [], isLoading: zonesLoading } = useMapZones()
  const templatesQuery = useMapPlanTemplates()
  const templates = useMemo(() => templatesQuery.data ?? [], [templatesQuery.data])
  const [templateId, setTemplateId] = useState<string | null>(null)
  const [loadedVersion, setLoadedVersion] = useState('')
  const selectedTemplateQuery = useMapPlanTemplate(templateId)
  const selectedTemplate = selectedTemplateQuery.data
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [zoneId, setZoneId] = useState('')
  const [selectedItems, setSelectedItems] = useState<Set<string>>(() => new Set())
  const [kindFilter, setKindFilter] = useState<PlaceKindFilter>('all')
  const [mahallaFilter, setMahallaFilter] = useState('')
  const [search, setSearch] = useState('')
  const streetsQuery = useMapStreets(zoneId || null)
  const alleysQuery = useMapAlleys(zoneId || null)
  const mahallasQuery = useMapMahallas(zoneId || null)
  const createTemplate = useCreateMapPlanTemplate()
  const updateTemplate = useUpdateMapPlanTemplate()

  useEffect(() => {
    if (!zoneId && zones[0]) setZoneId(zones[0].id)
  }, [zoneId, zones])

  useEffect(() => {
    if (!selectedTemplate || selectedTemplate.versionId === loadedVersion) return
    setName(selectedTemplate.name)
    setDescription(selectedTemplate.description ?? '')
    setSelectedItems(
      new Set(
        selectedTemplate.items.map((item) => itemKey(item.zone_id, item.place_kind, item.place_id)),
      ),
    )
    setZoneId((current) => current || selectedTemplate.items[0]?.zone_id || '')
    setLoadedVersion(selectedTemplate.versionId)
  }, [loadedVersion, selectedTemplate])

  const visiblePlaces = useMemo(() => {
    const streets = ((streetsQuery.data ?? []) as MapStreet[])
      .filter((place) => place.status !== 'archived' && place.out_of_scope !== true)
      .map<SelectablePlace>((place) => ({
        key: itemKey(place.zone_id, 'street', place.id),
        zoneId: place.zone_id,
        placeKind: 'street',
        placeId: place.id,
        code: place.code,
        name: place.name,
        mahallaCode: null,
        streetKind: place.kind,
      }))
    const alleys = ((alleysQuery.data ?? []) as MapAlley[])
      .filter((place) => place.status !== 'archived' && place.out_of_scope !== true)
      .map<SelectablePlace>((place) => ({
        key: itemKey(place.zone_id, 'alley', place.id),
        zoneId: place.zone_id,
        placeKind: 'alley',
        placeId: place.id,
        code: place.code,
        name: place.name,
        mahallaCode: place.mahalla_code ?? null,
        streetKind: null,
      }))
    const query = search.trim().toLocaleLowerCase('ar')
    return [...streets, ...alleys]
      .filter((place) => kindFilter === 'all' || place.placeKind === kindFilter)
      .filter(
        (place) =>
          !mahallaFilter ||
          (place.placeKind === 'alley' &&
            place.mahallaCode === mahallasQuery.data?.find((m) => m.id === mahallaFilter)?.code),
      )
      .filter(
        (place) =>
          !query ||
          `${place.code} ${place.name ?? ''} ${place.mahallaCode ?? ''}`
            .toLocaleLowerCase('ar')
            .includes(query),
      )
      .sort((a, b) => a.placeKind.localeCompare(b.placeKind) || a.code.localeCompare(b.code, 'ar'))
  }, [alleysQuery.data, kindFilter, mahallaFilter, mahallasQuery.data, search, streetsQuery.data])

  const allVisibleSelected =
    visiblePlaces.length > 0 && visiblePlaces.every((place) => selectedItems.has(place.key))
  const isLoadingPlaces = streetsQuery.isLoading || alleysQuery.isLoading
  const savePending = createTemplate.isPending || updateTemplate.isPending
  const isEditing = Boolean(templateId)

  const beginNew = () => {
    setTemplateId(null)
    setLoadedVersion('')
    setName('')
    setDescription('')
    setSelectedItems(new Set())
    setKindFilter('all')
    setMahallaFilter('')
    setSearch('')
  }

  const togglePlace = (key: string, checked: boolean) => {
    setSelectedItems((previous) => {
      const next = new Set(previous)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const toggleVisible = () => {
    setSelectedItems((previous) => {
      const next = new Set(previous)
      if (allVisibleSelected) visiblePlaces.forEach((place) => next.delete(place.key))
      else visiblePlaces.forEach((place) => next.add(place.key))
      return next
    })
  }

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const items = [...selectedItems]
      .map(parseItemKey)
      .filter((item): item is MapPlanItemInput => item !== null)
    if (isEditing) {
      updateTemplate.mutate(
        { templateId: templateId as string, name, description, items },
        {
          onSuccess: (result) => {
            setLoadedVersion('')
            setTemplateId(result.templateId)
          },
        },
      )
    } else {
      createTemplate.mutate(
        { name, description, items },
        {
          onSuccess: (result) => {
            setTemplateId(result.templateId)
            setLoadedVersion('')
          },
        },
      )
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <section className={PANEL}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
              <ClipboardList size={18} className="text-blue-700" /> بناء قالب محفوظ
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              اختر الشوارع والأزقة؛ يمكن ضم عناصر من أكثر من زون إلى القالب نفسه.
            </p>
          </div>
          <button type="button" onClick={beginNew} className={SMALL_BUTTON}>
            <FilePlus2 size={15} /> قالب جديد
          </button>
        </div>

        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-black text-slate-700" htmlFor="map-plan-name">
              اسم القالب
              <input
                id="map-plan-name"
                className={INPUT}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                required
                minLength={2}
              />
            </label>
            <label
              className="block text-xs font-black text-slate-700"
              htmlFor="map-plan-description"
            >
              وصف (اختياري)
              <input
                id="map-plan-description"
                className={INPUT}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={500}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <label className="block text-xs font-black text-slate-700" htmlFor="map-plan-zone">
              الزون لإضافة عناصر منه
              <select
                id="map-plan-zone"
                className={INPUT}
                value={zoneId}
                onChange={(event) => {
                  setZoneId(event.target.value)
                  setMahallaFilter('')
                }}
                disabled={zonesLoading}
              >
                <option value="">اختر الزون</option>
                {zones.map((zone) => (
                  <option key={zone.id} value={zone.id}>
                    {zone.code} · {zone.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <label
                className="block min-w-32 text-xs font-black text-slate-700"
                htmlFor="map-plan-kind"
              >
                النوع
                <select
                  id="map-plan-kind"
                  className={INPUT}
                  value={kindFilter}
                  onChange={(event) => setKindFilter(event.target.value as PlaceKindFilter)}
                >
                  <option value="all">الكل</option>
                  <option value="street">الشوارع</option>
                  <option value="alley">الأزقة</option>
                </select>
              </label>
              <label
                className="block min-w-36 text-xs font-black text-slate-700"
                htmlFor="map-plan-mahalla"
              >
                المنطقة / المحلة
                <select
                  id="map-plan-mahalla"
                  className={INPUT}
                  value={mahallaFilter}
                  onChange={(event) => setMahallaFilter(event.target.value)}
                  disabled={!zoneId || kindFilter === 'street'}
                >
                  <option value="">كل المحلات</option>
                  {(mahallasQuery.data ?? []).map((mahalla) => (
                    <option key={mahalla.id} value={mahalla.id}>
                      {mahalla.code}
                      {mahalla.name ? ` · ${mahalla.name}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label
              className="block min-w-44 text-xs font-black text-slate-700"
              htmlFor="map-plan-search"
            >
              بحث بالكود أو الاسم
              <span className="relative block">
                <Search size={15} className="absolute right-3 top-3 text-slate-400" />
                <input
                  id="map-plan-search"
                  className={`${INPUT} pr-9`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="مثال: ALY-0012"
                />
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <div className="text-xs font-bold text-slate-600">
              المحدد في القالب:{' '}
              <strong className="text-blue-800">{numberFormat.format(selectedItems.size)}</strong>
              <span className="mx-2 text-slate-300">·</span>
              نتائج الفلتر الحالي: {numberFormat.format(visiblePlaces.length)}
            </div>
            <button
              type="button"
              onClick={toggleVisible}
              disabled={!visiblePlaces.length || isLoadingPlaces}
              className={SMALL_BUTTON}
            >
              {allVisibleSelected ? <XCircle size={14} /> : <Check size={14} />}
              {allVisibleSelected ? 'إلغاء تحديد المعروض' : 'تحديد المعروض'}
            </button>
          </div>

          <div className="max-h-[430px] overflow-auto rounded-xl border border-slate-200">
            {!zoneId ? (
              <div className="p-6 text-center text-sm font-bold text-slate-500">
                اختر زوناً لعرض شوارعه وأزقته.
              </div>
            ) : isLoadingPlaces ? (
              <div className="flex items-center justify-center gap-2 p-8 text-sm font-bold text-slate-500">
                <LoaderCircle size={17} className="animate-spin" /> جارٍ تحميل عناصر الخريطة…
              </div>
            ) : visiblePlaces.length === 0 ? (
              <div className="p-6 text-center text-sm font-bold text-slate-500">
                لا توجد عناصر مطابقة للفلاتر الحالية.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {visiblePlaces.map((place) => {
                  const selected = selectedItems.has(place.key)
                  return (
                    <li key={place.key}>
                      <label
                        className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 transition hover:bg-blue-50/60 ${selected ? 'bg-blue-50/50' : ''}`}
                      >
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-blue-700"
                          checked={selected}
                          onChange={(event) => togglePlace(place.key, event.target.checked)}
                          aria-label={`اختيار ${place.code}`}
                        />
                        <span
                          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${place.placeKind === 'alley' ? 'bg-violet-100 text-violet-700' : 'bg-blue-100 text-blue-700'}`}
                        >
                          {place.placeKind === 'alley' ? <MapPin size={15} /> : <Truck size={15} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2 text-xs font-black text-slate-800">
                            {place.code}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${place.placeKind === 'alley' ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-blue-700'}`}
                            >
                              {place.placeKind === 'alley' ? 'زقاق' : 'شارع'}
                            </span>
                            {place.streetKind && (
                              <span className="text-[10px] font-bold text-slate-400">
                                {place.streetKind === 'local'
                                  ? 'محلي'
                                  : place.streetKind === 'primary'
                                    ? 'رئيسي'
                                    : place.streetKind === 'secondary'
                                      ? 'ثانوي'
                                      : 'ثالثة'}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-500">
                            {place.name || 'بلا اسم'}
                            {place.mahallaCode ? ` · محلة ${place.mahallaCode}` : ''}
                          </span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="max-w-2xl text-[11px] leading-5 text-slate-500">
              عند التعديل يُنشأ إصدار جديد. أي تفعيل قائم يبقى مربوطاً بالإصدار السابق وبأسماء
              الأماكن كما كانت عند حفظه.
            </p>
            <button
              type="submit"
              className={PRIMARY_BUTTON}
              disabled={
                savePending ||
                selectedItems.size === 0 ||
                name.trim().length < 2 ||
                (isEditing ? !canUpdate : !canCreate)
              }
              title={(isEditing ? canUpdate : canCreate) ? undefined : permissionTitle}
            >
              {savePending ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}
              {isEditing ? 'حفظ إصدار جديد' : 'حفظ القالب'}
            </button>
          </div>
        </form>
      </section>

      <aside className="space-y-4">
        <section className={PANEL}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-black text-slate-900">القوالب المحفوظة</h2>
            <span className="rounded-full bg-blue-50 px-2 py-1 text-[10px] font-black text-blue-800">
              {numberFormat.format(templates.length)}
            </span>
          </div>
          {templatesQuery.isLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <LoaderCircle size={14} className="animate-spin" /> تحميل القوالب…
            </div>
          ) : templatesQuery.isError ? (
            <div className="space-y-2 rounded-xl bg-rose-50 p-3 text-xs text-rose-800" role="alert">
              تعذّر تحميل القوالب.
              <button
                type="button"
                className={SMALL_BUTTON}
                onClick={() => void templatesQuery.refetch()}
              >
                <RefreshCw size={13} /> إعادة المحاولة
              </button>
            </div>
          ) : templates.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">
              لا توجد قوالب بعد. احفظ أول خطة لتصبح قابلة لإعادة الاستخدام.
            </p>
          ) : (
            <ul className="space-y-2">
              {templates.map((template) => (
                <li key={template.templateId}>
                  <button
                    type="button"
                    onClick={() => setTemplateId(template.templateId)}
                    aria-pressed={templateId === template.templateId}
                    className={`w-full rounded-xl border p-3 text-right transition ${templateId === template.templateId ? 'border-blue-300 bg-blue-50 ring-1 ring-blue-100' : 'border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50'}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-black text-slate-800">
                        {template.name}
                      </span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                        إصدار {numberFormat.format(template.currentVersion)}
                      </span>
                    </span>
                    <span className="mt-1 block text-[10px] font-semibold text-slate-500">
                      {numberFormat.format(template.itemCount)} مكان ·{' '}
                      {numberFormat.format(template.zoneCount)} زون
                    </span>
                    {template.description && (
                      <span className="mt-1 block line-clamp-2 text-[10px] text-slate-400">
                        {template.description}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {selectedTemplateQuery.isLoading && templateId && (
            <p className="mt-2 text-[10px] text-slate-400">جارٍ تحميل إصدار القالب…</p>
          )}
          {selectedTemplateQuery.isError && templateId && (
            <button
              type="button"
              className="mt-2 text-[10px] font-bold text-rose-700 underline"
              onClick={() => void selectedTemplateQuery.refetch()}
            >
              تعذّر تحميل الإصدار — إعادة المحاولة
            </button>
          )}
        </section>
        <section className="rounded-2xl bg-gradient-to-br from-[#0b3d6b] to-[#0b4f8a] p-4 text-white shadow-sm">
          <h3 className="flex items-center gap-2 text-sm font-black">
            <CalendarDays size={17} className="text-amber-300" /> التالي: التفعيل
          </h3>
          <p className="mt-2 text-xs leading-5 text-blue-100">
            اختر إصداراً، وحدد الشهر أو المدة، ثم أسنده إلى آلية أو سائق. التفعيل لا ينسخ بيانات
            الزيارات ولا يغيّر محركها.
          </p>
          <button
            type="button"
            onClick={onOpenActivations}
            className="mt-3 inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3 text-xs font-black text-blue-900 hover:bg-blue-50"
          >
            <CalendarDays size={14} /> فتح التفعيل والنتائج
          </button>
        </section>
      </aside>
    </div>
  )
}

function ActivationWorkspace({
  today,
  yesterday,
  canCreate,
  canCancel,
  canEvaluate,
  canSetException,
  cancelTitle,
  evaluateTitle,
  exceptionTitle,
  onOpenTemplates,
}: {
  today: string
  yesterday: string
  canCreate: boolean
  canCancel: boolean
  canEvaluate: boolean
  canSetException: boolean
  cancelTitle?: string
  evaluateTitle?: string
  exceptionTitle?: string
  onOpenTemplates: () => void
}) {
  const templatesQuery = useMapPlanTemplates()
  const templates = useMemo(() => templatesQuery.data ?? [], [templatesQuery.data])
  const assignmentsQuery = useMapPlanAssignments()
  const assignments = useMemo(() => assignmentsQuery.data ?? [], [assignmentsQuery.data])
  const createAssignment = useCreateMapPlanAssignment()
  const cancelAssignment = useCancelMapPlanAssignment()
  const evaluateDay = useEvaluateMapPlanDay()
  const setException = useSetMapPlanException()

  const [selectedTemplateId, setSelectedTemplateId] = useState('')
  const [assigneeType, setAssigneeType] = useState<AssignableType>('vehicle')
  const [assigneeId, setAssigneeId] = useState('')
  const [vehicleSearch, setVehicleSearch] = useState('')
  const [driverSearch, setDriverSearch] = useState('')
  const [externalSearch, setExternalSearch] = useState('')
  const [activationMonth, setActivationMonth] = useState(() => baghdadMonthKey())
  const [startsOn, setStartsOn] = useState(() => monthBounds(baghdadMonthKey()).start)
  const [endsOn, setEndsOn] = useState(() => monthBounds(baghdadMonthKey()).end)
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null)
  const [reportFrom, setReportFrom] = useState('')
  const [reportTo, setReportTo] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [evaluateDate, setEvaluateDate] = useState(yesterday)
  const [selectedResultId, setSelectedResultId] = useState<string | null>(null)
  const [exceptionDrafts, setExceptionDrafts] = useState<Record<string, string>>({})
  const [itemSearch, setItemSearch] = useState('')
  const [itemOutcomeFilter, setItemOutcomeFilter] = useState<PlanDetailOutcomeFilter>('all')
  const [itemPlaceKindFilter, setItemPlaceKindFilter] = useState<PlanDetailPlaceKind>('all')

  const { data: vehiclesPage, isLoading: vehiclesLoading } = useGarageVehicles({
    search: vehicleSearch || undefined,
    page: 1,
    pageSize: 100,
    archived: false,
    serviceState: 'inservice',
  })
  const driverOptionsQuery = useFleetDriverOptions(
    driverSearch,
    true,
    assigneeType === 'employee_driver',
  )
  const driversLoading = driverOptionsQuery.isLoading
  const driverOptions = useMemo(() => driverOptionsQuery.data ?? [], [driverOptionsQuery.data])
  const externalDriversQuery = useStationExternalDrivers()
  const externalLoading = externalDriversQuery.isLoading
  const externalDrivers = useMemo(
    () => (externalDriversQuery.data ?? []) as StationExternalDriver[],
    [externalDriversQuery.data],
  )
  // fleet_driver_options returns employees marked as drivers in HR's job-title tree.
  const availableEmployees = useMemo(
    () => driverOptions.filter((driver) => driver.employmentStatus !== 'terminated'),
    [driverOptions],
  )
  const availableExternal = useMemo(
    () =>
      externalDrivers
        .filter((driver) => driver.active)
        .filter(
          (driver) =>
            !externalSearch.trim() ||
            `${driver.full_name} ${driver.contractor_name}`
              .toLocaleLowerCase('ar')
              .includes(externalSearch.trim().toLocaleLowerCase('ar')),
        ),
    [externalDrivers, externalSearch],
  )
  const vehicles = useMemo(() => vehiclesPage?.rows ?? [], [vehiclesPage?.rows])

  useEffect(() => {
    if (!selectedTemplateId && templates[0]) setSelectedTemplateId(templates[0].templateId)
  }, [selectedTemplateId, templates])
  useEffect(() => {
    if (!assigneeId) return
    const stillAvailable =
      assigneeType === 'vehicle'
        ? vehicles.some((vehicle) => vehicle.id === assigneeId)
        : assigneeType === 'employee_driver'
          ? availableEmployees.some((driver) => driver.employeeId === assigneeId)
          : availableExternal.some((driver) => driver.id === assigneeId)
    if (!stillAvailable) setAssigneeId('')
  }, [assigneeId, assigneeType, availableEmployees, availableExternal, vehicles])
  useEffect(() => {
    const assignment = assignments.find((item) => item.assignmentId === selectedAssignmentId)
    if (!assignment) {
      if (!selectedAssignmentId && assignments[0])
        setSelectedAssignmentId(assignments[0].assignmentId)
      return
    }
    const end = assignment.endsOn < yesterday ? assignment.endsOn : yesterday
    setReportFrom(assignment.startsOn)
    setReportTo(end < assignment.startsOn ? assignment.startsOn : end)
    setEvaluateDate(end < assignment.startsOn ? assignment.startsOn : end)
    setSelectedResultId(null)
    setCancelReason('')
    setExceptionDrafts({})
    setItemSearch('')
    setItemOutcomeFilter('all')
    setItemPlaceKindFilter('all')
  }, [assignments, selectedAssignmentId, yesterday])

  const selectedTemplate = templates.find((template) => template.templateId === selectedTemplateId)
  const selectedAssignment =
    assignments.find((item) => item.assignmentId === selectedAssignmentId) ?? null
  const dailyResultsQuery = useMapPlanDailyResults(selectedAssignmentId, reportFrom, reportTo)
  const dailyResults = useMemo(() => dailyResultsQuery.data ?? [], [dailyResultsQuery.data])
  const detailResult = dailyResults.find((result) => result.resultId === selectedResultId) ?? null
  const dailyItemsQuery = useMapPlanDailyItems(detailResult?.resultId ?? null)
  const dailyItems = useMemo(() => dailyItemsQuery.data ?? [], [dailyItemsQuery.data])

  const expectedDays = useMemo(() => {
    if (!selectedAssignment || !reportFrom || !reportTo || reportFrom > reportTo) return []
    const assignmentEnd =
      selectedAssignment.cancelledOn && selectedAssignment.cancelledOn <= selectedAssignment.endsOn
        ? previousDay(selectedAssignment.cancelledOn)
        : selectedAssignment.endsOn
    const end = [reportTo, assignmentEnd, yesterday].sort()[0] ?? reportTo
    const start =
      reportFrom > selectedAssignment.startsOn ? reportFrom : selectedAssignment.startsOn
    return start <= end ? daysBetween(start, end) : []
  }, [reportFrom, reportTo, selectedAssignment, yesterday])
  const period = useMemo(
    () => summarizePlanPeriod(dailyResults, expectedDays.length),
    [dailyResults, expectedDays.length],
  )
  const byDay = useMemo(
    () => new Map(dailyResults.map((result) => [result.targetDay, result])),
    [dailyResults],
  )
  const dailyRows = useMemo(
    () => [...expectedDays].reverse().map((day) => ({ day, result: byDay.get(day) ?? null })),
    [byDay, expectedDays],
  )

  useEffect(() => {
    if (selectedResultId && dailyResults.some((result) => result.resultId === selectedResultId))
      return
    setSelectedResultId(dailyResults[0]?.resultId ?? null)
  }, [dailyResults, selectedResultId])

  const detailResultState = detailResult?.state ?? 'incomplete'
  const detailItemCounts = useMemo(
    () => summarizePlanItems(dailyItems, detailResultState),
    [dailyItems, detailResultState],
  )
  const visibleDetails = useMemo(
    () =>
      filterPlanItems(dailyItems, {
        resultState: detailResultState,
        outcome: itemOutcomeFilter,
        placeKind: itemPlaceKindFilter,
        search: itemSearch,
      }),
    [dailyItems, detailResultState, itemOutcomeFilter, itemPlaceKindFilter, itemSearch],
  )

  const assigneeOptions =
    assigneeType === 'vehicle'
      ? vehicles.map((vehicle) => ({
          id: vehicle.id,
          name: `${vehicle.vehicleName} · DB ${vehicle.dbNumber}`,
          sub: vehicle.areaName,
        }))
      : assigneeType === 'employee_driver'
        ? availableEmployees.map((driver) => ({
            id: driver.employeeId,
            name: driver.fullName,
            sub: `${driver.employeeNumber}${driver.departmentName ? ` · ${driver.departmentName}` : ''}`,
          }))
        : availableExternal.map((driver) => ({
            id: driver.id,
            name: driver.full_name,
            sub: driver.contractor_name,
          }))

  const saveActivation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedTemplate || !assigneeId) return
    createAssignment.mutate(
      {
        versionId: selectedTemplate.versionId,
        assigneeType,
        assigneeId,
        startsOn,
        endsOn,
      },
      {
        onSuccess: (assignmentId) => {
          setSelectedAssignmentId(assignmentId)
          setReportFrom(startsOn)
          const end = endsOn < yesterday ? endsOn : yesterday
          setReportTo(end < startsOn ? startsOn : end)
        },
      },
    )
  }

  const setActivationRange = (start: string, end: string) => {
    setStartsOn(start)
    setEndsOn(end)
    const month = start.slice(0, 7)
    const bounds = isMonthKey(month) ? monthBounds(month) : null
    setActivationMonth(bounds && bounds.start === start && bounds.end === end ? month : '')
  }

  const chooseMonth = (month: string) => {
    if (!isMonthKey(month)) return
    const bounds = monthBounds(month)
    setActivationRange(bounds.start, bounds.end)
  }

  const cancelSelected = () => {
    if (!selectedAssignment || cancelReason.trim().length < 3) return
    cancelAssignment.mutate({
      assignmentId: selectedAssignment.assignmentId,
      reason: cancelReason.trim(),
    })
  }

  const recordDay = (day: string) => {
    if (!selectedAssignment || !canEvaluate) return
    evaluateDay.mutate(
      { assignmentId: selectedAssignment.assignmentId, day },
      {
        onSuccess: (resultId) => setSelectedResultId(resultId),
      },
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(330px,0.75fr)]">
        <section className={PANEL}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
                <CalendarDays size={18} className="text-blue-700" /> تفعيل خطة
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                اختيار شهر كامل أو أي نطاق يصل إلى سنة، ثم إسناد واحد إلى آلية أو سائق.
              </p>
            </div>
            <button type="button" onClick={onOpenTemplates} className={SMALL_BUTTON}>
              <ClipboardList size={14} /> القوالب
            </button>
          </div>
          <form onSubmit={saveActivation} className="space-y-3">
            <label
              className="block text-xs font-black text-slate-700"
              htmlFor="activation-template"
            >
              إصدار القالب
              <select
                id="activation-template"
                className={INPUT}
                value={selectedTemplateId}
                onChange={(event) => setSelectedTemplateId(event.target.value)}
                required
              >
                <option value="">اختر قالباً محفوظاً</option>
                {templates.map((template) => (
                  <option key={template.templateId} value={template.templateId}>
                    {template.name} · إصدار {template.currentVersion} · {template.itemCount} مكان
                  </option>
                ))}
              </select>
            </label>
            {selectedTemplate && (
              <div className="rounded-xl bg-blue-50 px-3 py-2 text-xs font-bold text-blue-900">
                سيُفعّل الإصدار {selectedTemplate.currentVersion} ويحتوي{' '}
                {numberFormat.format(selectedTemplate.itemCount)} مكاناً من{' '}
                {numberFormat.format(selectedTemplate.zoneCount)} زون.
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label
                className="block text-xs font-black text-slate-700"
                htmlFor="activation-assignee-type"
              >
                نوع الإسناد
                <select
                  id="activation-assignee-type"
                  className={INPUT}
                  value={assigneeType}
                  onChange={(event) => {
                    setAssigneeType(event.target.value as AssignableType)
                    setAssigneeId('')
                  }}
                >
                  <option value="vehicle">آلية</option>
                  <option value="employee_driver">سائق موظف</option>
                  <option value="external_driver">سائق متعهد</option>
                </select>
              </label>
              <label
                className="block text-xs font-black text-slate-700"
                htmlFor="activation-assignee-search"
              >
                {assigneeType === 'vehicle'
                  ? 'بحث في الآليات'
                  : assigneeType === 'employee_driver'
                    ? 'بحث في السائقين الموظفين'
                    : 'بحث في سائقي المتعهدين'}
                <span className="relative block">
                  <Search size={15} className="absolute right-3 top-3 text-slate-400" />
                  <input
                    id="activation-assignee-search"
                    className={`${INPUT} pr-9`}
                    value={
                      assigneeType === 'vehicle'
                        ? vehicleSearch
                        : assigneeType === 'employee_driver'
                          ? driverSearch
                          : externalSearch
                    }
                    onChange={(event) => {
                      if (assigneeType === 'vehicle') setVehicleSearch(event.target.value)
                      else if (assigneeType === 'employee_driver')
                        setDriverSearch(event.target.value)
                      else setExternalSearch(event.target.value)
                    }}
                    placeholder={assigneeType === 'vehicle' ? 'اسم الآلية أو رقم DB' : 'اسم السائق'}
                  />
                </span>
              </label>
            </div>

            <label
              className="block text-xs font-black text-slate-700"
              htmlFor="activation-assignee"
            >
              {assigneeType === 'vehicle' ? 'الآلية' : 'السائق'}
              <select
                id="activation-assignee"
                className={INPUT}
                value={assigneeId}
                onChange={(event) => setAssigneeId(event.target.value)}
                required
              >
                <option value="">اختر {assigneeType === 'vehicle' ? 'آلية' : 'سائقاً'}</option>
                {assigneeOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                    {option.sub ? ` · ${option.sub}` : ''}
                  </option>
                ))}
              </select>
              {((vehiclesLoading && assigneeType === 'vehicle') ||
                (driversLoading && assigneeType === 'employee_driver') ||
                (externalLoading && assigneeType === 'external_driver')) && (
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400">
                  <LoaderCircle size={12} className="animate-spin" /> تحميل القائمة…
                </span>
              )}
            </label>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_180px_auto] xl:items-end">
              <label className="block text-xs font-black text-slate-700" htmlFor="activation-from">
                يبدأ في
                <input
                  id="activation-from"
                  type="date"
                  className={INPUT}
                  value={startsOn}
                  onChange={(event) => setActivationRange(event.target.value, endsOn)}
                  required
                />
              </label>
              <label className="block text-xs font-black text-slate-700" htmlFor="activation-to">
                ينتهي في
                <input
                  id="activation-to"
                  type="date"
                  className={INPUT}
                  value={endsOn}
                  onChange={(event) => setActivationRange(startsOn, event.target.value)}
                  min={startsOn}
                  required
                />
              </label>
              <label className="block text-xs font-black text-slate-700" htmlFor="activation-month">
                شهر كامل
                <input
                  id="activation-month"
                  type="month"
                  className={INPUT}
                  value={activationMonth}
                  onChange={(event) => chooseMonth(event.target.value)}
                />
              </label>
              <button
                type="button"
                className={`${SMALL_BUTTON} mb-0.5`}
                onClick={() => chooseMonth(baghdadMonthKey())}
              >
                <CalendarDays size={14} /> الشهر الحالي
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <p className="max-w-lg text-[10px] leading-5 text-slate-500">
                تُمنع تفعيلات المدة المتداخلة على الآلية أو السائق نفسه. تغيير السائق لاحقاً لا
                يغيّر لقطة هذا التفعيل ولا نتائجه.
              </p>
              <button
                type="submit"
                className={PRIMARY_BUTTON}
                disabled={
                  !canCreate ||
                  createAssignment.isPending ||
                  !selectedTemplate ||
                  !assigneeId ||
                  !startsOn ||
                  !endsOn ||
                  endsOn < startsOn
                }
                title={canCreate ? undefined : 'ليست لديك صلاحية إنشاء التفعيل'}
              >
                {createAssignment.isPending ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Check size={15} />
                )}{' '}
                تفعيل الخطة
              </button>
            </div>
          </form>
        </section>

        <section className={PANEL}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-slate-900">التفعيلات المحفوظة</h2>
              <p className="mt-1 text-[10px] text-slate-500">
                الإلغاء يوقف الأيام المستقبلية ولا يمحو التاريخ.
              </p>
              {assignmentsQuery.isError && (
                <p className="mt-1 text-[10px] font-bold text-rose-700" role="alert">
                  تعذّر تحميل التفعيلات.
                  <button
                    type="button"
                    className="mr-1 underline"
                    onClick={() => void assignmentsQuery.refetch()}
                  >
                    إعادة المحاولة
                  </button>
                </p>
              )}
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-600">
              {numberFormat.format(assignments.length)}
            </span>
          </div>
          {assignmentsQuery.isLoading ? (
            <div className="flex items-center gap-2 p-2 text-xs text-slate-500">
              <LoaderCircle size={14} className="animate-spin" /> تحميل التفعيلات…
            </div>
          ) : assignmentsQuery.isError && assignments.length === 0 ? (
            <div className="rounded-xl bg-rose-50 p-3 text-xs leading-5 text-rose-800" role="alert">
              تعذّر تحميل التفعيلات. أعد المحاولة من الزر أعلاه.
            </div>
          ) : assignments.length === 0 ? (
            <div className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">
              لا توجد تفعيلات. اختر قالباً وآلية أو سائقاً لإنشاء أول تفعيل.
            </div>
          ) : (
            <div className="max-h-80 space-y-2 overflow-auto">
              {assignments.map((assignment) => {
                const status = assignmentStatus(assignment, today)
                const selected = selectedAssignmentId === assignment.assignmentId
                return (
                  <button
                    type="button"
                    key={assignment.assignmentId}
                    onClick={() => setSelectedAssignmentId(assignment.assignmentId)}
                    aria-pressed={selected}
                    className={`w-full rounded-xl border p-3 text-right transition ${selected ? 'border-blue-300 bg-blue-50/70' : 'border-slate-100 hover:border-slate-200 hover:bg-slate-50'}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-black text-slate-800">
                        {assignment.templateName}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${status.tone}`}
                      >
                        {status.label}
                      </span>
                    </span>
                    <span className="mt-1 flex flex-wrap gap-x-2 text-[10px] font-semibold text-slate-500">
                      <span>{assignment.assigneeName}</span>
                      <span>
                        · {dateLabel(assignment.startsOn)} إلى {dateLabel(assignment.endsOn)}
                      </span>
                    </span>
                    <span className="mt-1 block text-[10px] text-slate-400">
                      إصدار {assignment.versionNo} · {numberFormat.format(assignment.itemCount)}{' '}
                      مكان
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {selectedAssignment && (
        <section className={PANEL}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-black text-slate-900">
                <ListChecks size={18} className="text-blue-700" /> الالتزام اليومي والفترة
              </h2>
              <p className="mt-1 text-xs font-semibold text-slate-500">
                {selectedAssignment.templateName} · الإصدار {selectedAssignment.versionNo} ·{' '}
                {selectedAssignment.assigneeName}
                {selectedAssignment.vehicleDb ? ` · DB ${selectedAssignment.vehicleDb}` : ''}
              </p>
              {selectedAssignment.status === 'cancelled' && selectedAssignment.cancelReason && (
                <p className="mt-1 text-[10px] font-bold text-slate-500">
                  سبب الإلغاء: {selectedAssignment.cancelReason}
                </p>
              )}
            </div>
            {selectedAssignment.status === 'active' && (
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-80 sm:flex-row">
                <label
                  className="flex-1 text-[10px] font-black text-slate-600"
                  htmlFor="map-plan-cancel-reason"
                >
                  سبب الإلغاء (إن لزم)
                  <input
                    id="map-plan-cancel-reason"
                    className={INPUT}
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    placeholder="سبب واضح، ٣ أحرف على الأقل"
                    maxLength={500}
                  />
                </label>
                <button
                  type="button"
                  className="mt-5 inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-black text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  onClick={cancelSelected}
                  disabled={
                    !canCancel || cancelAssignment.isPending || cancelReason.trim().length < 3
                  }
                  title={canCancel ? undefined : cancelTitle}
                >
                  {cancelAssignment.isPending ? (
                    <LoaderCircle size={14} className="animate-spin" />
                  ) : (
                    <XCircle size={14} />
                  )}{' '}
                  إلغاء التفعيل
                </button>
              </div>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label
              className="block text-[10px] font-black text-slate-600"
              htmlFor="map-plan-report-from"
            >
              من تاريخ
              <input
                id="map-plan-report-from"
                type="date"
                className={INPUT}
                value={reportFrom}
                onChange={(event) => setReportFrom(event.target.value)}
              />
            </label>
            <label
              className="block text-[10px] font-black text-slate-600"
              htmlFor="map-plan-report-to"
            >
              إلى تاريخ
              <input
                id="map-plan-report-to"
                type="date"
                className={INPUT}
                value={reportTo}
                min={reportFrom}
                onChange={(event) => setReportTo(event.target.value)}
              />
            </label>
            <label
              className="block text-[10px] font-black text-slate-600"
              htmlFor="map-plan-evaluate-day"
            >
              تثبيت / إعادة فحص يوم مغلق
              <input
                id="map-plan-evaluate-day"
                type="date"
                className={INPUT}
                value={evaluateDate}
                min={selectedAssignment.startsOn}
                max={yesterday}
                onChange={(event) => setEvaluateDate(event.target.value)}
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                className={`${PRIMARY_BUTTON} w-full`}
                onClick={() => recordDay(evaluateDate)}
                disabled={
                  !canEvaluate ||
                  evaluateDay.isPending ||
                  !evaluateDate ||
                  evaluateDate >= today ||
                  evaluateDate < selectedAssignment.startsOn ||
                  evaluateDate > selectedAssignment.endsOn
                }
                title={canEvaluate ? evaluateTitle : evaluateTitle}
              >
                {evaluateDay.isPending ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <RefreshCw size={15} />
                )}{' '}
                تثبيت نتيجة اليوم
              </button>
            </div>
          </div>
          {reportFrom > reportTo && (
            <p className="mt-2 text-xs font-bold text-rose-700">
              نطاق التقرير غير صالح: تاريخ البداية بعد تاريخ النهاية.
            </p>
          )}

          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <MetricCard
              label="الالتزام الموزون للفترة"
              value={pct(period.weightedCompliancePct)}
              note={`${numberFormat.format(period.confirmedOpportunities)} مؤكد من ${numberFormat.format(period.plannedOpportunities)} فرصة مكتملة`}
              tone="blue"
            />
            <MetricCard
              label="متوسط نسب الأيام"
              value={pct(period.averageDailyCompliancePct)}
              note={`من ${numberFormat.format(period.completeDays)} يوم مكتمل`}
              tone="green"
            />
            <MetricCard
              label="نسبة زيارة المكان بأي حالة"
              value={pct(period.anyVisitPct)}
              note={`${numberFormat.format(period.uncertainOpportunities)} فرصة بزيارة غير مؤكدة`}
              tone="amber"
            />
            <MetricCard
              label="أماكن لم تُزر"
              value={numberFormat.format(period.missedOpportunities)}
              note="من الأيام المكتملة فقط"
              tone="rose"
            />
            <MetricCard
              label="أيام لم تُحسم"
              value={numberFormat.format(period.unassessedDays)}
              note={`${numberFormat.format(period.incompleteDays)} غير مكتمل · ${numberFormat.format(period.missingDays)} بلا لقطة`}
              tone="slate"
            />
          </div>
          <p className="mt-2 text-[10px] leading-5 text-slate-500">
            الالتزام الموزون = مجموع الأماكن المؤكدة ÷ مجموع الفرص اليومية. متوسط الأيام = متوسط
            النسب اليومية بالتساوي؛ الأيام غير المكتملة لا تدخل أي مقام، لكنها تظهر في عدّاد مستقل.
          </p>

          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
              <h3 className="text-xs font-black text-slate-800">سجل الأيام ضمن الفترة</h3>
              <span className="text-[10px] font-bold text-slate-500">
                {numberFormat.format(expectedDays.length)} يوم تشغيل مغلق
              </span>
            </div>
            {dailyResultsQuery.isLoading ? (
              <div className="flex items-center justify-center gap-2 p-6 text-xs font-bold text-slate-500">
                <LoaderCircle size={15} className="animate-spin" /> تحميل نتائج الفترة…
              </div>
            ) : dailyResultsQuery.isError ? (
              <div className="space-y-2 p-5 text-center text-xs text-rose-800" role="alert">
                تعذّر تحميل نتائج الفترة.
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  onClick={() => void dailyResultsQuery.refetch()}
                >
                  <RefreshCw size={13} /> إعادة المحاولة
                </button>
              </div>
            ) : reportFrom > reportTo ? (
              <div className="p-5 text-center text-xs text-slate-500">
                أدخل نطاقاً صالحاً لعرض الأيام.
              </div>
            ) : dailyRows.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                لا توجد أيام مغلقة ضمن النطاق بعد.
              </div>
            ) : (
              <div className="max-h-[430px] overflow-auto">
                <table className="w-full min-w-[820px] text-right text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] text-slate-500">
                    <tr>
                      <th className="px-3 py-2">اليوم</th>
                      <th className="px-3 py-2">الحالة</th>
                      <th className="px-3 py-2">المخطط</th>
                      <th className="px-3 py-2">المؤكد</th>
                      <th className="px-3 py-2">غير المؤكد</th>
                      <th className="px-3 py-2">لم تُزر</th>
                      <th className="px-3 py-2">التزام اليوم</th>
                      <th className="px-3 py-2">التفاصيل / التقييم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyRows.map(({ day, result }) => (
                      <tr
                        key={day}
                        className={
                          result?.resultId === selectedResultId ? 'bg-blue-50/60' : 'bg-white'
                        }
                      >
                        <td className="px-3 py-2.5 font-black text-slate-800">
                          <span className="block">{day}</span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            {dayName(day)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {result?.state === 'complete' ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-black text-emerald-800">
                              مكتمل
                            </span>
                          ) : result ? (
                            <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-black text-amber-800">
                              بيانات غير مكتملة
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-600">
                              لا توجد لقطة
                            </span>
                          )}
                          {result?.incompleteReason && (
                            <span className="mt-1 block max-w-56 text-[10px] leading-4 text-amber-800">
                              {result.incompleteReason}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-700">
                          {result ? numberFormat.format(result.plannedItems) : '—'}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-emerald-800">
                          {result?.state === 'complete'
                            ? numberFormat.format(result.confirmedItems ?? 0)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-amber-800">
                          {result?.state === 'complete'
                            ? numberFormat.format(result.uncertainItems ?? 0)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-rose-700">
                          {result?.state === 'complete'
                            ? numberFormat.format(result.missedItems ?? 0)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 font-black text-slate-800">
                          {result?.state === 'complete' ? pct(result.compliancePct) : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          {result?.state === 'complete' ? (
                            <button
                              type="button"
                              className={SMALL_BUTTON}
                              onClick={() => {
                                setSelectedResultId(result.resultId)
                                setItemSearch('')
                                setItemOutcomeFilter('all')
                                setItemPlaceKindFilter('all')
                                setExceptionDrafts({})
                              }}
                            >
                              <ListChecks size={13} /> عرض التفاصيل
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={SMALL_BUTTON}
                              disabled={!canEvaluate || evaluateDay.isPending}
                              title={canEvaluate ? evaluateTitle : evaluateTitle}
                              onClick={() => recordDay(day)}
                            >
                              {evaluateDay.isPending ? (
                                <LoaderCircle size={13} className="animate-spin" />
                              ) : (
                                <RefreshCw size={13} />
                              )}
                              {result ? 'إعادة الفحص' : 'تقييم اليوم'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {detailResult && (
            <section className="mt-4 rounded-2xl border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-3">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                    <ClipboardCheck size={16} className="text-blue-700" /> تفاصيل{' '}
                    {detailResult.targetDay}
                  </h3>
                  <p className="mt-1 text-[10px] font-semibold text-slate-500">
                    {selectedAssignment.assigneeType === 'vehicle'
                      ? 'الآلية المسندة للخطة'
                      : 'السائق المسند للخطة'}
                    : {detailResult.assigneeNameSnapshot}
                    {detailResult.vehicleDbSnapshot
                      ? ` · DB ${detailResult.vehicleDbSnapshot}`
                      : ''}
                    {selectedAssignment.assigneeType === 'vehicle' &&
                      detailResult.driverNamesSnapshot.length > 0 &&
                      ` · السائقون المثبتون في سجل هذا اليوم: ${detailResult.driverNamesSnapshot.join('، ')}`}
                  </p>
                </div>
                <label
                  className="relative block min-w-52 text-[10px] font-black text-slate-600"
                  htmlFor="map-plan-detail-search"
                >
                  بحث في التفاصيل
                  <Search size={14} className="absolute right-3 top-8 text-slate-400" />
                  <input
                    id="map-plan-detail-search"
                    className={`${INPUT} pr-9`}
                    value={itemSearch}
                    onChange={(event) => setItemSearch(event.target.value)}
                    placeholder="كود، محلة أو اسم"
                  />
                </label>
              </div>
              <div
                data-testid="map-plan-daily-assignment-context"
                className={`border-b px-3 py-3 ${
                  detailResult.state === 'complete'
                    ? 'border-emerald-100 bg-emerald-50/50'
                    : 'border-amber-100 bg-amber-50/60'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[10px] font-bold text-slate-600">
                    {selectedAssignment.assigneeType === 'vehicle'
                      ? 'الآلية المسندة لهذه الخطة:'
                      : 'السائق المسند لهذه الخطة:'}
                  </span>
                  <strong className="font-black text-slate-900">
                    {detailResult.assigneeNameSnapshot}
                    {detailResult.vehicleDbSnapshot
                      ? ` · DB ${detailResult.vehicleDbSnapshot}`
                      : ''}
                  </strong>
                  <span className="rounded-full bg-white/80 px-2 py-1 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                    {selectedAssignment.templateName} · إصدار {selectedAssignment.versionNo} ·{' '}
                    {numberFormat.format(detailResult.plannedItems)} مكان مخطط
                  </span>
                </div>
                {selectedAssignment.assigneeType === 'vehicle' && (
                  <p className="mt-1 text-[10px] font-semibold text-slate-600">
                    السائقون المثبتون في سجل الإسناد التاريخي لهذا اليوم:{' '}
                    {detailResult.driverNamesSnapshot.length
                      ? detailResult.driverNamesSnapshot.join('، ')
                      : 'لا يظهر سائق في سجل الإسناد التاريخي'}
                  </p>
                )}
                <p className="mt-2 text-[10px] leading-5 text-slate-700">
                  {selectedAssignment.assigneeType === 'vehicle'
                    ? 'العناصر أدناه تخص إصدار الخطة المسند إلى هذه الآلية، وليست قائمة عامة بالأماكن غير المزارة. الأحمر يعني عدم تسجيل زيارة من الآلية في يوم مكتمل؛ والسائقون أعلاه مأخوذون من سجل إسناد ذلك اليوم.'
                    : 'العناصر أدناه تخص إصدار الخطة المسند إلى هذا السائق، وليست قائمة عامة بالأماكن غير المزارة. الأحمر يعني أن المكان ضمن خطته ولم تُسجّل له زيارة في يوم مكتمل.'}
                </p>
                {!dailyItemsQuery.isLoading && !dailyItemsQuery.isError && (
                  <div
                    className="mt-2 flex flex-wrap gap-1.5"
                    data-testid="map-plan-daily-status-legend"
                    aria-label="دلالة ألوان حالات الأماكن"
                  >
                    {(
                      [
                        ['confirmed', detailItemCounts.confirmed],
                        ['uncertain', detailItemCounts.uncertain],
                        ['not_visited', detailItemCounts.notVisited],
                        ['unknown', detailItemCounts.unknown],
                      ] as const
                    ).map(([outcome, count]) => {
                      const presentation = PLAN_OUTCOME_PRESENTATION[outcome]
                      return (
                        <span
                          key={outcome}
                          className={`rounded-full px-2 py-1 text-[10px] font-black ring-1 ${presentation.badgeClass}`}
                        >
                          {presentation.label}: {numberFormat.format(count)}
                        </span>
                      )
                    })}
                    <span className="rounded-full bg-white px-2 py-1 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">
                      إجمالي عناصر الخطة: {numberFormat.format(detailItemCounts.total)}
                    </span>
                  </div>
                )}
              </div>
              {detailResult.state === 'incomplete' && (
                <div className="flex items-start gap-2 border-b border-amber-100 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" /> البيانات غير مكتملة؛
                  العناصر أدناه «غير معلوم» ولا تُحتسب إخفاقات.
                </div>
              )}
              {!dailyItemsQuery.isLoading && !dailyItemsQuery.isError && (
                <div className="space-y-2 border-b border-slate-100 px-3 py-3">
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="تصفية تفاصيل الخطة حسب حالة الزيارة"
                  >
                    {(
                      [
                        { value: 'all', label: 'كل الخطة', count: detailItemCounts.total },
                        {
                          value: 'visited',
                          label: 'رُصدت لها زيارة',
                          count: detailItemCounts.visited,
                        },
                        {
                          value: 'confirmed',
                          label: 'مؤكدة',
                          count: detailItemCounts.confirmed,
                        },
                        {
                          value: 'uncertain',
                          label: 'غير مؤكدة',
                          count: detailItemCounts.uncertain,
                        },
                        {
                          value: 'not_visited',
                          label: 'لم تُزر',
                          count: detailItemCounts.notVisited,
                        },
                        { value: 'unknown', label: 'غير معلوم', count: detailItemCounts.unknown },
                      ] as const
                    ).map(({ value, label, count }) => {
                      const active = itemOutcomeFilter === value
                      const activeTone =
                        value === 'confirmed'
                          ? 'bg-emerald-700 text-white'
                          : value === 'uncertain'
                            ? 'bg-amber-700 text-white'
                            : value === 'not_visited'
                              ? 'bg-rose-700 text-white'
                              : value === 'unknown'
                                ? 'bg-slate-600 text-white'
                                : value === 'visited'
                                  ? 'bg-blue-700 text-white'
                                  : 'bg-slate-900 text-white'
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={active}
                          data-testid={`map-plan-filter-outcome-${value}`}
                          onClick={() => setItemOutcomeFilter(value)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[10px] font-black transition ${
                            active
                              ? `${activeTone} border-transparent`
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                          <span className="tabular-nums opacity-80">
                            {numberFormat.format(count)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label="تصفية تفاصيل الخطة حسب نوع المكان"
                  >
                    {(
                      [
                        { value: 'all', label: 'كل الأنواع' },
                        { value: 'street', label: 'الشوارع' },
                        { value: 'alley', label: 'الأزقة' },
                      ] as const
                    ).map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={itemPlaceKindFilter === value}
                        data-testid={`map-plan-filter-kind-${value}`}
                        onClick={() => setItemPlaceKindFilter(value)}
                        className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-black transition ${
                          itemPlaceKindFilter === value
                            ? value === 'alley'
                              ? 'border-violet-700 bg-violet-700 text-white'
                              : value === 'street'
                                ? 'border-sky-700 bg-sky-700 text-white'
                                : 'border-slate-800 bg-slate-800 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    {(itemSearch ||
                      itemOutcomeFilter !== 'all' ||
                      itemPlaceKindFilter !== 'all') && (
                      <button
                        type="button"
                        className="mr-auto text-[10px] font-bold text-blue-700 underline"
                        onClick={() => {
                          setItemSearch('')
                          setItemOutcomeFilter('all')
                          setItemPlaceKindFilter('all')
                        }}
                      >
                        مسح التصفية
                      </button>
                    )}
                  </div>
                </div>
              )}
              {dailyItemsQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 p-6 text-xs text-slate-500">
                  <LoaderCircle size={15} className="animate-spin" /> تحميل تفاصيل العناصر…
                </div>
              ) : dailyItemsQuery.isError ? (
                <div className="space-y-2 p-5 text-center text-xs text-rose-800" role="alert">
                  تعذّر تحميل تفاصيل العناصر.
                  <button
                    type="button"
                    className={SMALL_BUTTON}
                    onClick={() => void dailyItemsQuery.refetch()}
                  >
                    <RefreshCw size={13} /> إعادة المحاولة
                  </button>
                </div>
              ) : visibleDetails.length === 0 ? (
                <div className="space-y-2 p-5 text-center text-xs text-slate-500">
                  <p>لا توجد عناصر مطابقة للبحث أو التصفية المحددة.</p>
                  {(itemSearch || itemOutcomeFilter !== 'all' || itemPlaceKindFilter !== 'all') && (
                    <button
                      type="button"
                      className="font-bold text-blue-700 underline"
                      onClick={() => {
                        setItemSearch('')
                        setItemOutcomeFilter('all')
                        setItemPlaceKindFilter('all')
                      }}
                    >
                      عرض كل عناصر الخطة
                    </button>
                  )}
                </div>
              ) : (
                <div className="max-h-[520px] overflow-auto">
                  <table className="w-full min-w-[950px] text-right text-xs">
                    <thead className="sticky top-0 z-10 bg-white text-[10px] text-slate-500 shadow-sm">
                      <tr>
                        <th className="px-3 py-2">الزون / المحلة</th>
                        <th className="px-3 py-2">النوع / المكان</th>
                        <th className="px-3 py-2">حالة المكان</th>
                        <th className="px-3 py-2">الزيارات</th>
                        <th className="px-3 py-2">المكوث</th>
                        <th className="px-3 py-2">استثناء موثّق</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleDetails.map((item) => {
                        const draft = exceptionDrafts[item.itemId] ?? item.exceptionReason ?? ''
                        const presentation = planOutcomePresentation(
                          item.outcome,
                          detailResult.state,
                        )
                        const canDocument =
                          detailResult.state === 'complete' && item.outcome === 'not_visited'
                        return (
                          <tr
                            key={item.itemId}
                            data-testid="map-plan-daily-item-row"
                            data-outcome={
                              detailResult.state === 'complete' ? item.outcome : 'unknown'
                            }
                            className={`${presentation.rowClass} border-t border-slate-100 transition-colors`}
                          >
                            <td
                              className={`px-3 py-2.5 font-bold text-slate-700 ${presentation.rowMarkerClass}`}
                            >
                              {item.zoneCode} · {item.zoneName}
                              {item.mahallaCode ? (
                                <span className="mt-1 block text-[10px] text-slate-400">
                                  محلة {item.mahallaCode}
                                </span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[9px] font-black ${
                                    item.placeKind === 'alley'
                                      ? 'bg-violet-100 text-violet-800'
                                      : 'bg-sky-100 text-sky-800'
                                  }`}
                                >
                                  {item.placeKind === 'alley' ? 'زقاق' : 'شارع'}
                                </span>
                                <span className="font-black text-slate-800">{item.placeCode}</span>
                              </div>
                              <span className="mt-0.5 block max-w-48 truncate text-[10px] text-slate-600">
                                {item.placeName ||
                                  (item.placeKind === 'alley' ? 'زقاق بلا اسم' : 'شارع بلا اسم')}
                              </span>
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`rounded-full px-2 py-1 text-[10px] font-black ring-1 ${presentation.badgeClass}`}
                              >
                                {presentation.label}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {item.visitsCount == null
                                ? '—'
                                : `${numberFormat.format(item.visitsCount)} (${numberFormat.format(item.confirmedVisits ?? 0)} مؤكدة)`}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {item.dwellSeconds == null
                                ? '—'
                                : `${numberFormat.format(Math.round(item.dwellSeconds / 60))} د`}
                            </td>
                            <td className="px-3 py-2.5">
                              {canDocument ? (
                                <div className="flex min-w-64 items-center gap-1.5">
                                  <input
                                    className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 text-[10px] font-bold outline-none focus:border-blue-400"
                                    value={draft}
                                    maxLength={500}
                                    onChange={(event) =>
                                      setExceptionDrafts((previous) => ({
                                        ...previous,
                                        [item.itemId]: event.target.value,
                                      }))
                                    }
                                    placeholder="سبب / استثناء موثّق"
                                    aria-label={`استثناء ${item.placeCode}`}
                                  />
                                  <button
                                    type="button"
                                    className="inline-flex h-9 items-center gap-1 rounded-lg bg-slate-100 px-2 text-[10px] font-black text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                                    disabled={
                                      !canSetException ||
                                      setException.isPending ||
                                      draft.trim().length < 3
                                    }
                                    title={canSetException ? undefined : exceptionTitle}
                                    onClick={() =>
                                      setException.mutate({
                                        itemId: item.itemId,
                                        reason: draft.trim(),
                                      })
                                    }
                                  >
                                    {setException.isPending ? (
                                      <LoaderCircle size={12} className="animate-spin" />
                                    ) : (
                                      <Save size={12} />
                                    )}{' '}
                                    حفظ
                                  </button>
                                </div>
                              ) : item.exceptionReason ? (
                                <span className="inline-flex max-w-72 items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900">
                                  <Check size={12} /> {item.exceptionReason}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-300">—</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="border-t border-slate-100 px-3 py-2 text-[10px] leading-5 text-slate-500">
                {detailResult.state === 'complete'
                  ? 'كل مكان بلا زيارة مؤكدة أو غير مؤكدة يخفض نسبة الالتزام اليومية؛ الزيارة غير المؤكدة تظهر منفصلة ولا تُحسب التزاماً مؤكداً. توثيق الاستثناء لا يغيّر النسبة.'
                  : 'لا توجد نتيجة التزام لهذه العناصر حتى تكتمل شهادة البناء. لا تستنتج من غياب صف الزيارة أن المكان لم يُزر.'}
              </div>
            </section>
          )}
        </section>
      )}

      {selectedAssignment &&
        !dailyResultsQuery.isLoading &&
        !dailyResults.length &&
        expectedDays.length > 0 && (
          <p className="sr-only" aria-live="polite">
            لا توجد لقطات بعد للفترة المحددة. استخدم تقييم اليوم لحفظها بعد إغلاق اليوم.
          </p>
        )}
    </div>
  )
}
