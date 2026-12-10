/**
 * حارس التحميل الأول — يمنع عودة `recharts` إلى modulepreload.
 *
 * العيب الأصلي: `manualChunks: { charts: ['recharts'] }` كان يجبر Rollup على
 * إصدار قطعة `charts` ووضعها في `index.html` كـ`modulepreload`. القياس على
 * بناء إنتاجي فعلي: **٤٤٧ كيلوبايت** تُنزَّل لكل زائر — حتى من يفتح صفحة
 * الدخول — ثم **لا تُستخدم** لأن `index-*.js` لا يذكر `recharts` إطلاقاً.
 *
 * الإصلاح: حذف القطعة اليدوية، فجزّأها Rollup تلقائياً مع الصفحات التي
 * تستوردها فعلاً (كلها كسولة). النتيجة: التحميل الأول ١٤٦٤ ← ١٠٢١ كيلوبايت.
 *
 * هذا الاختبار يحرس **الإعداد** لأن الأثر لا يظهر إلا بعد بناء كامل.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(__dirname, '../../..')
const viteConfig = readFileSync(resolve(root, 'vite.config.ts'), 'utf8')
const pwaConfig = readFileSync(resolve(root, 'src/config/pwa.config.ts'), 'utf8')

describe('التحميل الأول — لا حزم ثقيلة تُفرض مسبقاً', () => {
  it('recharts ليست في manualChunks (كانت ٤٤٧KB في modulepreload)', () => {
    // المُعرَّف الوحيد المسموح هو داخل تعليق يشرح الحذف، لا داخل الخريطة
    const manualChunksBlock = viteConfig.slice(
      viteConfig.indexOf('manualChunks'),
      viteConfig.indexOf('server:'),
    )
    const activeLines = manualChunksBlock
      .split('\n')
      .filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('/*') && !l.trim().startsWith('//'))
      .join('\n')
    expect(activeLines).not.toMatch(/charts:\s*\[\s*['"]recharts['"]\s*\]/)
  })

  it('قطع الرسوم مستبعدة من التثبيت المسبق (لا تُنزَّل بالخلفية)', () => {
    expect(pwaConfig).toMatch(/CartesianChart-\*\.js/)
  })

  it('حزم التصدير الثقيلة ما زالت مستبعدة (لم يُنكَس إصلاح 00349)', () => {
    expect(pwaConfig).toMatch(/exceljs\.min-\*\.js/)
    expect(pwaConfig).toMatch(/jspdf\.es\.min-\*\.js/)
    expect(pwaConfig).toMatch(/pdf-\*\.js/)
  })

  it('version.json وboot-watchdog ما زالا من الشبكة لا من precache', () => {
    expect(pwaConfig).toMatch(/'version\.json'/)
    expect(pwaConfig).toMatch(/'boot-watchdog\.js'/)
  })
})
