/**
 * عنوان التبويب/النافذة — **مكان واحد** لكل المنظومة.
 *
 * ══ العلة التي أصلحها (٢٠٢٦-١٢-٠٣) ══
 * كان كل ملف يكتب العنوان بنفسه، وكلها تبدأ بـ«جزيرة الأكارم»:
 *
 *   LoginPage   → 'جزيرة الأكارم — تسجيل الدخول'
 *   AppShell    → `${appConfig.name} — ${theme.label}`   (يبدأ أيضاً بجزيرة الأكارم)
 *
 * ثم إن **تطبيق PWA المثبَّت على الحاسوب يعرض اسم التطبيق (من المانيفست) قبل
 * عنوان الصفحة**. والمانيفست اسمه `جزيرة الأكارم — النظام الإلكتروني`. فتصير النافذة:
 *
 *   جزيرة الأكارم — النظام الإلكتروني - جزيرة الأكارم — تسجيل الدخول
 *   └──────── من المانيفست ────────┘   └──── من document.title ────┘
 *
 * وصف المستخدم لهذا: «النص متكرر أو فيه خلل» — وهو وصف دقيق.
 *
 * ══ القاعدة ══
 * `document.title` يحمل **الجزء المميّز فقط**: الشاشة أو البوابة. اسم الشركة
 * يأتي من المانيفست (PWA) أو يُضاف تلقائياً في التبويب العادي عبر
 * `APP_NAME_SUFFIX`. لا نكرّر الاسم أبداً في العنوان نفسه.
 *
 *   تسجيل الدخول · البوابة العامة · تقرير مسار انطلاقية
 */

/** اسم الشركة كما هو في المانيفست — للمقارنة والتوثيق، لا للتكرار في العنوان */
export const APP_TITLE_BRAND = 'جزيرة الأكارم'

/**
 * يضيف اسم الشركة للعنوان — **فقط إن لم يكن موجوداً**.
 * يستخدمه التبويب العادي (غير المثبَّت) حيث لا مانيفست يضيف الاسم.
 */
export function withBrand(pageTitle: string): string {
  const t = pageTitle.trim()
  if (!t) return APP_TITLE_BRAND
  if (t.includes(APP_TITLE_BRAND)) return t
  return `${t} — ${APP_TITLE_BRAND}`
}

/**
 * هل نعمل كتطبيق مثبَّت؟ حينها اسم التطبيق يُعرض تلقائياً بجانب عنوان الصفحة،
 * فإضافة الاسم إلى `document.title` تُنتج تكراراً مرئياً.
 */
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const nav = window.navigator as Navigator & { standalone?: boolean }
    if (nav.standalone === true) return true
    return window.matchMedia?.('(display-mode: standalone)').matches === true
  } catch {
    return false
  }
}

/**
 * العنوان النهائي الذي يُكتب في `document.title`.
 *
 * · تطبيق مثبَّت  ⇒ الجزء المميّز وحده (المانيفست يتكفّل بالاسم).
 * · تبويب عادي    ⇒ الجزء المميّز + الاسم (بلا تكرار إن كان موجوداً أصلاً).
 *
 * **مفردة واحدة اسم التطبيق ليست مكرّرة في الحالتين.**
 */
export function documentTitleFor(pageTitle: string): string {
  return isStandaloneDisplay() ? pageTitle.trim() : withBrand(pageTitle)
}

/**
 * يضبط `document.title` ويُعيد دالة استعادة — يُستخدم داخل `useEffect`.
 * الشاشة التي تغادر تستعيد عنوان ما قبلها فلا يتسرّب عنوان بين الشاشات.
 */
export function applyDocumentTitle(pageTitle: string): () => void {
  if (typeof document === 'undefined') return () => {}
  const previous = document.title
  document.title = documentTitleFor(pageTitle)
  return () => {
    document.title = previous
  }
}
