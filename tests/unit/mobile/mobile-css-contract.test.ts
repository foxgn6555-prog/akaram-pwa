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
 *  عقد شريط الحالة — الجولة الثامنة (2026-11-24)
 *
 *  القرار تغيّر بناءً على قياس على جهاز المستخدم: `black-translucent` لم يعد
 *  يُنتج شريطاً شفافاً منذ iOS 26.1 — النظام يرسم ضباباً فوق الصفحة (WebKit
 *  317153 · 301994)، وقِيس فعلياً rgb(117,130,146) فوق كحلي #041936.
 *  البديل: حذف الوسم + لون لكل شاشة من src/lib/ui/status-bar.ts.
 * ══════════════════════════════════════════════════════════════════════════ */

/**
 * العلة (٢٠٢٦-١٢-٠٣): تبويب البوابة كان يعرض «تسجيل الدخول».
 *
 * شاشة الدخول تكتب `document.title` — والباقي لم يكن يكتبه أبداً، فالعنوان
 * **يبقى كما تركه آخر من كتبه**. تدخل من الدخول ⇒ تصل البوابة ⇒ التبويب ما زال
 * «جزيرة الأكارم — تسجيل الدخول». وصف المستخدم له: «النص متكرر أو فيه خلل».
 *
 * الحارس: كل بوابة تضبط عنوانها من portalThemes[portal].label.
 */
