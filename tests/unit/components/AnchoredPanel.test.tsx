/**
 * القوائم المنبثقة تُقصّ على الهاتف — سببها ثلاثة عوامل مجتمعة:
 *   ① `position:absolute` داخل حاوية `relative` قريبة من أسفل الشاشة
 *   ② `overflow: clip` على `#root`/`html/body` (يمنع «المطّ» على iOS) يقصّ أي تجاوز
 *   ③ `transform` على سلف (تصغير معاينة الورقة) يجعل `fixed` التابع له يُحسب
 *     بالنسبة للسلف لا للشاشة
 *
 * العلاج: portal إلى `document.body` + قياس الموضع فعلياً. هذه الاختبارات تفحص
 * **ما يُرسم فعلاً في الـDOM** (أن اللوحة خارج شجرة القصّ) لا نص الملف.
 */
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { AnchoredPanel } from '@components/ui/AnchoredPanel'

/** زر ارتساء وهمي في أعلى الصفحة */
function setup(open = true, panelHeight = 200) {
  const holder = document.createElement('div')
  holder.id = 'clipping-parent'
  holder.style.overflow = 'clip'
  document.body.appendChild(holder)

  const anchor = document.createElement('button')
  anchor.textContent = 'تصدير'
  holder.appendChild(anchor)
  anchor.getBoundingClientRect = () =>
    ({ top: 100, bottom: 140, left: 40, right: 140, width: 100, height: 40, x: 40, y: 100, toJSON: () => ({}) }) as DOMRect

  const ui = render(
    <AnchoredPanel anchor={anchor} open={open} onClose={() => {}} testId="panel">
      <div style={{ height: panelHeight }}>محتوى</div>
    </AnchoredPanel>,
  )
  return { ui, holder, anchor }
}

afterEach(() => {
  cleanup()
})

describe('AnchoredPanel — لا قصّ على الهاتف', () => {
  it('يُرسم في document.body لا داخل الحاوية المقصوصة', () => {
    const { holder } = setup()
    const panel = screen.getByTestId('panel')
    expect(panel).toBeInTheDocument()
    // جوهر الإصلاح: خارج شجرة overflow:clip
    expect(holder.contains(panel)).toBe(false)
    expect(panel.parentElement).toBe(document.body)
  })

  it('موضعه fixed فلا يتأثر بـtransform على أي سلف', () => {
    setup()
    expect(screen.getByTestId('panel').style.position).toBe('fixed')
  })

  it('يُقيَّد داخل عرض الشاشة (لا خروج أفقي)', () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    setup()
    const panel = screen.getByTestId('panel')
    const left = Number.parseFloat(panel.style.left || '0')
    const width = Number.parseFloat(panel.style.width || '0')
    expect(left).toBeGreaterThanOrEqual(0)
    expect(left + width).toBeLessThanOrEqual(390)
  })

  it('يضع سقف ارتفاع وتمريراً داخلياً بدل أن يمتد خارج الشاشة', () => {
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true })
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    setup(true, 900)
    const panel = screen.getByTestId('panel')
    expect(panel.style.maxHeight).not.toBe('')
    expect(Number.parseFloat(panel.style.maxHeight)).toBeLessThanOrEqual(700)
    expect(panel.className).toContain('overflow-y-auto')
    expect(panel.className).toContain('overscroll-contain')
  })

  it('لا يُرسم شيئاً حين يكون مغلقاً', () => {
    setup(false)
    expect(screen.queryByTestId('panel')).toBeNull()
  })

  it('عند ضيق المساحة أسفل الزر يبقى داخل الشاشة (يُقلب للأعلى)', () => {
    Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true })
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    const holder = document.createElement('div')
    document.body.appendChild(holder)
    const anchor = document.createElement('button')
    holder.appendChild(anchor)
    // زر في أسفل الشاشة
    anchor.getBoundingClientRect = () =>
      ({ top: 340, bottom: 380, left: 40, right: 140, width: 100, height: 40, x: 40, y: 340, toJSON: () => ({}) }) as DOMRect

    render(
      <AnchoredPanel anchor={anchor} open onClose={() => {}} testId="panel-low">
        <div style={{ height: 300 }}>محتوى</div>
      </AnchoredPanel>,
    )
    const panel = screen.getByTestId('panel-low')
    const top = Number.parseFloat(panel.style.top || '0')
    const maxH = Number.parseFloat(panel.style.maxHeight || '0')
    // اللوحة تُقلب للأعلى: طرفها السفلي أعلى من الزر، ولا تخرج من الشاشة
    expect(top + maxH).toBeLessThanOrEqual(340)  // 340 = أعلى الزر
    expect(top).toBeGreaterThanOrEqual(0)
    expect(maxH).toBeGreaterThan(0)
  })

  it('يُغلق بالنقر خارجاً وليس بالنقر داخله', () => {
    const onClose = vi.fn()
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    anchor.getBoundingClientRect = () => ({ top: 10, bottom: 50, left: 0, right: 100, width: 100, height: 40, x: 0, y: 10, toJSON: () => ({}) }) as DOMRect
    render(
      <AnchoredPanel anchor={anchor} open onClose={onClose} testId="panel-close">
        <button type="button">داخلي</button>
      </AnchoredPanel>,
    )
    screen.getByText('داخلي').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
    anchor.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(onClose).not.toHaveBeenCalled()
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(onClose).toHaveBeenCalled()
  })
})

/**
 * 00412 — العطل الذي أوقف زر التصدير في بوابة الإعلام.
 *
 * كانت اللوحة تُرسم في `document.body` بـ`position:fixed` **بلا `z-index`**
 * (أي ٠ فعلياً)، فتنافس كل عنصر له `z-index` في الصفحة. ومحرّر التصميم في
 * بوابة الإعلام كامل الشاشة بـ`z-[80]`، فكانت اللوحة تُرسم **تحته**: الزر
 * يُضغط ولا يظهر شيء — على أندرويد وآيفون والحاسوب سواء.
 *
 * الاختبار يقيس القيمة الفعلية على النمط المرسوم، لا وجود نص في الملف.
 */
describe('00412 — طبقة اللوحة فوق بقية الواجهة', () => {
  it('تحمل z-index أعلى من أقصى طبقة في المنظومة (z-[2990])', () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    anchor.getBoundingClientRect = () =>
      ({ top: 100, bottom: 140, left: 40, right: 140, width: 100, height: 40, x: 40, y: 100, toJSON: () => ({}) }) as DOMRect

    render(
      <AnchoredPanel anchor={anchor} open onClose={() => {}} testId="panel-z">
        <p>محتوى</p>
      </AnchoredPanel>,
    )
    const panel = screen.getByTestId('panel-z')
    const z = Number(panel.style.zIndex)
    expect(z).toBeGreaterThan(2990)
    // ولا يطغى على ما يجب أن يبقى فوق كل شيء (النوافذ النظامية تُدار بطبقات أعلى)
    expect(z).toBeLessThan(5000)
  })

  it('يحتفظ بالـz-index أيضاً في الحالة المخفية قبل القياس', () => {
    // قبل القياس تكون اللوحة visibility:hidden — لكنها ما زالت في الشجرة،
    // فغياب z-index لحظة القياس يسبب وميضاً تحت السطح.
    const src = readFileSync('src/components/ui/AnchoredPanel.tsx', 'utf8')
    const hiddenBranch = (src.split('visibility: \'hidden\'')[0] ?? '').split('position: \'fixed\'').pop() ?? ''
    expect(hiddenBranch).toContain('zIndex')
  })
})
