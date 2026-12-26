const DAY_MS = 86_400_000
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

function utcDayStart(value: string): number | null {
  const match = ISO_DAY.exec(value)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null

  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return date.getTime()
}

/** عدد الأيام الشامل للطرفين؛ null عند تاريخ غير صالح أو نطاق معكوس. */
export function inclusiveDayCount(from: string, to: string): number | null {
  const start = utcDayStart(from)
  const end = utcDayStart(to)
  if (start === null || end === null || end < start) return null
  return Math.floor((end - start) / DAY_MS) + 1
}

export function isInclusiveRangeWithin(from: string, to: string, maxDays: number): boolean {
  const count = inclusiveDayCount(from, to)
  return count !== null && count <= maxDays
}
