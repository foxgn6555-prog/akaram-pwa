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

/** ألوان شريط الحالة المعتمدة — لا تكتب لوناً سداسياً في أي مكوّن آخر. */
export const STATUS_BAR_COLOR = {
  /** بوابات المحتوى: هيدر أبيض */
  portal: '#ffffff',
  /** شاشة الدخول والاستعادة (خلفية كحلية `#041936`) */
  auth: '#041936',
  /** بوابة المواطن: رأس أبيض */
  citizen: '#ffffff',
  /** صفحات عامة فخلفيتها `bg-surface` (#f5f8fa) */
  surface: '#f5f8fa',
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
