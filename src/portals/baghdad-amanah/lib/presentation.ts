import type { BaghdadAmanahPlaceKind, BaghdadAmanahVisitStatus } from '@sdk/baghdad-amanah-map.sdk'

export const PLACE_KIND_LABEL: Record<BaghdadAmanahPlaceKind, string> = {
  street: 'شارع',
  alley: 'زقاق',
}

export const VISIT_STATUS_LABEL: Record<BaghdadAmanahVisitStatus, string> = {
  confirmed: 'مؤكدة',
  uncertain: 'غير مؤكدة',
}

export const STREET_KIND_LABEL: Record<'primary' | 'secondary' | 'tertiary' | 'local', string> = {
  primary: 'رئيسي',
  secondary: 'ثانوي',
  tertiary: 'فرعي',
  local: 'محلي',
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Baghdad',
  }).format(date)
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '—'
  const value = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(value / 60)
  return minutes ? `${minutes} د ${value % 60} ث` : `${value} ث`
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('ar-IQ-u-nu-latn', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Baghdad',
  }).format(new Date(value))
}
