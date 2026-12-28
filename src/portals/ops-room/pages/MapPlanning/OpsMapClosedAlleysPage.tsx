/** إدارة أسباب إيقاف الأزقة المرتبطة بمحلة — غرفة العمليات. */
import { useMemo, useState } from 'react'
import { AlertTriangle, LoaderCircle, Save } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { useCanI } from '@features/permissions/my-permissions'
import {
  useMapZones,
  useClosedMapAlleys,
  useSetPlaceScope,
} from '@features/map-planning/hooks/useMapPlanning'
import { useUrlState } from '@features/map-planning/hooks/useUrlState'

export default function OpsMapClosedAlleysPage() {
  const { data: zones = [], isLoading: zonesLoading } = useMapZones()
  const [zoneParam, setZoneParam] = useUrlState<string | null>('zone', {
    fallback: null,
    parse: (raw) => raw || undefined,
    serialize: (value) => value ?? '',
  })
  const activeZoneId = zoneParam ?? zones[0]?.id ?? null
  const activeZone = zones.find((zone) => zone.id === activeZoneId)
  const { data: alleys = [], isLoading, isError } = useClosedMapAlleys(activeZoneId)
  const canEdit = useCanI('ops-room.map-planning.closed-alleys', 'edit')
  const scopeMutation = useSetPlaceScope()
  const [search, setSearch] = useState('')
  const [draftReasons, setDraftReasons] = useState<Record<string, string>>({})
  const [validationError, setValidationError] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('ar-IQ')
    if (!query) return alleys
    return alleys.filter((alley) =>
      [
        alley.place_code,
        alley.place_name,
        alley.mahalla_code,
        alley.mahalla_number,
        alley.mahalla_name,
        alley.out_of_scope_reason,
      ].some((value) => (value ?? '').toLocaleLowerCase('ar-IQ').includes(query)),
    )
  }, [alleys, search])

  const saveReason = (alleyId: string, savedReason: string | null) => {
    if (!activeZoneId || !canEdit) return
    const reason = (draftReasons[alleyId] ?? savedReason ?? '').trim()
    if (!reason) {
      setValidationError('أدخل سبب الإيقاف قبل الحفظ.')
      return
    }
    if (reason === (savedReason ?? '').trim()) return

    setValidationError(null)
    scopeMutation.mutate(
      {
        kind: 'alley',
        id: alleyId,
        zoneId: activeZoneId,
        stop: true,
        reason,
        reasonOnly: true,
      },
      {
        onSuccess: () => {
          setDraftReasons((current) => {
            const next = { ...current }
            delete next[alleyId]
            return next
          })
        },
      },
    )
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4" dir="rtl" data-testid="ops-map-closed-alleys">
      <ExecPageHeader
        icon="alert-triangle"
        title="الأزقة المغلقة"
        subtitle={`${activeZone?.name ?? 'اختر الزون'} · إدارة أسباب إيقاف الأزقة المرتبطة بمحلة`}
      />

      <section className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:grid-cols-2">
        <label className="text-xs font-black text-slate-700">
          الزون
          <select
            value={activeZoneId ?? ''}
            onChange={(event) => setZoneParam(event.target.value || null)}
            disabled={zonesLoading || zones.length === 0}
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
            data-testid="ops-closed-alleys-zone"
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
          بحث في الزقاق والمحلة والسبب
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="كود أو اسم أو سبب الإيقاف"
            className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm"
            data-testid="ops-closed-alleys-search"
          />
        </label>
      </section>

      <div className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold leading-6 text-amber-950">
        <AlertTriangle className="mt-1 shrink-0 text-amber-700" size={16} />
        <p>
          تعرض هذه الوحدة الأزقة الموقوفة خارج التغطية والمرتبطة بمحلة فقط. احفظ سبباً واضحاً لكل
          زقاق؛ سيظهر السبب في تقرير أمانة بغداد.
        </p>
      </div>

      {validationError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-800"
        >
          {validationError}
        </p>
      )}
      {isError && (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-bold text-rose-800"
        >
          تعذر تحميل الأزقة المغلقة. أعد المحاولة بعد التحقق من الزون.
        </p>
      )}

      <section
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        aria-label="الأزقة المغلقة المرتبطة بمحلة"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 p-3">
          <p className="text-xs font-black text-slate-800">{filtered.length} زقاقاً</p>
          {!canEdit && (
            <p className="text-[10px] font-bold text-slate-500">
              عرض فقط — لا تملك صلاحية تعديل السبب
            </p>
          )}
        </div>
        {zonesLoading || isLoading ? (
          <p className="p-6 text-center text-sm font-bold text-slate-500">
            جارٍ تحميل الأزقة المغلقة…
          </p>
        ) : filtered.length === 0 ? (
          <p className="p-8 text-center text-sm font-bold text-slate-500">
            لا توجد أزقة موقوفة مرتبطة بمحلة في هذا الزون.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600">
                <tr>
                  <th className="p-3">الزقاق</th>
                  <th className="p-3">المحلة</th>
                  <th className="p-3">سبب الإيقاف</th>
                  <th className="p-3">آخر إيقاف</th>
                  <th className="p-3">الإجراء</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((alley) => {
                  const reason = draftReasons[alley.place_id] ?? alley.out_of_scope_reason ?? ''
                  const changed = reason.trim() !== (alley.out_of_scope_reason ?? '').trim()
                  return (
                    <tr key={alley.place_id} className="border-t border-slate-100 align-top">
                      <td className="p-3">
                        <p className="font-black text-violet-900">{alley.place_code}</p>
                        <p className="mt-1 text-[10px] text-slate-600">
                          {alley.place_name ?? 'بلا اسم'}
                        </p>
                      </td>
                      <td className="p-3">
                        <p className="font-black">
                          {alley.mahalla_number ?? alley.mahalla_code ?? '—'}
                        </p>
                        <p className="mt-1 text-[10px] text-slate-600">
                          {alley.mahalla_name ?? 'اسم المحلة غير مسجل'}
                        </p>
                      </td>
                      <td className="min-w-[320px] p-3">
                        {canEdit ? (
                          <textarea
                            value={reason}
                            onChange={(event) =>
                              setDraftReasons((current) => ({
                                ...current,
                                [alley.place_id]: event.target.value,
                              }))
                            }
                            maxLength={500}
                            rows={2}
                            placeholder="اكتب سبب الإيقاف ليظهر للأمانة"
                            className="w-full rounded-xl border border-slate-300 p-2 text-xs leading-5 focus:border-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-100"
                            aria-label={`سبب إيقاف الزقاق ${alley.place_code}`}
                            data-testid={`closed-alley-reason-${alley.place_id}`}
                          />
                        ) : (
                          <p className="whitespace-pre-wrap leading-5 text-slate-700">
                            {alley.out_of_scope_reason ?? 'لم يُسجّل سبب الإيقاف بعد'}
                          </p>
                        )}
                      </td>
                      <td className="p-3 text-[10px] font-bold text-slate-600">
                        {formatBaghdadDateTime(alley.out_of_scope_at)}
                      </td>
                      <td className="p-3">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => saveReason(alley.place_id, alley.out_of_scope_reason)}
                            disabled={!changed || scopeMutation.isPending}
                            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-cyan-800 px-3 text-[11px] font-black text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-50"
                            data-testid={`closed-alley-save-${alley.place_id}`}
                          >
                            {scopeMutation.isPending ? (
                              <LoaderCircle className="animate-spin" size={14} />
                            ) : (
                              <Save size={14} />
                            )}
                            حفظ السبب
                          </button>
                        )}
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

function formatBaghdadDateTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Baghdad',
  }).format(date)
}
