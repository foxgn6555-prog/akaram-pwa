/**
 * التقرير المصور النهائي — بنية الأوراق المطبوعة:
 *  · الورقة 1: الغلاف صورة يُضيفها مسؤول الإعلام يدوياً كما هي
 *  · الورقة 2: صفحة الجدول الرسمية قابلة للتعديل بالكامل (ثيمات ألوان)
 *  · لكل نوع عمل: ورقة نص وسطية (قوالب إطار) ثم صفحات صور بقوالب متعددة
 *     (كلاسيكي 2×2 / بحواف دائرية / عمودي / فسيفساء) بأربع صور لكل صفحة
 *  · لوحة تخصيص جانبية: قوالب الصفحات + الثيمات + الخطوط العربية + حالة التقرير
 *  · كل التعديلات (نصوص/ألوان/ملخص/نمط) تُحفظ في قاعدة البيانات
 * الطباعة: كل .rp-page ورقة A4 مستقلة
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react'
import ExportableImage from '@components/ui/ExportableImage'
import '@fontsource/cairo/400.css'
import '@fontsource/cairo/700.css'
import '@fontsource/cairo/900.css'
import '@fontsource/tajawal/400.css'
import '@fontsource/tajawal/700.css'
import '@fontsource/amiri/400.css'
import '@fontsource/amiri/700.css'
import '@fontsource/noto-kufi-arabic/400.css'
import '@fontsource/noto-kufi-arabic/700.css'
import {
  PERIOD_LABEL,
  SECTOR_LABEL,
  arWeekday,
  periodRange,
  slashDate,
  type PeriodType,
  type SectorParent,
} from '@features/media/constants'
import { useSignedPhotoUrls } from '@features/media/hooks'

export interface ReportPhoto {
  id: string
  rowId: string
  path: string
  caption?: string | null
  reportCaption?: string | null
  fit?: 'contain' | 'cover'
  zoom?: number
}

export interface ReportSummaryRow {
  t: string
  work: string
  /** نوع العمل الأصلي الذي أُنشئ منه الصف (للمزامنة مع فقرات التصميم) */
  src?: string
  /** صف أضافه المستخدم يدوياً — لا يُحذف تلقائياً */
  manual?: boolean
}
export interface ReportSummary {
  companyName: string
  reportLine: string
  orgLabel: string
  orgValue: string
  subjectLabel: string
  subjectValue: string
  dateLabel: string
  dateValue: string
  sectorName: string
  rows: ReportSummaryRow[]
  footer: string
}
export interface ReportColors {
  barFrom: string
  barTo: string
  border: string
  barText: string
}

export type {
  PhotoLayout,
  SheetStyle,
  SummaryTheme,
  ReportFont,
  ReportStyle,
} from './reportTemplates'
import {
  DEFAULT_STYLE,
  FONTS,
  PHOTO_LAYOUTS,
  photoPageSpec,
  REPORT_FONTS,
  SHEET_STYLES,
  SUMMARY_THEMES,
  THEMES,
  type ReportFont,
  type ReportStyle,
} from './reportTemplates'
import type { WordDataRef } from './DesignExportMenu'
import { builtinCoverId, coverCtxForPath, coverTemplateById, type CoverContext } from '@features/media/lib/cover-templates'
import CoverTemplate from '../../components/CoverTemplate'

export interface DesignReportData {
  title: string
  sector?: SectorParent
  periodType?: PeriodType
  periodStart?: string
  periodEnd?: string
  coverUrl?: string | null
  /** 00200: مسار الغلاف (قد يكون قالباً جاهزاً builtin:…) + الشفت لنصوص الغلاف الحيّة */
  coverPath?: string | null
  shift?: 'morning' | 'night' | null
  groups: Array<{ workType: string; photos: ReportPhoto[] }>
  /** نص الورقة الوسطية المحفوظ لكل نوع عمل */
  sheets?: Record<string, string>
  summary?: ReportSummary | null
  colors?: ReportColors | null
  style?: ReportStyle | null
  /** 00202: يُسجَّل فيه مزوّد بيانات ملف Word (الحالة الحية للتقرير) لتستخدمه قائمة التصدير */
  wordDataRef?: WordDataRef
  /** 00282: تبديل موضعي صورتين بالسحب والإفلات داخل المعاينة (يُحفظ ترتيبها فوراً) */
  onSwapPhotos?: (rowIdA: string, rowIdB: string) => void
  onSaveReport?: (
    sheets: Array<{ workType: string; text: string }>,
    captions: Array<{ rowId: string; text: string; fit: 'contain' | 'cover'; zoom: number }>,
    extra: { summary: ReportSummary; colors: ReportColors; style: ReportStyle },
  ) => Promise<void>
}

export const AUTOSAVE_DELAY_MS = 1500

const AR_MONTHS = [
  'كانون الثاني',
  'شباط',
  'آذار',
  'نيسان',
  'أيار',
  'حزيران',
  'تموز',
  'آب',
  'أيلول',
  'تشرين الأول',
  'تشرين الثاني',
  'كانون الأول',
]
const arDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** اسم الخط كما يعرفه Word (بلا بدائل CSS) */
export const WORD_FONT_NAME: Record<ReportFont, string> = { cairo: 'Cairo', tajawal: 'Tajawal', amiri: 'Amiri', kufi: 'Noto Kufi Arabic' }

