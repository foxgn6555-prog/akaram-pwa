/** الشريط الجانبي: كل بوابة تعرض وحداتها هي فقط + الحالة النشطة */
import { afterEach, describe, it, expect, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { useUiStore } from '@stores/ui.store'
import { useMyPermissionsStore } from '@features/permissions/my-permissions'
const mockLogout = vi.fn(async () => {})
vi.mock('@features/auth/hooks/useAuth', () => ({
  useLogout: () => ({ mutateAsync: mockLogout }),
}))

import { Sidebar } from '@components/layout/Sidebar/Sidebar'

afterEach(() => act(() => useMyPermissionsStore.getState().reset()))

function renderAt(path: string, portal: 'employee' | 'hr' | 'it' | 'deputy' = 'employee') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar portal={portal} />
    </MemoryRouter>,
  )
}

function CurrentPath() {
  const { pathname } = useLocation()
  return <span data-testid="current-path">{pathname}</span>
}

describe('Sidebar — وحدات البوابات', () => {
  it('بوابة المتعهد تعرض وحداتها (الرئيسية، إثبات التواجد والعدد، إرسال الصور) فقط ولا تعرض وحدات الإدارات', () => {
    renderAt('/employee')
    expect(screen.getByText('إثبات التواجد والعدد')).toBeInTheDocument()
    expect(screen.getByText('إرسال الصور')).toBeInTheDocument()
    expect(screen.queryByText('فريقي')).not.toBeInTheDocument()
    expect(screen.queryByText('طلباتي')).not.toBeInTheDocument()
    expect(screen.queryByText('رواتبي')).not.toBeInTheDocument()
    expect(screen.queryByText('الموظفون')).not.toBeInTheDocument()
    expect(screen.queryByText('القاصة')).not.toBeInTheDocument()
  })

  it('بوابة HR تعرض وحدات الإدارة ولا تعرض وحدات المتعهد', () => {
    renderAt('/hr', 'hr')
    expect(screen.getByText('الموظفون')).toBeInTheDocument()
    expect(screen.getByText('الحضور والانصراف')).toBeInTheDocument()
    expect(screen.queryByText('فريقي')).not.toBeInTheDocument()
  })

  it('المعاون يعرض مساري الآليات ضمن مدخل واحد ويُظهر الابن النشط', () => {
    useMyPermissionsStore.getState().reset()
    renderAt('/deputy/rented-tax', 'deputy')
    expect(screen.getByRole('button', { name: 'الآليات المؤجرة' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(screen.getByRole('button', { name: 'ضريبة الآليات المؤجرة' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('إذا سُمح بابن المجموعة وحده، ينقل النقر على الأب إلى الصفحة المسموحة', async () => {
    const user = userEvent.setup()
    useMyPermissionsStore.getState().set('u-nav', { 'deputy.rented-tax': ['view'] })
    render(
      <MemoryRouter initialEntries={['/deputy']}>
        <CurrentPath />
        <Sidebar portal="deputy" />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'الآليات المؤجرة' }))
    expect(screen.getByTestId('current-path')).toHaveTextContent('/deputy/rented-tax')
  })

  it('يوسم العنصر النشط بـ aria-current حسب المسار', () => {
    renderAt('/employee/attendance')
    const active = screen.getByRole('button', { current: 'page' })
    expect(active).toHaveTextContent('إثبات التواجد والعدد')
  })

  it('يعرض شعار جزيرة الأكارم', () => {
    renderAt('/employee')
    expect(screen.getByAltText('جزيرة الأكارم')).toBeInTheDocument()
  })
})

describe('أزرار الشريط الجانبي — طي/توسيع + تسجيل الخروج', () => {
  it('زر الطي موجود على الحافة مع aria-label', () => {
    renderAt('/employee')
    const toggle = screen.getByTestId('sidebar-collapse')
    expect(toggle).toHaveAttribute('aria-label', 'طي القائمة')
  })

  it('النقر يبدّل الحالة: طي ثم توسيع', async () => {
    const user = userEvent.setup()
    renderAt('/employee')
    const toggle = screen.getByTestId('sidebar-collapse')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-label', 'توسيع القائمة')
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-label', 'طي القائمة')
  })

  it('زر تسجيل الخروج موجود وينفذ الخروج', async () => {
    const user = userEvent.setup()
    renderAt('/employee')
    const btn = screen.getByTestId('sidebar-logout')
    expect(btn).toHaveTextContent('تسجيل الخروج')
    await user.click(btn)
    expect(mockLogout).toHaveBeenCalledTimes(1)
  })

  it('في الوضع المطي يظهر أيقونة الخروج فقط (title بدل النص)', () => {
    useUiStore.setState({ sidebarCollapsed: true })
    renderAt('/employee')
    const btn = screen.getByTestId('sidebar-logout')
    expect(btn).not.toHaveTextContent('تسجيل الخروج')
    expect(btn).toHaveAttribute('title', 'تسجيل الخروج')
    useUiStore.setState({ sidebarCollapsed: false })
  })
})

describe('Sidebar — فصل وضعي الدسكتوب والموبايل', () => {
  it('وضع الموبايل (variant=mobile) لا يعرض زر الطي ويبقى موسعاً', () => {
    // حتى لو كان شريط الدسكتوب مطوياً، درج الموبايل لا يتأثر
    useUiStore.setState({ sidebarCollapsed: true })
    render(
      <MemoryRouter initialEntries={['/employee']}>
        <Sidebar portal="employee" variant="mobile" />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('app-sidebar-mobile')).toBeInTheDocument()
    expect(screen.queryByTestId('sidebar-collapse')).not.toBeInTheDocument()
    // النص ظاهر (موسع) رغم حالة الطي
    expect(screen.getByTestId('sidebar-logout')).toHaveTextContent('تسجيل الخروج')
    useUiStore.setState({ sidebarCollapsed: false })
  })

  it('النقر على رابط في الموبايل يستدعي onNavigate لإغلاق الدرج', async () => {
    const user = userEvent.setup()
    const onNavigate = vi.fn()
    render(
      <MemoryRouter initialEntries={['/employee']}>
        <Sidebar portal="employee" variant="mobile" onNavigate={onNavigate} />
      </MemoryRouter>,
    )
    await user.click(screen.getByText('إثبات التواجد والعدد'))
    expect(onNavigate).toHaveBeenCalledTimes(1)
  })
})
