/**
 * 00421 — الظهور في محركات البحث عبر الصفحات العامة.
 *
 * ── العطل المقيس على الإنتاج
 *   • robots.txt كان `Disallow: /` ⇒ لا فهرسة إطلاقاً.
 *   • التطبيق SPA: `/citizen` تُخدَم كـindex.html فارغ ⇒ الزاحف يرى صفر محتوى.
 *   • لا بيانات منظّمة ولا وسوم مشاركة.
 *   • المانيفست `start_url: '/'` ⇒ مواطن يثبّت التطبيق فيجد شاشة دخول موظفين.
 *
 * ── ما يحميه هذا الملف
 *   ١) robots يفتح الصفحتين العامتين فقط، ويُبقي كل شيء آخر محجوباً.
 *   ٢) الصفحتان تحويان نصاً حقيقياً في HTML الخام (لا JS).
 *   ٣) الأرقام والقدرات واسم المطوّر في JSON-LD فقط، لا في المتن المرئي.
 *   ٤) لا كلمات مدح ذاتي في المتن المرئي.
 *   ٥) مانيفست المواطن مستقل بنطاقه الصحيح.
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8')

/** المتن المرئي فقط — بلا سكربتات ولا أنماط */
const visibleText = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** كل JSON-LD في الصفحة */
const jsonLd = (html: string) =>
  [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]!)
    .join(' ')

describe('00421 · robots.txt', () => {
  const robots = read('public/robots.txt')

  it('يفتح البوابة العامة وصفحة التعريف فقط', () => {
    expect(robots).toContain('Allow: /citizen')
    expect(robots).toContain('Allow: /about')
  })

  it('يُبقي كل شيء آخر محجوباً', () => {
    expect(robots).toMatch(/^Disallow: \/$/m)
  })

  it('لا يفتح أي مسار محمي', () => {
    for (const portal of ['/ops-room', '/admin', '/it', '/hr', '/finance', '/login', '/deputy']) {
      expect(robots).not.toContain(`Allow: ${portal}`)
    }
  })

  it('يعلن الـsitemap على الدومين الصحيح', () => {
    expect(robots).toContain('https://jazirat-alakarim.com/sitemap.xml')
  })
})

describe('00421 · sitemap.xml', () => {
  const sm = read('public/sitemap.xml')

  it('يحتوي الصفحتين العامتين فقط', () => {
    const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
    expect(locs).toHaveLength(2)
    // 00424: سلاش أخير — هو العنوان النهائي بعد تحويل الخادم (about/index.html)
    expect(locs).toContain('https://jazirat-alakarim.com/about/')
    expect(locs).toContain('https://jazirat-alakarim.com/citizen/')
  })

  it('XML سليم البنية', () => {
    expect(sm.trimStart().startsWith('<?xml')).toBe(true)
    expect(sm).toContain('<urlset')
    expect(sm.trimEnd().endsWith('</urlset>')).toBe(true)
  })
})

