/**
 * `ExportableImage` — الصورة تُعرض بـCORS كي تُقرأ للتصدير، **وبلا كسر** إن
 * لم يدعم الخادم الترويسة.
 *
 * الشرط الحاكم من المستخدم: «بدون أن تخرب الوظائف». فالاختبار يثبت:
 *  ① الحالة الافتراضية تطلب الصورة بـCORS (شرط التصدير).
 *  ② فشل التحميل ⇒ تراجع تلقائي إلى بلا CORS (السلوك القديم: تُعرض).
 *  ③ فشل مرة أخرى ⇒ بديل نصّي لا شاشة مكسورة.
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ExportableImage from '@components/ui/ExportableImage'

const SRC = 'https://xyz.supabase.co/storage/v1/object/sign/designs/a.jpg?token=t'

describe('ExportableImage — crossOrigin مع تراجع آمن', () => {
  it('يطلب الصورة بـcrossOrigin=anonymous (شرط قراءة البكسلات في التصدير)', () => {
    render(<ExportableImage src={SRC} alt="صورة التقرير" />)
    const img = screen.getByRole('img', { name: 'صورة التقرير' })
    expect(img.getAttribute('crossorigin')).toBe('anonymous')
    expect(img.getAttribute('data-export-ready')).toBe('cors')
    expect(img.getAttribute('src')).toBe(SRC)
  })

  it('فشل التحميل مع CORS ⇒ يعيد المحاولة بلا CORS (لا تنكسر المعاينة)', () => {
    render(<ExportableImage src={SRC} alt="غلاف" />)
    const first = screen.getByRole('img', { name: 'غلاف' })
    fireEvent.error(first)

    const second = screen.getByRole('img', { name: 'غلاف' })
    expect(second.getAttribute('crossorigin')).toBeNull()
    expect(second.getAttribute('data-export-ready')).toBe('opaque')
    expect(second.getAttribute('src')).toBe(SRC)
  })

  it('فشل مرتين ⇒ بديل نصّي هادئ، والاسم يبقى متاحاً لقارئ الشاشة', () => {
    const onError = vi.fn()
    render(<ExportableImage src={SRC} alt="غلاف" onError={onError} />)
    fireEvent.error(screen.getByRole('img', { name: 'غلاف' }))
    fireEvent.error(screen.getByRole('img', { name: 'غلاف' }))

    expect(screen.queryByRole('img', { name: 'غلاف' })).toBeNull()
    expect(screen.getByText('غلاف')).toBeTruthy()
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('يمرّر className/style كما هي — لا تغيير في الشكل', () => {
    render(
      <ExportableImage src={SRC} alt="صورة" className="rp-cover-img" style={{ objectFit: 'cover' }} />,
    )
    const img = screen.getByRole('img', { name: 'صورة' })
    expect(img.className).toBe('rp-cover-img')
    expect(img.style.objectFit).toBe('cover')
  })
})
