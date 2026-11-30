/**
 * تصدير «بصمات موظف» إلى Excel — بنفس أسلوب تصدير «الأشخاص غير المطابقين» (00175):
 *   ورقة ١: ملخّص يومي (صف لكل يوم) — أول بصمة، آخر بصمة، عدد البصمات، ساعات الحضور الفعلية.
 *   ورقة ٢: كل بصمة على حدة — اليوم، الوقت، الاتجاه (دخول/خروج)، الجهاز، الطريقة، الحالة.
 * لا يكتب شيئاً ولا يحسب حضوراً رسمياً — قراءة فقط من تفريغ أجهزة البصمة.
 */
import type { Workbook, Worksheet } from 'exceljs'
import type { BiometricPunch } from '../types'

const FILL = { full: 'FFDCFCE7', one: 'FFFEF3C7', none: 'FFF1F5F9' } as const
const FONT = { full: 'FF166534', one: 'FF92400E', none: 'FF475569' } as const
const DIR_AR = { in: 'دخول', out: 'خروج', unknown: 'غير محدد' } as const
const MODE_AR: Record<string, string> = {
  adms_push: 'دفع من الجهاز (ADMS)',
  app_api_pull: 'سحب بواجهة الجهاز',
  lan_pull: 'سحب من الشبكة',
  generic_pull: 'سحب عام',
  manual: 'إدخال يدوي',
}
const WEEKDAY_AR = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت']

/** منشور بالدقيقة: 135 ⇒ 2:15 */
export const fmtMinutes = (m: number) =>
  `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`

/** يوم/وقت بغداد من طابع زمني UTC — بلا اعتماد على منطقة المتصفح */
const baghdad = (iso: string) => {
  const d = new Date(iso)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d)
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const hour = g('hour') === '24' ? '00' : g('hour')
  return {
    day: `${g('year')}-${g('month')}-${g('day')}`,
    time: `${hour}:${g('minute')}:${g('second')}`,
    hm: `${hour}:${g('minute')}`,
  }
}

export interface PunchDayRow {
  day: string
  weekday: string
  first: string | null
  last: string | null
  count: number
  minutes: number
  state: 'full' | 'one' | 'none'
  directions: string
}

/** تجميع البصمات يوماً بيوم (بتوقيت بغداد) — أول بصمة وآخر بصمة وساعات الحضور الفعلية */
export function groupPunchDays(punches: readonly BiometricPunch[]): PunchDayRow[] {
  const byDay = new Map<string, BiometricPunch[]>()
  for (const p of punches) {
    const { day } = baghdad(p.punched_at)
    byDay.set(day, [...(byDay.get(day) ?? []), p])
  }
  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, list]) => {
      const ordered = [...list].sort((a, b) => (a.punched_at < b.punched_at ? -1 : 1))
      const first = ordered[0] ? baghdad(ordered[0].punched_at).hm : null
      const last = ordered.length > 1 ? baghdad(ordered[ordered.length - 1]!.punched_at).hm : null
      const minutes =
        first && last && ordered.length > 1
          ? Math.max(
              0,
              Math.round(
                (new Date(ordered[ordered.length - 1]!.punched_at).getTime() -
                  new Date(ordered[0]!.punched_at).getTime()) /
                  60000,
              ),
            )
          : 0
      const ins = ordered.filter((p) => p.direction === 'in').length
      const outs = ordered.filter((p) => p.direction === 'out').length
      return {
        day,
        weekday: WEEKDAY_AR[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? '',
        first,
        last,
        count: ordered.length,
        minutes,
        state: ordered.length > 1 ? 'full' : 'one',
        directions:
          [ins ? `${ins} دخول` : '', outs ? `${outs} خروج` : ''].filter(Boolean).join(' · ') || '—',
      }
    })
}

export interface EmployeePunchExportMeta {
  /** اسم الموظف المعروض في الترويسة */
  employeeLabel: string
  employeeNumber?: string | null
  pin?: string | null
  from: string
  to: string
  deviceLabel?: string
}

const thin = () => ({
  top: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
})

function header(ws: Worksheet, title: string, subtitle: string, cols: number) {
  ws.mergeCells(1, 1, 1, cols)
  const t = ws.getCell('A1')
  t.value = title
  t.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } }
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }
  t.alignment = { horizontal: 'center', vertical: 'middle' }
  ws.getRow(1).height = 28
  ws.mergeCells(2, 1, 2, cols)
  const s = ws.getCell('A2')
  s.value = subtitle
  s.font = { size: 10, color: { argb: 'FF475569' } }
  s.alignment = { horizontal: 'center', wrapText: true }
  ws.getRow(3).height = 6
}

function headRow(ws: Worksheet, rowNo: number, values: string[]) {
  const r = ws.getRow(rowNo)
  r.values = values
  r.eachCell({ includeEmpty: true }, (c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } }
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    c.border = thin()
  })
  r.height = 24
}