const DEFAULT_COLORS: ReportColors = {
  barFrom: '#fbfbfb',
  barTo: '#c9c9c9',
  border: '#444444',
  barText: '#1a1a1a',
}

const chunk4 = <T,>(arr: T[]): T[][] => {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += 4) out.push(arr.slice(i, i + 4))
  return out
}

/** سطور الملخص المرتبطة بنوع التقرير — تُحدَّث تلقائياً عند تغيير النوع/الفترة */
export function periodSummaryFields(d: Pick<DesignReportData, 'sector' | 'periodType' | 'periodStart' | 'periodEnd'>): Pick<ReportSummary, 'reportLine' | 'subjectValue' | 'dateLabel' | 'dateValue'> {
  const sector = d.sector ?? 'karrada'
  const period = d.periodType ?? 'first_half'
  const range = periodRange(period)
  const start = d.periodStart || range.start
  const end = d.periodEnd || range.end
  if (period === 'daily')
    return {
      reportLine: `التقرير اليومي المصور / ${SECTOR_LABEL[sector]}`,
      subjectValue: `التقرير اليومي المصور للفعاليات المنجزة في قطاع ${SECTOR_LABEL[sector]}`,
      dateLabel: arWeekday(start),
      dateValue: slashDate(start),
    }
  if (period === 'weekly')
    return {
      reportLine: `التقرير الأسبوعي المصور / ${SECTOR_LABEL[sector]}`,
      subjectValue: `التقرير الأسبوعي المصور للفعاليات المنجزة في قطاع ${SECTOR_LABEL[sector]}`,
      dateLabel: 'التقرير الأسبوعي',
      dateValue: `من ${arDate(start)} الى ${arDate(end)}`,
    }
  return {
    reportLine: `التقرير المصور ${PERIOD_LABEL[period]} / ${SECTOR_LABEL[sector]}`,
    subjectValue: `التقرير المصور للفعاليات اليومية المصورة لقطاع ${SECTOR_LABEL[sector]}`,
    dateLabel: 'التاريخ من',
    dateValue: `من ${arDate(start)} الى ${arDate(end)}`,
  }
}

/** 00198 — مزامنة جدول «الفقرات المنجزة» مع فقرات التصميم الحالية:
 *  فقرة جديدة (تذكرة أُضيفت بعد إنشاء الجدول) تُلحق تلقائياً، وفقرة أُزيلت من التصميم يُحذف صفها (ما لم يكن صفاً كتبه المستخدم يدوياً)،
 *  مع الحفاظ على النصوص التي عدّلها المستخدم وإعادة الترقيم. */
export function syncSummaryRows(rows: ReportSummaryRow[], groups: Array<{ workType: string }>): ReportSummaryRow[] {
  const present = new Set(groups.map((g) => g.workType))
  // صفوف قديمة (بلا src) لا نعرف أصلها ⇒ تبقى؛ صف مرتبط بفقرة (src) يُحذف إن زالت فقرته ما لم يكن يدوياً
  const kept = rows.filter((r) => r.manual === true || r.src == null || present.has(r.src))
  const have = new Set(kept.map((r) => r.src ?? r.work))
  const added = groups.filter((g) => !have.has(g.workType)).map((g) => ({ t: '', work: g.workType, src: g.workType }))
  return [...kept, ...added].map((r, i) => ({ ...r, t: String(i + 1) }))
}

function buildDefaultSummary(d: DesignReportData): ReportSummary {
  const sector = d.sector ?? 'karrada'
  return {
    companyName: 'شركة جزيرة الأكارم وفيرست ترايد',
    orgLabel: 'الجهة المنظمة للتقرير',
    orgValue: 'شركة جزيرة الأكارم وفيرست ترايد',
    subjectLabel: 'موضوع التقرير',
    ...periodSummaryFields(d),
    sectorName: SECTOR_LABEL[sector] ?? sector,
    rows: d.groups.map((g, i) => ({ t: String(i + 1), work: g.workType, src: g.workType })),
    footer: 'الجهة المتصرفة لجنة الإشراف والمراقبة والتقييم في أمانة بغداد',
  }
}

/* نص قابل للتعديل بالنقر (شاشة فقط) — الطباعة تعرض القيمة النهائية */
function EditableText({
  value,
  onCommit,
  className,
  inputClassName,
  label,
  style,
}: {
  value: string
  onCommit?: (next: string) => void
  className: string
  inputClassName: string
  label: string
  style?: React.CSSProperties
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  if (!onCommit)
    return (
      <span className={className} style={style}>
        {value}
      </span>
    )
  if (editing) {
    return (
      <input
        autoFocus
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          setEditing(false)
          onCommit(draft.trim())
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setEditing(false)
            onCommit(draft.trim())
          }
        }}
        className={inputClassName}
        style={style}
      />
    )
  }
  return (
    <button
      type="button"
      title="انقر لتعديل النص"
      onClick={() => {
        setDraft(value)
        setEditing(true)
      }}
      className={`${className} rp-editable`}
      style={style}
    >
      {value}
    </button>
  )
}

