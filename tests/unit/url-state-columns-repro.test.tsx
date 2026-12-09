/**
 * اختبار إعادة إنتاج: «أحدّد الأعمدة فيعود للافتراضي».
 *
 * بلاغ صاحب المشروع على الصفحتين معاً. نشكّ في `useUrlState`: هو المشترك
 * بينهما، وهو الذي يحمل الاختيار في العنوان.
 *
 * نختبر السلوك لا التنفيذ: نضغط صناديق التأشير كما يفعل المستخدم، ثم نقرأ
 * ما تعرضه الشاشة وما يحمله العنوان.
 */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { useUrlState } from '@features/map-planning/hooks/useUrlState'

const DEFAULT = ['a', 'b', 'c', 'd']
const ALL = ['a', 'b', 'c', 'd', 'e']

/** مكوّن مصغّر يحاكي سلوك اللوحة تماماً */
function PickerInner({ keys }: { keys: string[] }) {
  const [picked, setPicked] = useUrlState<string>('cols', {
    fallback: DEFAULT.join(','),
    parse: (raw) => {
      const clean = raw.split(',').filter((k) => keys.includes(k))
      const uniq = [...new Set(clean)]
      return uniq.length > 0 ? uniq.join(',') : undefined
    },
  })
  const selected = picked.split(',').filter(Boolean)
  const loc = useLocation()
  return (
    <div>
        {keys.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              aria-label={k}
              checked={selected.includes(k)}
              onChange={() => {
                const on = selected.includes(k)
                const next = on ? selected.filter((x) => x !== k) : [...selected, k]
                if (next.length === 0) return
                setPicked(next.join(','))
              }}
            />
            {k}
          </label>
        ))}
        <output data-testid="sel">{selected.join(',')}</output>
        <output data-testid="url">{loc.search}</output>
    </div>
  )
}

/** الـRouter خارج المكوّن — وإلا استُدعي useSearchParams قبل توفّره */
function Picker({ keys, initialUrl = '/' }: { keys: string[]; initialUrl?: string }) {
  return (
    <MemoryRouter initialEntries={[initialUrl]}>
      <PickerInner keys={keys} />
    </MemoryRouter>
  )
}

describe('إعادة إنتاج: الاختيار يعود للافتراضي', () => {
  it('تأشير عمود واحد يبقيه مختاراً', async () => {
    const user = userEvent.setup()
    render(<Picker keys={ALL} />)
    // الافتراضي أربعة مختارة (a,b,c,d) — نُلغي (d) أولاً لنحصل على تغيير
    await user.click(screen.getByLabelText('d'))
    expect(screen.getByTestId('sel').textContent).toBe('a,b,c')
  })

  it('إلغاء التأشير ثم إعادة التأشير لا يعيد القائمة للافتراضي', async () => {
    const user = userEvent.setup()
    render(<Picker keys={ALL} />)
    await user.click(screen.getByLabelText('b'))
    expect(screen.getByTestId('sel').textContent).toBe('a,c,d')
    await user.click(screen.getByLabelText('b'))
    expect(screen.getByTestId('sel').textContent).toBe('a,c,d,b')
  })

  it('اختيار عمود إضافي يبقى بعد اختيار ثانٍ', async () => {
    const user = userEvent.setup()
    render(<Picker keys={ALL} />)
    await user.click(screen.getByLabelText('e'))
    expect(screen.getByTestId('sel').textContent).toBe('a,b,c,d,e')
    await user.click(screen.getByLabelText('a'))
    expect(screen.getByTestId('sel').textContent).toBe('b,c,d,e')
  })

  it('الاختيار يظهر في العنوان ويُنقل عبر الصفحة', async () => {
    const user = userEvent.setup()
    render(<Picker keys={ALL} />)
    await user.click(screen.getByLabelText('a'))
    expect(screen.getByTestId('url').textContent).toContain('cols=')
  })
})

describe('إعادة التحميل من رابط يحمل الاختيار', () => {
  it('يفتح بالاختيار المحفوظ لا بالافتراضي', () => {
    render(<Picker keys={ALL} initialUrl="/?cols=a%2Cb" />)
    expect(screen.getByTestId('sel').textContent).toBe('a,b')
  })

  it('رابط بعمود مجهول يُسقطه ويحفظ الصالح', () => {
    render(<Picker keys={ALL} initialUrl="/?cols=a%2Czzz%2Cc" />)
    expect(screen.getByTestId('sel').textContent).toBe('a,c')
  })

  it('رابط كل أعمده مجهولة يرتدّ للافتراضي بلا انفجار', () => {
    render(<Picker keys={ALL} initialUrl="/?cols=zzz%2Cyyy" />)
    expect(screen.getByTestId('sel').textContent).toBe('a,b,c,d')
  })
})