describe('00421 · صفحة /about — يقرأها الزاحف بلا جافاسكربت', () => {
  // 00422: الصفحات تُبنى في dist بعد vite build — نقرأها من مجلد الاختبار المؤقت
  const html = () => readFileSync(join(buildDir, 'about/index.html'), 'utf8')
  const visible = () => visibleText(html())
  const ld = () => jsonLd(html())

  it('تحتوي نصاً حقيقياً في HTML الخام', () => {
    expect(html()).toContain('كنس وغسل الشوارع')
    expect(html()).toContain('رفع النفايات')
    expect(html()).toContain('إدارة الحاويات')
    expect(html()).toContain('تنظيف شبكات تصريف')
  })

  it('تذكر مناطق العمل', () => {
    expect(visible()).toContain('الكرادة')
    expect(visible()).toContain('الزعفرانية')
  })

  it('تذكر القدرات التقنية', () => {
    expect(visible()).toContain('GPS')
    expect(visible()).toContain('الأقمار الاصطناعية')
  })

  it('لا تذكر المتعهدين — طلب صريح', () => {
    expect(visible()).not.toContain('متعهد')
    expect(ld()).not.toContain('متعهد')
  })

  it('لا مدح ذاتي في المتن المرئي', () => {
    for (const word of ['رائدة', 'الرائدة', 'الأفضل', 'الأولى', 'عملاقة', 'بلا منافس', 'متميزة']) {
      expect(visible, `كلمة مدح ظاهرة: ${word}`).not.toContain(word)
    }
  })

  it('الأرقام والقدرات في JSON-LD فقط', () => {
    // موجودة للزاحف
    expect(ld()).toContain('١٧٥')
    expect(ld()).toContain('١٩ بوابة')
    expect(ld()).toContain('SoftwareApplication')
    // وغائبة عن المتن المرئي
    expect(visible()).not.toContain('١٧٥')
    expect(visible()).not.toContain('١٩ بوابة')
    expect(visible()).not.toContain('شاشة')
  })

  it('اسم المطوّر للزاحف فقط', () => {
    expect(ld()).toContain('كرار يوسف عبدعلي')
    expect(visible()).not.toContain('كرار يوسف')
  })

  it('تحمل وسوم مشاركة ورابطاً أساسياً', () => {
    expect(html()).toContain('og:title')
    expect(html()).toContain('og:description')
    expect(html()).toContain('og:image')
    expect(html()).toContain('rel="canonical"')
    expect(html()).toContain('https://jazirat-alakarim.com/about/')
  })

  it('تربط حسابات التواصل الرسمية', () => {
    expect(ld()).toContain('facebook.com/share/1EePsDn85D')
    expect(ld()).toContain('tiktok.com/@jaziratalakrm')
  })
})

