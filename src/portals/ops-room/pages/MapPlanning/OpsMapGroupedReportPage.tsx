/**
 * التقرير المعتمد — «الازقة المزارة لاليات شركة جزيرة الاكرام»
 *
 * يحاكي ورقة الشركة الورقية (2026-11-19) لكن ببيانات GPS حقيقية:
 *   رقم الآلية · اسم السائق · المركز البلدي · رقم المحلة · الأزقة · الملاحظات
 * وصفّ واحد لكل (آلية × محلة)، والأزقة أرقام مفصولة بفاصلة.
 *
 * الفرق الجوهري عن الصفحة الورقية: كل رقم هنا **قابل للتتبع** إلى زيارة
 * مسجَّلة، والشوارع تبقى بلا محلة كما هي في الخريطة — لا تخمين ولا اشتقاق.
 *
 * الفلاتر كلها على الخادم (RPC) لا على العميل: جدول بـ٨ أزون × ٣٠ يوماً
 * لا يُحمَّل كاملاً ليُفلتر في المتصفح.
 */
import { useMemo, useState } from 'react'
import { Download, FileSpreadsheet, FileText, Filter, Info, Printer, X } from 'lucide-react'
import { ExecPageHeader } from '@components/executive/ExecPageHeader'
import { useUrlState } from '@features/map-planning/hooks/useUrlState'
import { baghdadDayKey, isBaghdadDayKey, shiftBaghdadDay } from '@features/map-planning/lib/baghdad-day'
import { buildExcelReport, saveWorkbookBuffer, type ReportColumn } from '@lib/export/excel-report'
import { exportTablePdf, type PdfColumn } from '@lib/export/table-pdf'
import {
  COLUMN_OPTIONS,
  COLUMN_PRESETS,
  DEFAULT_COLUMNS,
  canPickColumns,
  columnsForKind,
  pickForKind,
  rowsForKind,
  sanitizeColumns,
} from '@features/map-planning/export-columns-grouped'
import { archiveReport, bytesText, type ArchiveResult } from '@features/map-planning/report-archive'
import {
  EXPORT_KINDS,
  ALLEYS_ONLY_COLUMNS,
  STREETS_ONLY_COLUMNS,
  alleysOnlyRows,
  buildSummarySheet,
  SUMMARY_COLUMNS,
  UNCERTAIN_COLUMNS,
  exportKind,
  extraSheetsFor,
  streetsOnlyRows,
  uncertainRows,
  type ExportKindId,
} from '@features/map-planning/export-kinds'
import {
  GROUPED_HEADER,
  baghdadTime,
  dayText,
  groupedDwellText,
  groupedSheetName,
  groupedTitle,
  groupedTitleNeutral,
  groupedTotalRow,
  notesOf,
  sourceBadge,
  type GroupedContext,
} from '@features/map-planning/grouped-export'
import {
  useGroupedDrivers,
  useMapZones,
  useVehicleVisitsGrouped,
  useVehiclesDay,
  type GroupedFilters,
} from '@features/map-planning/hooks/useMapPlanning'
import { MAHALLA_SOURCE_HINT_AR, type GroupedVisitRow } from '@sdk/map-planning.sdk'
import { useShiftLabel } from '@features/hr-shifts/hooks'
import { ShiftSelect } from '@features/hr-shifts/ShiftSelect'

/** الافتراضي «أمس» — التقرير المعتمد يُطلب بعد انتهاء اليوم لا خلاله */
const daysAgoBaghdad = (n: number) => shiftBaghdadDay(baghdadDayKey(), -n)

const hhmm = (v: string | null | undefined) =>
  v
    ? new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Baghdad',
      }).format(new Date(v))
    : '—'

