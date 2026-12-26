import { baghdadDayKey, shiftBaghdadDay } from '@lib/utils/baghdad-day'

export { inclusiveDayCount, isInclusiveRangeWithin } from '@features/baghdad-amanah-map/date-range'

export const todayBaghdad = (): string => baghdadDayKey()
export const yesterdayBaghdad = (): string => shiftBaghdadDay(baghdadDayKey(), -1)
