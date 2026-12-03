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
import { AnchoredPanel } from '@components/ui/AnchoredPanel'
import { Download, FileCode2, FileText, FileType2, Presentation, Loader2, Share2, TriangleAlert, X } from 'lucide-react'
import { DESIGN_EXPORT_LABEL, exportDesign, failedImagesInLastExport, imageStatsInLastExport, type DesignExportFormat } from '@features/media/lib/design-export'
import { shareFile, saveBlob, needsSharePath, canShareFiles } from '@lib/export/download'
import { WordExportError } from '@features/media/lib/design-word'
import type { WordReportData } from '@features/media/lib/design-word'

const ICONS: Record<DesignExportFormat, typeof FileText> = { docx: FileType2, html: FileCode2, pdf: FileText, pptx: Presentation }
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

/**
 * ترجمة أخطاء التصدير إلى سبب واضح وقابل للتصحيح.
 *
 * خلفية (iPhone — «الملف ينزل فارغاً»): كان كل خطأ يظهر كرسالة عامة، فيظن المستخدم
 * أن الملف «تلف» بينما الحقيقة أن صور التقرير لم تُجلب من الشبكة فبُنيت أوراق بيضاء.
 */
export function describeExportError(e: unknown): string {
  if (e instanceof WordExportError) {
    if (e.code === 'NO_PHOTOS')
      return 'لا توجد صور في هذا التقرير — ملف Word يُبنى من الصور. أضف صوراً ثم أعد التصدير.'
    if (e.code === 'ALL_IMAGES_FAILED')
      return (
        'تعذّر جلب صور التقرير من الشبكة، ولن يُسلَّم ملف فارغ. ' +
        'تأكد من قوة الاتصال (ويفضّل Wi‑Fi) ثم أعد التصدير؛ إن تكرّر فالروابط الموقّعة انتهت — حدّث الصفحة.'
      )
    return `تعذّر إنشاء ملف Word (${e.code}).`
  }
  const msg = e instanceof Error ? e.message : String(e)
  if (msg === 'NO_PAGES') return 'لا توجد أوراق للتصدير — افتح المعاينة أولاً.'
  /**
   * ورقة رُسمت **بيضاء تماماً** — لا نص ولا صورة. الملف السابق كان يُسلَّم
   * فيظهر «فارغاً» في كل عارض وعلى كل جهاز. الآن نقولها صريحة بدل التسليم.
   */
  if (msg.startsWith('BLANK_PAGE:')) {
    const n = msg.split(':')[1] ?? '?'
    return (
      `الورقة ${n} خرجت بيضاء تماماً (لا نص ولا صورة)، ولن نُسلّم ملفاً فارغاً. ` +
      'أغلق المعاينة وافتحها من جديد ثم أعد التصدير؛ وإن تكرّر فصدّر بصيغة Word (نصوص حقيقية).'
    )
  }
  if (msg === 'BLANK_PAGES')
    return (
      'خرجت كل الأوراق بلا محتوى، ولن نُسلّم ملفاً فارغاً. أعد فتح المعاينة وحاول مرة أخرى، ' +
      'وإن تكرّر فصدّر بصيغة Word.'
    )
  if (msg === 'IMAGES_PARTIALLY_FAILED')
    return (
      'فشل جلب أكثر من 10% من صور التقرير، ولن يُسلَّم تقرير ناقص. ' +
      'قوِّ الاتصال (Wi‑Fi) وأعد التصدير؛ إن تكرّر فحدّث الصفحة لتجديد الروابط.'
    )
  if (msg === 'ALL_IMAGES_FAILED')
    return (
      'تعذّر جلب صور التقرير في كل الأوراق، ولن يُسلَّم ملف بأوراق فارغة. ' +
      'تحقق من الاتصال ثم أعد التصدير، وإن تكرّر فحدّث الصفحة (انتهت صلاحية الروابط الموقّعة).'
    )
  return `تعذّر إنشاء الملف (${msg || 'خطأ غير معروف'}) — حاول مرة أخرى.`
}

