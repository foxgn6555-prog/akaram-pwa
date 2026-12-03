/**
 * مكوّن صورة **جاهزة للتصدير** — تُعرض كما هي، لكن بكسلاتها قابلة للقراءة.
 *
 * ══ العلة التي يعالجها (٢٠٢٦-١٢-٠٣) ══
 * بلاغ المستخدم: «الصور تظهر داخل التطبيق على شاشة التقرير، ثم تختفي في الملف».
 *
 * السبب: `<img src="{signedUrl}">` بلا `crossOrigin` يُنزّله المتصفح في **وضع
 * ملوّث** (opaque) — العرض يعمل (لا يخضع لـCORS)، لكن **قراءة البكسلات ممنوعة**
 * (تُسمّم canvas) و**إعادة الجلب بـfetch قد تفشل** على iPhone. فيفشل تضمين الصورة
 * في PDF/Word/PPTX وتُستبدل ببكسل شفاف ⇒ ملف بصور فارغة.
 *
 * ══ الإصلاح ══
 * نطلب الصورة بـ`crossOrigin='anonymous'` — وهي تطلب من Supabase ترويسة
 * `Access-Control-Allow-Origin` (وSupabase Storage يرسلها افتراضياً لروابط
 * التوقيع). فينزل الملف **نظيفاً**: يُعرض كما هو **ويُقرأ** للتصدير.
 *
 * لماذا لا يغيّر شيئاً مرئياً: نفس الملف ونفس الأبعاد ونفس `className`/`style`
 * الذي يمرّره المستدعي — الفرق الوحيد أن المتصفح يقبل قراءة بكسلاته.
 *
 * ══ لماذا لا يعتمد على الكاش ══
 * مسار الروابط الموقّعة (`/storage/v1/object/sign/`) **مستبعد من كاش عامل
 * الخدمة** عن قصد (كل رابط يحمل توكن متغيّراً فيتضخّم الكاش بلا حدّ). لذلك
 * القراءة من الكاش لا تصلح لهذه الصور — والحل الصحيح أن تُعرض نظيفة من الأصل.
 */
import { forwardRef, useState } from 'react'
import clsx from 'clsx'

export interface ExportableImageProps {
  /** رابط الصورة (موقّع من Supabase أو مسار محلي) */
  src: string
  alt: string
  className?: string
  style?: React.CSSProperties
  loading?: 'eager' | 'lazy'
  /** يُستدعى عند فشل التحميل — للانتقال إلى بديل (بطاقة/أيقونة) */
  onError?: () => void
  draggable?: boolean
}

/**
 * الصورة نفسها. أُبقيت في مكوّن مستقل ليمكن استعمالها بمفتاح يعيد التركيب
 * عند فشل التحميل (انظر أدناه) بلا تكرار الوسم.
 */
const ExportableImage = forwardRef<
  HTMLImageElement,
  ExportableImageProps & { crossOrigin?: boolean; 'data-export-ready'?: string }
>(
  function ExportableImage(
    { src, alt, className, style, loading, onError, draggable, crossOrigin = true, ...rest },
    ref,
  ) {
    return (
      <img
        ref={ref}
        src={src}
        alt={alt}
        {...rest}
        // ★ المفتاح: يجعل بكسلات الصورة قابلة للقراءة أثناء التصدير
        crossOrigin={crossOrigin ? 'anonymous' : undefined}
        loading={loading}
        className={className}
        style={style}
        draggable={draggable}
        onError={onError}
      />
    )
  },
)

/**
 * غلاف آمن: إن فشل التحميل **بسبب** `crossOrigin` (خادم لا يرسل الترويسة)،
 * نعيد المحاولة **بدونه** — فتُعرض الصورة على الأقل (كما كان السلوك القديم)
 * بدل أن تنكسر المعاينة. تُسجَّل الحالة في `data-export-ready` للفحص.
 *
 * هذا يحقّق الشرط: **لا نُخرب وظيفة قائمة.** إن كان الخادم يدعم CORS ⇒ نكسب
 * التصدير. وإن لم يدعمه ⇒ نرجع للسلوك السابق بالضبط (عرض فقط).
 */
export default function ExportableImageWithFallback(props: ExportableImageProps) {
  const [crossOrigin, setCrossOrigin] = useState<boolean>(true)
  const [failed, setFailed] = useState(false)
  const { onError, ...rest } = props

  if (failed) {
    return (
      <div className={clsx(props.className, 'grid place-items-center text-slate-300')} style={props.style}>
        <span aria-hidden="true">…</span>
        <span className="sr-only">{props.alt}</span>
      </div>
    )
  }

  return (
    <ExportableImage
      {...rest}
      /**
       * `key` ضروري: تغيير خاصية `crossOrigin` على عنصر قائم **لا** يعيد طلب
       * الصورة في كل المتصفحات، فقد يبقى العنصر بصورته الملوّثة الأولى. تغيير
       * المفتاح يُنشئ عنصراً جديداً ⇒ طلب جديد بلا CORS ⇒ تُعرض الصورة فعلاً.
       */
      key={crossOrigin ? 'cors' : 'plain'}
      crossOrigin={crossOrigin}
      data-export-ready={crossOrigin ? 'cors' : 'opaque'}
      onError={() => {
        // محاولة أولى بـCORS فشلت ⇒ نعيد بلا CORS (السلوك السابق) قبل الاستسلام
        if (crossOrigin) {
          setCrossOrigin(false)
          return
        }
        setFailed(true)
        onError?.()
      }}
    />
  )
}
