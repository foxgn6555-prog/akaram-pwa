/**
 * لوحة تعديل / إنشاء شارع أو زقاق.
 *
 * تدعم تعديل الاسم والتصنيف والعرض والمحلة، وإضافة/حذف رؤوس المسار. جميع
 * تغييرات المسودة تمر عبر محرّك التراجع والتحقق نفسه قبل الحفظ.
 */
import { AlertTriangle, Check, Minus, Plus, Redo2, RotateCcw, Undo2, X } from 'lucide-react'
import { KIND_LABEL_AR, type StreetKind } from '@sdk/map-planning.sdk'
import type { EditDraft, EditError } from '../hooks/useMapEdit'
import { pathLengthM } from '../lib/geometry'

const STREET_KINDS: StreetKind[] = ['primary', 'secondary', 'tertiary', 'local']

export function EditPanel({
  draft,
  errors,
  canUndo,
  canRedo,
  valid,
  saving,
  isNew,
  mahallas,
  drawingEnabled,
  insertVertexMode,
  onName,
  onKind,
  onWidth,
  onMahalla,
  onRemovePoint,
  onToggleDrawing,
  onToggleInsertVertex,
  onUndo,
  onRedo,
  onCancel,
  onSave,
}: {
  draft: EditDraft
  errors: EditError[]
  canUndo: boolean
  canRedo: boolean
  valid: boolean
  saving: boolean
  isNew: boolean
  mahallas: { id: string; code: string; name: string }[]
  drawingEnabled: boolean
  insertVertexMode: boolean
  onName: (v: string) => void
  onKind: (v: string) => void
  onWidth: (v: number) => void
  onMahalla: (v: string) => void
  onRemovePoint: (index: number) => void
  onToggleDrawing: () => void
  onToggleInsertVertex: () => void
  onUndo: () => void
  onRedo: () => void
  onCancel: () => void
  onSave: () => void
}) {
  const isAlley = draft.target.kind === 'alley'
  const length = pathLengthM(draft.pts)
  const pathError = errors.find((e) => e.field === 'path')
  const nameError = errors.find((e) => e.field === 'name')
  const widthError = errors.find((e) => e.field === 'width')
  const mahallaError = errors.find((e) => e.field === 'mahalla')
  const minWidth = isAlley ? 0.5 : 1
  const maxWidth = isAlley ? 30 : 60

  return (
    <section
      className="max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border-2 border-[#0b3d6b]/20 bg-white shadow-lg"
      data-testid="edit-panel"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 rounded-t-2xl bg-gradient-to-l from-[#0b3d6b] to-[#0b4f8a] px-3 py-2 text-white">
        <div className="min-w-0">
          <div className="text-[10px] font-bold text-blue-200">
            {isNew ? 'إنشاء' : 'تعديل'} {isAlley ? 'زقاق' : 'شارع'}
          </div>
          <div className="truncate text-sm font-black">{draft.target.code}</div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg bg-white/15 p-1.5 hover:bg-white/25"
          aria-label="إلغاء التعديل"
        >
          <X size={14} />
        </button>
      </header>

      <div className="space-y-3 p-3">
        <label className="block">
          <span className="text-[11px] font-black text-slate-600">الاسم</span>
          <input
            type="text"
            value={draft.name ?? ''}
            onChange={(e) => onName(e.target.value)}
            placeholder="بلا اسم — اكتب اسماً ليظهر في الجدول والخريطة"
            className={`mt-1 w-full rounded-xl border px-2 py-1.5 text-xs font-bold ${
              nameError ? 'border-red-400 bg-red-50' : 'border-slate-200'
            }`}
          />
          {nameError && (
            <span className="mt-0.5 block text-[10px] font-bold text-red-600">
              {nameError.message}
            </span>
          )}
        </label>

        {!isAlley && (
          <div>
            <span className="text-[11px] font-black text-slate-600">التصنيف</span>
            <div className="mt-1 grid grid-cols-4 gap-1">
              {STREET_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={draft.kind === k}
                  onClick={() => onKind(k)}
                  className={`h-7 rounded-lg text-[10px] font-black transition ${
                    draft.kind === k
                      ? 'bg-[#0b3d6b] text-white shadow'
                      : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {KIND_LABEL_AR[k]}
                </button>
              ))}
            </div>
          </div>
        )}

        {isAlley && (
          <label className="block">
            <span className="text-[11px] font-black text-slate-600">المحلة</span>
            <select
              aria-label="محلة الزقاق"
              value={draft.mahalla_id ?? ''}
              onChange={(e) => onMahalla(e.target.value)}
              className={`mt-1 w-full rounded-xl border px-2 py-1.5 text-xs font-bold ${
                mahallaError ? 'border-red-400 bg-red-50' : 'border-slate-200'
              }`}
            >
              <option value="">— اختر المحلة —</option>
              {mahallas
                .filter((m) => !isNew || m.code !== 'MHL-0000')
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} · {m.name}
                  </option>
                ))}
            </select>
            {mahallaError && (
              <span className="mt-0.5 block text-[10px] font-bold text-red-600">
                {mahallaError.message}
              </span>
            )}
          </label>
        )}

        <label className="block">
          <span className="text-[11px] font-black text-slate-600">العرض بالمتر</span>
          <input
            type="number"
            inputMode="decimal"
            min={minWidth}
            max={maxWidth}
            step="0.5"
            value={Number.isFinite(draft.width_m) ? draft.width_m : ''}
            onChange={(e) => onWidth(e.target.value === '' ? Number.NaN : Number(e.target.value))}
            aria-label="عرض الطريق بالمتر"
            className={`mt-1 w-full rounded-xl border px-2 py-1.5 text-xs font-bold ${
              widthError ? 'border-red-400 bg-red-50' : 'border-slate-200'
            }`}
          />
          <span className="mt-0.5 block text-[10px] text-slate-400">
            المسموح: {minWidth}–{maxWidth} م
          </span>
          {widthError && (
            <span className="mt-0.5 block text-[10px] font-bold text-red-600">
              {widthError.message}
            </span>
          )}
        </label>

        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-2 py-1.5">
          <span className="text-[11px] font-bold text-slate-500">الطول بعد التعديل</span>
          <span
            className={`text-sm font-black tabular-nums ${pathError ? 'text-red-600' : 'text-slate-900'}`}
          >
            {length.toFixed(0)} م
          </span>
        </div>
        {pathError && (
          <div className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 p-2">
            <AlertTriangle size={12} className="mt-0.5 shrink-0 text-red-600" />
            <span className="text-[10px] font-bold leading-tight text-red-700">
              {pathError.message}
            </span>
          </div>
        )}

        <section className="rounded-xl border border-slate-200 p-2" aria-label="نقاط المسار">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-black text-slate-600">
              نقاط المسار ({draft.pts.length})
            </span>
            {isNew ? (
              <button
                type="button"
                aria-pressed={drawingEnabled}
                onClick={onToggleDrawing}
                className={`rounded-lg px-2 py-1 text-[10px] font-black ${
                  drawingEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {drawingEnabled ? 'إيقاف الرسم' : 'متابعة الرسم'}
              </button>
            ) : (
              <button
                type="button"
                aria-pressed={insertVertexMode}
                onClick={onToggleInsertVertex}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-black ${
                  insertVertexMode ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                <Plus size={12} /> إضافة على الخط
              </button>
            )}
          </div>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
            {isNew
              ? 'انقر على الخريطة لإضافة نقاط للمسار، ثم اسحب النقاط لضبطها.'
              : insertVertexMode
                ? 'انقر على موضع الخط الذي تريد إضافة نقطة إليه.'
                : 'اسحب النقاط الزرقاء لتحريكها، أو أضف نقطة بالنقر على الخط.'}
          </p>
          <ol className="mt-2 grid max-h-28 grid-cols-2 gap-1 overflow-y-auto">
            {draft.pts.map((point, index) => (
              <li
                key={`${index}-${point[0]}-${point[1]}`}
                className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-600"
              >
                <span>نقطة {index + 1}</span>
                <button
                  type="button"
                  aria-label={`حذف النقطة ${index + 1}`}
                  title="حذف النقطة"
                  disabled={draft.pts.length <= 2}
                  onClick={() => onRemovePoint(index)}
                  className="rounded p-0.5 text-red-600 hover:bg-red-50 disabled:opacity-30"
                >
                  <Minus size={12} />
                </button>
              </li>
            ))}
          </ol>
        </section>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="تراجع"
            className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
          >
            <Undo2 size={13} />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="إعادة"
            className="grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
          >
            <Redo2 size={13} />
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="ms-auto inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] font-black text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw size={12} />
            إلغاء
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={!valid || saving}
            data-testid="edit-save"
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-[11px] font-black text-white shadow hover:bg-emerald-700 disabled:opacity-40"
          >
            <Check size={13} />
            {saving ? 'جارٍ الحفظ…' : isNew ? 'إنشاء' : 'حفظ'}
          </button>
        </div>
        {!valid && errors.length > 0 && (
          <p className="text-[10px] font-bold text-red-600">أصلح الأخطاء أعلاه قبل الحفظ</p>
        )}
      </div>
    </section>
  )
}