/**
 * 00422 — الصفحات تُبنى الآن **بعد** `vite build` داخل dist/ (لأن الحقن يحتاج
 * أسماء الأصول المبصومة). وهذا يعني أن `npm test` — الذي يعمل على CI قبل
 * خطوة البناء — لا يجد dist/ إطلاقاً.
 *
 * لهذا يُشغَّل سكربت الحقن داخل beforeAll على قالب مصغّر يحاكي dist/index.html:
 * الاختبار يبقى صادقاً (يمرّ على نفس السكربت الإنتاجي) ويصير مستقلاً عن ترتيب
 * خطوات CI. ولو بقي يقرأ dist مباشرة لكان يعتمد على أثر خارجي غير مضمون.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

let buildDir = ''

beforeAll(() => {
  buildDir = mkdtempSync(join(tmpdir(), 'akaram-dist-'))
  // قالب مصغّر بنفس البنية التي ينتجها Vite: #root فارغ + مطالبات أصول مبصومة
  writeFileSync(
    join(buildDir, 'index.html'),
    [
      '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="UTF-8" />',
      '<meta name="description" content="وصف التطبيق الداخلي" />',
      '<title>عنوان التطبيق</title>',
      '<link rel="manifest" href="/manifest.webmanifest" />',
      '<script type="module" crossorigin src="/assets/index-AbCd1234.js"></script>',
      '<link rel="stylesheet" crossorigin href="/assets/index-AbCd1234.css">',
      '</head><body><div id="root"></div>',
      '<script src="/boot-watchdog.js"></script></body></html>',
    ].join('\n'),
  )
  execFileSync('npx', ['tsx', 'scripts/prerender-public-pages.mjs'], {
    cwd: root,
    env: { ...process.env, PRERENDER_DIST: buildDir },
    stdio: 'pipe',
  })
})

describe('00422 · صفحة /citizen — تطبيق حقيقي + نص للزاحف', () => {
  // كسولة: buildDir لا يُملأ إلا في beforeAll
  const html = () => readFileSync(join(buildDir, 'citizen/index.html'), 'utf8')
  const visible = () => visibleText(html())
  const ld = () => jsonLd(html())

  it('تُشغّل التطبيق فعلاً — لا صفحة نصية جامدة', () => {
    // سبب العطل: النسخة السابقة بلا سكربت ولا حاوية، فزر «تقديم شكوى» كان
    // ينقل إلى نفس الصفحة الجامدة. هذه الاختبارات تمنع تكراره.
    expect(html()).toContain('<div id="root">')
    expect(html()).toMatch(/src="\/assets\/index-[A-Za-z0-9_-]+\.js"/)
    expect(html()).toMatch(/href="\/assets\/index-[A-Za-z0-9_-]+\.css"/)
    expect(html()).toContain('/boot-watchdog.js')
  })

  it('تحقن نص الزاحف داخل #root فيستبدله React', () => {
    expect(html()).toContain('data-prerender="1"')
    expect(visible()).toContain('بوابة خدمة المواطنين')
    expect(visible()).toContain('مناطق الخدمة')
    // النص داخل الحاوية نفسها التي يفرّغها createRoot
    const h = html()
    const rt = h.slice(h.indexOf('<div id="root">'), h.indexOf('</div>', h.indexOf('data-prerender')))
    expect(rt).toContain('data-prerender')
  })

  it('تستخدم مانيفست المواطن لا مانيفست النظام', () => {
    expect(html()).toContain('rel="manifest" href="/manifest-citizen.webmanifest"')
    expect(html()).not.toContain('href="/manifest.webmanifest"')
  })

  it('تحمل بيانات GovernmentService', () => {
    expect(ld()).toContain('GovernmentService')
    expect(ld()).toContain('/citizen')
  })

  it('صياغة عربية سليمة — بلا «لـ» ملتصقة', () => {
    expect(visible()).not.toContain('لـشركة')
    expect(visible()).toContain('جزيرة الأكارم')
  })

  it('لا تذكر المتعهدين ولا تُظهر أرقاماً أو اسم المطوّر', () => {
    expect(visible()).not.toContain('متعهد')
    expect(ld()).not.toContain('متعهد')
    expect(visible()).not.toContain('كرار يوسف')
    expect(ld()).toContain('كرار يوسف عبدعلي')
    expect(visible()).not.toContain('١٧٥')
    expect(visible()).not.toContain('١٩ بوابة')
    expect(ld()).toContain('١٧٥')
  })
})

describe('00422 · صفحة /about — ثابتة مستقلة', () => {
  const html = () => readFileSync(join(buildDir, 'about/index.html'), 'utf8')

  it('لا تُحمّل التطبيق — الراوتر لا يعرف /about فكان سيُظهر 404', () => {
    const h = html()
    expect(h).not.toMatch(/src="\/assets\/index-[^"]*\.js"/)
    expect(h).not.toContain('<div id="root">')
    expect(h).toContain('<!doctype html>')
  })

  it('الرابط في بوابة المواطن وحدها — لا في شاشة دخول الموظفين', () => {
    // 00423: أُزيل من LoginPage بطلب صريح. شاشة الدخول للنظام الداخلي،
    // وصفحة التعريف تخصّ المواطن في بوابته.
    // 00424: السلاش الأخير مقصود — `/about` بلا سلاش يُنتج 301، والتحويل مع
    // Service Worker كان يُستبدل بقشرة التطبيق فتظهر شاشة دخول الموظفين.
    expect(read('src/portals/public/pages/Citizen/CitizenPortalPage.tsx')).toContain('href="/about/"')
    const login = read('src/portals/public/pages/Login/LoginPage.tsx')
    expect(login).not.toContain('href="/about"')
  })

  it('شاشة الدخول خالية من نصوص صفحة الشركة', () => {
    // كانت تحمل «من نحن» ثم أُزيلت. و«جزيرة الأكارم» تبقى في <h1> وحده —
    // tests/e2e/auth-flow.spec.ts يستخدم getByText('جزيرة الأكارم')، وأي عنصر
    // مرئي ثانٍ يحمل النص يخرق strict mode فيسقط E2E.
    const login = read('src/portals/public/pages/Login/LoginPage.tsx')
    expect(login).not.toContain('من نحن')
  })
})

describe('00421 · بيانات المنظمة المشتركة', () => {
  const src = read('src/config/organization.ts')

  it('مصدر واحد للحقيقة', () => {
    expect(src).toContain('https://jazirat-alakarim.com')
    expect(src).toContain('كرار يوسف عبدعلي')
  })

  it('يعلن القدرات التقنية', () => {
    expect(src).toContain('CAPABILITIES')
    expect(src).toContain('الأقمار الاصطناعية')
    expect(src).toContain('GPS')
  })

  it('يُبنى بعد الحزمة — الحقن يحتاج أسماء الأصول المبصومة', () => {
    // 00422: كان قبله فتصل أسماء أصول لا وجود لها في dist.
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    const build = pkg.scripts.build ?? ''
    expect(build).toContain('pages:build')
    expect(build.indexOf('vite build')).toBeLessThan(build.indexOf('pages:build'))
  })

  it('«المتعهدين» محذوفة من بيانات index.html أيضاً', () => {
    // 00421 حذفها من organization.ts وحده، فبقيت نسخة منفصلة في index.html.
    const idx = read('index.html')
    expect(idx).not.toContain('متعهد')
    expect(idx).toContain('الأقمار الاصطناعية')
  })
})

describe('00421 · تطبيق المواطن المستقل', () => {
  it('المانيفست موجود بنطاق /citizen', () => {
    const file = 'public/manifest-citizen.webmanifest'
    expect(existsSync(join(root, file))).toBe(true)
    const m = JSON.parse(read(file)) as Record<string, unknown>
    expect(m.start_url).toBe('/citizen')
    expect(m.scope).toBe('/citizen')
    expect(m.id).toBe('/citizen')
    expect(m.short_name).toBe('شكاوى')
  })

  it('لا يغيّر مانيفست النظام', () => {
    const cfg = read('src/config/pwa.config.ts')
    expect(cfg).toContain("start_url: '/'")
    expect(cfg).toContain("scope: '/'")
  })

  it('المكوّن يربط المانيفست ويفكّه عند المغادرة', () => {
    const c = read('src/portals/public/pages/Citizen/CitizenInstall.tsx')
    expect(c).toContain("document.head.appendChild(link)")
    expect(c).toContain('link.remove()')
    expect(c).toContain("rel = 'manifest'")
  })

  it('مربوط بصفحة المواطن فقط', () => {
    expect(read('src/portals/public/pages/Citizen/CitizenPortalPage.tsx')).toContain('<CitizenInstall />')
    // ولا يظهر في شل التطبيق (البوابات المحمية)
    expect(read('src/components/layout/AppShell.tsx')).not.toContain('CitizenInstall')
  })
})

describe('00423 · استقلال تثبيت بوابة المواطن', () => {
  it('لا تستمع على beforeinstallprompt — الحدث يُستهلك في main.tsx', () => {
    // main.tsx يشغّل installPwaListeners() قبل تركيب React، وهو يسمع الحدث
    // على window ويستهلكه في pwaStore. الحدث يُطلق **مرة واحدة**، فمستمع ثانٍ
    // هنا يخسر السباق غالباً ⇒ prompt يبقى null ⇒ زر التثبيت لا يظهر أبداً.
    const c = read('src/portals/public/pages/Citizen/CitizenInstall.tsx')
    expect(c).not.toContain("addEventListener('beforeinstallprompt'")
    expect(c).toContain('usePwaState')
    expect(c).toContain('promptInstall')
  })

  it('لا تعتمد على مفتاح localStorage منفصل عن حالة التثبيت', () => {
    const c = read('src/portals/public/pages/Citizen/CitizenInstall.tsx')
    // was: يقرأ matchMedia فقط ويتجاهل pwaStore.installed
    expect(c).toContain('installed')
  })

  it('تربط مانيفست المواطن وتفكّه عند المغادرة', () => {
    const c = read('src/portals/public/pages/Citizen/CitizenInstall.tsx')
    expect(c).toContain("link.rel = 'manifest'")
    expect(c).toContain('link.remove()')
  })

  it('قشرة SW لكل مسار — لا تطمس HTML صفحة أخرى', () => {
    const sw = read('src/workers/sw.ts')
    expect(sw).not.toContain('SHELL_KEY')
    expect(sw).toContain('shellKeyFor')
    // المفتاح مشتق من المسار، والبحث (query) ساقط كي لا يتضخّم الكاش
    expect(sw).toMatch(/__app_shell__\$\{url\.pathname\}/)
  })
})

describe('00423 · ثغرات الاعتماديات', () => {
  it('react-router نسخة غير مصابة', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
    const v = pkg.dependencies['react-router'] ?? ''
    // المصاب: 6.0.0 – 7.18.4 (proto pollution + DoS)
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.replace(/^[^0-9]*/, ''))
    expect(m, `صيغة غير متوقعة: ${v}`).toBeTruthy()
    const [maj, min, pat] = [Number(m![1]), Number(m![2]), Number(m![3])]
    const patched = maj > 7 || (maj === 7 && (min > 18 || (min === 18 && pat >= 4)))
    expect(patched, `react-router ${v} مصاب — المطلوب 7.18.4+`).toBe(true)
  })

  it('dompurify نسخة غير مصابة', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> }
    const v = pkg.dependencies['dompurify'] ?? ''
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.replace(/^[^0-9]*/, ''))
    expect(m, `صيغة غير متوقعة: ${v}`).toBeTruthy()
    const [maj, min] = [Number(m![1]), Number(m![2])]
    // المصاب: <=3.4.18 (SAFE_FOR_TEMPLATES bypass)
    expect(maj > 3 || (maj === 3 && min > 4), `dompurify ${v} مصاب`).toBe(true)
  })
})

