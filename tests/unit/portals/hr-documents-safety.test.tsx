/**
 * حراسة سلامة المستمسكات — عيبان كانا بلا حماية:
 *
 * ١) **حذف مستند بلا تأكيد.** كان `onDelete={(d) => del.mutate(d)}`: نقرة
 *    واحدة على «حذف» تُتلف عقداً أو هوية، بلا نافذة تأكيد وبلا رجعة.
 *    النمط السليم موجود في المنصة (`GbsContainersPage`) فطُبِّق هنا.
 *
 * ٢) **ملف > ١٥MB يُرفض بصمت.** كان `return` بلا رسالة، فيظن المستخدم أن
 *    الرفع تعطّل أو أن الشبكة بطيئة ويعيد المحاولة مراراً.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const h = vi.hoisted(() => ({
  docs: [] as unknown[],
  del: vi.fn(async (_doc?: unknown) => { void _doc; return undefined }),
  upload: vi.fn(async (_input?: unknown) => { void _input; return undefined }),
}))

const mut = (fn: (...a: never[]) => Promise<unknown>) => ({
  mutate: (v: never, opts?: { onSettled?: () => void }) => {
    void fn(v)
    opts?.onSettled?.()
  },
  mutateAsync: fn,
  isPending: false,
})

vi.mock('@features/hr/hooks/useHr', () => ({
  useEmployeeDocuments: () => ({ data: h.docs, isLoading: false }),
  useUploadDocument: () => mut(h.upload),
  useDeleteDocument: () => mut(h.del),
  useSetDocumentDates: () => mut(async () => undefined),
}))
vi.mock('@sdk/hr.sdk', () => ({ hr: { signedUrl: async () => null } }))
vi.mock('@features/hr/lib/hrExcel', () => ({ exportToExcel: vi.fn(async () => undefined) }))

import { DocumentsPanel } from '@portals/hr/components/DocumentsPanel'

const makeDoc = (type: string, id = type) => ({
  id,
  employee_id: 'e1',
  doc_type: type,
  title: null,
  storage_path: `e1/${type}.jpg`,
  mime_type: 'image/jpeg',
  size_bytes: 1,
  created_at: '2026-01-01',
  issued_on: null,
  expires_on: null,
})

describe('سلامة المستمسكات — تأكيد الحذف', () => {
  beforeEach(() => {
    h.docs = [makeDoc('contract')]
    h.del.mockClear()
    h.upload.mockClear()
  })

  it('النقر على «حذف» لا يحذف فوراً — يفتح تأكيداً', () => {
    render(<MemoryRouter><DocumentsPanel employeeId="e1" /></MemoryRouter>)
    fireEvent.click(screen.getByTestId('doc-delete-contract'))

    expect(h.del).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText(/تأكيد حذف المستند/)).toBeTruthy()
  })

  it('«إلغاء» يغلق التأكيد ولا يحذف شيئاً', () => {
    render(<MemoryRouter><DocumentsPanel employeeId="e1" /></MemoryRouter>)
    fireEvent.click(screen.getByTestId('doc-delete-contract'))
    fireEvent.click(screen.getByTestId('doc-delete-cancel'))

    expect(h.del).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('«حذف نهائي» ينفّذ الحذف فعلاً', () => {
    render(<MemoryRouter><DocumentsPanel employeeId="e1" /></MemoryRouter>)
    fireEvent.click(screen.getByTestId('doc-delete-contract'))
    fireEvent.click(screen.getByTestId('doc-delete-confirm'))

    expect(h.del).toHaveBeenCalledTimes(1)
    expect(h.del.mock.calls[0]?.[0]).toMatchObject({ id: 'contract' })
  })

  it('وضع القراءة فقط لا يعرض زر الحذف', () => {
    render(<MemoryRouter><DocumentsPanel employeeId="e1" readOnly /></MemoryRouter>)
    expect(screen.queryByTestId('doc-delete-contract')).toBeNull()
  })
})

describe('سلامة المستمسكات — حدّ الحجم', () => {
  beforeEach(() => {
    h.docs = []
    h.upload.mockClear()
  })

  const pickFile = (sizeBytes: number, name = 'ملف.pdf') => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File(['x'], name, { type: 'application/pdf' })
    Object.defineProperty(file, 'size', { value: sizeBytes })
    fireEvent.change(input, { target: { files: [file] } })
  }

  it('ملف أكبر من ١٥ م.ب يُعرض تحذير صريح ولا يُرفع', () => {
    render(<MemoryRouter><DocumentsPanel employeeId="e1" /></MemoryRouter>)
    pickFile(16 * 1024 * 1024, 'عقد-كبير.pdf')

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('عقد-كبير.pdf')
    expect(alert.textContent).toContain('15')
    expect(h.upload).not.toHaveBeenCalled()
  })

  it('ملف ضمن الحدّ يُرفع بلا تحذير', () => {
    render(<MemoryRouter><DocumentsPanel employeeId="e1" /></MemoryRouter>)
    pickFile(5 * 1024 * 1024)

    expect(screen.queryByRole('alert')).toBeNull()
    expect(h.upload).toHaveBeenCalledTimes(1)
  })
})
