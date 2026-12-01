/**
 * عقد CSS/HTML للجوال — يمنع رجوع الأعطال التي أُصلحت:
 *  · تكبير iOS التلقائي عند التركيز (حقل < 16px)
 *  · date inputs مقلوبة في RTL
 *  · حجب التكبير اليدوي (user-scalable=no)
 *  · غياب شاشات بدء iOS (وميض أبيض)
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8')
const css = read('src/styles/globals.css')
const html = read('index.html')

describe('منع تكبير iOS التلقائي', () => {
  it('الحقول النصية 16px على الأجهزة اللمسية', () => {
    expect(css).toMatch(/@media \(pointer:\s*coarse\)/)
    const block = css.slice(css.indexOf('@media (pointer: coarse)'))
    expect(block).toContain('font-size: 16px')
    expect(block).toMatch(/input:not\(\[type='checkbox'\]\)/)
    expect(block).toContain('select')
    expect(block).toContain('textarea')
  })

  it('لا يُكبَّر الخط تلقائياً عند التدوير', () => {
    expect(css).toContain('-webkit-text-size-adjust: 100%')
  })

  it('حقول التاريخ لا تُعرض مقلوبة في RTL', () => {
    expect(css).toMatch(/input\[type='date'\][\s\S]{0,300}direction:\s*ltr/)
    expect(css).toMatch(/input\[type='time'\][\s\S]{0,300}direction:\s*ltr/)
  })
})

describe('viewport', () => {
  it('التكبير اليدوي متاح (إمكانية الوصول)', () => {
    expect(html).not.toContain('user-scalable=no')
    expect(html).not.toContain('maximum-scale=1')
  })

  it('viewport-fit=cover باقٍ (شاشات notch)', () => {
    expect(html).toContain('viewport-fit=cover')
  })
})

describe('PWA على iOS', () => {
  it('توجد شاشات بدء (بدل الوميض الأبيض)', () => {
    const count = (html.match(/apple-touch-startup-image/g) ?? []).length
    expect(count).toBeGreaterThanOrEqual(6)
  })

  it('أيقونة اللمس موجودة', () => {
    expect(html).toContain('apple-touch-icon')
  })

  it('الوضع الكامل مفعّل', () => {
    expect(html).toContain('apple-mobile-web-app-capable')
  })

  it('كل ملفات شاشة البدء المُشار إليها موجودة فعلاً', () => {
    const hrefs = [...html.matchAll(/href="(\/splash\/[^"]+)"/g)].map((m) => m[1]!)
    expect(hrefs.length).toBeGreaterThanOrEqual(6)
    for (const href of hrefs) {
      expect(
        () => readFileSync(resolve(process.cwd(), `public${href}`)),
        `ملف مفقود: ${href}`,
      ).not.toThrow()
    }
  })
})

describe('عامل الخدمة والصور الموقّعة', () => {
  const sw = read('src/workers/sw.ts')

  it('الروابط الموقّعة تُستثنى من كاش الصور (token متغيّر + انتهاء صلاحية)', () => {
    expect(sw).toContain('/storage/v1/object/sign/')
  })

  it('مهلة الصور أطول من ٥ ثوانٍ (شبكات الهاتف)', () => {
    expect(sw).toMatch(/cacheName:\s*'images'[\s\S]{0,80}networkTimeoutSeconds:\s*(10|15|20)/)
  })

  it('بقية مسارات التخزين تبقى على تمرير شبكي خالص', () => {
    expect(sw).toContain("'/storage/v1'")
  })
})

/* ══════════════════════════════════════════════════════════════════════════
 *  عقد جولة الفحص الرابعة (2016-11-24) — شريط الحالة وثبات الشاشات
 *  كل بند هنا يقابل شكوى حقيقية من مستخدم iPhone، فلا يجوز أن يُحذف بصمت.
 * ══════════════════════════════════════════════════════════════════════════ */