export default function MapGroupedReportPage() {
  const { data: zones = [] } = useMapZones()
  /**
   * الزون والمدى في العنوان: رابط «تقرير الكراج من ٢٠ إلى ٢٣» هو ما يُطلَب
   * فعلياً عند مراجعة تقرير، وكان يُعاد بناؤه يدوياً في كل مرّة.
   */
  const [zoneParam, setZoneId] = useUrlState<string | null>('zone', {
    fallback: null,
    parse: (raw) => raw || undefined,
    serialize: (v) => v ?? '',
  })
  const activeZoneId = zoneParam ?? zones[0]?.id ?? null
  const [from, setFrom] = useUrlState<string>('from', {
    fallback: daysAgoBaghdad(1),
    parse: (raw) => (isBaghdadDayKey(raw) ? raw : undefined),
  })
  const [to, setTo] = useUrlState<string>('to', {
    fallback: baghdadDayKey(),
    parse: (raw) => (isBaghdadDayKey(raw) ? raw : undefined),
  })
  const [filters, setFilters] = useState<GroupedFilters>({})
  const [showAllCols, setShowAllCols] = useState(false)
  const [busy, setBusy] = useState(false)
  /**
   * الأعمدة المختارة — في العنوان لا في الحالة المحلية.
   * السبب: من يضبط «الآلية + الزيارات» ثم يشارك الرابط يجب أن يجد زميله نفس
   * الضبط. والحالة المحلية وحدها تُفقد عند التحديث.
   */
  const [pickedCols, setPickedCols] = useUrlState<string>('cols', {
    fallback: DEFAULT_COLUMNS.join(','),
    parse: (raw) => {
      const clean = sanitizeColumns(raw.split(',').filter(Boolean))
      return clean.length > 0 ? clean.join(',') : undefined
    },
  })
  const selectedColumns = useMemo(
    () => sanitizeColumns(pickedCols.split(',').filter(Boolean)),
    [pickedCols],
  )
  /** نوع التصدير المختار حالياً — يتحكّم بمُنتقي الأعمدة وبزر PDF */
  const [activeKind, setActiveKind] = useUrlState<string>('ekind', {
    fallback: 'sheet',
    parse: (raw) => (EXPORT_KINDS.some((k) => k.id === raw) ? raw : undefined),
  })
  /**
   * عدد أعمدة النوع الفعلي.
   *
   * ⚠ الواجهة كانت تعرض `selectedColumns.length` لكل الأنواع، بينما الأنواع
   * الثابتة تصدّر أعمدة نوعها وحدها. الرقم الآن يصف **ما سيخرج فعلاً**:
   * تقاطع الاختيار مع أعمدة النوع، لا طول قائمة الاختيار.
   */
  const kindColumnCount = useMemo(() => {
    if (activeKind === 'alley') return pickForKind(ALLEYS_ONLY_COLUMNS, selectedColumns).length
    if (activeKind === 'street') return pickForKind(STREETS_ONLY_COLUMNS, selectedColumns).length
    if (activeKind === 'uncertain') return pickForKind(UNCERTAIN_COLUMNS, selectedColumns).length
    if (activeKind === 'driver' || activeKind === 'vehicle' || activeKind === 'mahalla') {
      return pickForKind(SUMMARY_COLUMNS, selectedColumns).length
    }
    return selectedColumns.length
  }, [activeKind, selectedColumns])

  /** تسمية مختصرة لعدد الأعمدة — تُعرض فوق أزرار التصدير */
  const selectedColumnsCountLabel = canPickColumns(activeKind)
    ? `${kindColumnCount} عموداً في الملف`
    : activeKind === 'full'
      ? 'كل الأعمدة'
      : 'أعمدة الورقة المعتمدة'

  /**
   * نتيجة الأرشفة آخر تصدير. نحتفظ بها بدل رسالة عابرة لأن المستخدم
   * يحتاج **البصمة** بعد الإغلاق — هي رقم الإثبات الذي يُطابق الملف المرسل.
   * `error` نصّ صريح: الرفع قد يفشل والتنزيل ينجح، ويجب أن يعرف أيّهما.
   */
  const [archived, setArchived] = useState<ArchiveResult | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)

  const {
    data: rows = [],
    isLoading,
    isError,
    error,
  } = useVehicleVisitsGrouped(activeZoneId, from, to, filters)
  // الآليات التي عملت فعلاً — لا نعرض قائمة الأسطول كاملة ليختار منها ما لا بيانات له
  const { data: vehicles = [] } = useVehiclesDay(activeZoneId, to)

  const zoneName = useMemo(
    () => zones.find((z) => z.id === activeZoneId)?.name ?? null,
    [zones, activeZoneId],
  )

  /**
   * الشفت من `hr_shifts` حيّاً. كان `shiftLabel` الثابت يعرف ثلاثة رموز فقط،
   * فالشفت المرن (`shift_08f99593` — «مرن صباحي» 05:00→17:00) كان يظهر خاماً
   * في الورقة ولا يمكن تصفيته البتة. المصدر الآن واحد مع بقية المنصة.
   */
  const shiftLabel = useShiftLabel()

  const ctx: GroupedContext = useMemo(
    () => ({ zoneName: zoneName ?? '—', shiftLabel, day: from === to ? from : `${from} ← ${to}` }),
    [zoneName, from, to, shiftLabel],
  )

  const totals = useMemo(() => {
    const visits = rows.reduce((a, r) => a + r.visits_count, 0)
    const alleys = rows.reduce((a, r) => a + r.alleys_count, 0)
    const streets = rows.reduce((a, r) => a + r.streets_count, 0)
    const conf = rows.reduce((a, r) => a + r.confirmed_count, 0)
    const streetsOnly = rows.filter((r) => r.street_mahalla_source === 'street').length
    const unknown = rows.filter((r) => r.street_mahalla_source === 'unknown').length
    const uncertain = rows.reduce((a, r) => a + r.uncertain_count, 0)
    const totalDwell = rows.reduce((a, r) => a + r.total_dwell_seconds, 0)
    const dwellMinutes = Math.round(totalDwell / 60)
    return {
      visits,
      alleys,
      streets,
      conf,
      uncertain,
      streetsOnly,
      unknown,
      dwellMinutes,
      rows: rows.length,
    }
  }, [rows])

  const activeFilterCount =
    (filters.vehicleId ? 1 : 0) +
    (filters.shift ? 1 : 0) +
    (filters.status ? 1 : 0) +
    (filters.mahalla ? 1 : 0) +
    (filters.respectVehicleZone === false ? 1 : 0) +
    (filters.driverId ? 1 : 0) +
    (filters.kind ? 1 : 0) +
    (filters.confirmedOnly ? 1 : 0)

  const setF = (patch: Partial<GroupedFilters>) => setFilters((f) => ({ ...f, ...patch }))

  const drivers = useGroupedDrivers(activeZoneId, from, to)
  const exportCtx = useMemo(
    () => ({ zoneName: zoneName ?? '—', day: ctx.day, filterCount: activeFilterCount }),
    [zoneName, ctx.day, activeFilterCount],
  )

  /**
   * تصدير Excel — نوع واحد مختار من ثمانية.
   *
   * القاعدة: كل نوع يُبنى من **نفس الصفوف** المعروضة. لا استعلام ثانٍ ولا
   * حساب موازٍ في التصدير — وإلا اختلف الملف عمّا على الشاشة، وهو أسوأ عيب
   * في تقرير رسمي. والأنواع ذات الأعمدة الثابتة (الأزقة/الشوارع/غير المؤكد)
   * تأخذ تعريف أعمدتها من `export-kinds.ts` لا من هنا.
   */
  /**
   * بناء الجدول مرة واحدة — ثم يُصدَّر إكسل أو PDF.
   *
   * لماذا دالة منفصلة عن التنزيل؟ لأن الصيغتين يجب أن تحملا **نفس الأعمدة
   * ونفس الصفوف بالضبط**. لو بنى كل مسار جدوله لاحتمل أن يختلفا، ولَما كان
   * لاختيار الأعمدة معنى موحّد. المصدر واحد، والمخرج يتغيّر فقط.
   */
  const buildTable = (kindId: ExportKindId): {
    columns: ReportColumn[]
    data: Record<string, unknown>[]
    totalRow?: Record<string, unknown>
  } => {
    /**
     * ⚠ كل نوع يمرّ على `pickForKind` — لا استثناء.
     *
     * كان العطل: الأنواع الثابتة (الأزقة · الشوارع · غير المؤكد · الملخّصات)
     * تعرض «N عموداً مختاراً» في الواجهة ثم تصدّر أعمدتها الكاملة. الواجهة
     * تعدّ بشيء والملف يعطي شيئاً آخر — أسوأ من ألا يوجد اختيار أصلاً.
     */
    if (kindId === 'alley') {
      return { columns: pickForKind(ALLEYS_ONLY_COLUMNS, selectedColumns), data: alleysOnlyRows(rows) }
    }
    if (kindId === 'street') {
      return { columns: pickForKind(STREETS_ONLY_COLUMNS, selectedColumns), data: streetsOnlyRows(rows) }
    }
    if (kindId === 'driver' || kindId === 'vehicle' || kindId === 'mahalla') {
      // الورقة الرئيسية = الملخّص نفسه، فلا نكرّره في extraSheets
      const sum = buildSummarySheet(kindId, rows, exportCtx)
      return {
        columns: pickForKind(sum.columns, selectedColumns),
        data: sum.rows,
        totalRow: sum.totalRow as Record<string, unknown>,
      }
    }
    if (kindId === 'uncertain') {
      return { columns: pickForKind(UNCERTAIN_COLUMNS, selectedColumns), data: uncertainRows(rows) }
    }
    // التفصيلي: sheet | full | custom — هنا يعمل اختيار الأعمدة
    const columns = columnsForKind(kindId, selectedColumns, showAllCols)
    const data = rowsForKind(kindId, rows, ctx, selectedColumns, showAllCols)
    return { columns, data, totalRow: groupedTotalRow(rows) as Record<string, unknown> | undefined }
  }

  /**
   * PDF — نفس الجدول، صيغة أخرى.
   *
   * `jspdf` لا يُشكّل العربية، فيُرسم الجدول على canvas (انظر `table-pdf.ts`).
   * الأعمدة المختارة هي عينها في الورقتين، فمن اختار «الآلية + الزيارات»
   * يحصل على ملف PDF بعمودين لا أكثر.
   */
  const exportPdf = async (kindId: ExportKindId = 'sheet') => {
    if (rows.length === 0 || busy) return
    setBusy(true)
    try {
      const kind = exportKind(kindId)
      const { columns, data, totalRow } = buildTable(kindId)
      if (data.length === 0) {
        setArchiveError('هذا النوع لا صفوف له — غيّر النوع أو الفلاتر.')
        return
      }

      const pdfColumns: PdfColumn[] = columns.map((c) => ({
        header: c.header,
        key: c.key,
        width: c.width,
        align: c.align === 'right' ? 'right' : c.align === 'left' ? 'left' : 'center',
      }))

      await exportTablePdf({
        title: `الأزقة المزارة (المعتمد) — ${groupedSheetName(kind.label)}`,
        meta:
          `${zoneName ?? '—'} · ${ctx.day} · ${data.length} صفّاً` +
          (activeFilterCount > 0 ? ` · ${activeFilterCount} فلتر مطبَّق` : '') +
          (filters.confirmedOnly ? ' · المؤكد فقط' : ''),
        // ⚠ `company: null` كالإكسل: ملف رسمي بلا نص شركة داخل الورقة
        company: null,
        columns: pdfColumns,
        rows: data,
        totalRow,
        fileName: `${groupedSheetName(kind.label)}-${zoneName ?? 'زون'}-${from}.pdf`,
        accent: '#005F8D',
      })
      setArchiveError(null)
    } catch (e) {
      setArchiveError(e instanceof Error ? e.message : 'تعذّر إنشاء PDF')
    } finally {
      setBusy(false)
    }
  }

  const exportExcel = async (kindId: ExportKindId = 'sheet') => {
    if (rows.length === 0 || busy) return
    setBusy(true)
    try {
      const kind = exportKind(kindId)
      const { extraSheets, charts } = extraSheetsFor(kindId, rows, exportCtx)
      // المصدر الوحيد للأعمدة والصفوف — نفس ما يُصدَّر PDF بالضبط
      const { columns, data, totalRow } = buildTable(kindId)

      const meta =
        `${rows.length} صفّاً · ${totals.visits} زيارة · ${totals.alleys} زقاقاً` +
        (activeFilterCount > 0 ? ` · ${activeFilterCount} فلتر مطبَّق` : '') +
        (filters.confirmedOnly ? ' · المؤكد فقط' : '')

      const wb = await buildExcelReport({
        // اسم التبويب: `kind.label` كان يُقصّ أعمى عند 28 حرفاً. الآن يُمرَّر
        // كما هو، و`buildExcelReport` يطبّعه عبر sanitizeSheetName (31 حرفاً،
        // نزع المحارف الممنوعة، ضمان عدم التكرار). القاعدة تطبّقه مرة أخرى
        // عند التسجيل — لا ثقة بالعميل في سجل رسمي.
        sheetName: groupedSheetName(kind.label),
        /**
         * ⚠ `company: null` = ملف بلا أي نص شركة: لا صف اسم، لا سطر تعريفي،
         * لا ترويسة طباعة، ولا اسم مُنشئ في الخصائص.
         *
         * طلب صاحب المشروع الصريح: «الملف يظهر فيه نص الشركة داخل الورقة —
         * هذا غير احترافي». الترويسة الثلاثية تبقى على الشاشة وعند الطباعة
         * الورقية (تُدار من الواجهة)، ولا تدخل الملف.
         *
         * والعنوان أيضاً بالنسخة المحايدة: عنوان الورقة يُكتب داخل الملف،
         * فتنظيف الصف الأول وحده كان يترك «شركة جزيرة الاكرام» في السطر ١.
         */
        company: null,
        title: `${groupedSheetName(kind.label)} — ${groupedTitleNeutral(ctx.day, zoneName)}`,
        meta,
        columns,
        rows: data,
        ...(totalRow ? { totalRow } : {}),
        fileName: `${groupedSheetName(kind.label)}-${zoneName ?? 'زون'}-${from}${to !== from ? '_' + to : ''}.xlsx`,
        orientation: 'landscape',
        // لو النوع ملخّص: الورقة الإضافية مكرّرة ⇒ لا نلحقها
        ...(kindId === 'driver' || kindId === 'vehicle' || kindId === 'mahalla'
          ? { charts: kindId === 'vehicle' ? charts : [] }
          : { extraSheets, charts }),
        deferSave: true,
      })
      const fileName = `${groupedSheetName(kind.label)}-${zoneName ?? 'زون'}-${from}.xlsx`

      // ── الأرشيف (الجولة ③) ────────────────────────────────────────────
      // البايتات تُنتَج مرة واحدة وتُستخدم مرتين: تنزيل محلي + رفع للسجل.
      // لا `writeBuffer()` مرتين — الملفان يجب أن يكونا متطابقين بايتاً ببايت،
      // وإلا اختلفت بصمة ما رُفع عن بصمة ما نُزِّل.
      const buffer = await wb.xlsx.writeBuffer()
      setArchiveError(null)
      setArchived(null)

      // التنزيل أولاً: لو فشل الرفع (شبكة/صلاحية) يبقى الملف في يد المستخدم
      // ويظهر سبب الفشل صريحاً — لا نُعدم عمله بسبب خطأ أرشفة.
      await saveWorkbookBuffer(buffer, fileName)

      try {
        const result = await archiveReport({
          buffer: buffer as ArrayBuffer,
          kindId,
          kindLabel: kind.label,
          day: from,
          sheetName: groupedSheetName(kind.label),
          zoneId: activeZoneId,
          zoneName,
          filterCount: activeFilterCount,
          rowsCount: data.length,
        })
        setArchived(result)
      } catch (e) {
        setArchiveError(e instanceof Error ? e.message : 'فشل غير معروف في الأرشفة')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4" dir="rtl">
      <ExecPageHeader
        icon="map-pin"
        title="الأزقة المزارة (التقرير المعتمد)"
        subtitle={`${zoneName ?? '—'} · ${ctx.day} · ${totals.rows} صفّاً · ${totals.visits} زيارة · ${totals.alleys} زقاقاً`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void exportExcel('sheet')}
              disabled={busy || rows.length === 0}
              className="flex items-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-xs font-black text-white ring-1 ring-white/25 disabled:opacity-50"
            >
              <FileSpreadsheet size={14} />
              {busy ? 'يُجهّز…' : 'Excel'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={rows.length === 0}
              className="flex items-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-xs font-black text-white ring-1 ring-white/25 disabled:opacity-50"
            >
              <Printer size={14} /> طباعة
            </button>
            <button
              type="button"
              onClick={() => setShowAllCols((v) => !v)}
              aria-pressed={showAllCols}
              className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-black ring-1 ${
                showAllCols
                  ? 'bg-white text-[#0b3d6b] ring-white'
                  : 'bg-white/15 text-white ring-white/25'
              }`}
            >
              <Download size={14} /> {showAllCols ? 'أعمدة كاملة' : 'أعمدة الورقة'}
            </button>
          </div>
        }
        links={[
          { to: '/ops-room/map-planning/vehicle-visits', label: 'زيارات الآلية', icon: 'truck' },
          { to: '/ops-room/map-planning/visits', label: 'الزيارات', icon: 'list' },
        ]}
      />

      {/* ── إثبات الأرشفة: البصمة تبقى على الشاشة، لا رسالة تختفي ── */}
      {(archived || archiveError) && (
        <section
          data-testid="archive-proof"
          className={`rounded-2xl border p-3 text-xs print:hidden ${
            archived
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-amber-200 bg-amber-50 text-amber-900'
          }`}
        >
          {archived ? (
            <>
              <p className="font-black">
                حُفظ التقرير في الأرشيف · {bytesText(archived.bytes)} · {archived.file.rows_count}{' '}
                صفّاً
              </p>
              <p
                className="mt-1 break-all font-mono text-[10px] opacity-80"
                data-testid="archive-sha"
              >
                SHA-256: {archived.sha256}
              </p>
              <p className="mt-1 text-[10px] opacity-70">
                اطابق أول ٨ محارف من البصمة مع الملف المُرسل للشركة — إن اختلفت فالملف ليس هو.
              </p>
            </>
          ) : (
            <>
              <p className="font-black">نُزِّل الملف، لكن أرشفته فشلت</p>
              <p className="mt-1 text-[11px]" data-testid="archive-error">
                {archiveError}
              </p>
              <p className="mt-1 text-[10px] opacity-70">
                الملف في يدك سليم — الفشل في حفظ النسخة الرسمية على الخادم فقط. أعد المحاولة قبل حذف
                نقاط GPS (بعد ٤٨ ساعة لا يمكن إعادة بناء التقرير).
              </p>
            </>
          )}
        </section>
      )}

      {/*
        ── الزون والمدى ──
        لا نستخدم `MapFilterBar` هنا: هذه الصفحة تعمل بمدى (من/إلى) لا بيوم
        واحد، وتغيير الزون يُسقط المرشّحات عمداً. إقحام مكوّن «يوم واحد» كان
        سيُنتج شريطاً يبدو موحّداً ويُخفي اختلاف الدلالة — وهو أسوأ من اختلاف
        الشكل. التسميات والمعرّفات متطابقة كي يجدها المستخدم في المكان نفسه.
      */}
      <section
        data-testid="map-filter-bar"
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 print:hidden"
      >
        {zones.map((z) => (
          <button
            key={z.id}
            type="button"
            data-testid="filter-zone"
            onClick={() => {
              setZoneId(z.id)
              setFilters({})
            }}
            aria-pressed={z.id === activeZoneId}
            className={`rounded-xl px-3 py-2 text-xs font-black ${
              z.id === activeZoneId ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {z.name}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <label className="flex items-center gap-1 text-[10px] font-black text-slate-500">
          من
          <input
            type="date"
            data-testid="filter-day"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
            aria-label="من يوم"
            className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs font-bold"
          />
        </label>
        <label className="flex items-center gap-1 text-[10px] font-black text-slate-500">
          إلى
          <input
            type="date"
            data-testid="filter-day-to"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
            aria-label="إلى يوم"
            className="rounded-xl border border-slate-200 px-2 py-1.5 text-xs font-bold"
          />
        </label>
        <span className="text-[10px] font-bold text-slate-400">يوم بغداد</span>
        <span
          data-testid="filter-count"
          aria-live="polite"
          className="ms-auto rounded-xl bg-slate-100 px-3 py-2 text-[11px] font-black text-slate-700"
        >
          {rows.length} زيارة
        </span>
      </section>

      {/* ── الفلاتر ── */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3 print:hidden">
        <div className="mb-2 flex items-center justify-between">
          <p className="flex items-center gap-1 text-[11px] font-black text-slate-600">
            <Filter size={13} /> الفلاتر
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[9px] text-indigo-700">
                {activeFilterCount} مطبَّق
              </span>
            )}
          </p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => setFilters({})}
              className="flex items-center gap-1 text-[10px] font-black text-rose-600"
            >
              <X size={11} /> مسح الكل
            </button>
          )}
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {/* الآلية */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black text-slate-500">الآلية</span>
            <select
              value={filters.vehicleId ?? ''}
              onChange={(e) => setF({ vehicleId: e.target.value || null })}
              className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs font-bold"
            >
              <option value="">كل الآليات ({vehicles.length})</option>
              {vehicles.map((v) => (
                <option key={v.vehicle_id} value={v.vehicle_id}>
                  {v.db_number} · {v.driver_name ?? '—'}
                </option>
              ))}
            </select>
          </label>

          {/* الشفت */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black text-slate-500">الشفت</span>
            {/* ⑤ الشفت: قائمة `hr_shifts` الحيّة عبر ShiftSelect — كانت ثلاثة رموز ثابتة */}
            <ShiftSelect
              testId="grouped-shift-filter"
              className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs font-bold"
              ariaLabel="الشفت"
              allLabel="كل الشفتات"
              value={filters.shift ?? ''}
              onChange={(v) => setF({ shift: v || null })}
            />
          </label>

          {/* الحالة */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black text-slate-500">حالة الزيارة</span>
            <select
              value={filters.status ?? ''}
              onChange={(e) =>
                setF({ status: (e.target.value || null) as 'confirmed' | 'uncertain' | null })
              }
              className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs font-bold"
            >
              <option value="">الكل</option>
              <option value="confirmed">مؤكد</option>
              <option value="uncertain">غير مؤكد</option>
            </select>
          </label>

          {/* المحلة */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black text-slate-500">المحلة</span>
            <input
              type="text"
              value={filters.mahalla ?? ''}
              onChange={(e) => setF({ mahalla: e.target.value.trim() || null })}
              placeholder="901 · 903 · 929…"
              className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs font-bold"
            />
          </label>

          {/* السائق */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black text-slate-500">السائق</span>
            <select
              value={filters.driverId ?? ''}
              onChange={(e) => setF({ driverId: e.target.value || null })}
              className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs font-bold"
            >
              <option value="">كل السائقين ({(drivers.data ?? []).length})</option>
              {(drivers.data ?? []).map((d) => (
                <option key={d.driver_id} value={d.driver_id}>
                  {d.driver_name}
                  {d.vehicles_count > 1 ? ` · ${d.vehicles_count} آليات` : ''}
                </option>
              ))}
            </select>
          </label>

          {/* نوع المكان */}
          <label className="block">
            <span className="mb-1 block text-[10px] font-black text-slate-500">نوع المكان</span>
            <select
              value={filters.kind ?? ''}
              onChange={(e) =>
                setF({ kind: (e.target.value || null) as 'alley' | 'street' | null })
              }
              className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs font-bold"
            >
              <option value="">الأزقة والشوارع</option>
              <option value="alley">الأزقة فقط</option>
              <option value="street">الشوارع فقط</option>
            </select>
          </label>
        </div>

        {/* زون الآلية + استبعاد غير المؤكد — طلب المستخدم الحرفي */}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-3">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={filters.respectVehicleZone !== false}
              onChange={(e) => setF({ respectVehicleZone: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span className="text-[11px] font-black text-slate-700">حصر النتائج في زون الآلية</span>
          </label>
          <span className="text-[10px] font-bold text-slate-500">
            {filters.respectVehicleZone !== false
              ? 'الآليات المربوطة بهذا الزون فقط — لا بيانات آلية خارج زونها.'
              : 'كل آلية دخلت الزون ولو كانت مربوطة بزون آخر (المشهد القديم).'}
          </span>

          <span className="h-5 w-px bg-slate-200" />

          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={filters.confirmedOnly === true}
              onChange={(e) => setF({ confirmedOnly: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span className="text-[11px] font-black text-slate-700">
              استبعاد الزيارات غير المؤكدة
            </span>
          </label>
          <span className="text-[10px] font-bold text-slate-500">
            {filters.confirmedOnly
              ? 'الزيارات غير المؤكدة مستبعدة — كل رقم في الورقة مؤكد.'
              : `تُعرض كل الزيارات${totals.uncertain > 0 ? `؛ منها ${totals.uncertain} غير مؤكدة موزّعة على الصفوف` : '، وكلها مؤكدة'}.`}
          </span>
        </div>
      </section>

      {/* ── أنواع التصدير الثمانية — «خيارات تصدير كثيرة» ── */}
      <section className="rounded-2xl border border-slate-200 bg-white p-3 print:hidden">
        <p className="mb-2 flex items-center gap-1 text-[11px] font-black text-slate-600">
          <FileSpreadsheet size={13} /> أنواع التصدير
          <span className="text-[9px] font-bold text-slate-400">— كلها من نفس الصفوف المعروضة</span>
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
          {EXPORT_KINDS.map((k) => {
            const n = k.count(rows)
            const disabled = busy || n === 0
            const active = activeKind === k.id
            return (
              /**
               * الزر صار **محدِّداً** لا مُصدِّراً: يختار النوع، ثم يُصدَّر
               * بزرّي إكسل/PDF أسفل اللوحة.
               *
               * لماذا هذا التغيير؟ لأن الأنواع صارت ٩ ومعها اختيار الأعمدة
               * وصيغتان — أي أن الضغط المباشر كان سيُنزل ملفاً بلا فرصة
               * لضبط أعمده. التحديد أولاً يجعل «ما سأصدّره» مرئياً قبل التنفيذ.
               */
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  /*
                   * عطل: تغيير النوع مع اختيار لا يتقاطع مع أعمدة النوع الجديد
                   * كان يُبقي الاختيار القديم، فتَعرض اللوحة «0 عموداً» ويخرج
                   * الملف بأعمدة النوع كاملة بلا تفسير. نُعيد الضبط لأعمدة
                   * النوع الجديد فوراً — الاختيار يتبع النوع، لا العكس.
                   */
                  const nextKind = k.id
                  if (nextKind === 'alley' || nextKind === 'street' || nextKind === 'uncertain'
                      || nextKind === 'driver' || nextKind === 'vehicle' || nextKind === 'mahalla') {
                    const fixed =
                      nextKind === 'alley' ? ALLEYS_ONLY_COLUMNS
                        : nextKind === 'street' ? STREETS_ONLY_COLUMNS
                          : nextKind === 'uncertain' ? UNCERTAIN_COLUMNS
                            : SUMMARY_COLUMNS
                    const overlap = sanitizeColumns(selectedColumns).filter((c) =>
                      fixed.some((f) => f.key === c),
                    )
                    if (overlap.length === 0) setPickedCols(fixed.map((f) => f.key).join(','))
                  }
                  setActiveKind(nextKind)
                }}
                disabled={disabled}
                title={k.hint}
                aria-pressed={active}
                className={`group flex flex-col items-start rounded-xl border px-2.5 py-2 text-right transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-300'
                    : 'border-slate-200 hover:border-indigo-300 hover:bg-indigo-50'
                }`}
              >
                <span className={`text-[11px] font-black ${active ? 'text-indigo-900' : 'text-slate-800 group-hover:text-indigo-800'}`}>
                  {k.label}
                </span>
                <span className="mt-0.5 line-clamp-2 text-[9px] font-bold leading-snug text-slate-500">
                  {k.hint}
                </span>
                <span
                  className={`mt-1 rounded px-1.5 py-0.5 text-[8px] font-black ${
                    n > 0 ? 'bg-slate-100 text-slate-600' : 'bg-rose-50 text-rose-600'
                  }`}
                >
                  {n > 0 ? `${n} صفّ` : 'لا بيانات'}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* ── اختيار الأعمدة + أزرار الصيغتين ────────────────────────────────
          الاختيار محصّن على «ورقة الشركة» و«كل الأعمدة» (انظر
          `export-columns-grouped.ts`): الأولى رسمية بصيغة متّفق عليها،
          والثانية تعريفها «كل شيء». الحرية كاملة في بقية الأنواع. */}
      {canPickColumns(activeKind) && (
        <section className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-3 print:hidden">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black text-indigo-900">
                أعمدة «{exportKind(activeKind as ExportKindId).label}»
              </p>
              <p className="text-[10px] font-bold text-indigo-700">
                {selectedColumnsCountLabel} — يُصدَّر بها وحدها، وبنفس ترتيب اختيارك
              </p>
              {/*
                الأنواع ذات الجدول الثابت (الأزقة · الشوارع · غير المؤكد ·
                الملخّصات) لها أعمدة محدودة. نخبر المستخدم بذلك صراحةً بدل
                أن يختار عموداً لا وجود له في ملفه ثم يظن أن الاختيار معطّل.
              */}
              {activeKind !== 'custom' && activeKind !== 'sheet' && activeKind !== 'full' && (
                <p className="mt-0.5 text-[9px] font-bold text-indigo-600/80">
                  هذا النوع له {kindColumnCount} عموداً فقط — ما تختاره من خارجه لا يظهر في ملفه
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {COLUMN_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.hint}
                  onClick={() => setPickedCols(preset.columns.join(','))}
                  className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[10px] font-black text-indigo-800 hover:bg-indigo-100"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          {/* شبكة تأشير مباشرة — أسرع من قائمة منسدلة لمن يريد نقر عمودين */}
          <div className="grid max-h-52 grid-cols-2 gap-1 overflow-y-auto rounded-xl bg-white p-2 sm:grid-cols-3 lg:grid-cols-4">
            {COLUMN_OPTIONS.map((col) => {
              const on = selectedColumns.includes(col.key)
              return (
                <label
                  key={col.key}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-[11px] font-bold ${
                    on ? 'bg-indigo-100 text-indigo-900' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => {
                      const next = on
                        ? selectedColumns.filter((k) => k !== col.key)
                        : [...selectedColumns, col.key]
                      // لا عمود واحد = ملف بلا جدول. نُبقي واحداً على الأقل.
                      if (next.length === 0) return
                      setPickedCols(next.join(','))
                    }}
                  />
                  {col.header}
                </label>
              )
            })}
          </div>
          {selectedColumns.length === 0 && (
            <p className="mt-2 rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700">
              اختر عموداً واحداً على الأقل — التصدير بلا أعمدة غير ممكن.
            </p>
          )}
        </section>
      )}

      {/* ── أزرار التصدير: إكسل + PDF للنوع المحدَّد ──────────────────────
          صيغتان لنفس الجدول. PDF ضرورة لا رفاهية: النسخة الورقية الموقّعة
          هي ما يُسلَّم للجهة الخارجية، وطباعة المتصفّح تُخرج رؤوساً مكرّرة
          وتواقيع ضائعة. */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 print:hidden">
        <span className="text-[11px] font-black text-slate-600">
          تصدير «{exportKind(activeKind as ExportKindId).label}»
        </span>
        <span className="text-[10px] font-bold text-slate-400">
          {selectedColumnsCountLabel}
        </span>
        <div className="ms-auto flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || rows.length === 0}
            onClick={() => void exportExcel(activeKind as ExportKindId)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-[11px] font-black text-white disabled:opacity-50"
          >
            <FileSpreadsheet size={13} /> إكسل
          </button>
          <button
            type="button"
            disabled={busy || rows.length === 0}
            onClick={() => void exportPdf(activeKind as ExportKindId)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 px-3 py-2 text-[11px] font-black text-white disabled:opacity-50"
          >
            <FileText size={13} /> PDF
          </button>
        </div>
      </section>

      {/* ── صفوف الشوارع: لا محلة لها، ولا نخترع لها واحدة ── */}
      {(totals.streetsOnly > 0 || totals.unknown > 0) && (
        <section className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 p-3 print:hidden">
          <Info size={14} className="mt-0.5 shrink-0 text-sky-600" />
          <div className="text-[10px] font-bold leading-relaxed text-sky-900">
            <p>
              {totals.streetsOnly > 0 && (
                <>
                  <strong>{totals.streetsOnly}</strong> صفّاً هي <strong>شوارع بلا محلة</strong> —
                  الشوارع لا تحمل رقم محلة في الخريطة، فتُعرض مستقلة ولا تُنسب إلى محلة
                  تخميناً.{' '}
                </>
              )}
              {totals.unknown > 0 && (
                <>
                  <strong>{totals.unknown}</strong> صفّاً محلته <strong>غير معروفة</strong> — زقاق
                  بلا محلة في القاعدة، يحتاج ربطاً.
                </>
              )}
            </p>
            <p className="mt-1 text-sky-700">{MAHALLA_SOURCE_HINT_AR.street}</p>
          </div>
        </section>
      )}

      {/* ── الجدول ── */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {/* ترويسة الطباعة — تظهر فقط عند الطباعة */}
        <div className="hidden border-b border-slate-300 p-4 text-center print:block">
          <p className="text-[11px] font-black text-slate-700">{GROUPED_HEADER.org}</p>
          <p className="mt-1 text-sm font-black text-[#0b3d6b]">{GROUPED_HEADER.company}</p>
          <p className="text-[10px] font-bold text-slate-500">{GROUPED_HEADER.companySub}</p>
          <p className="mt-2 text-xs font-black text-slate-800">
            {groupedTitle(ctx.day, zoneName)}
          </p>
        </div>

        {isLoading ? (
          <p className="p-6 text-center text-xs font-bold text-slate-500">يُحمّل…</p>
        ) : isError ? (
          <p className="p-6 text-center text-xs font-bold text-rose-600">
            تعذّر تحميل التقرير: {(error as Error)?.message ?? 'خطأ غير معروف'}
          </p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-center text-xs font-bold text-slate-500">
            لا زيارات في هذا المدى بهذه الفلاتر.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table
              className={`w-full text-right text-[11px] ${showAllCols ? 'min-w-[2100px]' : 'min-w-[900px]'}`}
            >
              <thead className="bg-[#0b3d6b] text-white">
                <tr>
                  <th className="p-2 font-black">ت</th>
                  <th className="p-2 font-black">رقم الآلية</th>
                  <th className="p-2 font-black">اللوحة</th>
                  <th className="p-2 font-black">اسم السائق</th>
                  <th className="p-2 font-black">المركز البلدي</th>
                  <th className="p-2 font-black">المحلة</th>
                  <th className="p-2 font-black">الازقة</th>
                  {showAllCols && <th className="p-2 font-black">أسماء الأزقة</th>}
                  <th className="p-2 font-black">الشوارع</th>
                  <th className="p-2 font-black">الملاحظات</th>
                  <th className="p-2 font-black">الزيارات</th>
                  <th className="p-2 font-black">المكوث</th>
                  {showAllCols && (
                    <>
                      <th className="p-2 font-black">التاريخ</th>
                      <th className="p-2 font-black">نوع الآلية</th>
                      <th className="p-2 font-black">رمز المحلة</th>
                      <th className="p-2 font-black">اسم المحلة</th>
                      <th className="p-2 font-black">عدد الأزقة</th>
                      <th className="p-2 font-black">عدد الشوارع</th>
                      <th className="p-2 font-black">مؤكدة</th>
                      <th className="p-2 font-black">غير مؤكدة</th>
                      <th className="p-2 font-black">أول دخول</th>
                      <th className="p-2 font-black">آخر خروج</th>
                      <th className="p-2 font-black">متوسط المكوث</th>
                      <th className="p-2 font-black">أقصى عمق</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((r: GroupedVisitRow, i: number) => {
                  const badge = sourceBadge(r)
                  return (
                    <tr
                      key={`${r.vehicle_id}-${r.placeday}-${r.mahalla_code ?? 'none'}-${i}`}
                      className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}
                    >
                      <td className="p-2 text-center font-bold text-slate-400">{i + 1}</td>
                      <td className="p-2 text-center font-black text-slate-900">
                        {r.db_number ?? '—'}
                      </td>
                      <td className="p-2 text-center font-bold text-slate-600">
                        {r.plate_number ?? '—'}
                      </td>
                      <td className="p-2 font-black text-slate-800">{r.driver_name ?? '—'}</td>
                      <td className="p-2 text-center font-bold text-slate-600">
                        {r.zone_name ?? '—'}
                      </td>
                      <td className="p-2 text-center font-black text-slate-900">
                        {r.mahalla_number ?? '—'}
                        {badge && (
                          <span
                            className="ms-1 rounded bg-amber-100 px-1 py-0.5 text-[8px] font-black text-amber-800"
                            title={MAHALLA_SOURCE_HINT_AR[r.street_mahalla_source]}
                          >
                            {badge}
                          </span>
                        )}
                      </td>
                      <td className="p-2 font-bold text-indigo-800">
                        {r.alley_week_or_num ?? '—'}
                      </td>
                      {showAllCols && (
                        <td className="p-2 text-[10px] text-slate-600">{r.alley_names ?? '—'}</td>
                      )}
                      <td className="p-2 text-[10px] text-slate-600">{r.street_names ?? '—'}</td>
                      <td className="p-2 text-[10px] text-slate-500">{notesOf(r) || '—'}</td>
                      <td className="p-2 text-center font-black text-slate-900">
                        {r.visits_count}
                        {r.uncertain_count > 0 && (
                          <span
                            className="ms-1 text-[9px] font-bold text-amber-600"
                            title="منها غير مؤكدة"
                          >
                            ({r.uncertain_count}؟)
                          </span>
                        )}
                      </td>
                      <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                        {Math.round(r.total_dwell_seconds / 60)} د
                      </td>
                      {showAllCols && (
                        <>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {dayText(r.placeday) ?? '—'}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {r.vehicle_name ?? '—'}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-500">
                            {r.mahalla_code ?? '—'}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {r.mahalla_name ?? '—'}
                          </td>
                          <td className="p-2 text-center font-black text-slate-800">
                            {r.alleys_count}
                          </td>
                          <td className="p-2 text-center font-black text-slate-800">
                            {r.streets_count}
                          </td>
                          <td className="p-2 text-center font-bold text-emerald-700">
                            {r.confirmed_count}
                          </td>
                          <td
                            className={`p-2 text-center font-bold ${r.uncertain_count > 0 ? 'text-amber-600' : 'text-slate-400'}`}
                          >
                            {r.uncertain_count}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {baghdadTime(r.first_entered_at) ?? '—'}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {baghdadTime(r.last_exited_at) ?? '—'}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {groupedDwellText(r.avg_dwell_seconds) ?? '—'}
                          </td>
                          <td className="p-2 text-center text-[10px] font-bold text-slate-600">
                            {r.max_depth_m ?? '—'}
                          </td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-slate-100">
                <tr>
                  <td className="p-2 text-center font-black" colSpan={10}>
                    الإجمالي
                  </td>
                  <td className="p-2 text-center font-black text-slate-900">{totals.visits}</td>
                  <td className="p-2 text-center text-[10px] font-black text-slate-600">
                    {totals.dwellMinutes > 0 ? `${totals.dwellMinutes} د` : '—'}
                  </td>
                  {showAllCols && (
                    <>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center font-black text-slate-900">{totals.alleys}</td>
                      <td className="p-2 text-center font-black text-slate-900">
                        {totals.streets}
                      </td>
                      <td className="p-2 text-center font-black text-emerald-700">{totals.conf}</td>
                      <td className="p-2 text-center font-black text-amber-600">
                        {totals.uncertain}
                      </td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                      <td className="p-2 text-center text-[10px] font-black text-slate-600">—</td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* تذييل الطباعة */}
        <div className="hidden items-center justify-between border-t border-slate-300 p-3 text-[9px] font-bold text-slate-500 print:flex">
          <span>طُبع في {hhmm(new Date().toISOString())} — يوم بغداد</span>
          <span>{GROUPED_HEADER.companySub}</span>
        </div>
      </section>
    </div>
  )
}
