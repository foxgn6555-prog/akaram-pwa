/**
 * 00411 — تحقّق بصري حقيقي: زونات المنصة ≠ زونات المزوّد، على الخريطة نفسها.
 *
 * ## لماذا اختبار متصفح
 * اختبارات jsdom تُبدّل `react-leaflet` بمكوّنات وهمية، فلا تُثبت شيئاً عن
 * **الشكل** — وقد يمرّ اختبار والعطل البصري قائم. هنا نرسم Leaflet الحقيقي
 * ونقرأ أنماطه المحسوبة من الـDOM:
 *   · زون المنصة: خط صلب (`stroke-dasharray` غائب أو `none`) مع تعبئة
 *   · زون المزوّد: `stroke-dasharray="6 5"` وبلا تعبئة
 *
 * تستعمل صفحة الهيكل (`/zones-preview`) التي تُركّب `GbsMap` ببيانات ثابتة،
 * فلا تحتاج شبكة ولا تسجيل دخول.
 */
import { expect, test } from '@playwright/test'

const PREVIEW = '/zones-preview'

test.describe('00411 — فصل زونات المزوّد عن قواطع المنصة', () => {
  test('الخريطة لا ترسم إلا قواطع المنصة افتراضياً', async ({ page }) => {
    await page.goto(PREVIEW)
    const paths = page.locator('path.zone-layer')
    await expect(paths).toHaveCount(2)
    await expect(page.locator('path.zone-layer--provider')).toHaveCount(0)
  })

  test('زون المزوّد عند إظهاره متقطّع وبلا تعبئة — لا يُشتبه بقاطع', async ({ page }) => {
    await page.goto(PREVIEW)
    await page.getByTestId('gbs-provider-zones').click()

    const providerPath = page.locator('path.zone-layer--provider')
    await expect(providerPath).toHaveCount(1)

    const style = await providerPath.evaluate((el) => {
      const cs = getComputedStyle(el as SVGElement)
      return {
        dash: cs.strokeDasharray,
        fillOpacity: cs.fillOpacity,
        stroke: cs.stroke,
      }
    })
    expect(style.dash).not.toBe('none')
    // المتصفح يُسلسل `stroke-dasharray` بفواصل: "6, 5" — نطبّعها قبل المقارنة
    expect(style.dash.replace(/px/g, '').replace(/,\s*/g, ' ').trim()).toBe('6 5')
    expect(Number(style.fillOpacity)).toBe(0)
  })

  test('قاطع المنصة صلب ومعبّأ', async ({ page }) => {
    await page.goto(PREVIEW)
    const platformPath = page.locator('path.zone-layer--platform').first()
    const style = await platformPath.evaluate((el) => {
      const cs = getComputedStyle(el as SVGElement)
      // `cs.strokeWidth` ليس معرّفاً على SVGGraphicsElement في webkit ⇒ NaN.
      // السمة نفسها موثوقة في كل المتصفحات.
      return {
        dash: cs.strokeDasharray,
        fillOpacity: Number(cs.fillOpacity),
        strokeWidth: Number((el as Element).getAttribute('stroke-width')),
      }
    })
    expect(['none', '', '0px']).toContain(style.dash)
    expect(style.fillOpacity).toBeGreaterThan(0)
    expect(style.strokeWidth).toBeGreaterThan(2)
  })

  test('المفتاح يعرض العدد المخفيّ ويعود للنص الأصلي', async ({ page }) => {
    await page.goto(PREVIEW)
    const toggle = page.getByTestId('gbs-provider-zones')
    await expect(toggle).toContainText('إظهار زونات المزوّد')
    await expect(toggle).toContainText('1')
    await toggle.click()
    await expect(toggle).toContainText('إخفاء زونات المزوّد')
    await expect(page.locator('path.zone-layer')).toHaveCount(3)
  })

  /**
   * كان الزر **مرئياً وغير قابل للنقر**: وسيلة الحالات (`left-3 top-3`) ابتلعت
   * نقرة شريط الأدوات (`right-3 top-3`) عندما التفّ الأخير على شاشة الهاتف.
   * هذا الاختبار يتحقق أن كل زر في الشريط **يستقبل** النقر فعلاً — عطل لا
   * يُمسكه أي اختبار DOM وهمي.
   */
  test('كل أزرار شريط الخريطة قابلة للنقر على عرض الهاتف', async ({ page }) => {
    await page.goto(PREVIEW)
    const ids = ['gbs-provider-zones', 'gbs-toggle-zones', 'gbs-map-fullscreen', 'gbs-map-theme']
    for (const id of ids) {
      const box = await page.getByTestId(id).boundingBox()
      expect(box, `${id} له موضع`).not.toBeNull()
      const hit = await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y)
          return el ? el.closest('[data-testid]')?.getAttribute('data-testid') ?? el.tagName : null
        },
        { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
      )
      expect(hit, `${id} يستقبل النقر (لا يغطّيه شيء)`).toBe(id)
    }
  })

  test('إطفاء طبقة الزونات يخفي الصنفين', async ({ page }) => {
    await page.goto(PREVIEW)
    await page.getByTestId('gbs-provider-zones').click()
    await expect(page.locator('path.zone-layer')).toHaveCount(3)
    await page.getByTestId('gbs-toggle-zones').click()
    // الانتظار على العدد لا على `expect` اللحظي: إزالة مسارات Leaflet تمرّ بدورة إعادة رسم
    await expect.poll(async () => page.locator('path.zone-layer').count()).toBe(0)
  })
})
