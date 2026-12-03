/**
 * لون شريط الحالة (status bar) — المكان الوحيد الذي يحدده.
 *
 * ══ المشكلة التي أُصلحت (جولة ٢٠٢٦-١١-٢٤، الجولة الثامنة) ══
 * كان اللون ثابتاً في ثلاثة أماكن متفرقة: `index.html` (`theme-color`)، و`pwa.config.ts`
 * (مانيفست)، و`portals.css` (طبقة `.portal-status-strip`). لا واحد منها يتبع الشاشة
 * المعروضة، فكانت تتراص طبقات بألوان مختلفة على أندرويد تحديداً:
 *
 *     شريط حالة #005f8d  →  شريط صفحة داخلي  →  خط البوابة  →  هيدر أبيض
 *
 * بينما على iOS لم يكن أيٌّ من ذلك يُرى لأن `black-translucent` صار يرسم ضباباً
 * نظامياً (WebKit 317153) لا يُلغى بالـCSS. أُزيل الوسم، فصار النظام يأخذ **لون الصفحة**
 * من `theme-color` — أي أن هذا الملف هو الآن الوسيلة الوحيدة الصحيحة للتحكم بالشريط.
 *
 * ══ القواعد ══
 *  · قيمة واحدة لكل سطح مرئي، مطابقة لما هو مرسوم فعلاً أسفل الشريط:
 *    - بوابات المحتوى: أبيض = خلفية الهيدر (`bg-white/95`) فتذوب الساعة فيه.
 *    - شاشات الدخول/الاستعادة: كحلي غامق = خلفية `#041936` [.login-status-strip].
 *    - بوابة المواطن: أبيض = رأسها الأبيض.
 *    - 403/404 وصفحات عامة فاتحة: `#f5f8fa` = `bg-surface`.
 *  · الضبط يتم على وسم `<meta name="theme-color">` **الموجود** ولا نُضيف وسماً ثانياً:
 *    بعض المتصفحات تحترم الأول فقط، فيصير لونان متصارعان.
 *  · الاستعادة عند الإزالة تفعل بترتيب صحيح للتوجيه (لا وميض لون خاطئ).
 *
 * ══ ولوحة الصفحة أيضاً (شريط أسفل الشاشة — الجولة الثامنة) ══
 * بعد إزالة الوسم لم يبقَ للتطبيق سيطرة على شريط الحالة، لكن iOS **ما زال** يرسم
 * منطقة زر الإيماءات السفلية (~43pt) بلون **لوحة الصفحة** = خلفية `html`، لا محتوى
 * `#root`. وقياس صور المستخدم: تلك المنطقة `rgb(244,248,251)` = `--color-surface`،
 * أي أنها كانت تُقرأ «شريطاً فارغاً» أسفل التطبيق — وهذا لون لا ارتفاع.
 * لذلك نلوّن `html` باللون نفسه لكل شاشة: الدخول كحلي، والبوابات سطح فاتح.
 *
 * ملاحظة تشغيلية: iOS يقرأ إعداد شريط الحالة **عند التثبيت**، فأي تغيير يحتاج حذف
 * التطبيق من الشاشة الرئيسية وإعادة إضافته — أما `theme-color` فيُقرأ عند كل تحميل.
 */

/**
 * لون لوحة الصفحة (خلفية `html`) لكل سطح.
 * مهمّ على iOS تحديداً: المنطقة السفلية (زر الإيماءات) تُرسم بلون اللوحة لا بلون `#root`.
 */
export const PAGE_CANVAS_COLOR = {
  /** بوابات المحتوى: سطح التطبيق (نفس `--color-surface`) */
  portal: '#f5f8fa',
  /** شاشة الدخول/الاستعادة: كحلي مطابق للخلفية الداكنة */
  auth: '#041936',
  /** بوابة المواطن: خلفية صفحتها #f3f5f8 (مطابقة `citizen-scroll`) */
  citizen: '#f3f5f8',
  /** صفحات عامة فاتحة */
  surface: '#f5f8fa',
} as const

