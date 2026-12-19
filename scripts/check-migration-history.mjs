#!/usr/bin/env node
/**
 * حارس انحراف سجل الترحيلات (انظر docs/migration-history.json).
 *
 * المشكلة التي يمنعها: ملف ترحيلة محلي لا يقابله معرّف في لقطة
 * supabase_migrations.schema_migrations. عندئذٍ سيعدّه `supabase db push` معلّقاً.
 * هذا الفحص لا يستطيع وحده معرفة هل SQL لم يُطبّق بعد أم طُبّق خارج سجل الترحيلات؛
 * لذلك لا يثبت الغياب ولا يجيز alias تلقائياً. بعض الملفات ليست آمنة لإعادة التنفيذ
 * (مثل 20261117160000_permission_catalog_disbursements الذي يبدأ بـ delete من
 * permission_write_bindings).
 *
 * لا يتصل بأي قاعدة بيانات. يقارن فقط:
 *   ملفات supabase/migrations/*.sql  ⟷  لقطة docs/migration-history.json
 *
 * التشغيل:  npm run check:migrations
 * ترميز الخروج: 0 سليم · 1 انحراف يجب إصلاحه
 */
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const ROOT = process.cwd()
const SNAPSHOT = join(ROOT, 'docs', 'migration-history.json')

function fail(lines) {
  console.error('\n✖ فشل فحص سجل الترحيلات:\n')
  for (const l of lines) console.error('  ' + l)
  console.error('\nلا تشغّل db push ولا تكتب على الإنتاج لحسم هذا الفحص وحده.\n')
  console.error(
    'راجع حالة كل ملف مع مسؤول قاعدة البيانات؛ لا تضف alias إلا بعد إثبات النظير الكامل، ولا تسجّل ملفاً معلّقاً على أنه مطبّق. حدّث اللقطة بعد التحقق فقط عبر scripts/migration-history-snapshot.sql.\n',
  )
  process.exit(1)
}

let snapshot
try {
  snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'))
} catch (e) {
  fail([`تعذّر قراءة ${SNAPSHOT}: ${e.message}`])
}

// targeted read-only confirmations supplement (but do not replace) the last full snapshot.
const verifiedAdditions = new Set(Object.keys(snapshot.verified_additions ?? {}))
const applied = new Set([...snapshot.versions, ...verifiedAdditions])
const knownProdOnly = new Set(snapshot.known_prod_only ?? [])
// صفوف إنتاج موثَّقة بلا نظير محلي (تطبيق من خارج المستودع أو صفّ عابر أُنشئ وحُذف)
const transientProdRows = new Set(Object.keys(snapshot.transient_prod_rows ?? {}))

// فحص ملفات الترحيل المتتبعة فقط. المسودات غير المضافة إلى Git — ومنها
// مسودة ضريبة المركبات المؤجرة المحلية — ليست جزءاً من الشجرة التي ستُبنى أو
// تُنشر في PR، ولا ينبغي أن تظهر كترحيل معلّق. `git ls-files` يشمل الملفات
// المفهرسة/المتتبعة ويستبعد المسودات غير المتتبعة دون إضافة aliases لها.
let migrationFiles
try {
  migrationFiles = execFileSync('git', ['ls-files', '-z', '--', 'supabase/migrations'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\0')
    .filter((file) => file.endsWith('.sql'))
} catch (e) {
  fail([`تعذّر تحديد ملفات الترحيل المتتبعة عبر git ls-files: ${e.message}`])
}

// معرّف كل ملف = البادئة الرقمية قبل أول "_"
const local = new Map()
const duplicates = []
for (const file of migrationFiles) {
  const filename = file.slice(file.lastIndexOf('/') + 1)
  const version = filename.slice(0, filename.indexOf('_'))
  if (!/^\d+$/.test(version)) {
    duplicates.push(`اسم ملف غير صالح (لا بادئة رقمية): ${file}`)
    continue
  }
  if (local.has(version)) duplicates.push(`معرّف مكرر ${version}: ${local.get(version)} و${file}`)
  local.set(version, file)
}

/**
 * معرّفات بديلة: ملف محلي باسم `X` طُبّق على الإنتاج بمعرّف طابع زمني مولّد.
 * إن لم تُذكر هنا، عدّه الحارس «غير مطبَّق» فيعيد `db push` تنفيذه — وهذا هو
 * الخطر الذي وُجد الحارس لأجله. اللقطة وحدها لا تكفي: يجب ربط الاسم بالاسم.
 */
const aliases = snapshot.aliases ?? {}
const unaliased = []
for (const [localVer, prodVer] of Object.entries(aliases)) {
  if (!applied.has(prodVer))
    unaliased.push(`الاسم البديل ${prodVer} (لـ${localVer}) غير مسجَّل في اللقطة`)
  if (!local.has(localVer)) unaliased.push(`الاسم البديل يشير إلى ملف غير موجود: ${localVer}`)
}

const aliasedLocal = new Set(Object.keys(aliases))
const localOnly = [...local.keys()].filter((v) => !applied.has(v) && !aliasedLocal.has(v)).sort()
// معرّفات الإنتاج الناتجة عن أسماء بديلة معروفة ليست «خارج المستودع» — لها نظير محلي
const aliasProdIds = new Set(Object.values(aliases))
const prodOnlyUnknown = [...applied]
  .filter(
    (v) =>
      !local.has(v) && !knownProdOnly.has(v) && !aliasProdIds.has(v) && !transientProdRows.has(v),
  )
  .sort()

// لا تسمح لقائمة known_prod_only بأن تخفي صفاً لم يعد موجوداً في اللقطة أو
// أصبح له ملف/alias محلي؛ يجب أن تبقى القائمة وصفاً لصفوف إنتاج حقيقية بلا مصدر محلي.
const staleKnownProdOnly = [...knownProdOnly].filter((v) => !applied.has(v)).sort()
const knownProdOnlyWithLocalSource = [...knownProdOnly]
  .filter((v) => local.has(v) || aliasProdIds.has(v))
  .sort()

const problems = [...duplicates, ...unaliased]
if (staleKnownProdOnly.length) {
  problems.push('معرّفات known_prod_only غير موجودة في لقطة الإنتاج:')
  for (const v of staleKnownProdOnly) problems.push(`    • ${v}`)
}
if (knownProdOnlyWithLocalSource.length) {
  problems.push('معرّفات known_prod_only لها مصدر محلي مباشر أو alias؛ أعد تصنيفها:')
  for (const v of knownProdOnlyWithLocalSource) problems.push(`    • ${v}`)
}
if (localOnly.length) {
  problems.push(
    `${localOnly.length} ملفاً محلياً لا يقابله معرّف/alias مؤكد في سجل الإنتاج — سيعامله db push كمعلّق، وهذا الفحص وحده لا يثبت غياب أثره عن المخطط:`,
  )
  for (const v of localOnly) problems.push(`    • ${local.get(v)}`)
}
if (prodOnlyUnknown.length) {
  problems.push(
    `${prodOnlyUnknown.length} صفاً في الإنتاج بلا ملف في المستودع (تطبيق من خارج المستودع؟):`,
  )
  for (const v of prodOnlyUnknown) problems.push(`    • ${v}`)
}

if (problems.length) fail(problems)

console.log(
  `✔ سجل الترحيلات متسق: ${local.size} ملفاً محلياً · ${snapshot.versions.length} صفاً في اللقطة + ` +
    `${verifiedAdditions.size} صفاً مؤكداً إضافياً · ${knownProdOnly.size} معرّف إنتاج قديم معروف · 0 قابل لإعادة التنفيذ`,
)
