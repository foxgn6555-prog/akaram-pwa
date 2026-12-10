/**
 * الكراج المركزي — دليل السائقين (20261206000300)
 *
 * طلب المستخدم بالحرف:
 *   «فلاتر تعرض جميع السائقين حسب قاطعهم حسب الشفت… مميزات وإمكانيات.»
 *
 * ## ما تغيّر ولماذا
 *
 * 20261206000100 بنت الشاشة على الإسنادات، فكانت تعرض ٣٣ سائقاً فقط. القياس على
 * الإنتاج أعطى:
 *   · ٩٥ موظفاً نشطاً بـ job_title = 'سائق'
 *   · ٣٣ فقط لهم إسناد مفتوح
 *   ⇒ **٦٢ سائقاً لم يكونوا مرئيين إطلاقاً**، ولا يمكن اختيارهم في أي فلتر.
 * الشاشة الآن تنطلق من السائقين (employees) وتنضمّ إليها الإسنادات، فالسائق
 * المتاح (بلا آلية) يظهر بوسم صريح — وهو أهم ما تحتاجه غرفة العمليات لتعرف
 * من يمكن إسناده الآن.
 *
 * ## الترتيب من القاعدة لا من المتصفح
 * الصفحة تعرض ١٠٠ سائق، لكن الترتيب في المتصفح يرتّب المعروض فقط. أي إضافة
 * سائقين لاحقاً تجعل «الأكثر آليات» في أعلى الصفحة خطأً. لذا الترتيب يُمرَّر
 * للدالة (`p_sort`/`p_dir`) — كما في قاعدة بيانات الآليات.
 *
 * ## حالة اليوم: لماذا لا يوجد عمود «انطلق/لم ينطلق»
 * جدول `garage_departures` فيه ٣ حركات فقط، وكلها مغلقة، ولا شيء منها اليوم.
 * عمود يقارن السائق بحركة انطلاق كان سيُظهر «لم ينطلق» لكل الـ٣٣ دائماً —
 * معلومة خاطئة لا ناقصة. تُضاف الحالات حين تصير الحركات جزءاً من التشغيل اليومي.
 */
import { useDeferredValue, useState } from 'react'
import { baghdadDayKey } from '@lib/utils/baghdad-day'
import {
  Search,
  CarFront,
  Phone,
  Fingerprint,
  AlertTriangle,
  ArrowUpDown,
  UserMinus,
  Download,
  Link2Off,
} from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { LoadingSpinner } from '@components/feedback/LoadingSpinner'
import { EmptyState } from '@components/feedback/EmptyState'
import { useGarageDriversOverview, useGarageFleetFilters, useGarageAreas } from '@features/central-garage/hooks'
import { ShiftSelect } from '@features/hr-shifts/ShiftSelect'
import { parentSectorTitle, parentCodesOf } from '@features/sectors'
import {
  GARAGE_DRIVER_SORTS,
  GARAGE_DRIVER_SORT_LABELS,
  GARAGE_LINK_STATE_LABELS,
  GARAGE_LINK_STATES,
  type GarageDriverSort,
  type GarageLinkState,
  type GarageShift,
} from '@features/central-garage/types'
import { saveBlob } from '@lib/export/download'

const inputClass =
  'h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100'