/**
 * ألوان شريط الحالة المعتمدة — لا تكتب لوناً سداسياً في أي مكوّن آخر.
 *
 * ══ قرار ٢٠٢٦-١٢-٠٣: أزرق الهوية بدل الأبيض على كل الشاشات ══
 * كان الشريط أبيض لـ«يذوب» مع الهيدر الأبيض. صحيح أنه كان يذوب، لكنه كان
 * **يبدو فراغاً أبيض** لا شريطاً — خصوصاً على الحاسوب حيث لا ساعة تذوب فيه
 * أصلاً، فيبقى ٦٤ بكسل بيضاء فوق التطبيق بلا معنى بصري.
 * القياس على صورة المستخدم: كل الشريط `#ffffff` نقياً، ثم خط هوية `#1d4ed8`
 * رفيع (٢ بكسل) منفصل عنه ⇒ طبقان بلا رابط.
 *
 * اللون الجديد `#005f8d` هو **أزرق الشعار الفعلي** (قِيس من `icon-192.png`:
 * `#005f8d` و`#005e8c` هما الأزرق المهيمن، مع الذهبي `#ffca00`).
 * صار الشريط قطعة من الهوية لا حيّزاً فارغاً، والساعة البيضاء تتباين معه
 * بوضوح على أندرويد.
 *
 * ملاحظة iOS: النظام يرسم ضباباً (scrim) فوق أعلى الصفحة منذ iOS 26.1
 * (WebKit 317153) لا يُلغى بالـCSS، فيمزج لوننا مع تدرّجه الرمادي.
 * لا ضرر: اللون يُقرأ ويُطبَّق، والمزج نظامي لا خلل عندنا.
 */
export const STATUS_BAR_COLOR = {
  /** بوابات المحتوى: أزرق الهوية — يطابق خط البوابة وخط الهوية تحته */
  portal: '#005f8d',
  /** شاشة الدخول والاستعادة (خلفية كحلية `#041936` — أغمق من الهوية عمداً) */
  auth: '#041936',
  /** بوابة المواطن: أزرق الهوية */
  citizen: '#005f8d',
  /** صفحات عامة (403/404): أزرق الهوية */
  surface: '#005f8d',
} as const


export type StatusBarColor = (typeof STATUS_BAR_COLOR)[keyof typeof STATUS_BAR_COLOR]
export type PageCanvasColor = (typeof PAGE_CANVAS_COLOR)[keyof typeof PAGE_CANVAS_COLOR]

/** يُستخدم للتمييز في الاختبارات وللتنظيف */
export const STATUS_BAR_ATTR = 'data-akaram-status-bar'

/**
 * يضبط لون شريط الحالة، ويعيد دالة تُرجع الحالة السابقة.
 * آمنة على الخادم (no-op) وعلى الصفحات التي لا يوجد فيها الوسم (تُنشئه مرة واحدة).
 */
