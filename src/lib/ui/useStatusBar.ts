/**
 * useStatusBar — يربط مظهر «المنطقة المحيطة» (شريط الحالة أعلى + لوحة الصفحة أسفل)
 * بحياة الشاشة.
 *
 *  · `top`    = لون شريط الحالة (وسم `theme-color`).
 *  · `canvas` = لون لوحة الصفحة (خلفية `html`) الذي يرسمه iOS في منطقة زر الإيماءات.
 *
 * افتراضياً `canvas` = `top`، وهو الصحيح في معظم الشاشات؛ ويفترقان حين تكون خلفية
 * الشاشة غير خلفية شريطها (بوابة بيضاء على سطح فاتح، أو دخول داكن).
 * يُعاد كل شيء عند المغادرة فلا يتسرّب لون إلى شاشة أخرى.
 */
import { useEffect } from 'react'
import { applyPageCanvasColor, applyStatusBarColor } from '@lib/ui/status-bar'

export function useStatusBar(color: string, canvas: string = color): void {
  useEffect(() => {
    const undoBar = applyStatusBarColor(color)
    const undoCanvas = applyPageCanvasColor(canvas)
    return () => {
      undoCanvas()
      undoBar()
    }
  }, [color, canvas])
}
