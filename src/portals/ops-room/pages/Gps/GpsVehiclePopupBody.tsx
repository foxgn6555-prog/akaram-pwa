import { Link } from 'react-router'
import type { GpsLiveDevice } from '@sdk/gps-lvn.sdk'
import { isRealMovement } from './gpsMovement'

/**
 * 00419 — جسم نافذة الآلية على الخريطة الحية.
 *
 * كان سابقاً نصاً متسلسلاً بلا بنية:
 *   اسم / DB 33 / متحركة · 5 كم/س / - / العنوان غير متوفر / لا توجد انطلاقة / لا يوجد زون مخصص
 * فأصبح: عنوان واضح، سطر حالة بارز، صفوف تسمية/قيمة، ورابط لملف الآلية.
 *
 * قرارات مقصودة:
 *  • «-» لا تظهر أبداً: كانت نصاً من حقل المزوّد الفارغ. الآن نعرض «غير مرتبط بسائق»
 *    أو نُخفي الصف — الصدق أولى من سطر فارغ.
 *  • «متوقفة منذ N» تُحسب لحظياً من `stopped_since`، وتُخفى إن كانت الإشارة قديمة:
 *    جهاز مطفأ ليس «متوقفاً»، بل «آخر إشارة قبل…».
 *  • كل النصوص العربية بأحجام واضحة ومتباينة؛ لا نص بحجم ٩px.
 */

/** جهاز يُعدّ «غير متصل» إذا تجاوزت آخر إشارة هذه المدة */
export const STALE_MINUTES = 10

/** مدة قابلة للقراءة: دقائق / ساعات ودقائق */
export function humanDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  if (total < 1) return 'أقل من دقيقة'
  if (total < 60) return `${total} دقيقة`
  const hours = Math.floor(total / 60)
  const rest = total % 60
  if (hours < 24) return rest ? `${hours} ساعة و${rest} دقيقة` : `${hours} ساعة`
  const days = Math.floor(hours / 24)
  return `${days} يوم`
}

export type VehicleLiveState =
  | { kind: 'moving'; label: string; tone: 'green' }
  | { kind: 'stopped'; label: string; tone: 'amber' }
  | { kind: 'stale'; label: string; tone: 'slate' }
  | { kind: 'unknown'; label: string; tone: 'slate' }

/**
 * الحالة اللحظية — تُحسب في المتصفح من لقطة الخادم.
 * `now` قابل للحقن لتثبيت الاختبارات.
 */
export function vehicleLiveState(
  row: Pick<GpsLiveDevice, 'speed' | 'fix_time' | 'stopped_since'>,
  now: Date = new Date(),
): VehicleLiveState {
  const fixAgeMin = row.fix_time
    ? (now.getTime() - new Date(row.fix_time).getTime()) / 60000
    : Number.POSITIVE_INFINITY

  // جهاز بلا إشارة حديثة: لا نقول «متوقف» كذباً، بل نُعلن عمر الإشارة
  if (fixAgeMin > STALE_MINUTES) {
    return {
      kind: 'stale',
      label: Number.isFinite(fixAgeMin)
        ? `آخر إشارة قبل ${humanDuration(fixAgeMin)}`
        : 'لا إشارة مسجّلة',
      tone: 'slate',
    }
  }

  // 00420: ١ كم/س ليست حركة — تُحتسب توقفاً (كانت تُصفّر مدة التوقف)
  if (isRealMovement(row.speed)) {
    return { kind: 'moving', label: `تتحرك الآن · ${Math.round(row.speed ?? 0)} كم/س`, tone: 'green' }
  }

  if (row.stopped_since) {
    // القياس من «الآن» لا من آخر إشارة: آخر إشارة قد تتأخر دقائق، فتُنقص المدة
    // (كانت ٢٩ دقيقة لوقف بدأ منذ ٣٠). وبما أننا هنا نعلم أن الإشارة حديثة
    // (≤ STALE_MINUTES) فالفرق لا يتجاوز الدقائق العشر أصلاً.
    const stopMin = Math.max(0, (now.getTime() - new Date(row.stopped_since).getTime()) / 60000)
    return { kind: 'stopped', label: `متوقفة منذ ${humanDuration(stopMin)}`, tone: 'amber' }
  }

  return { kind: 'stopped', label: 'متوقفة — لا حركة مسجّلة', tone: 'amber' }
}

const TONES = {
  green: 'bg-emerald-50 text-emerald-900 ring-emerald-200',
  amber: 'bg-amber-50 text-amber-900 ring-amber-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
} as const

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-2 border-t border-slate-100 py-1 first:border-t-0 gps-veh-card__row">
      <span className="shrink-0 text-[10.5px] font-bold gps-veh-card__label">{label}</span>
      <span className={`text-right text-[11.5px] font-black leading-snug gps-veh-card__value ${muted ? 'gps-veh-card__value--muted' : ''}`}>
        {value}
      </span>
    </div>
  )
}

export function GpsVehiclePopupBody({
  row,
  now,
  vehicleHref,
}: {
  row: GpsLiveDevice
  now?: Date
  vehicleHref?: string | null
}) {
  const state = vehicleLiveState(row, now)
  const title = row.vehicle_name ?? row.device_name
  const plate = row.db_number ? `DB ${row.db_number}` : `LVN ${row.external_id}`
  // 00419: العنوان قد يكون فارغاً أو نصاً بلا معنى («-»)
  const address = row.address && row.address.trim() && row.address.trim() !== '-' ? row.address.trim() : null
  const zoneLabel =
    row.assigned_zone_count === 0
      ? 'لا يوجد زون مخصص'
      : row.inside_assigned_zone
        ? 'داخل الزون'
        : 'خارج الزون'
  const tripLabel = row.departure_id ? 'ضمن انطلاقة حالية' : 'لا توجد انطلاقة'

  return (
    <div className="gps-veh-card" dir="rtl" data-testid="gps-vehicle-popup">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="gps-veh-card__title">{title}</p>
          <p className="gps-veh-card__plate">{plate}</p>
        </div>
      </div>

      <div
        className={`gps-veh-card__state ring-1 ${TONES[state.tone]}`}
        data-testid="gps-vehicle-state"
        data-state={state.kind}
      >
        <span className="gps-veh-card__dot" aria-hidden />
        {state.label}
      </div>

      <div className="gps-veh-card__rows">
        <Row
          label="السائق"
          value={row.driver_name ? row.driver_name : 'غير مرتبط بسائق'}
          muted={!row.driver_name}
        />
        <Row label="الانطلاقية" value={tripLabel} muted={!row.departure_id} />
        <Row label="الزون" value={zoneLabel} muted={row.assigned_zone_count === 0} />
        <Row label="العنوان" value={address ?? 'غير متوفر — الجهاز لا يرسل عنواناً'} muted={!address} />
      </div>

      {vehicleHref ? (
        <Link
          to={vehicleHref}
          data-testid="gps-vehicle-details"
          className="gps-veh-card__cta"
        >
          تفاصيل الآلية والسائق
          <span aria-hidden>←</span>
        </Link>
      ) : null}
    </div>
  )
}
