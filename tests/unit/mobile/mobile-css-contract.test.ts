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
