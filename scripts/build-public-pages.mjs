/**
 * يبني صفحتَي /about و /citizen كـHTML ثابت (prerender) في public/.
 *
 * ── لماذا؟
 * التطبيق SPA: يُخدَّم index.html فارغاً ثم تُبنى الشاشة بالجافاسكربت. الزاحف
 * الذي لا يشغّل JS يرى صفحة فارغة، فلا يفهرس شيئاً. هنا نكتب محتوى حقيقياً
 * يستطيع أي زاحف قراءته دون تنفيذ سطر واحد من الجافاسكربت.
 *
 * ── لماذا في public/ وليس في مسار البناء؟
 * Vite ينسخ public/ كما هي إلى dist/. فيسبق الملف الثابت قاعدة إعادة الكتابة
 * على Vercel (الملفات الفعلية تفوز على الـrewrites)، ولا يحتاج Service Worker
 * أي استثناء لأن المسار لا يوجد فيه امتداد فلا يبتلعه app-shell.
 *
 * ── نطاق التعديل
 * لا يمس هذا السكربت أي شاشة داخل النظام: يُنتج ملفين جديدين فقط.
 *
 * التشغيل: node scripts/build-public-pages.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  ORG,
  DESCRIPTION,
  DESCRIPTION_SHORT,
  SERVICES,
  organizationLd,
  citizenServiceLd,
} from '../src/config/organization.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = ORG.url

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const ld = (obj) =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`

/**
 * غلاف مشترك. ملاحظة: لا نستورد CSS التطبيق — الصفحة مستقلة تماماً بخط النظام،
 * فلا تعتمد على حزمة الجافاسكربت ولا على Service Worker.
 */
