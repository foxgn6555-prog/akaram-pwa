/**
 * إعادة إنتاج: «أضغط مخصّص فيعود إلى ورقة الشركة».
 *
 * الصفحة تستخدم أربعة هوكات URL متزامنة (zone · day · ekind · cols).
 * اختبار السابق كان لهوك واحد فقط. هنا نُحاكي الواقع: عدة هوكات
 * تتشارك نفس شريط العنوان وتتحدّث في نفس اللحظة.
 */
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { useUrlState } from '@features/map-planning/hooks/useUrlState'

const KINDS = ['sheet', 'alley', 'custom']
const DEFAULT_COLS = 'a,b'

function Page() {
  const [kind, setKind] = useUrlState<string>('ekind', {
    fallback: 'sheet',
    parse: (raw) => (KINDS.includes(raw) ? raw : undefined),
  })
  const [cols, setCols] = useUrlState<string>('cols', {
    fallback: DEFAULT_COLS,
    parse: (raw) => (raw.split(',').filter(Boolean).length ? raw : undefined),
  })
  const [zone, setZone] = useUrlState<string>('zone', {
    fallback: '',
    parse: (raw) => raw || undefined,
  })
  const [day, setDay] = useUrlState<string>('day', {
    fallback: '2026-12-09',
    parse: (raw) => raw || undefined,
  })
  const loc = useLocation()
  return (
    <div>
      <button onClick={() => setKind('custom')}>مخصّص</button>
      <button onClick={() => setKind('alley')}>أزقة</button>
      <button onClick={() => setCols('a,c')}>غيّر أعمدة</button>
      <button onClick={() => setZone('z1')}>غيّر زون</button>
      <button onClick={() => setDay('2026-12-01')}>غيّر يوم</button>
      <output data-testid="kind">{kind}</output>
      <output data-testid="cols">{cols}</output>
      <output data-testid="zone">{zone}</output>
      <output data-testid="day">{day}</output>
      <output data-testid="url">{loc.search}</output>
    </div>
  )
}

const wrap = (url = '/') => (
  <MemoryRouter initialEntries={[url]}>
    <Page />
  </MemoryRouter>
)

describe('عدة هوكات URL متزامنة', () => {
  it('اختيار مخصّص يبقى بعد تغيير الأعمدة', async () => {
    const user = userEvent.setup()
    render(wrap())
    await user.click(screen.getByText('مخصّص'))
    expect(screen.getByTestId('kind').textContent).toBe('custom')
    await user.click(screen.getByText('غيّر أعمدة'))
    expect(screen.getByTestId('kind').textContent).toBe('custom')
  })

  it('اختيار مخصّص يبقى بعد تغيير الزون', async () => {
    const user = userEvent.setup()
    render(wrap())
    await user.click(screen.getByText('مخصّص'))
    await user.click(screen.getByText('غيّر زون'))
    expect(screen.getByTestId('kind').textContent).toBe('custom')
    expect(screen.getByTestId('zone').textContent).toBe('z1')
  })

  it('اختيار مخصّص يبقى بعد تغيير اليوم', async () => {
    const user = userEvent.setup()
    render(wrap())
    await user.click(screen.getByText('مخصّص'))
    await user.click(screen.getByText('غيّر يوم'))
    expect(screen.getByTestId('kind').textContent).toBe('custom')
  })

  it('النوع يظهر في العنوان ولا يُحذف عند تغيير مفتاح آخر', async () => {
    const user = userEvent.setup()
    render(wrap())
    await user.click(screen.getByText('مخصّص'))
    await user.click(screen.getByText('غيّر أعمدة'))
    expect(screen.getByTestId('url').textContent).toContain('ekind=custom')
  })

  it('تغيير النوع مرتين متتاليتين لا يُفقده', async () => {
    const user = userEvent.setup()
    render(wrap())
    await user.click(screen.getByText('مخصّص'))
    await user.click(screen.getByText('أزقة'))
    await user.click(screen.getByText('مخصّص'))
    expect(screen.getByTestId('kind').textContent).toBe('custom')
  })
})

/**
 * محاكاة الصفحة الحقيقية: أربعة مفاتيح + لوحة أعمدة + أزرار نوع.
 *
 * هذا هو السيناريو الذي أبلغ عنه المستخدم بالحرف: «أضغط مخصّص فيعود
 * لورقة الشركة». الاختبار يتتبّع كل مفتاح على حدة ويتحقّق من بقاء البقية.
 */