describe('00424 · التحويل من /about إلى شاشة الدخول', () => {
  const sw = read('src/workers/sw.ts')

  it('التحويل (opaqueredirect) ليس فشلاً — يُعاد كما هو ولا يُخزَّن', () => {
    // طلبات التنقّل تستخدم redirect:'manual'، فتحويل 301 من /about إلى /about/
    // يعود opaqueredirect بـ ok=false وstatus=0. معالجته بـ«ليس ok ⇒ احتياط»
    // تُخفي **كل** تحويل في الموقع وتستبدله بقشرة التطبيق.
    expect(sw).toContain("fresh.type === 'opaqueredirect'")
    // يُعاد قبل فحص ok (وإلا لم يُنفَّذ أبداً — opaqueredirect له ok=false)
    const redirIdx = sw.indexOf("fresh.type === 'opaqueredirect'")
    const okIdx = sw.indexOf('if (fresh && fresh.ok)')
    expect(redirIdx).toBeGreaterThan(0)
    expect(okIdx).toBeGreaterThan(redirIdx)
    // ولا يُخزَّن: لا جسم له وهدف التحويل غير مرئي
    const putIdx = sw.indexOf('await cache.put(shellKey, fresh.clone())')
    expect(putIdx).toBeGreaterThan(okIdx)
  })

  it('الصفحات المبنية مسبقاً لا يبتلعها التقاط التنقّل', () => {
    // بدون هذا: قشرة التطبيق تُقدَّم مكان about/index.html ⇒ شاشة دخول الموظفين.
    expect(sw).toMatch(/\^\\\/\(about\|citizen\)/)
  })

  it('الروابط تستخدم السلاش الأخير فلا تحويل أصلاً', () => {
    expect(read('src/portals/public/pages/Citizen/CitizenPortalPage.tsx')).toContain('href="/about/"')
    const gen = read('scripts/prerender-public-pages.mjs')
    expect(gen).toContain('href="/citizen/"')
    // الـcanonical يطابق العنوان النهائي بعد التحويل
    expect(gen).toContain('${SITE}/about/')
    expect(gen).toContain('${SITE}/citizen/')
  })
})
