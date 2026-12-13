/**
 * 00412: عقد مرونة الأسطول — «خارج الخدمة» وفك إسناد السائق الأساسي.
 *
 * الخلفية المقيسة (2026-12-12): الآلية ١٠٤ كانت معطّلة فعلياً وغير مؤرشفة،
 * فبقي سائقها مُسنداً إليها بإسناد `primary` نشط. النتيجة أن الحلقة أُغلقت:
 *   • الإسناد على آلية أخرى ⇒ FLEET_DRIVER_ALREADY_ASSIGNED (الحارس)
 *   • فك الإسناد             ⇒ FLEET_PRIMARY_CANNOT_BE_REMOVED (حصر الفك بالاحتياطي)
 *
 * هذا العقد يمنع التراجع الصامت: أي تعديل يعيد `FLEET_PRIMARY_CANNOT_BE_REMOVED`
 * المطلق، أو يحذف استثناء «خارج الخدمة» من الحارس، أو يُسقط الواجهة، يسقط هنا.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const MIG = join(ROOT, 'supabase/migrations/20261211000400_fleet_out_of_service_and_primary_release.sql')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

describe('00412 — قاعدة البيانات', () => {
  const sql = readFileSync(MIG, 'utf8')

  it('يضيف أعمدة الحالة الثلاثة على garage_vehicles', () => {
    for (const col of ['out_of_service_at', 'out_of_service_reason', 'out_of_service_by']) {
      expect(sql, col).toMatch(new RegExp(`add column if not exists ${col}\\b`))
    }
  })

  it('حارس الإسناد يتجاهل الآليات خارج الخدمة (استثناء صريح)', () => {
    const guard = sql.slice(sql.indexOf('function app.guard_driver_shift_assignment'))
    expect(guard).toMatch(/v\.archived_at is null/)
    // السطر الجوهري: بدونه تعود الحلقة المقفلة
    expect(guard).toMatch(/v\.out_of_service_at is null/)
  })

  it('الحارس يحفظ شرطَي الحماية الأصليين (لا يفتح الباب عموماً)', () => {
    const guard = sql.slice(sql.indexOf('function app.guard_driver_shift_assignment'))
    expect(guard).toMatch(/a\.vehicle_id <> new\.vehicle_id/)
    expect(guard).toMatch(/FLEET_DRIVER_ALREADY_ASSIGNED/)
    expect(guard).toMatch(/FLEET_DRIVER_DUPLICATE_IN_SHIFT/)
  })

  it('دالتا خارج الخدمة والعودة إليها موجودتان', () => {
    expect(sql).toMatch(/function public\.garage_set_out_of_service\(/)
    expect(sql).toMatch(/function public\.garage_return_to_service\(/)
  })

  it('الإعلان خارج الخدمة يُنهي الإسنادات ويُفرّغ رأس الآلية', () => {
    const fn = sql.slice(
      sql.indexOf('function public.garage_set_out_of_service'),
      sql.indexOf('function public.garage_return_to_service'),
    )
    expect(fn).toMatch(/update public\.garage_vehicle_shift_assignments/)
    expect(fn).toMatch(/ends_at = now\(\)/)
    expect(fn).toMatch(/driver_name = 'بلا سائق'/)
    expect(fn).toMatch(/driver_employee_id = null/)
  })

  it('العودة إلى الخدمة تنظّف الحالة الثلاثية', () => {
    const fn = sql.slice(sql.indexOf('function public.garage_return_to_service'))
    expect(fn).toMatch(/out_of_service_at = null/)
    expect(fn).toMatch(/out_of_service_reason = null/)
    expect(fn).toMatch(/out_of_service_by = null/)
  })

  it('فك الأساسي: يسمح به بشرط سبب ≥١٠ أحرف', () => {
    const fn = sql.slice(sql.indexOf('function public.garage_end_vehicle_shift_assignment'))
    expect(fn).toMatch(/if r\.driver_role <> 'backup' then/)
    expect(fn).toMatch(/FLEET_PRIMARY_RELEASE_REASON_REQUIRED/)
    expect(fn).toMatch(/< 10/)
  })

  it('فك الأساسي: يحفظ حماية «في الميدان» ويرفض الآليات خارج الأسطول', () => {
    const fn = sql.slice(sql.indexOf('function public.garage_end_vehicle_shift_assignment'))
    expect(fn).toMatch(/GARAGE_SHIFT_IN_FIELD/)
    expect(fn).toMatch(/FLEET_VEHICLE_OFF_FLEET/)
  })

  it('فك الأساسي: يُفرّغ رأس الآلية ويسجّل أثراً في الأعطال', () => {
    const fn = sql.slice(sql.indexOf('function public.garage_end_vehicle_shift_assignment'))
    expect(fn).toMatch(/driver_name = 'بلا سائق'/)
    expect(fn).toMatch(/insert into public\.sector_breakdowns/)
  })

  it('الاحتياطي يبقى على مساره القديم (سبب ≥٣ أحرف)', () => {
    const fn = sql.slice(sql.indexOf('function public.garage_end_vehicle_shift_assignment'))
    expect(fn).toMatch(/< 3 then raise exception 'GARAGE_SHIFT_ASSIGNMENT_INVALID'/)
    expect(fn).toMatch(/d\.driver_role = 'backup'/)
  })

  it('البحث يعرض الحالة ويفلترها', () => {
    const fn = sql.slice(sql.indexOf('function public.garage_search_vehicles'))
    expect(fn).toMatch(/out_of_service_at timestamptz/)
    expect(fn).toMatch(/p_service_state/)
    expect(fn).toMatch(/GARAGE_SERVICE_STATE_INVALID/)
    // الأعمدة القديمة باقية بترتيبها — التطبيق يعتمد عليها
    expect(fn).toMatch(/active_driver_count integer/)
    expect(fn).toMatch(/shift_name text/)
  })
})

describe('00412 — الواجهة', () => {
  it('SDK يمرّر فلتر حالة الخدمة ويقرأ الحالة', () => {
    const sdk = read('src/services/central-garage.sdk.ts')
    expect(sdk).toMatch(/p_service_state: filter\.serviceState/)
    expect(sdk).toMatch(/outOfServiceAt: \(row\.out_of_service_at/)
    expect(sdk).toMatch(/setOutOfService/)
    expect(sdk).toMatch(/returnToService/)
  })

  it('الأنواع تحمل الحالة وفلترها', () => {
    const t = read('src/features/central-garage/types.ts')
    expect(t).toMatch(/outOfServiceAt\?: string \| null/)
    expect(t).toMatch(/export type GarageServiceState = 'inservice' \| 'outofservice'/)
    expect(t).toMatch(/serviceState\?: GarageServiceState/)
  })

  it('صفحة الآلية تعرض الحالة وتتيح الإخراج والإعادة', () => {
    const page = read('src/portals/central-garage/pages/VehicleDetailPage.tsx')
    expect(page).toMatch(/vehicle-out-of-service-banner/)
    expect(page).toMatch(/open-out-of-service/)
    expect(page).toMatch(/open-return-to-service/)
    expect(page).toMatch(/out-of-service-submit/)
    expect(page).toMatch(/return-to-service-submit/)
  })

  it('صفحة قاعدة الآليات فيها فلتر حالة الخدمة', () => {
    const page = read('src/portals/central-garage/pages/VehiclesDatabasePage.tsx')
    expect(page).toMatch(/vehicle-service-state-filter/)
    expect(page).toMatch(/serviceState: serviceState \|\| undefined/)
  })

  it('كرت الآلية يُظهر شارة «خارج الخدمة»', () => {
    const card = read('src/portals/central-garage/components/VehicleCard.tsx')
    expect(card).toMatch(/out-of-service-\$\{vehicle\.id\}/)
    expect(card).toMatch(/vehicle\.outOfServiceAt/)
  })

  it('كل رموز الأخطاء الجديدة لها رسائل عربية', () => {
    const err = read('src/lib/errors/error.handler.ts')
    for (const code of [
      'GARAGE_OUT_OF_SERVICE_REASON_REQUIRED',
      'GARAGE_VEHICLE_ALREADY_OUT_OF_SERVICE',
      'GARAGE_VEHICLE_NOT_OUT_OF_SERVICE',
      'GARAGE_RETURN_TO_SERVICE_REASON_REQUIRED',
      'GARAGE_SERVICE_STATE_INVALID',
      'FLEET_PRIMARY_RELEASE_REASON_REQUIRED',
      'FLEET_VEHICLE_OFF_FLEET',
    ]) {
      expect(err, code).toMatch(new RegExp(`${code}:`))
    }
  })
})