export default function DesignExportMenu({ title, wordData }: { title: string; wordData?: WordDataRef }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<DesignExportFormat | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // نتيجة التصدير الناجح: ملف جاهز للمشاركة + عدد الصور الناقصة
  const [share, setShare] = useState<ShareBundle | null>(null)
  const [missing, setMissing] = useState(0)
  /** إحصاء الصور في التصدير الأخير — نُظهره لنقول للمستخدم صراحةً ما ينقص ملفه */
  const [stats, setStats] = useState<{ seen: number; failed: number }>({ seen: 0, failed: 0 })
  const [shareNote, setShareNote] = useState<string | null>(null)
  /**
   * هل ورقة المشاركة متاحة فعلاً لهذا الملف؟ تُحسب عند اكتساب الـFile.
   * السبب: على iOS لا تُفي بعرض زر «مشاركة» لا يفعل شيئاً — الزرّ الذي لا يعمل
   * أسوأ من غيابه، لأنه يجعل المستخدم يظن أن العلة في جهازه لا في التطبيق.
   */
  const [shareable, setShareable] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  /** زر التصدير — نقطة الارتساء الحقيقية للوحة */
  const btnRef = useRef<HTMLButtonElement>(null)
  /** يُحدَّث بعد التركيب كي يعمل الارتساء من أول رسم */
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null)
  useEffect(() => { setAnchorEl(btnRef.current) }, [])

  const run = async (format: DesignExportFormat) => {
    setOpen(false)
    setError(null)
    setShare(null)
    setShareNote(null)
    setMissing(0)
    setShareable(false)
    setStats({ seen: 0, failed: 0 })
    setBusy(format)
    setProgress(null)
    try {
      const bundle = await exportDesign(format, title, (done, total) => setProgress({ done, total }), () => wordData?.current?.() ?? null)
      setShare(bundle ?? null)
      // نسأل النظام الآن لا عند النقر: الورقة تُبنى من الحدث نفسه، والفحص هنا لا يكلّف شيئاً
      setShareable(
        bundle
          ? canShareFiles(new File([bundle.blob], bundle.name, { type: bundle.blob.type || 'application/octet-stream' }))
          : false,
      )
      setMissing(failedImagesInLastExport())
      setStats(imageStatsInLastExport())
    } catch (e) {
      setError(describeExportError(e))
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  /** مشاركة الملف — من داخل النقر مباشرة (إيماءة مستخدم صالحة) */
  const doShare = async () => {
    if (!share) return
    setShareNote(null)
    // بناء الملف **قبل** أي await كي يبقى النداء داخل إيماءة المستخدم
    const file = new File([share.blob], share.name, { type: share.blob.type || 'application/octet-stream' })
    const ok = await shareFile(file, share.name)
    if (!ok)
      setShareNote(
        'لم تُفتح نافذة المشاركة. إن أغلقتها بنفسك فلا شيء ناقص — الملف جاهز، اضغط الزرّ مرة أخرى.',
      )
  }

  /**
   * كل النوافذ (القائمة · نتيجة الحفظ · الخطأ · النقص) تُرسم في **لوحة واحدة**
   * مثبّتة على الزر عبر portal. سابقاً كانت أربع كتل `position:absolute` متراكبة
   * فوق بعضها (`top-12` مرتين) وداخل حاوية مقصوصة، فكانت تُقصّ على الهاتف.
   */
  const panelOpen = open || Boolean(error) || (missing > 0) || (share !== null && needsSharePath())

  return (
    <div ref={ref} className="no-print relative">
      <button
        ref={btnRef}
        type="button"
        data-testid="design-export-menu"
        disabled={busy !== null}
        onClick={() => {
          setError(null)
          setOpen((v) => !v)
        }}
        aria-haspopup="menu"
        aria-expanded={panelOpen}
        className="flex h-11 items-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-black text-white disabled:opacity-70"
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
        {busy
          ? `جارٍ ${DESIGN_EXPORT_LABEL[busy]}${progress ? ` (${progress.done}/${progress.total})` : '…'}`
          : 'تصدير كملف'}
      </button>

      <AnchoredPanel
        anchor={anchorEl}
        open={panelOpen}
        onClose={() => { setOpen(false); setShareNote(null) }}
        testId="design-export-panel"
        ariaLabel="تصدير التقرير"
        width={300}
        className="p-1"
      >
        {/* ١) اختيار الصيغة */}
        {open && (
          <div role="menu" data-testid="design-export-options">
            {(['docx', 'pdf', 'pptx', 'html'] as DesignExportFormat[]).map((f) => {
              const I = ICONS[f]
              return (
                <button
                  key={f}
                  type="button"
                  role="menuitem"
                  data-testid={`design-export-${f}`}
                  onClick={() => void run(f)}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-start hover:bg-indigo-50"
                >
                  <I size={18} className="mt-0.5 shrink-0 text-indigo-700" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-black text-slate-800">{DESIGN_EXPORT_LABEL[f]}</span>
                    <span className="block text-[11px] leading-4 text-slate-500">{HINT[f]}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {/* ٢) خطأ مصنَّف */}
        {error && (
          <p
            role="alert"
            data-testid="design-export-error"
            className="m-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] font-bold leading-5 text-red-700"
          >
            {error}
          </p>
        )}

        {/* ٣) صور ناقصة — نقول العدد بدل تمرير نقص بصمت */}
        {missing > 0 && (
          <p
            role="status"
            data-testid="design-export-missing"
            className="m-1 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-bold leading-5 text-amber-900"
          >
            <TriangleAlert size={14} className="mt-0.5 shrink-0" />
            <span>
              {missing === 1 ? 'صورة واحدة تعذّر تضمينها' : `${missing} صور تعذّر تضمينها`}
              {stats.seen > 0 ? ` من أصل ${stats.seen}` : ''} — انقطعت الشبكة أثناء جلبها.
              {' '}الملف المصدَّر يظهر فيها رمز QR بدل الصورة: أعد التصدير بعد استقرار الاتصال.
            </span>
          </p>
        )}

        {/* ٤) حفظ الملف — على iOS/التطبيق المثبَّت التنزيل المباشر لا يضمن الحفظ */}
        {share && needsSharePath() && (
          <div role="dialog" aria-label="حفظ الملف" data-testid="design-export-save-panel">
            <div className="flex items-center justify-between px-2 pb-1 pt-1.5">
              <span className="text-[11px] font-black text-slate-700">تم إنشاء الملف — كيف تريد حفظه؟</span>
              <button
                type="button"
                aria-label="إغلاق"
                data-testid="design-export-share-dismiss"
                onClick={() => { setShare(null); setShareNote(null); setOpen(false) }}
                className="grid size-7 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X size={14} />
              </button>
            </div>
            <div className="space-y-1 px-1 pb-1">
              {shareable ? (
                <button
                  type="button"
                  data-testid="design-export-share"
                  onClick={() => void doShare()}
                  className="flex w-full items-center gap-2 rounded-lg bg-indigo-700 px-3 py-2.5 text-xs font-black text-white"
                >
                  <Share2 size={14} /> مشاركة / حفظ في الملفات
                  <span className="ms-auto rounded bg-white/20 px-1.5 py-0.5 text-[10px]">موصى به</span>
                </button>
              ) : (
                /* المتصفح لا يدعم مشاركة الملفات: نُخفي الزرّ ونشرح المسار الصحيح
                   بدل عرض زرّ لا يستجيب فيظن المستخدم أن العلة في جهازه. */
                <p
                  data-testid="design-export-share-unsupported"
                  className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-bold leading-5 text-amber-900"
                >
                  هذا المتصفح لا يدعم مشاركة الملفات — استخدم «تنزيل مباشر» ثم افتح الملف
                  من تطبيق «الملفات» أو «التنزيلات».
                </p>
              )}
              <button
                type="button"
                data-testid="design-export-direct-download"
                onClick={() => { if (share) saveBlob(share.blob, share.name) }}
                className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Download size={14} /> تنزيل مباشر
              </button>
              <p className="px-1 pt-0.5 text-[10px] leading-4 text-slate-500">
                إن نزل الملف فارغاً في عارض Safari فاستخدم «مشاركة / حفظ في الملفات» ← «حفظ في الملفات»،
                ثم افتحه من تطبيق «الملفات».
              </p>
            </div>
          </div>
        )}

        {shareNote && (
          <p
            data-testid="design-export-share-note"
            className="m-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold leading-5 text-slate-700"
          >
            {shareNote}
          </p>
        )}
      </AnchoredPanel>
    </div>
  )
}