export default function DriversOverviewPage() {
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [sectorId, setSectorId] = useState('')
  const [shift, setShift] = useState('')
  const [linkState, setLinkState] = useState('')
  const [sort, setSort] = useState<GarageDriverSort>('name')
  const [dir, setDir] = useState<'asc' | 'desc'>('asc')

  const areas = useGarageAreas()
  const filters = useGarageFleetFilters()
  const drivers = useGarageDriversOverview({
    sectorId: sectorId ? Number(sectorId) : undefined,
    shift: (shift as GarageShift) || undefined,
    search: deferredSearch.trim() || undefined,
    linkState: (linkState as GarageLinkState) || undefined,
    sort,
    dir,
  })

  const data = drivers.data?.rows ?? []
  const total = drivers.data?.totalCount ?? 0
  const shiftOptions = (filters.data ?? []).filter((o) => o.kind === 'shift')
  // عدّادات الحالات تأتي من القاعدة (لا نحسبها من الصفحة المعروضة، وإلا
  // صارت «٦٢ بلا آلية» خطأً لأنها تُحسب من ١٠٠ صف فقط).
  const linkCounts = new Map(
    (filters.data ?? []).filter((o) => o.kind === 'linkstate').map((o) => [o.value, o.itemCount]),
  )

  const activeFilters = [
    search.trim() && { label: `بحث: ${search.trim()}`, clear: () => setSearch('') },
    sectorId && {
      label: (areas.data ?? []).find((a) => String(a.id) === sectorId)?.name ?? 'قاطع',
      clear: () => setSectorId(''),
    },
    shift && {
      label: shiftOptions.find((o) => o.value === shift)?.label ?? shift,
      clear: () => setShift(''),
    },
    linkState && {
      label: GARAGE_LINK_STATE_LABELS[linkState as GarageLinkState],
      clear: () => setLinkState(''),
    },
  ].filter(Boolean) as Array<{ label: string; clear: () => void }>

  // نفس نمط export-report.ts: تهريب حقول CSV ومنع حقن الصيغ (= + - @) في Excel
  const exportCsv = () => {
    const safe = (value: unknown) => {
      let text = String(value ?? '')
      if (/^[=+\-@]/.test(text)) text = `'${text}`
      return `"${text.replaceAll('"', '""')}"`
    }
    const headers = [
      'اسم السائق',
      'رقم الموظف',
      'الهاتف',
      'القاطع',
      'الشفت',
      'عدد الآليات',
      'أرقام الآليات',
      'البصمة',
    ]
    const lines = [
      headers,
      ...data.map((r) => [
        r.driverName,
        r.employeeNumber ?? '',
        r.phone ?? '',
        r.sectorName ?? '',
        r.shiftName ?? r.shift ?? '',
        r.vehicleCount,
        r.dbNumbers ?? '',
        r.hasBiometric ? 'مسجلة' : 'غير مسجلة',
      ]),
    ].map((row) => row.map(safe).join(','))
    if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return
    saveBlob(
      new Blob([`\ufeff${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' }),
      `دليل-السائقين-${baghdadDayKey()}.csv`,
    )
  }

  return (
    <section className="space-y-5" dir="rtl" data-testid="drivers-overview-page">
      <ExecPageHeader
        icon="users"
        title="السائقون"
        subtitle="كل سائقي الأسطول — حسب القاطع والشفت وحالة الإسناد، مع من هو متاح بلا آلية"
        stats={[
          { label: 'سائقون مطابقون', value: total, tone: 'gold' },
          { label: 'مُسنَدون', value: linkCounts.get('assigned') ?? 0 },
          {
            label: 'بلا آلية',
            value: linkCounts.get('unassigned') ?? 0,
            tone: (linkCounts.get('unassigned') ?? 0) > 0 ? 'red' : 'plain',
          },
        ]}
      />

      {/* ── الفلاتر ── */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-[1fr_200px_170px_200px_auto_auto]">
        <label className="relative">
          <Search className="absolute right-3 top-3 text-slate-400" size={18} />
          <input
            data-testid="drivers-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClass} pr-10`}
            placeholder="اسم السائق، رقم الموظف، أو رقم آلية"
          />
        </label>

        <select
          data-testid="drivers-sector-filter"
          value={sectorId}
          onChange={(e) => setSectorId(e.target.value)}
          className={inputClass}
        >
          <option value="">كل القواطع</option>
          {parentCodesOf(areas.data ?? []).map((parent) => (
            <optgroup key={parent} label={parentSectorTitle(parent)}>
              {(areas.data ?? [])
                .filter((a) => a.parentSector === parent)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>

        <ShiftSelect
          testId="drivers-shift-filter"
          value={shift}
          onChange={setShift}
          className={inputClass}
          allLabel="كل الشفتات"
        />

        <select
          data-testid="drivers-link-filter"
          value={linkState}
          onChange={(e) => setLinkState(e.target.value)}
          className={inputClass}
        >
          <option value="">كل الحالات</option>
          {GARAGE_LINK_STATES.map((s) => (
            <option key={s} value={s}>
              {GARAGE_LINK_STATE_LABELS[s]}
              {linkCounts.has(s) ? ` (${linkCounts.get(s)})` : ''}
            </option>
          ))}
        </select>

        {/* الترتيب: المفتاح والاتجاه زر واحد يتبدّل */}
        <div className="flex gap-2">
          <select
            data-testid="drivers-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as GarageDriverSort)}
            className={inputClass}
            aria-label="ترتيب حسب"
          >
            {GARAGE_DRIVER_SORTS.map((s) => (
              <option key={s} value={s}>
                {GARAGE_DRIVER_SORT_LABELS[s]}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="drivers-sort-dir"
            onClick={() => setDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            className="h-11 shrink-0 rounded-xl border border-slate-300 bg-white px-3 text-xs font-black text-slate-700"
            aria-label={dir === 'asc' ? 'تصاعدي — اضغط للتنازلي' : 'تنازلي — اضغط للتصاعدي'}
            title={dir === 'asc' ? 'تصاعدي' : 'تنازلي'}
          >
            <ArrowUpDown size={16} className={dir === 'desc' ? 'rotate-180' : ''} />
          </button>
        </div>

        <button
          type="button"
          data-testid="drivers-export"
          onClick={exportCsv}
          disabled={data.length === 0}
          className="inline-flex h-11 items-center justify-center gap-1 rounded-xl bg-slate-900 px-4 text-xs font-black text-white disabled:opacity-40"
        >
          <Download size={15} />
          تصدير
        </button>
      </div>

      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" data-testid="drivers-active-filters">
          <span className="text-xs font-bold text-slate-500">الفلاتر النشطة:</span>
          {activeFilters.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={f.clear}
              className="inline-flex items-center gap-1 rounded-full bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-800 ring-1 ring-cyan-200"
            >
              {f.label} ✕
            </button>
          ))}
        </div>
      )}

      {drivers.isLoading ? (
        <div className="rounded-2xl bg-white p-12">
          <LoadingSpinner label="جارٍ تحميل السائقين…" />
        </div>
      ) : drivers.isError ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm font-bold text-red-700">
          تعذر تحميل السائقين. حاول مرة أخرى.
        </div>
      ) : data.length === 0 ? (
        <EmptyState
          title="لا يوجد سائقون مطابقون"
          hint="جرّب توسيع القاطع أو الشفت، أو امسح البحث."
        />
      ) : (
        <div className="overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm" data-testid="drivers-table">
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600">
              <tr>
                <th className="p-3 text-start">السائق</th>
                <th className="p-3 text-start">رقم الموظف</th>
                <th className="p-3 text-start">القاطع</th>
                <th className="p-3 text-start">الشفت</th>
                <th className="p-3 text-start">الآليات</th>
                <th className="p-3 text-center">العدد</th>
                <th className="p-3 text-center">البصمة</th>
                <th className="p-3 text-start">الهاتف</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr
                  key={r.driverEmployeeId ?? r.driverName}
                  className={`border-t border-slate-100 ${
                    r.vehicleCount === 0 ? 'bg-amber-50/40' : r.vehicleCount > 1 ? 'bg-violet-50/30' : ''
                  }`}
                  data-testid={`driver-row-${r.employeeNumber ?? r.driverName}`}
                  data-vehicles={r.vehicleCount}
                >
                  <td className="p-3 font-bold text-slate-900">{r.driverName}</td>
                  <td className="p-3 font-mono text-xs text-slate-600">
                    {r.employeeNumber ?? <span className="text-amber-600">بلا رقم</span>}
                  </td>
                  <td className="p-3 text-slate-700">{r.sectorName ?? '—'}</td>
                  <td className="p-3 text-slate-700">
                    {r.shiftName ?? shiftOptions.find((o) => o.value === r.shift)?.label ?? '—'}
                  </td>
                  <td className="p-3">
                    {r.vehicleCount === 0 ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800"
                        data-testid="driver-unassigned-badge"
                      >
                        <UserMinus size={12} />
                        متاح — بلا آلية
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 font-mono text-xs font-bold text-slate-700"
                        title={r.vehicleNames ?? undefined}
                      >
                        <CarFront size={12} />
                        {r.dbNumbers ?? '—'}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-center">
                    {r.vehicleCount > 1 ? (
                      <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-black text-violet-800">
                        {r.vehicleCount}
                      </span>
                    ) : (
                      <span className={r.vehicleCount === 0 ? 'text-amber-600' : 'text-slate-400'}>
                        {r.vehicleCount}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-center">
                    <Fingerprint
                      size={16}
                      className={`mx-auto ${r.hasBiometric ? 'text-emerald-600' : 'text-slate-300'}`}
                      aria-label={r.hasBiometric ? 'بصمة مسجّلة' : 'بلا بصمة'}
                    />
                  </td>
                  <td className="p-3">
                    {r.phone ? (
                      <a
                        href={`tel:${r.phone}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-cyan-700 hover:underline"
                        dir="ltr"
                      >
                        <Phone size={12} />
                        {r.phone}
                      </a>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* تنبيه: إسنادات بلا رابط موظف — تُصحَّح من بطاقة الآلية */}
      {data.some((r) => r.driverEmployeeId === null) && (
        <p
          className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800"
          data-testid="drivers-unlinked-warning"
        >
          <AlertTriangle size={15} />
          إسنادات باسم نصّي بلا رابط موظف — تُصحَّح من بطاقة الآلية.
        </p>
      )}
      {total > data.length && (
        <p className="flex items-center gap-2 text-xs font-bold text-slate-500" data-testid="drivers-truncated">
          <Link2Off size={14} />
          تُعرض {data.length} من {total} سائقاً — ضيّق الفلاتر لرؤية الباقي.
        </p>
      )}
    </section>
  )
}
