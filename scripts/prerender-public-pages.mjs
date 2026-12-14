/**
 * 00422 — بناء الصفحات العامة: **تطبيق حقيقي** + **نص يقرأه الزاحف** في ملف واحد.
 *
 * ── العطل الذي أصلحه هذا الملف (مقيس على الإنتاج)
 *   النسخة السابقة (00421) كتبت /citizen كصفحة HTML ثابتة مستقلة **بلا أي
 *   سكربت للتطبيق**: لا <div id="root"> ولا <script src="/assets/...">.
 *   النتيجة أن زر «تقديم شكوى» كان ينقل إلى /citizen **نفسها** فيجد الزائر
 *   صفحة نصية جامدة بلا نموذج شكوى — أي أن الفهرسة كسرت وظيفة الصفحة.
 *
 * ── الحل: صفحتان بطبيعتين مختلفتين
 *   • /citizen — **تطبيق حقيقي**: نأخذ dist/index.html (الذي يبنيه Vite ويحوي
 *     مطالبات الأصول المبنية فعلاً) ونحقن فيه كتلة نص داخل <div id="root">.
 *     يقرأها الزاحف قبل تشغيل JS، ثم يستبدلها React بـ{createRoot().render()}
 *     (createRoot يُفرّغ الحاوية، فلا يبقى النص ولا يتكرر). ونستبدل المانيفست
 *     بمانيفست المواطن كي يثبّت الزائر تطبيق «شكاوى» لا تطبيق الموظفين.
 *   • /about — **صفحة تعريف ثابتة** مستقلة بأنماطها. لا نحمّلها التطبيق لأن
 *     الراوتر لا يعرف مسار /about (مسار '*' يُظهر 404 للمسجّل). صفحة تسويقية
 *     خفيفة أصدق وأسرع من إقلاع ٤٨٠٠ وحدة لأجل نص.
 *
 * ── لماذا بعد `vite build` لا قبله؟
 *   لأن أسماء الأصول مُبصَّمة (index-1_UxjiAa.js). أي نسخ يدوي للأسماء
 *   سيصبح قديماً عند أول بناء، فيُخدَم HTML يشير إلى ملف غير موجود.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { ORG, DESCRIPTION_SHORT, organizationLd, citizenServiceLd } from '../src/config/organization.ts'

const ROOT = process.cwd()
// PRERENDER_DIST يتيح للاختبارات تشغيل السكربت على مجلد مؤقت بدل dist الحقيقي
const DIST = process.env.PRERENDER_DIST ?? join(ROOT, 'dist')
const SITE = 'https://jazirat-alakarim.com'

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const ldTag = (obj) =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`

/* ─────────────────── /citizen: التطبيق + نص للزاحف ─────────────────── */

/**
 * كتلة نص الزاحف — تُرسم داخل #root فيستبدلها React فور الإقلاع.
 * ⚠️ مرئية أيضاً لمن عطّل جافاسكربت: لا أرقام ولا اسم مطوّر ولا مدح ذاتي.
 *    تلك تبقى في JSON-LD وحده.
 */
const citizenCrawlerBlock = `
<div data-prerender="1" style="max-width:720px;margin:0 auto;padding:24px 18px 40px;font-family:system-ui,'Segoe UI',Tahoma,sans-serif;line-height:1.8;color:#0f172a">
  <h1 style="font-size:22px;margin:0 0 12px;color:#0b3b57">بوابة خدمة المواطنين</h1>
  <p>قناة رسمية تابعة لِـ${esc(ORG.name)} لاستقبال شكاوى المواطنين وملاحظاتهم ومتابعتها. تُستخدم بيانات التواصل لمتابعة الطلب فقط.</p>
  <h2 style="font-size:16px;margin:22px 0 8px;color:#0b3b57">ما يمكنك إنجازه</h2>
  <ul style="padding-inline-start:20px;margin:0 0 12px;font-size:14.5px">
    <li>تقديم شكوى مع تحديد الموقع وإرفاق الصور</li>
    <li>الحصول على رقم متابعة لكل شكوى</li>
    <li>متابعة حالة الشكوى وتحديثاتها</li>
    <li>التواصل مع فريق الدعم</li>
  </ul>
  <h2 style="font-size:16px;margin:22px 0 8px;color:#0b3b57">مناطق الخدمة</h2>
  <p style="font-size:14.5px;margin:0 0 12px">${ORG.areas.map(esc).join(' · ')}</p>
  <p style="font-size:14.5px;margin-top:20px;padding-top:14px;border-top:1px solid #e2e8f0">
    هاتف: <a href="tel:${ORG.phone}" style="color:#0e7490;font-weight:700">${esc(ORG.phoneLocal)}</a><br>
    البريد: <a href="mailto:${ORG.email}" style="color:#0e7490;font-weight:700">${esc(ORG.email)}</a>
  </p>
</div>
`.trim()