function Pick<T extends string>({
  label,
  value,
  options,
  onPick,
  testId,
}: {
  label: string
  value: T
  options: Array<{ value: T; label: string }>
  onPick: (v: T) => void
  testId?: string
}) {
  return (
    <div data-testid={testId}>
      <p className="mb-1 text-[11px] font-black text-slate-700">{label}</p>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onPick(o.value)}
            className={`rounded-lg border px-2 py-1 text-[10px] font-bold ${
              o.value === value
                ? 'border-cyan-700 bg-cyan-700 text-white'
                : 'border-slate-300 bg-white text-slate-600 hover:border-cyan-400'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function DesignReportView({
  title,
  coverUrl,
  coverPath,
  shift,
  groups,
  sheets,
  summary,
  colors,
  style,
  onSaveReport,
  onSwapPhotos,
  wordDataRef,
  ...periodProps
}: DesignReportData) {
  // 00282: سحب وإفلات لتبديل موضعي صورتين
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const allPaths = useMemo(() => groups.flatMap((g) => g.photos.map((p) => p.path)), [groups])
  const urls = useSignedPhotoUrls(allPaths).data ?? {}

  // ملاءمة الأوراق لعرض الشاشة (الهاتف): الورقة A4 ثابتة القياس وتُصغَّر بصرياً بـ transform
  // دون المساس بالطباعة أو التصدير (كلاهما يقرأ الورقة بقياسها الحقيقي)
  const fitRef = useRef<HTMLDivElement>(null)
  const pagesRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ scale: 1, height: 0 })
  useEffect(() => {
    const wrap = fitRef.current
    const pages = pagesRef.current
    if (!wrap || !pages || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const natural = pages.offsetWidth || 1
      const scale = Math.min(1, wrap.clientWidth / natural)
      setFit((f) => (Math.abs(f.scale - scale) < 0.002 && f.height === Math.round(pages.offsetHeight * scale) ? f : { scale, height: Math.round(pages.offsetHeight * scale) }))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(wrap)
    ro.observe(pages)
    measure()
    // iPhone: ResizeObserver لا يكفي وحده — عند تدوير الشاشة أو تغيّر شريط العنوان
    // يحتاج المقياس إعادة حساب. بدون ذلك تبقى الورقة بمقياس الدوران السابق.
    window.addEventListener('orientationchange', measure)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('orientationchange', measure)
      window.removeEventListener('resize', measure)
    }
  }, [])

  const [sheetTexts, setSheetTexts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const g of groups) init[g.workType] = sheets?.[g.workType] ?? g.workType
    return init
  })
  const [captions, setCaptions] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const g of groups)
      for (const p of g.photos) init[p.rowId] = p.reportCaption ?? p.caption ?? g.workType
    return init
  })
  const [fits, setFits] = useState<Record<string, { fit: 'contain' | 'cover'; zoom: number }>>(() => {
    const init: Record<string, { fit: 'contain' | 'cover'; zoom: number }> = {}
    for (const g of groups)
      for (const p of g.photos) init[p.rowId] = { fit: p.fit ?? 'contain', zoom: p.zoom ?? 1 }
    return init
  })
  const [sum, setSum] = useState<ReportSummary>(() =>
    summary ?? buildDefaultSummary({ ...periodProps, title, groups }),
  )
  const [cols, setCols] = useState<ReportColors>(() => ({ ...DEFAULT_COLORS, ...colors }))
  const [sty, setSty] = useState<ReportStyle>(() => ({ ...DEFAULT_STYLE, ...style }))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)

  const editable = Boolean(onSaveReport)
  const mark = () => setDirty(true)
  const theme = THEMES[sty.summaryTheme]

  const patchSum = (patch: Partial<ReportSummary>) => {
    setSum((s) => ({ ...s, ...patch }))
    mark()
  }
  const patchSty = (patch: Partial<ReportStyle>) => {
    setSty((s) => ({ ...s, ...patch }))
    mark()
  }

  const pageCount = 2 + groups.reduce((acc, g) => acc + 1 + Math.ceil(g.photos.length / 4), 0)

  const save = async () => {
    if (!onSaveReport) return
    setSaving(true)
    try {
      await onSaveReport(
        Object.entries(sheetTexts).map(([workType, text]) => ({ workType, text })),
        Object.entries(captions).map(([rowId, text]) => ({
          rowId,
          text,
          fit: fits[rowId]?.fit ?? 'contain',
          zoom: fits[rowId]?.zoom ?? 1,
        })),
        { summary: sum, colors: cols, style: sty },
      )
      setDirty(false)
    } finally {
      setSaving(false)
    }
  }

  /* فقرات التصميم تغيّرت (أُضيفت تذكرة / حُذفت فقرة) ⇒ جدول الفقرات يتبعها تلقائياً */
  const groupsKey = groups.map((g) => g.workType).join('|')
  useEffect(() => {
    setSum((s) => {
      const next = syncSummaryRows(s.rows, groups)
      const same = next.length === s.rows.length && next.every((r, i) => r.work === s.rows[i]?.work && r.t === s.rows[i]?.t)
      if (same) return s
      if (editable) setDirty(true)
      return { ...s, rows: next }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupsKey])

  /* تغيير نوع التقرير/فترته بعد الإنشاء يحدّث سطور التاريخ والعنوان تلقائياً (يومي ← «يوم الخميس» + التاريخ) */
  const periodKey = `${periodProps.periodType ?? ''}|${periodProps.periodStart ?? ''}|${periodProps.periodEnd ?? ''}|${periodProps.sector ?? ''}`
  const periodKeyRef = useRef(periodKey)
  useEffect(() => {
    if (periodKeyRef.current === periodKey) return
    periodKeyRef.current = periodKey
    setSum((s) => ({ ...s, ...periodSummaryFields(periodProps) }))
    setDirty(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodKey])

  /* حفظ تلقائي: أي تعديل (نص/لون/قالب/تكبير صورة/قص) يُحفظ بعد ثانية ونصف من آخر تغيير،
     فلا يضيع شيء عند تحديث الصفحة أو إغلاقها — زر «حفظ التعديلات» يبقى للحفظ الفوري. */
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    if (!dirty || !editable) return
    const t = window.setTimeout(() => void saveRef.current(), AUTOSAVE_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [dirty, editable, sheetTexts, captions, fits, sum, cols, sty])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // 00200: غلاف قالب جاهز بنصوص حيّة
  const builtinDef = coverTemplateById(builtinCoverId(coverPath))
  const coverCtx: CoverContext = {
    periodType: periodProps.periodType ?? 'first_half',
    sector: periodProps.sector ?? 'karrada',
    periodStart: periodProps.periodStart ?? '',
    periodEnd: periodProps.periodEnd ?? '',
    shift: shift ?? null,
  }

  const barStyle = {
    background: `linear-gradient(${cols.barFrom}, ${cols.barTo})`,
    borderBottom: `1px solid ${cols.border}`,
    color: cols.barText,
  }
  const cellStyle = { border: `1px solid ${cols.border}` }

  // 00202: بيانات ملف Word من الحالة الحية (النصوص المعدّلة، العبارات، الألوان، الخط) — نفس ما تراه المعاينة
  useEffect(() => {
    if (!wordDataRef) return
    wordDataRef.current = () => ({
      title,
      coverUrl: builtinDef ? null : (coverUrl ?? null),
      coverNode: builtinDef ? () => document.querySelector<HTMLElement>('#design-report [data-cover-template]') : undefined,
      summary: sum,
      theme,
      colors: cols,
      fontName: WORD_FONT_NAME[sty.font],
      photoLayout: sty.photoLayout,
      logos: { company: '/report-assets/logo-company.png', baghdad: '/report-assets/logo-baghdad.png' },
      groups: groups.map((g) => ({
        workType: g.workType,
        sheetText: sheetTexts[g.workType] ?? g.workType,
        photos: g.photos.filter((p) => urls[p.path]).map((p) => ({ url: urls[p.path]!, caption: captions[p.rowId] ?? p.caption ?? g.workType })),
      })),
    })
    return () => {
      wordDataRef.current = null
    }
  })

  return (
    <div id="design-report" dir="rtl" style={{ fontFamily: FONTS[sty.font] }}>
      <style>{`
        #design-report { background: transparent; }
        .rp-workspace { display: flex; flex-direction: column; gap: 16px; }
        @media (min-width: 1024px) { .rp-workspace { flex-direction: row; align-items: flex-start; } }
        .rp-panel { width: 100%; }
        @media (min-width: 1024px) {
          .rp-panel { width: 290px; flex-shrink: 0; position: sticky; top: 8px; }
        }
        /* overflow-x:auto بدل hidden: الورقة A4 أوسع من أي هاتف (718px)، وكانت تُقصّ
           فلا يصل المستخدم لبقية العرض ولا لبقية الصفحات. الآن يمكن السحب أفقياً،
           ومع ذلك تبقى الورقة مصغَّرة لتناسب العرض (transform) فلا حاجة للسحب عادةً. */
        .rp-fit { min-width: 0; flex: 1; overflow-x: auto; overflow-y: visible; -webkit-overflow-scrolling: touch; }
        .rp-pages { width: 190mm; margin: 0 auto; transform-origin: top right; }
        .rp-fit[data-scaled='true'] .rp-pages { margin: 0; margin-inline-start: auto; }
        .rp-page {
          position: relative;
          width: 190mm;
          height: 277mm;
          margin: 0 auto 6mm;
          background: #fff;
          box-shadow: 0 2px 12px rgb(15 23 42 / 0.18);
          break-after: page;
          page-break-after: always;
          overflow: hidden;
        }
        .rp-page:last-of-type { break-after: auto; page-break-after: auto; margin-bottom: 0; }
        .rp-cover-img { width: 100%; height: 100%; object-fit: contain; display: block; }
        .rp-sheet-inner {
          position: absolute;
          inset: 5mm;
          border: 2px solid #111;
          display: grid;
          place-items: center;
          padding: 8mm;
        }
        .rp-sheet-inner[data-style='double'] { border: 2mm double #111; }
        .rp-sheet-inner[data-style='plain'] { border: 0; }
        .rp-sheet-inner[data-style='underline'] { border: 0; }
        .rp-sheet-inner[data-style='underline'] .rp-sheet-text {
          border-bottom: 1mm solid #111;
          padding-bottom: 4mm;
        }
        .rp-sheet-text {
          font-size: 15pt;
          font-weight: 700;
          color: #111;
          text-align: center;
          line-height: 1.9;
          max-width: 100%;
        }
        .rp-sheet-input {
          width: 100%;
          font-size: 15pt;
          font-weight: 700;
          color: #111;
          text-align: center;
          border: none;
          border-bottom: 1px dashed #0891b2;
          outline: none;
          background: #f0fdff;
          padding: 2mm;
        }
        /* صفحة الجدول الرسمية */
        .rp-summary { position: absolute; inset: 12mm 14mm; display: flex; flex-direction: column; }
        .rp-summary table { border-collapse: collapse; width: 100%; }
        .rp-summary td, .rp-summary th { border: 1px solid #7ba7d7; padding: 2mm 3mm; font-size: 10pt; }
        .rp-sum-in { width: 100%; border: 0; outline: none; background: transparent; font: inherit; text-align: inherit; }
        .rp-grid {
          position: absolute;
          inset: 4mm;
          display: grid;
          grid-template-columns: 1fr 1fr;
          grid-template-rows: 1fr 1fr;
          gap: 2.5mm;
        }
        /* 00282: شكل الشبكة (الأعمدة/الصفوف/مواضع الخلايا) يأتي من photoPageSpec كأنماط مضمّنة لكل قالب وكل عدد (١–٤) */
        .rp-grid[data-layout='round'] .rp-cell { border-radius: 3mm; overflow: hidden; }
        .rp-grid[data-layout='polaroid'] { gap: 5mm; inset: 6mm; }
        .rp-grid[data-layout='polaroid'] .rp-cell { padding: 3mm 3mm 0; background: #fff; box-shadow: 0 1.5mm 4mm rgb(0 0 0 / 0.25); border-radius: 1mm; }
        .rp-grid[data-layout='polaroid'] .rp-cell .rp-bar { order: 2; }
        .rp-grid[data-layout='polaroid'] .rp-cell .rp-photo { order: 1; }
        .rp-cell[draggable='true'] { cursor: grab; }
        .rp-cell[data-dragging='true'] { opacity: 0.45; }
        .rp-cell[data-over='true'] { outline: 1.2mm dashed #0891b2; outline-offset: -1.2mm; }
        .rp-cell { display: flex; flex-direction: column; min-height: 0; background: #fff; }
        .rp-bar { text-align: center; font-size: 10pt; font-weight: 800; padding: 1.6mm 1mm; width: 100%; }
        .rp-bar-input {
          width: 100%;
          text-align: center;
          font-size: 10pt;
          font-weight: 800;
          border: none;
          outline: none;
          background: #f0fdff;
          padding: 1.6mm 1mm;
        }
        .rp-photo { flex: 1; min-height: 0; background: #f1f5f9; overflow: hidden; position: relative; }
        .rp-photo img { width: 100%; height: 100%; display: block; }
        .rp-celltools { position: absolute; bottom: 1mm; left: 1mm; display: flex; gap: 1mm; }
        .rp-celltools button {
          width: 6mm; height: 6mm; display: grid; place-items: center;
          background: rgb(255 255 255 / 0.92); border: 1px solid #94a3b8; border-radius: 2mm;
          color: #0f172a; cursor: pointer;
        }
        .rp-editable { display: block; width: 100%; margin: 0; background: none; border: 0; }
        @media screen {
          .rp-editable { cursor: text; }
          .rp-editable:hover { outline: 1.5px dashed #0891b2; outline-offset: 2px; }
        }
        @media print {
          html, body { background: #fff !important; }
          [data-rp-overlay] {
            position: static !important;
            overflow: visible !important;
            background: #fff !important;
          }
          [data-rp-preview] { padding: 0 !important; border: 0 !important; background: none !important; }
          .rp-workspace { display: block !important; }
          .rp-fit { height: auto !important; overflow: visible !important; }
          .rp-pages { transform: none !important; width: auto !important; margin: 0 !important; }
          body * { visibility: hidden; }
          #design-report, #design-report * { visibility: visible; }
          #design-report { position: absolute; top: 0; inset-inline: 0; width: 100%; height: auto; }
          /* ألوان التقرير تُطبع كما هي دون الاعتماد على إعدادات المتصفح */
          #design-report, #design-report * {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .no-print { display: none !important; }
          /* هامش صفري: يلغي رؤوس وتذييلات المتصفح (التاريخ/العنوان/الرابط/الترقيم) */
          @page { size: A4; margin: 0; }
          .rp-page { box-shadow: none; margin: 0 auto; height: 296mm; }
        }
      `}</style>

      <div className="rp-workspace">
        {/* لوحة التخصيص — تشغل المساحات الفارغة بجانب الأوراق (شاشة فقط) */}
        {editable && (
          <aside className="rp-panel no-print space-y-3 rounded-2xl border border-slate-300 bg-white p-3 text-slate-700">
            <h3 className="text-sm font-black text-slate-800">لوحة تخصيص التقرير</h3>

            <div className="flex flex-wrap gap-1 text-[10px] font-bold">
              <span className={`rounded-full px-2 py-1 ${coverUrl || builtinDef ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-600'}`}>
                {coverUrl || builtinDef ? '✓ الغلاف جاهز' : '✗ بلا غلاف'}
              </span>
              <span className="rounded-full bg-sky-100 px-2 py-1 text-sky-700">{allPaths.length} صورة</span>
              <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-600">{pageCount} ورقة</span>
              <span className={`rounded-full px-2 py-1 ${dirty ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                {dirty ? 'تعديلات غير محفوظة' : 'كل شيء محفوظ'}
              </span>
            </div>

            <Pick
              testId="pick-layout"
              label="قالب صفحات الصور (4 بالصفحة)"
              value={sty.photoLayout}
              options={PHOTO_LAYOUTS}
              onPick={(v) => patchSty({ photoLayout: v })}
            />
            <Pick
              testId="pick-sheet"
              label="قالب ورقة النص الوسطية"
              value={sty.sheetStyle}
              options={SHEET_STYLES}
              onPick={(v) => patchSty({ sheetStyle: v })}
            />
            <Pick
              testId="pick-theme"
              label="ثيم صفحة الجدول"
              value={sty.summaryTheme}
              options={SUMMARY_THEMES}
              onPick={(v) => patchSty({ summaryTheme: v })}
            />
            <Pick
              testId="pick-font"
              label="خط التقرير"
              value={sty.font}
              options={REPORT_FONTS}
              onPick={(v) => patchSty({ font: v })}
            />

            <div>
              <p className="mb-1 text-[11px] font-black text-slate-700">ألوان شريط العبارة والحدود</p>
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                <label className="flex items-center gap-1">
                  الشريط
                  <input
                    aria-label="لون الشريط العلوي"
                    type="color"
                    value={cols.barFrom}
                    onChange={(e) => {
                      setCols((c) => ({ ...c, barFrom: e.target.value }))
                      mark()
                    }}
                  />
                  <input
                    aria-label="لون الشريط السفلي"
                    type="color"
                    value={cols.barTo}
                    onChange={(e) => {
                      setCols((c) => ({ ...c, barTo: e.target.value }))
                      mark()
                    }}
                  />
                </label>
                <label className="flex items-center gap-1">
                  الحدود
                  <input
                    aria-label="لون الحدود"
                    type="color"
                    value={cols.border}
                    onChange={(e) => {
                      setCols((c) => ({ ...c, border: e.target.value }))
                      mark()
                    }}
                  />
                </label>
                <label className="flex items-center gap-1">
                  النص
                  <input
                    aria-label="لون نص الشريط"
                    type="color"
                    value={cols.barText}
                    onChange={(e) => {
                      setCols((c) => ({ ...c, barText: e.target.value }))
                      mark()
                    }}
                  />
                </label>
              </div>
            </div>

            <button
              type="button"
              data-testid="report-save"
              onClick={() => void save()}
              disabled={saving || !dirty}
              className="w-full rounded-xl bg-cyan-700 py-2 text-sm font-black text-white disabled:opacity-40"
            >
              {saving ? 'جارٍ الحفظ…' : dirty ? 'حفظ التعديلات (يُحفظ تلقائياً)' : 'كل التعديلات محفوظة'}
            </button>
          </aside>
        )}

        <div ref={fitRef} className="rp-fit" data-scaled={fit.scale < 1 ? 'true' : 'false'} data-testid="rp-fit" style={fit.scale < 1 ? { height: fit.height } : undefined}>
        <div ref={pagesRef} className="rp-pages" style={fit.scale < 1 ? { transform: `scale(${fit.scale})` } : undefined}>
          {/* الورقة 1: الغلاف اليدوي كما هو */}
          <section className="rp-page">
            {builtinDef ? (
              <CoverTemplate def={builtinDef} ctx={coverCtxForPath(coverCtx, coverPath)} className="rp-cover-img" />
            ) : coverUrl ? (
              <ExportableImage src={coverUrl} alt="غلاف التقرير" className="rp-cover-img" />
            ) : (
              <div className="rp-sheet-inner" data-style={sty.sheetStyle}>
                <p className="rp-sheet-text">{title}</p>
              </div>
            )}
          </section>

          {/* الورقة 2: صفحة الجدول الرسمية — قابلة للتعديل بالكامل */}
          <section className="rp-page">
            <div className="rp-summary">
              <div className="flex items-start justify-between gap-2 pb-2">
                <img src="/report-assets/logo-company.png" alt="شعار الشركة" className="h-16 w-28 object-contain" />
                <div className="pt-1 text-center">
                  <EditableText
                    label="اسم الشركة"
                    value={sum.companyName}
                    onCommit={editable ? (v) => patchSum({ companyName: v }) : undefined}
                    className="text-[13pt] font-black text-blue-800"
                    inputClassName="rp-sum-in text-center font-black text-blue-800"
                  />
                  <EditableText
                    label="سطر التقرير"
                    value={sum.reportLine}
                    onCommit={editable ? (v) => patchSum({ reportLine: v }) : undefined}
                    className="mt-1 text-[11pt] font-bold text-amber-600"
                    inputClassName="rp-sum-in text-center font-bold text-amber-600"
                  />
                </div>
                <img src="/report-assets/logo-baghdad.png" alt="شعار أمانة بغداد" className="h-16 w-24 object-contain" />
              </div>

              <table>
                <colgroup>
                  <col />
                  <col style={{ width: '26mm' }} />
                  <col style={{ width: '10mm' }} />
                </colgroup>
                <tbody>
                  {[
                    { l: sum.orgLabel, lv: sum.orgValue, lk: 'orgLabel', vk: 'orgValue', ll: 'عنوان الجهة', vl: 'قيمة الجهة' },
                    {
                      l: sum.subjectLabel,
                      lv: sum.subjectValue,
                      lk: 'subjectLabel',
                      vk: 'subjectValue',
                      ll: 'عنوان الموضوع',
                      vl: 'قيمة الموضوع',
                    },
                    { l: sum.dateLabel, lv: sum.dateValue, lk: 'dateLabel', vk: 'dateValue', ll: 'عنوان التاريخ', vl: 'قيمة التاريخ' },
                  ].map((row, i) => (
                    <tr key={row.vk} style={{ background: theme[i]!.bg, color: theme[i]!.fg }}>
                      <td className="font-black">
                        <EditableText
                          label={row.ll}
                          value={row.l}
                          onCommit={editable ? (v) => patchSum({ [row.lk]: v } as Partial<ReportSummary>) : undefined}
                          className="font-black"
                          inputClassName="rp-sum-in font-black"
                          style={{ color: theme[i]!.fg }}
                        />
                      </td>
                      <td colSpan={2} className={i === 2 ? 'font-bold' : ''}>
                        <EditableText
                          label={row.vl}
                          value={row.lv}
                          onCommit={editable ? (v) => patchSum({ [row.vk]: v } as Partial<ReportSummary>) : undefined}
                          className={i === 2 ? 'font-bold' : ''}
                          inputClassName="rp-sum-in"
                          style={{ color: theme[i]!.fg }}
                        />
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-sky-100">
                    <td className="font-black text-sky-900">الفقرات المنجزة</td>
                    <td className="text-center font-black text-sky-900">اسم القاطع</td>
                    <td className="text-center font-black text-sky-900">ت</td>
                  </tr>
                  {sum.rows.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <span className="flex items-center gap-1">
                          <EditableText
                            label={`فقرة ${i + 1}`}
                            value={r.work}
                            onCommit={
                              editable
                                ? (v) =>
                                    patchSum({
                                      rows: sum.rows.map((row, j) => (j === i ? { ...row, work: v } : row)),
                                    })
                                : undefined
                            }
                            className="text-right"
                            inputClassName="rp-sum-in"
                          />
                          {editable && (
                            <button
                              type="button"
                              aria-label={`حذف فقرة ${i + 1}`}
                              className="no-print text-[9px] text-red-300 hover:text-red-600"
                              onClick={() => patchSum({ rows: sum.rows.filter((_, j) => j !== i) })}
                            >
                              ✕
                            </button>
                          )}
                        </span>
                      </td>
                      {i === 0 && (
                        <td rowSpan={sum.rows.length} className="text-center align-middle font-bold text-sky-900">
                          {/* التدوير على عنصر داخلي لا على الخلية: تحويلات <td> تُرسم معكوسة في لقطات SVG (التصدير) */}
                          <div className="grid size-full place-items-center">
                            <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>
                              <EditableText
                                label="اسم القاطع"
                                value={sum.sectorName}
                                onCommit={editable ? (v) => patchSum({ sectorName: v }) : undefined}
                                className="font-bold"
                                inputClassName="rp-sum-in font-bold"
                              />
                            </div>
                          </div>
                        </td>
                      )}
                      <td className="text-center">{r.t}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {editable && (
                <button
                  type="button"
                  className="no-print mt-1 self-start rounded-lg border px-2 py-1 text-[10px] font-bold text-sky-800"
                  onClick={() =>
                    patchSum({ rows: [...sum.rows, { t: String(sum.rows.length + 1), work: 'فقرة جديدة', manual: true }] })
                  }
                >
                  + إضافة فقرة
                </button>
              )}

              <div className="mt-auto">
                <div className="px-3 py-2 text-center" style={{ background: theme[0]!.bg }}>
                  <EditableText
                    label="تذييل الصفحة"
                    value={sum.footer}
                    onCommit={editable ? (v) => patchSum({ footer: v }) : undefined}
                    className="text-[10pt] font-black text-white"
                    inputClassName="rp-sum-in text-center font-black text-white"
                    style={{ color: theme[0]!.fg }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* لكل نوع عمل: ورقة نص ثم صفحات 4 صور */}
          {groups.map((g) => (
            <div key={g.workType}>
              <section className="rp-page">
                <div className="rp-sheet-inner" data-style={sty.sheetStyle}>
                  <EditableText
                    label={`نص ورقة ${g.workType}`}
                    value={sheetTexts[g.workType] ?? g.workType}
                    onCommit={
                      editable
                        ? (next) => {
                            setSheetTexts((s) => ({ ...s, [g.workType]: next }))
                            mark()
                          }
                        : undefined
                    }
                    className="rp-sheet-text"
                    inputClassName="rp-sheet-input"
                  />
                </div>
              </section>

              {chunk4(g.photos).map((four, i) => {
                const spec = photoPageSpec(sty.photoLayout, four.length)
                return (
                <section key={`${g.workType}-${i}`} className="rp-page">
                  <div className="rp-grid" data-layout={sty.photoLayout} data-count={four.length} style={{ gridTemplateColumns: spec.cols, gridTemplateRows: spec.rows }}>
                    {four.map((p, ci) => {
                      const fz = fits[p.rowId] ?? { fit: 'contain' as const, zoom: 1 }
                      const area = spec.cells[ci] ?? spec.cells[spec.cells.length - 1]!
                      const canDrag = editable && Boolean(onSwapPhotos)
                      return (
                        <figure
                          key={p.rowId}
                          className="rp-cell"
                          data-row-id={p.rowId}
                          data-dragging={dragId === p.rowId || undefined}
                          data-over={(overId === p.rowId && dragId !== p.rowId) || undefined}
                          draggable={canDrag || undefined}
                          onDragStart={canDrag ? (e) => { setDragId(p.rowId); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.rowId) } : undefined}
                          onDragOver={canDrag ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overId !== p.rowId) setOverId(p.rowId) } : undefined}
                          onDragLeave={canDrag ? () => setOverId((o) => (o === p.rowId ? null : o)) : undefined}
                          onDragEnd={canDrag ? () => { setDragId(null); setOverId(null) } : undefined}
                          onDrop={canDrag ? (e) => {
                            e.preventDefault()
                            const src = dragId ?? e.dataTransfer.getData('text/plain')
                            setDragId(null); setOverId(null)
                            if (src && src !== p.rowId) onSwapPhotos!(src, p.rowId)
                          } : undefined}
                          title={canDrag ? 'اسحب الصورة وأفلتها على صورة أخرى لتبديل موضعيهما' : undefined}
                          style={{ ...cellStyle, gridColumn: area.col, gridRow: area.row }}>
                          <EditableText
                            label={`عبارة صورة ${g.workType}`}
                            value={captions[p.rowId] ?? p.caption ?? g.workType}
                            onCommit={
                              editable
                                ? (next) => {
                                    setCaptions((c) => ({ ...c, [p.rowId]: next }))
                                    mark()
                                  }
                                : undefined
                            }
                            className="rp-bar"
                            inputClassName="rp-bar-input"
                            style={barStyle}
                          />
                          <div className="rp-photo">
                            {urls[p.path] ? (
                              <ExportableImage
                                src={urls[p.path] ?? ''}
                                alt={captions[p.rowId] ?? g.workType}
                                loading="lazy"
                                style={{
                                  objectFit: fz.fit,
                                  transform: fz.zoom !== 1 ? `scale(${fz.zoom})` : undefined,
                                  transformOrigin: 'center',
                                }}
                              />
                            ) : (
                              <div className="grid size-full place-items-center text-xs text-slate-300">…</div>
                            )}
                            {editable && (
                              <div className="rp-celltools no-print">
                                <button
                                  type="button"
                                  aria-label="تبديل ملء/احتواء"
                                  title={fz.fit === 'contain' ? 'عرض كامل — انقر للملء' : 'ملء — انقر للعرض الكامل'}
                                  onClick={() => {
                                    setFits((f) => ({
                                      ...f,
                                      [p.rowId]: { ...fz, fit: fz.fit === 'contain' ? 'cover' : 'contain' },
                                    }))
                                    mark()
                                  }}
                                >
                                  {fz.fit === 'contain' ? <Maximize2 size={12} /> : <Minimize2 size={12} />}
                                </button>
                                <button
                                  type="button"
                                  aria-label="تقريب"
                                  onClick={() => {
                                    setFits((f) => ({
                                      ...f,
                                      [p.rowId]: { ...fz, zoom: Math.min(3, +(fz.zoom + 0.25).toFixed(2)) },
                                    }))
                                    mark()
                                  }}
                                >
                                  <ZoomIn size={12} />
                                </button>
                                <button
                                  type="button"
                                  aria-label="إبعاد"
                                  onClick={() => {
                                    setFits((f) => ({
                                      ...f,
                                      [p.rowId]: { ...fz, zoom: Math.max(0.5, +(fz.zoom - 0.25).toFixed(2)) },
                                    }))
                                    mark()
                                  }}
                                >
                                  <ZoomOut size={12} />
                                </button>
                              </div>
                            )}
                          </div>
                        </figure>
                      )
                    })}
                  </div>
                </section>
                )
              })}
            </div>
          ))}
        </div>
        </div>
      </div>
    </div>
  )
}
