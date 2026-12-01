/**
 * قائمة تصدير التقرير المصور كملف: Word (قابل للتعديل) / HTML / PDF / PowerPoint.
 * تلتقط أوراق المعاينة كما هي (مطابقة 100% للطباعة) وتعرض تقدّم المعالجة ورقةً ورقة.
 *
 * 00551 — مخرجات iOS:
 *  · بعد نجاح التصدير على iPhone/iPad نعرض زر **«مشاركة / حفظ في الملفات»** بدل الاعتماد
 *    على `<a download>` وحده (فالتطبيق المثبَّت قد لا يبدأ التنزيل إطلاقاً بلا خطأ).
 *    ملاحظة حرجة: `navigator.share` يحتاج إيماءة مستخدم حقيقية — لذلك **نحتفظ بالـFile
 *    جاهزاً** ونشاركه عند النقر، لا بعد `await` طويل.
 *  · إن تعذّر تضمين صور (شبكة/رابط منتهٍ) نُظهر عددها بدل تمرير تقرير ناقص بصمت.
 */
import { useEffect, useRef, useState } from 'react'
import {
  Download,
  FileCode2,
  FileText,
  FileType2,
  Presentation,
  Loader2,
  Share2,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  DESIGN_EXPORT_LABEL,
  exportDesign,
  failedImagesInLastExport,
  type DesignExportFormat,
} from '@features/media/lib/design-export'
import { shareFile } from '@lib/export/download'
import type { WordReportData } from '@features/media/lib/design-word'

const ICONS: Record<DesignExportFormat, typeof FileText> = {
  docx: FileType2,
  html: FileCode2,
  pdf: FileText,
  pptx: Presentation,
}
const HINT: Record<DesignExportFormat, string> = {
  docx: 'ملف وورد: النصوص والجداول قابلة للتحرير والصور قابلة للاستبدال',
  html: 'ملف مستقل يُفتح في أي متصفح والصور مضمّنة',
  pdf: 'كل ورقة صفحة A4 بدقة عالية',
  pptx: 'كل ورقة شريحة مستقلة',
}

/** `wordData` يُعيد بيانات التقرير الحالية لبناء ملف Word (يُسجَّل من معاينة التقرير) */
export type WordDataRef = { current: (() => WordReportData | null) | null }

/** ملف جاهز للمشاركة بعد التصدير */
type ShareBundle = { blob: Blob; name: string }

/** هل نحن على جهاز يمكن فيه أن يفشل التنزيل صامتاً؟ (iPhone/iPad) */
const isAppleMobile = (): boolean =>
  typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && (navigator.maxTouchPoints ?? 0) > 1))

export default function DesignExportMenu({
  title,
  wordData,
}: {
  title: string
  wordData?: WordDataRef
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<DesignExportFormat | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // نتيجة التصدير الناجح: ملف جاهز للمشاركة + عدد الصور الناقصة
  const [share, setShare] = useState<ShareBundle | null>(null)
  const [missing, setMissing] = useState(0)
  const [shareNote, setShareNote] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  const run = async (format: DesignExportFormat) => {
    setOpen(false)
    setError(null)
    setShare(null)
    setShareNote(null)
    setMissing(0)
    setBusy(format)
    setProgress(null)
    try {
      const bundle = await exportDesign(
        format,
        title,
        (done, total) => setProgress({ done, total }),
        () => wordData?.current?.() ?? null,
      )
      setShare(bundle ?? null)
      setMissing(failedImagesInLastExport())
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      setError(
        msg === 'NO_PAGES'
          ? 'لا توجد أوراق للتصدير — افتح المعاينة أولاً.'
          : `تعذّر إنشاء الملف (${msg || 'خطأ غير معروف'}) — حاول مرة أخرى.`,
      )
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  /** مشاركة الملف — من داخل النقر مباشرة (إيماءة مستخدم صالحة) */
  const doShare = async () => {
    if (!share) return
    setShareNote(null)
    const file = new File([share.blob], share.name, {
      type: share.blob.type || 'application/octet-stream',
    })
    const ok = await shareFile(file, share.name)
    if (!ok) setShareNote('تعذّر فتح نافذة المشاركة — استخدم زر التنزيل أو أعد المحاولة.')
  }

  return (
    <div ref={ref} className="no-print relative">
      <button
        type="button"
        data-testid="design-export-menu"
        disabled={busy !== null}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 items-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-black text-white disabled:opacity-70"
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
        {busy
          ? `جارٍ ${DESIGN_EXPORT_LABEL[busy]}${progress ? ` (${progress.done}/${progress.total})` : '…'}`
          : 'تصدير كملف'}
      </button>
      {open && (
        <div
          role="menu"
          data-testid="design-export-options"
          className="absolute end-0 z-30 mt-1 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
        >
          {(['docx', 'pdf', 'pptx', 'html'] as DesignExportFormat[]).map((f) => {
            const I = ICONS[f]
            return (
              <button
                key={f}
                type="button"
                role="menuitem"
                data-testid={`design-export-${f}`}
                onClick={() => run(f)}
                className="flex w-full items-start gap-3 px-4 py-3 text-start hover:bg-indigo-50"
              >
                <I size={18} className="mt-0.5 shrink-0 text-indigo-700" />
                <span>
                  <span className="block text-sm font-black text-slate-800">
                    {DESIGN_EXPORT_LABEL[f]}
                  </span>
                  <span className="block text-[11px] text-slate-500">{HINT[f]}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
      {error && (
        <p
          data-testid="design-export-error"
          className="absolute end-0 top-12 w-64 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-bold text-red-700"
        >
          {error}
        </p>
      )}

      {/* صور ناقصة: نُخبر المستخدم صراحةً بدل تسليم تقرير ناقص بلا تفسير */}
      {missing > 0 && (
        <p
          data-testid="design-export-missing"
          role="status"
          className="absolute end-0 top-12 flex w-72 items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900"
        >
          <TriangleAlert size={14} className="mt-0.5 shrink-0" />
          <span>
            {missing === 1 ? 'صورة واحدة تعذّر تضمينها' : `${missing} صور تعذّر تضمينها`} — انقطعت
            الشبكة أثناء جلبها. أعد التصدير بعد استقرار الاتصال.
          </span>
        </p>
      )}

      {/* بديل iOS: ورقة المشاركة («حفظ في الملفات») */}
      {share && isAppleMobile() && (
        <div className="absolute end-0 top-12 z-20 flex w-64 items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          <button
            type="button"
            data-testid="design-export-share"
            onClick={() => void doShare()}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-black text-white"
          >
            <Share2 size={14} /> مشاركة / حفظ في الملفات
          </button>
          <button
            type="button"
            aria-label="إغلاق"
            data-testid="design-export-share-dismiss"
            onClick={() => {
              setShare(null)
              setShareNote(null)
            }}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {shareNote && (
        <p
          data-testid="design-export-share-note"
          className="absolute end-0 top-24 w-64 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 shadow"
        >
          {shareNote}
        </p>
      )}
    </div>
  )
}
