/**
 * المصدر الوحيد لبيانات التعريف بالشركة التي يقرأها الزاحف.
 *
 * ── لماذا ملف .mjs لا JSON ثابت؟ ──────────────────────────────────────────
 * نفس البيانات تُستهلك في مكانين: صفحة /about المبنية مسبقاً، ووسوم
 * المشاركة في index.html. لو كُتبت مرتين لاختلفتا يوماً ما.
 *
 * ── لماذا لا تظهر على الشاشة؟ ────────────────────────────────────────────
 * كل ما هنا يذهب إلى <script type="application/ld+json"> الذي لا يرسمه
 * المتصفح إطلاقاً، أو إلى <meta property="og:*"> التي تُقرأ عند مشاركة
 * الرابط فقط. لا يظهر منه حرف واحد على أي شاشة داخل النظام.
 *
 * ── لماذا بلا مدح ذاتي؟ ─────────────────────────────────────────────────
 * «الرائدة» و«الأفضل» تُقرأ كإعلان فتُهمَل. «كنس وغسل الشوارع بالتعاون مع
 * أمانة بغداد» حقيقة قابلة للتحقق — وهي الأقوى في الفهرسة وفي الانطباع.
 */

export const ORG = {
  name: 'شركة جزيرة الأكارم',
  shortName: 'جزيرة الأكارم',
  url: 'https://jazirat-alakarim.com',
  logo: 'https://jazirat-alakarim.com/icons/icon-512.png',
  email: 'alakaremm11@gmail.com',
  phone: '+9647723932386',
  phoneLocal: '07723932386',
  founder: 'كرار يوسف عبدعلي',
  city: 'بغداد، العراق',
  areas: ['الكرادة', 'الزعفرانية'],
  facebook: 'https://www.facebook.com/share/1EePsDn85D/',
  tiktok: 'https://www.tiktok.com/@jaziratalakrm',
}

/** الوصف الطويل — للبيانات المنظّمة وصفحة التعريف */
export const DESCRIPTION =
  'شركة عراقية متخصصة في الخدمات البلدية وإدارة النفايات، تعمل بالتعاون مع أمانة بغداد ' +
  'في تنفيذ حملات كنس وغسل الشوارع، ورفع النفايات وإزالة المشوهات البصرية، وإدارة حاويات ' +
  'النفايات وتوزيعها، وتنظيف شبكات تصريف مياه الأمطار. ' +
  'من أوائل الشركات في القطاع التي طبّقت أنظمة أتمتة العمليات الميدانية، عبر منصة ' +
  'إلكترونية متكاملة تعتمد على تتبّع المركبات عبر GPS والأقمار الاصطناعية لمراقبة ' +
  'تغطية المواقع لحظياً، وتخطيط المسارات والمناطق الجغرافية، ومتابعة تنفيذ الأعمال ' +
  'ميدانياً، إلى جانب بوابة إلكترونية لاستقبال شكاوى المواطنين ومتابعتها.'

/** وصف مختصر — للـmeta description (يظهر في نتيجة البحث، بحدود ١٦٠ حرفاً) */
export const DESCRIPTION_SHORT =
  'شركة جزيرة الأكارم — خدمات بلدية متكاملة في بغداد: كنس وغسل الشوارع، رفع النفايات، ' +
  'إدارة الحاويات، وتنظيف شبكات الأمطار بالتعاون مع أمانة بغداد.'

/**
 * القدرات التقنية — تذهب إلى JSON-LD فقط (تُقرأ ولا تُرسم).
 * الأرقام هنا مقيسة من الشجرة نفسها، لا مُقدَّرة: ١٩ بوابة وظيفية · ١٧٥ شاشة.
 * لا تُكتب هذه الأرقام في أي نص مرئي — الطلب الصريح: لا مدح ذاتي على الشاشة.
 */
export const CAPABILITIES = [
  'تتبّع المركبات لحظياً عبر GPS',
  'استخدام صور الأقمار الاصطناعية لمراقبة تغطية المواقع',
  'تخطيط المسارات وتحليل المناطق الجغرافية',
  'متابعة تنفيذ الأعمال الميدانية آنياً',
  'لوحات مؤشرات وتقارير تشغيلية',
  'إدارة الحاويات وتوزيعها',
  'أتمتة العمليات الميدانية والإدارية',
  'بوابة إلكترونية لشكاوى المواطنين',
]

/** مقاييس المنصة — للزاحف فقط */
export const PLATFORM_METRICS = {
  portals: 19,
  screens: 175,
  description:
    'منصة إلكترونية متكاملة تضم ١٩ بوابة وظيفية وأكثر من ١٧٥ شاشة تشغيلية وإدارية، ' +
    'تغطي العمليات الميدانية والموارد البشرية والمالية والصيانة والتقارير، مع تتبّع ' +
    'الأسطول عبر GPS والأقمار الاصطناعية وبوابة مستقلة لشكاوى المواطنين.',
}

export const SERVICES = [
  { name: 'كنس وغسل الشوارع', detail: 'حملات منتظمة تشمل الأحياء والشوارع الرئيسية' },
  { name: 'رفع النفايات', detail: 'جمع ونقل النفايات وإزالة المشوهات البصرية' },
  { name: 'إدارة الحاويات', detail: 'توزيع الحاويات الجديدة واستبدال التالفة منها' },
  { name: 'تنظيف شبكات تصريف الأمطار', detail: 'تنظيف وصيانة شبكات تصريف مياه الأمطار' },
]

/** JSON-LD للشركة — يُقرأ ولا يُرى */
export const organizationLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${ORG.url}/#organization`,
  name: ORG.name,
  alternateName: ORG.shortName,
  url: ORG.url,
  logo: ORG.logo,
  description: DESCRIPTION,
  foundingLocation: { '@type': 'Place', name: ORG.city },
  areaServed: ORG.areas.map((name) => ({ '@type': 'Place', name })),
  knowsAbout: CAPABILITIES,
  slogan: 'أتمتة العمليات البلدية الميدانية',
  subjectOf: {
    '@type': 'SoftwareApplication',
    name: 'المنصة الإلكترونية لشركة جزيرة الأكارم',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    description: PLATFORM_METRICS.description,
    featureList: CAPABILITIES,
    author: { '@type': 'Person', name: ORG.founder },
  },
  founder: { '@type': 'Person', name: ORG.founder },
  telephone: ORG.phone,
  email: ORG.email,
  sameAs: [ORG.facebook, ORG.tiktok],
  hasOfferCatalog: {
    '@type': 'OfferCatalog',
    name: 'الخدمات البلدية',
    itemListElement: SERVICES.map((s) => ({
      '@type': 'Offer',
      itemOffered: { '@type': 'Service', name: s.name },
    })),
  },
})

/** JSON-LD لبوابة المواطنين — يُقرأ ولا يُرى */
export const citizenServiceLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'GovernmentService',
  name: 'بوابة خدمة المواطنين — جزيرة الأكارم',
  serviceType: 'استقبال شكاوى المواطنين ومتابعتها',
  provider: { '@id': `${ORG.url}/#organization` },
  areaServed: ORG.areas,
  availableChannel: {
    '@type': 'ServiceChannel',
    serviceUrl: `${ORG.url}/citizen`,
    availableLanguage: 'ar',
  },
})