function shell({ title, description, canonical, jsonLd, body }) {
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
<meta property="og:type" content="website" />
<meta property="og:site_name" content="${esc(ORG.name)}" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${canonical}" />
<meta property="og:image" content="${ORG.logo}" />
<meta property="og:locale" content="ar_IQ" />
<meta name="twitter:card" content="summary_large_image" />
${jsonLd.map(ld).join('\n')}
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
</style>
</head>
<body>
<div class="wrap">
<header>
  <img src="/icons/icon-192.png" alt="شعار ${esc(ORG.name)}" />
  <div class="brand">${esc(ORG.name)}<small>الخدمات البلدية · بغداد</small></div>
</header>
${body}
<footer>${esc(ORG.name)} · ${esc(ORG.city)}</footer>
</div>
</body>
</html>
`
}

/* ─────────────────────────── /about ─────────────────────────── */

const aboutBody = renderToStaticMarkup(
  createElement(
    'main',
    { className: 'card' },
    createElement('h1', null, ORG.name),
    createElement(
      'p',
      null,
      'شركة عراقية تعمل في قطاع الخدمات البلدية، تتخذ من بغداد مقراً لها، وتتولى تنفيذ أعمال ' +
        'النظافة والخدمات البلدية بالتعاون مع أمانة بغداد.',
    ),

    createElement('h2', null, 'مجالات العمل'),
    createElement(
      'ul',
      null,
      SERVICES.map((s, i) =>
        createElement('li', { key: i }, createElement('b', null, s.name), ' — ', s.detail),
      ),
    ),

    createElement('h2', null, 'مناطق العمل'),
    createElement(
      'ul',
      { className: 'areas' },
      ORG.areas.map((a, i) => createElement('li', { key: i }, a)),
    ),
    createElement('p', null, 'بالتعاون مع دوائر أمانة بغداد.'),

    createElement('h2', null, 'المنصة الإلكترونية'),
    createElement(
      'p',
      null,
      'تستند أعمال الشركة إلى منصة إلكترونية متكاملة لأتمتة العمليات الميدانية، ' +
        'تعتمد على تقنيات التتبّع الجغرافي والاستشعار لمراقبة سير العمل:',
    ),
    createElement(
      'ul',
      null,
      [
        'تتبّع المركبات والآليات لحظياً عبر GPS',
        'متابعة تغطية المواقع باستخدام صور الأقمار الاصطناعية',
        'تخطيط المسارات وتحليل المناطق الجغرافية',
        'متابعة تنفيذ الأعمال الميدانية آنياً',
        'لوحات مؤشرات وتقارير تشغيلية',
      ].map((t, i) => createElement('li', { key: i }, t)),
    ),
    createElement(
      'a',
      { className: 'cta', href: '/citizen' },
      'بوابة خدمة المواطنين',
    ),

    createElement(
      'div',
      { className: 'contact' },
      createElement('div', null, 'هاتف: ', createElement('a', { href: `tel:${ORG.phone}` }, ORG.phoneLocal)),
      createElement('div', null, 'البريد: ', createElement('a', { href: `mailto:${ORG.email}` }, ORG.email)),
      createElement(
        'div',
        null,
        createElement('a', { href: ORG.facebook, rel: 'noopener' }, 'فيسبوك'),
        ' · ',
        createElement('a', { href: ORG.tiktok, rel: 'noopener' }, 'تيك توك'),
      ),
    ),
  ),
)

/* ────────────────────────── /citizen ────────────────────────── */

const citizenBody = renderToStaticMarkup(
  createElement(
    'main',
    { className: 'card' },
    createElement('h1', null, 'بوابة خدمة المواطنين'),
    createElement(
      'p',
      null,
      'قناة رسمية تابعة لِـ' + ORG.name + ' لاستقبال شكاوى المواطنين وملاحظاتهم ومتابعتها. ' +
        'تُستخدم بيانات التواصل لمتابعة الطلب فقط.',
    ),
    createElement('h2', null, 'ما يمكنك إنجازه'),
    createElement(
      'ul',
      null,
      [
        'تقديم شكوى مع تحديد الموقع وإرفاق الصور',
        'الحصول على رقم متابعة لكل شكوى',
        'متابعة حالة الشكوى وتحديثاتها',
        'التواصل مع فريق الدعم',
      ].map((t, i) => createElement('li', { key: i }, t)),
    ),
    createElement('h2', null, 'مناطق الخدمة'),
    createElement(
      'ul',
      { className: 'areas' },
      ORG.areas.map((a, i) => createElement('li', { key: i }, a)),
    ),
    createElement('h2', null, 'عن الشركة'),
    createElement('p', null, DESCRIPTION),
    createElement(
      'div',
      { className: 'contact' },
      createElement('div', null, 'هاتف: ', createElement('a', { href: `tel:${ORG.phone}` }, ORG.phoneLocal)),
      createElement('div', null, 'البريد: ', createElement('a', { href: `mailto:${ORG.email}` }, ORG.email)),
    ),
    createElement('a', { className: 'cta', href: '/citizen' }, 'تقديم شكوى'),
  ),
)

/* ─────────────────────────── الكتابة ─────────────────────────── */

const pages = [
  {
    file: join(ROOT, 'public/about/index.html'),
    html: shell({
      title: `${ORG.name} — الخدمات البلدية والمنصة الإلكترونية`,
      description: DESCRIPTION_SHORT,
      canonical: `${SITE}/about`,
      jsonLd: [organizationLd()],
      body: aboutBody,
    }),
  },
  {
    file: join(ROOT, 'public/citizen/index.html'),
    html: shell({
      title: 'بوابة خدمة المواطنين — ' + ORG.name,
      description:
        'قناة رسمية لاستقبال شكاوى المواطنين ومتابعتها في ' +
        ORG.areas.join(' و') +
        ' — ' +
        ORG.name +
        '.',
      canonical: `${SITE}/citizen`,
      jsonLd: [organizationLd(), citizenServiceLd()],
      body: citizenBody,
    }),
  },
]

for (const p of pages) {
  mkdirSync(dirname(p.file), { recursive: true })
  writeFileSync(p.file, p.html, 'utf8')
  console.log(`✓ ${p.file.replace(ROOT + '/', '')} (${p.html.length.toLocaleString('en')} bytes)`)
}
