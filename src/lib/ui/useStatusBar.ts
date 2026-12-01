/**
 * useStatusBar — hook يربط لون شريط الحالة بحياة الشاشة.
 *
 * يفصل المنطق عن الـDOM في `@lib/ui/status-bar` كي يبقى قابلاً للاختبار وحده،
 * ويعيد اللون السابق تلقائياً عند مغادرة الشاشة (لا "تسريب" لون إلى صفحة أخرى).
 */
import { useEffect } from 'react'
import { applyStatusBarColor } from '@lib/ui/status-bar'

export function useStatusBar(color: string): void {
  useEffect(() => applyStatusBarColor(color), [color])
}