/** وسوم <head> المشتركة بين الصفحتين */
const ogTags = ({ title, description, canonical }) =>
  [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(ORG.name)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${ORG.logo}" />`,
    `<meta property="og:locale" content="ar_IQ" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join('\n    ')

/* ─────────────────────── /about: صفحة ثابتة مستقلة ─────────────────────── */

const aboutBody = `
<main class="card">
  <h1>${esc(ORG.name)}</h1>
  <p>شركة عراقية تعمل في قطاع الخدمات البلدية، تتخذ من بغداد مقراً لها، وتتولى تنفيذ أعمال النظافة والخدمات البلدية بالتعاون مع أمانة بغداد.</p>

  <h2>مجالات العمل</h2>
  <ul>
    <li><b>كنس وغسل الشوارع</b> — حملات منتظمة تشمل الأحياء والشوارع الرئيسية</li>
    <li><b>رفع النفايات</b> — جمع ونقل النفايات وإزالة المشوهات البصرية</li>
    <li><b>إدارة الحاويات</b> — توزيع الحاويات الجديدة واستبدال التالفة منها</li>
    <li><b>تنظيف شبكات تصريف الأمطار</b> — تنظيف وصيانة شبكات تصريف مياه الأمطار</li>
  </ul>

  <h2>مناطق العمل</h2>
  <ul class="areas">${ORG.areas.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
  <p>بالتعاون مع دوائر أمانة بغداد.</p>

  <h2>المنصة الإلكترونية</h2>
  <p>تستند أعمال الشركة إلى منصة إلكترونية متكاملة لأتمتة العمليات الميدانية، تعتمد على تقنيات التتبّع الجغرافي والاستشعار لمراقبة سير العمل:</p>
  <ul>
    <li>تتبّع المركبات والآليات لحظياً عبر GPS</li>
    <li>متابعة تغطية المواقع باستخدام صور الأقمار الاصطناعية</li>
    <li>تخطيط المسارات وتحليل المناطق الجغرافية</li>
    <li>متابعة تنفيذ الأعمال الميدانية آنياً</li>
    <li>لوحات مؤشرات وتقارير تشغيلية</li>
  </ul>

  <a class="cta" href="/citizen/">بوابة خدمة المواطنين ←</a>

  <div class="contact">
    <div>هاتف: <a href="tel:${ORG.phone}">${esc(ORG.phoneLocal)}</a></div>
    <div>البريد: <a href="mailto:${ORG.email}">${esc(ORG.email)}</a></div>
    <div><a href="${ORG.facebook}" rel="noopener">فيسبوك</a> · <a href="${ORG.tiktok}" rel="noopener">تيك توك</a></div>
  </div>
</main>
`.trim()

function aboutShell({ title, description, canonical, jsonLd }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${canonical}" />
<meta name="robots" content="index, follow" />
<meta name="theme-color" content="#005f8d" />
<link rel="icon" href="/icons/favicon.ico" sizes="any" />
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
    ${ogTags({ title, description, canonical })}
    ${jsonLd.map(ldTag).join('\n    ')}
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: #f5f8fa; color: #0f172a; line-height: 1.75;
    font-family: "Segoe UI", Tahoma, "Noto Naskh Arabic", "Times New Roman", serif;
  }
  .wrap { max-width: 720px; margin: 0 auto; padding: 28px 18px 56px; }
  header { display: flex; align-items: center; gap: 14px; margin-bottom: 22px; }
  header img { width: 56px; height: 56px; border-radius: 14px; background: #fff; object-fit: contain; padding: 6px; box-shadow: 0 2px 8px rgba(2,6,23,.10); }
  .brand { font-size: 17px; font-weight: 800; color: #0b3b57; line-height: 1.35; }
  .brand small { display: block; font-size: 12px; font-weight: 600; color: #64748b; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 22px 20px; box-shadow: 0 2px 10px rgba(2,6,23,.05); }
  h1 { font-size: 22px; margin: 0 0 10px; color: #0b3b57; line-height: 1.4; }
  h2 { font-size: 16px; margin: 26px 0 10px; color: #0b3b57; }
  p { margin: 0 0 12px; font-size: 14.5px; color: #1e293b; }
  ul { margin: 0 0 12px; padding-inline-start: 20px; }
  li { font-size: 14.5px; margin-bottom: 7px; color: #1e293b; }
  li b { color: #0f172a; }
  .areas { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 14px; padding: 0; list-style: none; }
  .areas li { margin: 0; background: #e6f2f8; color: #0b3b57; border-radius: 999px; padding: 4px 13px; font-size: 13px; font-weight: 700; }
  .contact { margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 14px; }
  .contact a { color: #0e7490; text-decoration: none; font-weight: 700; }
  .contact div { margin-bottom: 6px; }
  .cta { display: inline-block; margin-top: 16px; background: #0e7490; color: #fff; text-decoration: none; font-weight: 800; font-size: 14px; padding: 11px 20px; border-radius: 11px; }
  footer { margin-top: 26px; text-align: center; font-size: 12px; color: #94a3b8; }
  footer a { color: #64748b; }
</style>
</head>
<body>
<div class="wrap">
<header>
  <img src="/icons/icon-192.png" alt="شعار ${esc(ORG.name)}" />
  <div class="brand">${esc(ORG.name)}<small>الخدمات البلدية · بغداد</small></div>
</header>
${aboutBody}
<footer>${esc(ORG.name)} · ${esc(ORG.city)} — <a href="/citizen/">بوابة المواطنين</a></footer>
</div>
</body>
</html>`
}

/* ──────────────────────────── التنفيذ ──────────────────────────── */

const shellPath = join(DIST, 'index.html')
if (!existsSync(shellPath)) {
  console.error('✗ dist/index.html غير موجود — شغّل `vite build` أولاً (npm run build يفعل ذلك بالترتيب).')
  process.exit(1)
}
const appShell = readFileSync(shellPath, 'utf8')

/* ── /citizen: نحقن في قالب التطبيق المبني ── */
const citizenTitle = 'بوابة خدمة المواطنين — ' + ORG.name
const citizenDesc =
  'قناة رسمية لاستقبال شكاوى المواطنين ومتابعتها في ' + ORG.areas.join(' و') + ' — ' + ORG.name + '.'
const citizenCanonical = `${SITE}/citizen/`

let citizenHtml = appShell
  .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(citizenTitle)}</title>`)
  .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(citizenDesc)}" />`)
  // مانيفست المواطن بدل مانيفست النظام (start_url '/' كان يفتح شاشة دخول الموظفين)
  .replace(/<link rel="manifest"[^>]*>/g, '')
  .replace(
    '</head>',
    `  <link rel="manifest" href="/manifest-citizen.webmanifest" />
    <link rel="canonical" href="${citizenCanonical}" />
    <meta name="robots" content="index, follow" />
    ${ogTags({ title: citizenTitle, description: citizenDesc, canonical: citizenCanonical })}
    ${[organizationLd(), citizenServiceLd()].map(ldTag).join('\n    ')}
  </head>`,
  )

if (!citizenHtml.includes('<div id="root"></div>')) {
  console.error('✗ dist/index.html لا يحوي <div id="root"></div> — تغيّر هيكل القالب، أصلح الحقن قبل المتابعة.')
  process.exit(1)
}
citizenHtml = citizenHtml.replace('<div id="root"></div>', `<div id="root">${citizenCrawlerBlock}</div>`)

const pages = [
  {
    file: join(DIST, 'citizen/index.html'),
    html: citizenHtml,
  },
  {
    file: join(DIST, 'about/index.html'),
    html: aboutShell({
      title: `${ORG.name} — الخدمات البلدية والمنصة الإلكترونية`,
      description: DESCRIPTION_SHORT,
      canonical: `${SITE}/about/`,
      jsonLd: [organizationLd()],
    }),
  },
]

for (const p of pages) {
  mkdirSync(dirname(p.file), { recursive: true })
  writeFileSync(p.file, p.html, 'utf8')
  console.log(`✓ ${p.file.replace(ROOT + '/', '')} (${p.html.length.toLocaleString('en')} bytes)`)
}
