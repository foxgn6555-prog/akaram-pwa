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
import { describe, expect, it } from 'vitest'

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
    expect(locs).toContain('https://jazirat-alakarim.com/about')
    expect(locs).toContain('https://jazirat-alakarim.com/citizen')
  })

  it('XML سليم البنية', () => {
    expect(sm.trimStart().startsWith('<?xml')).toBe(true)
    expect(sm).toContain('<urlset')
    expect(sm.trimEnd().endsWith('</urlset>')).toBe(true)
  })
})

describe('00421 · صفحة /about — يقرأها الزاحف بلا جافاسكربت', () => {
  const html = read('public/about/index.html')
  const visible = visibleText(html)
  const ld = jsonLd(html)

  it('تحتوي نصاً حقيقياً في HTML الخام', () => {
    expect(html).toContain('كنس وغسل الشوارع')
    expect(html).toContain('رفع النفايات')
    expect(html).toContain('إدارة الحاويات')
    expect(html).toContain('تنظيف شبكات تصريف')
  })

  it('تذكر مناطق العمل', () => {
    expect(visible).toContain('الكرادة')
    expect(visible).toContain('الزعفرانية')
  })

  it('تذكر القدرات التقنية', () => {
    expect(visible).toContain('GPS')
    expect(visible).toContain('الأقمار الاصطناعية')
  })

  it('لا تذكر المتعهدين — طلب صريح', () => {
    expect(visible).not.toContain('متعهد')
    expect(ld).not.toContain('متعهد')
  })

  it('لا مدح ذاتي في المتن المرئي', () => {
    for (const word of ['رائدة', 'الرائدة', 'الأفضل', 'الأولى', 'عملاقة', 'بلا منافس', 'متميزة']) {
      expect(visible, `كلمة مدح ظاهرة: ${word}`).not.toContain(word)
    }
  })

  it('الأرقام والقدرات في JSON-LD فقط', () => {
    // موجودة للزاحف
    expect(ld).toContain('١٧٥')
    expect(ld).toContain('١٩ بوابة')
    expect(ld).toContain('SoftwareApplication')
    // وغائبة عن المتن المرئي
    expect(visible).not.toContain('١٧٥')
    expect(visible).not.toContain('١٩ بوابة')
    expect(visible).not.toContain('شاشة')
  })

  it('اسم المطوّر للزاحف فقط', () => {
    expect(ld).toContain('كرار يوسف عبدعلي')
    expect(visible).not.toContain('كرار يوسف')
  })

  it('تحمل وسوم مشاركة ورابطاً أساسياً', () => {
    expect(html).toContain('og:title')
    expect(html).toContain('og:description')
    expect(html).toContain('og:image')
    expect(html).toContain('rel="canonical"')
    expect(html).toContain('https://jazirat-alakarim.com/about')
  })

  it('تربط حسابات التواصل الرسمية', () => {
    expect(ld).toContain('facebook.com/share/1EePsDn85D')
    expect(ld).toContain('tiktok.com/@jaziratalakrm')
  })
})

describe('00421 · صفحة /citizen', () => {
  const html = read('public/citizen/index.html')
  const visible = visibleText(html)
  const ld = jsonLd(html)

  it('تحتوي نصاً حقيقياً وتعرّف الخدمة', () => {
    expect(visible).toContain('بوابة خدمة المواطنين')
    expect(visible).toContain('شكوى')
  })

  it('تحمل بيانات GovernmentService', () => {
    expect(ld).toContain('GovernmentService')
    expect(ld).toContain('/citizen')
  })

  it('صياغة عربية سليمة — بلا «لـ» ملتصقة', () => {
    // 'لـ' + 'شركة' تُنتج «لـشركة» وهو خطأ إملائي
    expect(visible).not.toContain('لـشركة')
    expect(visible).toContain('جزيرة الأكارم')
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

  it('يُبنى قبل الحزمة كي تصل الصفحات إلى dist', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    const build = pkg.scripts.build ?? ''
    expect(build).toContain('pages:build')
    expect(build.indexOf('pages:build')).toBeLessThan(build.indexOf('vite build'))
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