function RealPage() {
  const [kind, setKind] = useUrlState<string>('ekind', {
    fallback: 'sheet',
    parse: (r) => (KINDS.includes(r) ? r : undefined),
  })
  const [cols, setCols] = useUrlState<string>('cols', {
    fallback: DEFAULT_COLS,
    parse: (r) => (r.split(',').filter(Boolean).length ? r : undefined),
  })
  const [zone, setZone] = useUrlState<string>('zone', { fallback: '', parse: (r) => r || undefined })
  const [day, setDay] = useUrlState<string>('day', {
    fallback: '2026-12-09',
    parse: (r) => r || undefined,
  })
  const loc = useLocation()
  return (
    <div>
      {KINDS.map((k) => (
        <button key={k} onClick={() => setKind(k)}>{k}</button>
      ))}
      <button onClick={() => setCols('a')}>عمود١</button>
      <button onClick={() => setCols('a,b')}>عمودين</button>
      <button onClick={() => setZone('z9')}>زون٩</button>
      <button onClick={() => setDay('2026-11-30')}>يوم-٣٠</button>
      <output data-testid="s">{`${kind}|${cols}|${zone}|${day}|${loc.search}`}</output>
    </div>
  )
}

const read = () => (screen.getByTestId('s').textContent ?? '').split('|')

describe('محاكاة الصفحة الحقيقية — الأربعة معاً', () => {
  it('custom يبقى بعد تغيير كل مفتاح آخر', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/']}><RealPage /></MemoryRouter>)
    await user.click(screen.getByText('custom'))
    expect(read()[0]).toBe('custom')

    await user.click(screen.getByText('عمود١'))
    expect(read()[0]).toBe('custom')
    await user.click(screen.getByText('زون٩'))
    expect(read()[0]).toBe('custom')
    await user.click(screen.getByText('يوم-٣٠'))
    expect(read()[0]).toBe('custom')
    // والأعمدة والزون واليوم كلها سليمة في العنوان
    const url = read()[4]!
    expect(url).toContain('ekind=custom')
    expect(url).toContain('cols=a')
    expect(url).toContain('zone=z9')
    expect(url).toContain('day=2026-11-30')
  })

  it('كل مفتاح يحتفظ بقيمته بعد سلسلة تغييرات متبادلة', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/']}><RealPage /></MemoryRouter>)
    await user.click(screen.getByText('alley'))
    await user.click(screen.getByText('عمودين'))
    await user.click(screen.getByText('custom'))
    await user.click(screen.getByText('زون٩'))
    const [kind, cols, zone] = read()
    expect(kind).toBe('custom')
    expect(cols).toBe('a,b')
    expect(zone).toBe('z9')
  })

  it('الرجوع إلى الافتراضي يمسح مفتاحه وحده لا غيره', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter initialEntries={['/']}><RealPage /></MemoryRouter>)
    await user.click(screen.getByText('custom'))
    await user.click(screen.getByText('زون٩'))
    await user.click(screen.getByText('sheet')) // sheet = الافتراضي ⇒ يُحذف من العنوان
    const [, , zone, , url] = read()
    expect(zone).toBe('z9')
    expect(url).not.toContain('ekind')
    expect(url).toContain('zone=z9')
  })
})

/**
 * حالة الرابط المشارَك وإعادة التحميل: النوع موجود في العنوان **قبل** أي
 * نقر. هذه الحالة لا يغطّيها سيناريو «انقر ثم غيّر»، وكانت عرضة لعطل آخر:
 * لو بُني العنوان من السجل الحيّ وحده لضاع ما جاء في الرابط.
 */
describe('الرابط المشارَك — ekind موجود مسبقاً', () => {
  it('تغيير الأعمدة لا يُفقد نوعاً جاء في الرابط', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/?ekind=custom&cols=a,b&zone=z1']}>
        <RealPage />
      </MemoryRouter>,
    )
    const before = read()
    expect(before[0]).toBe('custom')

    await user.click(screen.getByText('عمود١'))
    const [kind, cols, zone, , url] = read()
    expect(kind).toBe('custom')
    expect(cols).toBe('a')
    expect(zone).toBe('z1')
    expect(url).toContain('ekind=custom')
  })
})

/**
 * التنقّل بين صفحتين تستخدمان الاسم نفسه `cols` بقوائم مختلفة.
 */
describe('التنقّل بين الصفحتين', () => {
  it('حذف مفتاح تنقّل لا يمحو مفتاحاً آخر', async () => {
    const user = userEvent.setup()
    // صفحة فيها مفتاحان: cols و ekind — نحذف cols عند المغادرة ونرى ekind سالماً
    function Two() {
      const [k] = useUrlState<string>('ekind', { fallback: 'sheet', parse: (r) => r || undefined })
      const [c, setC] = useUrlState<string>('cols', { fallback: 'x', parse: (r) => r || undefined })
      const loc = useLocation()
      return (<div>
        <button onClick={() => setC('y')}>ع</button>
        <button onClick={() => setC(k === 'custom' ? 'z' : 'w')}>نوع</button>
        <output data-testid="o">{`${k}|${c}|${loc.search}`}</output>
      </div>)
    }
    render(<MemoryRouter initialEntries={['/?ekind=custom']}><Two /></MemoryRouter>)
    await user.click(screen.getByText('ع'))
    const url = (screen.getByTestId('o').textContent ?? '').split('|')[2]!
    expect(url).toContain('ekind=custom')
    expect(url).toContain('cols=y')
  })
})