/** بناء المصنّف: ملخّص يومي + كل بصمة */
export async function buildEmployeePunchesWorkbook(
  punches: readonly BiometricPunch[],
  meta: EmployeePunchExportMeta,
): Promise<Workbook> {
  const ExcelJS = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  wb.creator = 'شركة جزيرة الأكارم — الموارد البشرية'
  wb.created = new Date()
  const days = groupPunchDays(punches)
  const orderedAll = [...punches].sort((a, b) => (a.punched_at < b.punched_at ? 1 : -1))
  const totalMinutes = days.reduce((n, d) => n + d.minutes, 0)
  const sub = [
    `الموظف: ${meta.employeeLabel}`,
    meta.employeeNumber ? `الرقم الوظيفي: ${meta.employeeNumber}` : '',
    meta.pin ? `PIN: ${meta.pin}` : '',
    `الفترة: ${meta.from} → ${meta.to}`,
    meta.deviceLabel ? `المصدر: ${meta.deviceLabel}` : 'كل المصادر',
    `${punches.length} بصمة في ${days.length} يوماً`,
  ]
    .filter(Boolean)
    .join(' · ')

  // ── ورقة ١: الملخّص اليومي ──
  const ws = wb.addWorksheet('الملخص اليومي', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 4 }],
    pageSetup: {
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  })
  header(
    ws,
    'بصمات الموظف — الملخّص اليومي',
    `${sub} · أُنشئ ${new Date().toLocaleString('ar-IQ-u-nu-latn')}`,
    8,
  )
  headRow(ws, 4, [
    'ت',
    'اليوم',
    'اسم اليوم',
    'أول بصمة',
    'آخر بصمة',
    'عدد البصمات',
    'ساعات الحضور',
    'الاتجاهات',
  ])
  days.forEach((d, i) => {
    const row = ws.addRow([
      i + 1,
      d.day,
      d.weekday,
      d.first ?? '—',
      d.last ?? '—',
      d.count,
      d.minutes ? fmtMinutes(d.minutes) : '—',
      d.directions,
    ])
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = thin()
      c.alignment = { vertical: 'middle', horizontal: col === 2 || col === 8 ? 'right' : 'center' }
      if (col === 7) {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILL[d.state] } }
        c.font = { bold: true, color: { argb: FONT[d.state] } }
      } else if (i % 2)
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
    })
  })
  const tot = ws.addRow([
    '',
    '',
    'الإجمالي',
    '',
    '',
    punches.length,
    fmtMinutes(totalMinutes),
    `${days.length} يوماً`,
  ])
  tot.font = { bold: true }
  tot.eachCell({ includeEmpty: true }, (c) => {
    c.border = thin()
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }
  })
  ;[4, 13, 10, 12, 12, 12, 13, 18].forEach((w, i) => {
    ws.getColumn(i + 1).width = w
  })
  const legend = ws.addRow([])
  ws.mergeCells(legend.number, 1, legend.number, 8)
  legend.getCell(1).value =
    'الدليل: ساعات الحضور = من أول بصمة إلى آخر بصمة في اليوم نفسه · «—» يعني بصمة واحدة فقط في اليوم فلا تُحسب ساعات · هذا التقرير من أجهزة البصمة ولا يعدّل سجل الحضور الرسمي.'
  legend.getCell(1).font = { italic: true, size: 9, color: { argb: 'FF64748B' } }
  legend.getCell(1).alignment = { wrapText: true }
  legend.height = 30

  // ── ورقة ٢: كل بصمة ──
  const det = wb.addWorksheet('كل البصمات', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 4 }],
  })
  header(det, 'بصمات الموظف — كل بصمة', sub, 8)
  headRow(det, 4, [
    'ت',
    'اليوم',
    'الوقت',
    'الاتجاه',
    'الموظف',
    'PIN',
    'الجهاز · الرقم التسلسلي',
    'الطريقة',
  ])
  orderedAll.forEach((p, i) => {
    const t = baghdad(p.punched_at)
    const row = det.addRow([
      i + 1,
      t.day,
      t.time,
      DIR_AR[p.direction],
      p.employee_name ?? '— غير مرتبط —',
      p.pin,
      `${p.device_serial}`,
      MODE_AR[p.method] ?? p.method,
    ])
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = thin()
      c.alignment = { vertical: 'middle', horizontal: col === 5 || col === 7 ? 'right' : 'center' }
      if (col === 4) {
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: {
            argb:
              p.direction === 'in' ? 'FFDCFCE7' : p.direction === 'out' ? 'FFDBEAFE' : 'FFF1F5F9',
          },
        }
        c.font = { bold: true }
      } else if (i % 2)
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } }
    })
  })
  ;[4, 13, 11, 12, 26, 9, 24, 22].forEach((w, i) => {
    det.getColumn(i + 1).width = w
  })
  if (orderedAll.length)
    det.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + orderedAll.length, column: 8 } }
  return wb
}