export function applyStatusBarColor(color: string): () => void {
  if (typeof document === 'undefined') return () => {}

  const head = document.head
  const metas = Array.from(head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'))

  // نزيل أي نسخة مكرّرة: وسومٌ متعددة = لون غير متوقّع على بعض المتصفحات
  const primary = metas[0]
  for (const extra of metas.slice(1)) extra.remove()

  let created = false
  let meta = primary
  if (!meta) {
    meta = document.createElement('meta')
    meta.setAttribute('name', 'theme-color')
    head.appendChild(meta)
    created = true
  }

  const previous = meta.getAttribute('content')
  meta.setAttribute('content', color)
  meta.setAttribute(STATUS_BAR_ATTR, '')

  return () => {
    if (created) {
      meta?.remove()
      return
    }
    if (!meta) return
    if (previous === null) meta.removeAttribute('content')
    else meta.setAttribute('content', previous)
    meta.removeAttribute(STATUS_BAR_ATTR)
  }
}

/**
 * يلوّن لوحة الصفحة (`html`) ويعيد الحالة السابقة.
 * لا يمسّ `body` ولا `#root` (خلفيتهما تُدار في CSS) — فقط اللوحة التي يرسمها iOS
 * تحت المحتوى في منطقة زر الإيماءات.
 */
export function applyPageCanvasColor(color: string): () => void {
  if (typeof document === 'undefined') return () => {}

  const root = document.documentElement
  const previous = root.style.getPropertyValue('background-color')
  const hadInline = root.style.getPropertyValue('background-color') !== ''
  root.style.backgroundColor = color

  return () => {
    if (hadInline) root.style.backgroundColor = previous
    else root.style.removeProperty('background-color')
  }
}

/**
 * ══ حماية شريط الحالة في تطبيق iOS المثبّت (00412) ══
 *
 * ## ما كان يحدث على الآيفون وحده
 * حُذف وسم `black-translucent` (لأنه صار يرسم ضباباً نظامياً في iOS 26.1 —
 * WebKit 317153) فصار iOS يرسم شريط الحالة **بلون `theme-color`**. لكن
 * `theme-color` يُحدَّث بتفاعل React: بين فتح التطبيق من الشاشة الرئيسية
 * ولحظة تركيب الشاشة يُقرأ لون `<html>`، وهو `transparent` فيُشتق منه لون
 * افتراضي (رمادي مزرقّ قِيس `rgb(117,130,146)` على خلفية كحلية).
 *
 * الوميض نفسه موجود على كل المنصّات لأن اللون يُقرأ من `html`، لكنه لا يُرى
 * على أندرويد (شريط النظام يُلوَّن من المانيفست) ولا على الحاسوب (لا شريط حالة
 * داخل المتصفح أصلاً). على iOS المثبّت يُرى.
 *
 * ## الإصلاح — بلا أي صفرية وبلا أي أثر خارج iOS
 * نُلوّن `<html>` و`<body>` بـ`#f5f8fa` **فقط** إذا:
 *   · `navigator.standalone === true` (تطبيق مثبّت على الشاشة الرئيسية — iOS وحده يعرّفها)، أو
 *   · `display-mode: standalone` **مع** جهاز يعرّف نفسه iOS (وإلا فالـPWA على
 *     أندرويد/سطح المكتب تأخذ القيمة أيضاً).
 * أي أن الحاسوب وأندرويد لا يتغيّران إطلاقاً: الشرط لا يتحقّق فيهما.
 *
 * ولا يمسّ `theme-color`: `applyStatusBarColor` يبقى المتحكم الوحيد به، وإيقاف
 * هذه الحماية يعيد اللونين إلى حالتهما السابقة بحذف الخصيصة (لا يبقى أثر).
 */
const IOS_SURFACE_FALLBACK = PAGE_CANVAS_COLOR.surface

function isStandaloneIos(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  // ① تطبيق مثبّت: iOS يعرّف الخاصية، وغير iOS لا يعرّفها (undefined)
  const nav = navigator as Navigator & { standalone?: boolean }
  if (nav.standalone === true) return true
  // ② أوضاع العرض المثبّتة **مع** جهاز iOS — الحاسوب وأندرويد يُستبعدان هنا
  const iosDevice =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS 13+ يعرّف نفسه macOS مع شاشة لمس — وهذا هو التوقيع المميّز
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)
  if (!iosDevice) return false
  return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
}

/**
 * يُلوّن لوحة الصفحة قبل تركيب React. يُرجع دالة تراجع (تُستخدم في الاختبارات
 * وفي التخلّي عن الحماية)، ولا يفعل شيئاً خارج iOS المثبّت.
 */
export function applyIosSurfaceFallback(): () => void {
  if (!isStandaloneIos() || typeof document === 'undefined') return () => {}

  const html = document.documentElement
  const body = document.body
  const prevHtml = html.style.getPropertyValue('background-color')
  const prevBody = body ? body.style.getPropertyValue('background-color') : ''

  html.style.setProperty('background-color', IOS_SURFACE_FALLBACK)
  if (body) body.style.setProperty('background-color', IOS_SURFACE_FALLBACK)

  return () => {
    if (prevHtml) html.style.setProperty('background-color', prevHtml)
    else html.style.removeProperty('background-color')
    if (body) {
      if (prevBody) body.style.setProperty('background-color', prevBody)
      else body.style.removeProperty('background-color')
    }
  }
}

/** كشف داخلي للاختبار — لا يُستخدم في التطبيق */
export const __isStandaloneIos = isStandaloneIos