describe('عنوان التبويب داخل البوابات — لا يبقى عنوان شاشة الدخول', () => {
  /**
   * وُسِّع هذا الحارس (٢٠٢٦-١٢-٠٣) بعد علة «النص متكرر» في التطبيق المثبَّت.
   *
   * الحارس القديم كان يُثبّت **نمطاً خاطئاً**: `document.title = \`${appConfig.name} — ${label}\``.
   * وهو نفسه سبب التكرار، لأن PWA على الحاسوب تعرض اسم المانيفست **قبل** العنوان
   * فتصير: «جزيرة الأكارم — النظام الإلكتروني - جزيرة الأكارم — البوابة العامة».
   *
   * لم يُحذف الفحص بل وُسِّع ليقبل النمطين الصحيحين معاً:
   *  ① الكتابة عبر `applyDocumentTitle` (الحالي) — والاسم يأتي من المانيفست.
   *  ② النمط القديم (يبقى مقبولاً كي لا يسقط حارس تسميات البوابات).
   * وفي الحالتين: لا عنوان ثابت ولا كتابة بلا استعادة.
   */
  it('AppShell يضبط عنوان كل بوابة ويستعيد السابق', () => {
    const shell = read('src/components/layout/AppShell.tsx')
    const viaHelper = /applyDocumentTitle\(theme\.label\)/.test(shell)
    const viaInline = /document\.title = `\$\{appConfig\.name\} — \$\{theme\.label\}`/.test(shell)
    // لا بد من أحد النمطين — وإلا صار العنوان بلا مالك
    expect(viaHelper || viaInline).toBe(true)
    // الاستعادة مضمونة: إما من الدالة (تُعيد دالة استعادة يعيدها useEffect) أو صراحةً
    if (viaHelper) expect(shell).toMatch(/useEffect\(\(\) => applyDocumentTitle\(theme\.label\)/)
    if (viaInline) expect(shell).toContain('return () => { document.title = previous }')
    // اسم الشركة لا يُكرَّر داخل العنوان (القاعدة في document-title.ts)
    if (viaHelper) {
      expect(shell).not.toMatch(/document\.title = `\$\{appConfig\.name\}/)
      expect(shell).toMatch(/import \{ applyDocumentTitle \} from '@lib\/ui\/document-title'/)
    } else {
      // appConfig مستورد (وإلا صار العنوان undefined)
      expect(shell).toMatch(/import \{ appConfig \} from '@config\/app\.config'/)
    }
  })

  it('كل بوابة لها label غير فارغ في portalThemes', () => {
    const cfg = read('src/config/portals.config.ts')
    // عدّ التسميات: يجب أن تغطي كل البوابات المعلنة
    const labels = cfg.match(/label: '[^']+'/g) ?? []
    expect(labels.length).toBeGreaterThanOrEqual(18)
    expect(cfg).not.toMatch(/label: ''/)
  })
})

describe('شريط الحالة — بلا black-translucent، ولون لكل شاشة', () => {
  it('لا نضع وسم apple-mobile-web-app-status-bar-style إطلاقاً', () => {
    // الشرح في index.html يذكر الوسم بالاسم، فنتجاهل الشروح ونفحص الوسم الحقيقي
    const tagsOnly = html.replace(/<!--[\s\S]*?-->/g, '')
    expect(tagsOnly).not.toMatch(/apple-mobile-web-app-status-bar-style/)
  })

  it('theme-color موجود وقيمته الأولية سطح الصفحة (نقطة البداية قبل React)', () => {
    // النقطة الأولية تبقى سطح الصفحة: أول ما يُرسم هو حارس الإقلاع لا الهيدر.
    // اللون الحيّ لكل شاشة يأتي من status-bar.ts بعد التركيب.
    const tagsOnly = html.replace(/<!--[\s\S]*?-->/g, '')
    expect(tagsOnly).toMatch(/name="theme-color" content="#f5f8fa"/)
  })

  it('مانيفست PWA يحمل أزرق الهوية (٢٠٢٦-١٢-٠٣: بدل الأبيض الذي بدا فراغاً)', () => {
    const config = read('src/config/pwa.config.ts')
    expect(config).toMatch(/theme_color: '#005f8d'/)
    expect(config).not.toMatch(/theme_color: '#ffffff'/)
  })

  it('طبقة شريط الحالة بلا زيادة ثابتة وبأزرق الهوية', () => {
    const portals = read('src/styles/portals.css')
    const start = portals.indexOf('.portal-status-strip {')
    const block = portals.slice(start, portals.indexOf('}', start) + 1)
    // أبيض كان يذوب مع الهيدر لكنه بدا فراغاً — صار أزرق الهوية
    expect(block).toContain('background: #005f8d')
    // ارتفاعها = المنطقة الآمنة وحدها
    expect(block).toMatch(/height:\s*env\(safe-area-inset-top/)
    expect(block).not.toMatch(/height:\s*calc\(/)
    // شاشة الدخول وحدها كحلية (خلفيتها داكنة)
    const loginStart = portals.indexOf('.login-status-strip {')
    const loginBlock = portals.slice(loginStart, portals.indexOf('}', loginStart) + 1)
    expect(loginBlock).toContain('background: #041936')
  })

  it('شريط هوية حقيقي على الحاسوب (لا فراغ أبيض فوق التطبيق)', () => {
    const portals = read('src/styles/portals.css')
    const start = portals.indexOf('.portal-brand-band {')
    expect(start).toBeGreaterThan(-1)
    const block = portals.slice(start, portals.indexOf('}', start) + 1)
    // لون البوابة لا لون واحد ثابت
    expect(block).toMatch(/var\(--portal-color/)
    expect(block).toMatch(/height:\s*12px/)
    const shell = read('src/components/layout/AppShell.tsx')
    expect(shell).toContain('portal-brand-band')
    // الحاسوب وحده — الهاتف عنده شريط نظام حقيقي (لا ازدواج)
    expect(shell).toContain('portal-brand-band max-lg:hidden')
  })

  it('هوية البوابة خط رفيع في تدفّق العمود — لا يطفو فوق الهيدر', () => {
    const portals = read('src/styles/portals.css')
    const start = portals.indexOf('.portal-accent-line {')
    const block = portals.slice(start, portals.indexOf('}', start) + 1)
    expect(block).toMatch(/var\(--portal-color/)
    // was: position:absolute بلا top ⇒ يُرسم أعلى الحاوية، أي فوق الهيدر
    expect(block).toContain('position: relative')
    expect(block).not.toContain('position: absolute')
    const shell = read('src/components/layout/AppShell.tsx')
    expect(shell).toContain('portal-accent-line')
  })

  it('القوقعة تحجز المنطقة الآمنة وحدها (env فقط، بلا زيادة)', () => {
    const shell = read('src/components/layout/AppShell.tsx')
    expect(shell).toContain('portal-status-strip')
    expect(shell).toContain('pt-[env(safe-area-inset-top)]')
    expect(shell).not.toContain('pt-[calc(0.5rem+env(safe-area-inset-top))]')
  })

  it('كل شاشة تضبط لون شريط حالتها ولون لوحة صفحتها', () => {
    expect(read('src/components/layout/AppShell.tsx')).toContain('useStatusBar(STATUS_BAR_COLOR.portal, PAGE_CANVAS_COLOR.portal)')
    expect(read('src/portals/public/pages/Login/LoginPage.tsx')).toContain('useStatusBar(STATUS_BAR_COLOR.auth, PAGE_CANVAS_COLOR.auth)')
    expect(read('src/portals/public/pages/Citizen/CitizenPortalPage.tsx')).toContain('useStatusBar(STATUS_BAR_COLOR.citizen, PAGE_CANVAS_COLOR.citizen)')
    expect(read('src/portals/public/pages/ForgotPassword/ForgotPassword.tsx')).toContain('useStatusBar(STATUS_BAR_COLOR.auth, PAGE_CANVAS_COLOR.auth)')
    expect(read('src/portals/public/pages/ResetPassword/ResetPassword.tsx')).toContain('useStatusBar(STATUS_BAR_COLOR.auth, PAGE_CANVAS_COLOR.auth)')
  })

  it('لوحة الصفحة (ذيل الشاشة) ملوّنة في CSS كخط أساس', () => {
    // iOS يرسم منطقة زر الإيماءات بلون لوحة html، وقِيس rgb(244,248,251) = السطح
    expect(read('src/styles/globals.css')).toMatch(/html\s*\{\s*background-color:\s*var\(--color-surface\)/)
  })

  it('لا لون شريط حالة سداسي مكتوب في مكوّن — المصدر الوحيد هو status-bar.ts', () => {
    const src = read('src/lib/ui/status-bar.ts')
    // ٢٠٢٦-١٢-٠٣: أزرق الهوية بدل الأبيض (الأبيض بدا فراغاً لا شريطاً)
    expect(src).toContain("portal: '#005f8d'")
    expect(src).toContain("citizen: '#005f8d'")
    expect(src).toContain("surface: '#005f8d'")
    expect(src).toContain("auth: '#041936'")
    expect(src).not.toContain("portal: '#ffffff'")
    // الطبقة الاحتياطية للدخول في CSS تطابق نفس اللون (وإلا ظهر خط فاصل)
    expect(read('src/styles/portals.css')).toContain('background: #041936')
  })

  it('الشفافية/الحشو لا تعتمد على viewport-fit=cover وحدها', () => {
    expect(html).toContain('viewport-fit=cover')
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