describe('شريط الحالة على iOS — شفاف بلون البوابة', () => {
  it('الوسم هو black-translucent (القيمة الوحيدة التي تُزيل الشريط)', () => {
    expect(html).toMatch(/apple-mobile-web-app-status-bar-style"\s+content="black-translucent"/)
    // `default` كانت سبب الشريط الأبيض المعتم
    expect(html).not.toMatch(/apple-mobile-web-app-status-bar-style"\s+content="default"/)
  })

  it('الشفافية لا تعمل بلا viewport-fit=cover', () => {
    expect(html).toContain('viewport-fit=cover')
  })

  it('منطقة الساعة بيضاء كالهيدر (لا شريط بنفسجي/ملوّن بارز)', () => {
    const portals = read('src/styles/portals.css')
    expect(portals).toContain('.portal-status-strip')
    // الجولة السادسة: اللون كان `var(--portal-color)` فظهر شريط بنفسجي في بوابة IT
    // (‎--portal-color: #4f46e5) فوق الهيدر الأبيض. القرار: أبيض = أفضل تباين لساعة iOS.
    // نستثني الشروح (تذكر اللون القديم لتفسير سبب تغييره)
    const start = portals.indexOf('.portal-status-strip,')
    const block = portals.slice(start, portals.indexOf('}', start) + 1)
    expect(block).toContain('background: #ffffff')
    expect(block).not.toContain('var(--portal-color')
    // ارتفاعها يحترم المنطقة الآمنة
    expect(portals).toMatch(/\.portal-status-strip[\s\S]{0,300}env\(safe-area-inset-top/)
  })

  it('هوية البوابة تبقى ظاهرة كخط رفيع أسفل الهيدر', () => {
    const portals = read('src/styles/portals.css')
    expect(portals).toContain('.portal-accent-line')
    expect(portals).toMatch(/\.portal-accent-line[\s\S]{0,300}var\(--portal-color/)
    const shell = read('src/components/layout/AppShell.tsx')
    expect(shell).toContain('portal-accent-line')
  })

  it('الارتفاع بـ calc(base + env) لا env وحدها (الـinset قد تساوي 0)', () => {
    const portals = read('src/styles/portals.css')
    expect(portals).toMatch(/height:\s*calc\([^)]*\+\s*env\(safe-area-inset-top/)
  })

  it('القوقعة ترسم الطبقة وتحجز المساحة بـ calc كذلك', () => {
    const shell = read('src/components/layout/AppShell.tsx')
    expect(shell).toContain('portal-status-strip')
    expect(shell).toMatch(/pt-\[calc\([^\]]*env\(safe-area-inset-top\)/)
  })

  it('شاشة الدخول ترسم الطبقة أيضاً (لا بوابة عليها)', () => {
    const login = read('src/portals/public/pages/Login/LoginPage.tsx')
    expect(login).toContain('login-status-strip')
  })
})

describe('ثبات الشاشات على iOS — لا «مطّ» ولا سحب أفقي', () => {
  it('الجذر يستخدم overflow: clip (الوحيد الذي يمنع المطّ الزجاجي)', () => {
    expect(css).toMatch(/html,\s*body\s*\{[\s\S]{0,600}overflow:\s*clip/)
    expect(css).toMatch(/#root\s*\{[\s\S]{0,300}overflow:\s*clip/)
  })

  it('overscroll-behavior على الجذر نفسه (الممرِّر الفعلي على iPhone)', () => {
    expect(css).toMatch(/#root\s*\{[\s\S]{0,300}overscroll-behavior:\s*none/)
  })

  it('لا نضع touch-action على الجذر (كان سيمنع السحب الأفقي في الجداول)', () => {
    const rootBlock = css
      .slice(css.indexOf('#root {'), css.indexOf('/* ═══ تجاوب الموبايل'))
      .replace(/\/\*[\s\S]*?\*\//g, '') // الشروح تذكر touch-action لتفسّر سبب منعه
    expect(rootBlock).not.toContain('touch-action')
  })

  it('شاشة الدخول ثابتة: حاوية التمرير وحدها تتحرك', () => {
    const loginCss = read('src/portals/public/pages/Login/kyvzon-style/login.css')
    expect(loginCss).toContain('.ak-fixed-screen')
    expect(loginCss).toMatch(/\.ak-fixed-screen[\s\S]{0,400}overflow:\s*clip/)
    expect(loginCss).toMatch(/\.ak-scroll-area[\s\S]{0,400}overscroll-behavior:\s*contain/)
    // السحب الأفقي محجوب على الشاشتين، والرأسي يعمل
    expect(loginCss).toMatch(/\.ak-fixed-screen[\s\S]{0,400}touch-action:\s*pan-y/)
  })

  it('حارس إيماءة الرجوع موجود ومربوط بالجذر', () => {
    const app = read('src/App.tsx')
    expect(app).toContain('installIOSSwipeGuard')
    const guard = read('src/features/pwa/ios-swipe-guard.ts')
    expect(guard).toContain('pushState')
    expect(guard).toContain('popstate')
  })

  it('لا شاشة كاملة تستخدم min-h-screen (100vh يتجاوز شاشة iPhone)', () => {
    const files = [
      'src/components/feedback/ErrorBoundary.tsx',
      'src/components/feedback/LoadingSpinner.tsx',
      'src/portals/public/pages/Forbidden/ForbiddenPage.tsx',
      'src/portals/public/pages/NotFound/NotFoundPage.tsx',
      'src/portals/public/pages/ForgotPassword/ForgotPassword.tsx',
      'src/portals/public/pages/ResetPassword/ResetPassword.tsx',
    ]
    // نستثني أسطر التعليقات: التعليق نفسه يشرح لماذا مُنع `min-h-screen`
    for (const f of files) {
      const code = read(f)
        .split('\n')
        .filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*'))
        .join('\n')
      expect(code, `min-h-screen في ${f}`).not.toContain('min-h-screen')
    }
  })
})

describe('أيقونة Apple — لا شفافية (iOS يرسمها سوداء)', () => {
  it('apple-touch-icon.png بلا قناة ألفا (colorType 2 = RGB)', () => {
    const buf = readFileSync(resolve(process.cwd(), 'public/icons/apple-touch-icon.png'))
    // PNG: البايت 24 في IHDR هو colorType (0=gray,2=RGB,3=palette,4=GA,6=RGBA)
    expect(buf.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect(buf[25]).toBe(2)
  })

  it('المقاس 180×180 كما تتوقع iOS', () => {
    const buf = readFileSync(resolve(process.cwd(), 'public/icons/apple-touch-icon.png'))
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    expect(width).toBe(180)
    expect(height).toBe(180)
  })
})

/* ══════════════════════════════════════════════════════════════════════════
 *  الجولة السادسة — عطلان ظهرا في صور المستخدم على iPhone:
 *   ① شريط بنفسجي بارز أعلى الشاشة (بوابة IT)
 *   ② زر «الدعم الفني» العائم يغطي شريط التنقل السفلي
 * ══════════════════════════════════════════════════════════════════════════ */

describe('زر الدعم الفني العائم — لا يغطي شريط التنقل', () => {
  const fab = () => read('src/components/layout/SupportFab.tsx')
  const nav = () => read('src/components/layout/MobileBottomNav.tsx')

  it('المسافة السفلية ≥ ارتفاع الشريط (56px) + المنطقة الآمنة', () => {
    // 4rem = 64px > 56px (min-h-14) ⇒ لا تداخل
    expect(fab()).toContain("calc(4rem + 0.5rem + env(safe-area-inset-bottom))")
    // والشريط نفسه ارتفاعه 56px
    expect(nav()).toContain('min-h-14')
  })

  it('لا يعود الرقم القديم المشكِل (4.9rem كان 78px ويغطي صفّين)', () => {
    // نستثني الشروح: التعليق يذكر الرقم القديم ليشرح سبب الخطأ
    const code = fab().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toContain('4.9rem')
  })

  it('يختفي أثناء التمرير للأسفل فلا يحجب بطاقات المحتوى', () => {
    const src = fab()
    expect(src).toContain("addEventListener('scroll'")
    expect(src).toContain('setHidden')
    // ويعود تلقائياً بعد توقف التمرير
    expect(src).toContain('setTimeout(() => setHidden(false)')
  })

  it('يستمع لتمرير #app-main-content لا window وحده (هو الممرِّر الفعلي)', () => {
    expect(fab()).toContain("getElementById('app-main-content')")
  })
})
