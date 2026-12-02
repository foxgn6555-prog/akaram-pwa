// @vitest-environment jsdom
/**
 * يتحقق من **الملف المُولَّد فعلاً** لا من المصدر: ملف .docx صالح، صور مضمّنة،
 * أنواع المحتوى والعلاقات سليمة، XML بلا محارف تحكم، وافتراضيات عربية RTL.
 *
 * سبب وجوده: كان الملف يصل المستخدم «فارغاً» على iPhone، ولا اختبار واحد كان
 * يفتح الملف وينظر داخله — كل الاختبارات كانت تفحص نصوص الملف المصدري.
 */
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildWordDocument, packWordDocument } from '@features/media/lib/design-word'

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
const img = { bytes: PNG, width: 800, height: 600, type: 'png' as const }
const data = {
  title: 'تقرير', coverUrl: 'cover',
  summary: { companyName: 'شركة', reportLine: 'تقرير', orgLabel: 'الجهة', orgValue: 'x', subjectLabel: 'الموضوع', subjectValue: 'y', dateLabel: 'اليوم', dateValue: '1/1/2026', sectorName: 'الكرادة', rows: [{ t: '1', work: 'كنس' }], footer: 'ذيل' },
  theme: [{ bg: '#1e3a8a', fg: '#ffffff' }],
  colors: { barFrom: '#fbfbfb', barTo: '#c9c9c9', border: '#444444', barText: '#1a1a1a' },
  fontName: 'Arial',
  groups: [{ workType: 'كنس', sheetText: 'كنس', photos: [{ url: 'p1', caption: 'عبارة' }] }],
}
const images = new Map([['cover', img], ['p1', img]])

describe('ملف Word الناتج — بنية سليمة تفتحه Word/Pages', () => {
  it('packed docx is a valid zip with [Content_Types], rels, media, clean xml', async () => {
    const doc = buildWordDocument(data as never, images)
    const blob = await packWordDocument(doc, JSZip)
    // jsdom لا يوفّر blob.arrayBuffer() — نقرأ عبر FileReader (متاح هناك)
    const bytes = await new Promise<Uint8Array>((resolve, reject) => {
      const fr = new FileReader()
      fr.onload = () => resolve(new Uint8Array(fr.result as ArrayBuffer))
      fr.onerror = () => reject(new Error('read failed'))
      fr.readAsArrayBuffer(blob)
    })
    expect(String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0)).toBe('PK')
    const zip = await JSZip.loadAsync(bytes)
    const names = Object.keys(zip.files)
    expect(names).toContain('[Content_Types].xml')
    expect(names).toContain('word/document.xml')
    expect(names).toContain('word/_rels/document.xml.rels')
    const ct = await zip.file('[Content_Types].xml')!.async('string')
    expect(ct).toContain('wordprocessingml.document.main+xml')
    const xml = await zip.file('word/document.xml')!.async('string')
    const styles = await zip.file('word/styles.xml')!.async('string')
    expect(styles).toContain('<w:docDefaults>')
    expect(styles).toMatch(/w:cs="(Arial|Cairo)"/)
    // RTL على مستوى الفقرة: إمّا bidi في الافتراضيات أو rtl في الخط
    expect(styles.includes('<w:bidi/>') || styles.includes('<w:rtl/>')).toBe(true)
    // eslint-disable-next-line no-control-regex -- القصد التأكد من خلوّ الملف منها
    expect(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml)).toBe(false)
    const media = names.filter((n) => n.startsWith('word/media/'))
    expect(media.length).toBeGreaterThanOrEqual(2)
    console.log('ENTRIES', names.length, 'MEDIA', media.length, 'BLOB_TYPE', blob.type)
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  })
})
