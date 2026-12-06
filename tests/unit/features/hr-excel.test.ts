/** Excel الموارد البشرية: قالب الاستيراد ↔ التحليل (تطبيع القيم العربية)، أعمدة التصدير بلا رواتب، ترويسة وفلاتر */
import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { assignEmployeeNumbers, attendanceSpec, buildImportTemplate, buildWorkbook, EMPLOYEE_COLUMNS, EMPLOYEE_DEFAULT_COLUMNS, employeesSpec, IMPORT_COLUMNS, importReportSpec, leavesSpec, normalizeDate, normValue, parseImportFile, SAMPLE_MARKER } from '@features/hr/lib/hrExcel'

async function sheetBuffer(headers: string[], rows: unknown[][]) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('x')
  ws.addRow(headers); rows.forEach((r) => ws.addRow(r))
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

describe('قالب الاستيراد', () => {
  it('يحتوي كل الأعمدة الرسمية (الإلزامية بعلامة *) وورقة قيم مرجعية بالأقسام والفروع والشفتات', async () => {
    const wb = await buildImportTemplate({ departments: ['النقل', 'الورشة'], branches: ['بغداد'], shifts: ['صباحي'] })
    const ws = wb.getWorksheet('الموظفون')!
    const headers = (ws.getRow(1).values as string[]).slice(1)
    expect(headers).toHaveLength(IMPORT_COLUMNS.length)
    expect(headers[0]).toBe('الرقم الوظيفي *'); expect(headers[1]).toBe('الاسم الرباعي *')
    const ref = wb.getWorksheet('القيم المرجعية')!
    expect(ref.getRow(2).getCell(1).value).toBe('النقل'); expect(ref.getRow(3).getCell(1).value).toBe('الورشة'); expect(ref.getRow(2).getCell(3).value).toBe('صباحي')
  })
  it('رفع القالب كما نُزّل (بلا تعبئة) لا يُنتج أي صف — لا يدخل موظف وهمي', async () => {
    // حادثة 2026-09-26: القالب نُزّل ثم رُفع بلا تعبئة فاستُورد صف المثال كموظف حقيقي
    // (E-1001 «أحمد علي حسن محمد»). صف المثال الآن موسوم بـSAMPLE_MARKER ويُتجاهل.
    const wb = await buildImportTemplate({ departments: ['النقل'], branches: ['بغداد'], shifts: ['صباحي'] })
    const parsed = await parseImportFile((await wb.xlsx.writeBuffer()) as ArrayBuffer)
    expect(parsed.missingRequired).toEqual([]); expect(parsed.unknownHeaders).toEqual([])
    expect(parsed.rows).toEqual([]); expect(parsed.localErrors).toEqual([])
    expect(parsed.skippedEmpty).toBe(0)
  })
  it('القالب يبقى قابلاً للاستخدام: صف يُضاف تحته يُقرأ بقيم مطبَّعة', async () => {
    const wb = await buildImportTemplate({ departments: ['النقل'], branches: ['بغداد'], shifts: ['صباحي'] })
    const ws = wb.getWorksheet('الموظفون')!
    ws.getRow(4).values = ['EMP-9', 'سارة علي حسن محمد', 'النقل', 'بغداد', 'صباحي', 'يومي', '2026-03-05', 'سائق', '9009', '07701112223']
    const parsed = await parseImportFile((await wb.xlsx.writeBuffer()) as ArrayBuffer)
    expect(parsed.rows).toHaveLength(1)
    expect(parsed.rows[0]).toMatchObject({ employee_number: 'EMP-9', full_name: 'سارة علي حسن محمد', department: 'النقل', branch: 'بغداد', shift: 'صباحي', contract_type: 'daily', hire_date: '2026-03-05', job_title: 'سائق', biometric_pin: '9009', phone: '07701112223' })
    expect(parsed.localErrors).toEqual([])
  })
  it('صف المثال لا يُستورد حتى لو مُسحت العلامة من بعض خلاياه', async () => {
    const wb = await buildImportTemplate({ departments: ['النقل'], branches: ['بغداد'], shifts: ['صباحي'] })
    const ws = wb.getWorksheet('الموظفون')!
    ws.getRow(3).getCell(9).value = '5555'   // المستخدم عبّأ رقم بصمة في صف المثال
    const parsed = await parseImportFile((await wb.xlsx.writeBuffer()) as ArrayBuffer)
    expect(parsed.rows).toEqual([])          // بقية خلاياه ما زالت موسومة
  })
})

describe('قالب الاستيراد — أوراق المرجع', () => {
  it('يفصل المسمّيات الوظيفية عن الأقسام ويعرض كل مسمى مع قسمه الأب', async () => {
    // الخادم يرفض مسمى وظيفياً كقسم (HR_IMPORT_DEPT_UNKNOWN)، واسم المسمى يتكرر
    // في أقسام مختلفة ⇒ ورقة مستقلة تحمل القسم الأب ونص الكتابة الصحيح.
    const wb = await buildImportTemplate({
      departments: ['الكراج المركزي', 'المحطة والمكبس'], branches: ['فرع الكرادة'], shifts: ['صباحي'],
      jobTitles: [{ name: 'سائق', parent: 'الكراج المركزي' }, { name: 'عامل', parent: 'المحطة والمكبس' }, { name: 'عامل', parent: 'العمليات الميدانية' }],
    })
    expect(wb.worksheets.map((w) => w.name)).toEqual(['الموظفون', 'المسميات الوظيفية', 'القيم المرجعية'])
    const t = wb.getWorksheet('المسميات الوظيفية')!
    expect(t.getRow(1).getCell(1).value).toBe('المسمى الوظيفي')
    expect(t.getRow(2).getCell(1).value).toBe('سائق'); expect(t.getRow(2).getCell(2).value).toBe('الكراج المركزي')
    // الاسم الفريد يُكتب وحده، والمتكرر يُكتب «المسمى — القسم»
    expect(t.getRow(2).getCell(3).value).toBe('سائق')
    expect(t.getRow(3).getCell(3).value).toBe('عامل — المحطة والمكبس')
    expect(t.getRow(4).getCell(3).value).toBe('عامل — العمليات الميدانية')
    // الأقسام في ورقة القيم المرجعية هي الأقسام الحقيقية فقط
    const ref = wb.getWorksheet('القيم المرجعية')!
    expect(ref.getRow(2).getCell(1).value).toBe('الكراج المركزي')
  })
  it('صف المثال موسوم كي لا يدخل موظف وهمي، ويحمل أرقاماً غير حقيقية', async () => {
    const wb = await buildImportTemplate({ departments: [], branches: [], shifts: [] })
    const ws = wb.getWorksheet('الموظفون')!
    const sample = (ws.getRow(3).values as unknown[]).slice(1) as string[]
    expect(sample).toContain(SAMPLE_MARKER)
    // لا رقم بصمة ولا بطاقة موحدة ولا هاتف يبدو حقيقياً
    const pinIdx = IMPORT_COLUMNS.findIndex((c) => c.key === 'biometric_pin')
    const nidIdx = IMPORT_COLUMNS.findIndex((c) => c.key === 'national_id_number')
    expect(sample[pinIdx]).toBe(SAMPLE_MARKER)
    expect(sample[nidIdx]).toBe(SAMPLE_MARKER)
    expect(sample[IMPORT_COLUMNS.findIndex((c) => c.key === 'phone')]).toMatch(/X/)
  })
})

describe('تطبيع القيم النصية للمطابقة', () => {
  it('يتسامح مع المسافات والهمزات والتاء المربوطة والياء', () => {
    // جذر مقيس: فرع اسمه 'الشركة ' بمسافة زائدة كان يُرفض دائماً
    expect(normValue('الشركة ')).toBe(normValue('الشركة'))
    expect(normValue('الإدارة العامة')).toBe(normValue('الادارة العامه'))
    expect(normValue('  ورشة   الصيانة ')).toBe(normValue('ورشة الصيانة'))
    expect(normValue('مصطفى')).toBe(normValue('مصطفي'))
    expect(normValue('')).toBe('')
  })
})

describe('تحليل ملف الاستيراد', () => {
  it('يطبّع القيم العربية (يومي/أنثى/عزباء) ويكشف القيم غير المعروفة والتواريخ الخاطئة محلياً', async () => {
    const buf = await sheetBuffer(['الرقم الوظيفي', 'الاسم الرباعي', 'نوع التعاقد', 'الجنس', 'الحالة الاجتماعية', 'تاريخ المباشرة', 'عمود غريب'], [
      ['A1', 'سارة', 'يومي', 'أنثى', 'عزباء', new Date(Date.UTC(2026, 2, 5)), 'x'],
      ['A2', 'علي', 'أسبوعي', 'ذكر', 'متزوج', 'غداً', ''],
    ])
    const p = await parseImportFile(buf)
    expect(p.unknownHeaders).toEqual(['عمود غريب'])
    expect(p.rows[0]).toMatchObject({ employee_number: 'A1', contract_type: 'daily', gender: 'female', marital_status: 'single', hire_date: '2026-03-05' })
    expect(p.rows[1]).not.toHaveProperty('x')
    expect(p.localErrors).toEqual([{ row: 2, errors: ['HR_CONTRACT_INVALID', 'HR_DATE_INVALID'] }])
  })
  it('الأعمدة الناقصة ليست مشكلة: ملف بالاسم والهاتف فقط يُقرأ، والصفوف الفارغة/بلا اسم تُتجاهل وتُعدّ', async () => {
    const p = await parseImportFile(await sheetBuffer(['الاسم', 'الهاتف'], [['x', 7701234567], [], ['', ''], ['', 770]]))
    expect(p.missingRequired).toEqual([]); expect(p.hasEmployeeNumber).toBe(false)
    expect(p.rows).toHaveLength(1); expect(p.rows[0]!.phone).toBe('7701234567'); expect(p.skippedEmpty).toBe(1)
    expect(p.mapped.map((m) => m.key)).toEqual(['full_name', 'phone'])
  })
  it('كشف التصدير نفسه (عنوان مدمج + سطر فلاتر + رؤوس في الصف 4 + عمود ت) يُستورد بلا ضجيج — سيناريو المستخدم', async () => {
    const wb = await buildWorkbook(employeesSpec([
      { id: 'e', employee_number: 'E1', full_name: 'أحمد', job_title: 'سائق', department_name: 'النقل', branch_name: 'بغداد', shift_name: 'صباحي', contract_type: 'daily', employment_status: 'active', hire_date: '2026-01-05', phone: '0770', biometric_pin: '11', salary_status: 'pending' } as never,
    ], EMPLOYEE_DEFAULT_COLUMNS, [['القسم', 'النقل']]))
    const p = await parseImportFile((await wb.xlsx.writeBuffer()) as ArrayBuffer)
    expect(p.headerRow).toBe(4); expect(p.missingRequired).toEqual([]); expect(p.unknownHeaders).toEqual([])
    expect(p.rows).toEqual([{ employee_number: 'E1', full_name: 'أحمد', job_title: 'سائق', department: 'النقل', branch: 'بغداد', shift: 'صباحي', contract_type: 'daily', hire_date: '2026-01-05', phone: '0770', biometric_pin: '11' }])
  })
  it('يقبل مرادفات الرؤوس (اسم الموظف/الرقم/الموبايل/التولد/الشعبة) مع اختلاف الهمزة والتاء المربوطة، والصيغ المختلفة للتواريخ', async () => {
    const p = await parseImportFile(await sheetBuffer(['الرقم', 'اسم الموظف', 'الشعبه', 'الموبايل', 'التولد', 'تاريخ التعيين', 'الحاله الاجتماعيه', 'فصيله الدم', 'ملاحظات'], [
      [7, 'كريم', 'الورشة', '0781', '5/3/1990', '2026/01/15', 'متزوجة', 'A+', 'x'],
    ]))
    expect(p.rows[0]).toEqual({ employee_number: '7', full_name: 'كريم', department: 'الورشة', phone: '0781', birth_date: '1990-03-05', hire_date: '2026-01-15', marital_status: 'married', blood_type: 'A+' })
    expect(p.unknownHeaders).toEqual(['ملاحظات']); expect(p.localErrors).toEqual([])
    expect(normalizeDate('05-03-2026')).toBe('2026-03-05'); expect(normalizeDate('46000')).toBe('2025-12-09'); expect(normalizeDate('غداً')).toBeNull()
  })
  it('توليد الأرقام الوظيفية: يبدأ بعد أكبر رقم موجود بالبادئة نفسها ويحترم الأرقام المكتوبة ويتجنب المستخدم', () => {
    const out = assignEmployeeNumbers([{ full_name: 'a', employee_number: '' }, { full_name: 'b', employee_number: 'X-9' }, { full_name: 'c', employee_number: '' }], 'EMP-', ['EMP-0007', 'EMP-0009', 'other'])
    expect(out.map((r) => r.employee_number)).toEqual(['EMP-0010', 'X-9', 'EMP-0011'])
    expect(assignEmployeeNumbers([{ full_name: 'a', employee_number: '' }], '', [])[0]!.employee_number).toBe('EMP-0001')
  })
  it('ملف بلا عمود اسم إطلاقاً يُبلغ بوضوح بدل التخمين', async () => {
    const p = await parseImportFile(await sheetBuffer(['الهاتف', 'القسم'], [['0770', 'النقل']]))
    expect(p.missingRequired).toEqual(['الاسم']); expect(p.rows).toEqual([])
  })
})

describe('مواصفات التصدير', () => {
  it('أعمدة الموظفين لا تحتوي أي عمود راتب أو مبلغ، والافتراضية مجموعة فرعية صالحة', () => {
    // الحالة فقط مسموحة (مُعرَّف/بانتظار) — لا أساسي ولا أجر يومي ولا مخصصات ولا صافي
    for (const c of EMPLOYEE_COLUMNS) expect(c.key + c.header).not.toMatch(/base_salary|daily_rate|allowance|deduction|net|الأساسي|أجر اليوم|مخصصات|صافي|مبلغ/)
    expect(EMPLOYEE_COLUMNS.filter((c) => /salary/.test(c.key)).map((c) => c.key)).toEqual(['salary_status'])
    for (const k of EMPLOYEE_DEFAULT_COLUMNS) expect(EMPLOYEE_COLUMNS.some((c) => c.key === k)).toBe(true)
    const spec = employeesSpec([{ id: 'e', employee_number: 'E1', full_name: 'أحمد', contract_type: 'daily', employment_status: 'active', salary_status: 'defined' } as never], ['employee_number', 'salary_status', 'contract_type'], [['القسم', 'النقل']])
    expect(spec.columns.map((c) => c.header)).toEqual(['الرقم الوظيفي', 'نوع التعاقد', 'حالة الراتب'])
    expect(spec.columns[2]!.value(spec.rows[0]!)).toBe('مُعرَّف لدى المالية')
  })
  it('المصنّف يحمل العنوان والفلاتر المطبّقة وصفاً لكل سجل بترقيم تلقائي وRTL', async () => {
    const wb = await buildWorkbook(employeesSpec([{ id: 'e', employee_number: 'E1', full_name: 'أحمد', contract_type: 'monthly', employment_status: 'active', salary_status: 'pending' } as never, { id: 'f', employee_number: 'E2', full_name: 'سارة', contract_type: 'daily', employment_status: 'terminated', salary_status: 'pending' } as never], EMPLOYEE_DEFAULT_COLUMNS, [['القسم', 'النقل'], ['الفرع', '']]))
    const ws = wb.worksheets[0]!
    expect(ws.views[0]).toMatchObject({ rightToLeft: true })
    expect(String(ws.getCell('A1').value)).toContain('كشف الموظفين')
    expect(String(ws.getCell('A2').value)).toContain('القسم: النقل'); expect(String(ws.getCell('A2').value)).not.toContain('الفرع')
    expect(ws.getRow(4).getCell(2).value).toBe('الرقم الوظيفي')
    expect(ws.getRow(5).getCell(1).value).toBe(1); expect(ws.getRow(6).getCell(3).value).toBe('سارة'); expect(ws.getRow(6).getCell(9).value).toBe('منتهية خدمته')
  })
  it('الحضور والإجازات وتقرير الاستيراد يترجمون الحالات والرموز إلى العربية', () => {
    const a = attendanceSpec([{ work_date: '2026-09-05', status: 'late', source: 'manual', check_in: null, check_out: null, expected_in: null, late_minutes: 12, early_minutes: 0, worked_minutes: 0 } as never], [['من', '2026-09-01']])
    const val = (k: string) => a.columns.find((c) => c.key === k)!.value(a.rows[0]!)
    expect(val('status')).toBe('متأخر'); expect(val('source')).toBe('مُعدَّل يدوياً'); expect(val('weekday')).toBe('السبت'); expect(a.fileName).toBe('الحضور-2026-09-01.xlsx')
    const l = leavesSpec([{ kind: 'leave', leave_type: 'اعتيادية', start_date: '2026-09-01', end_date: '2026-09-03', start_time: null, employees: { full_name: 'x', employee_number: '1' } } as never], [])
    expect(l.columns.find((c) => c.key === 'days')!.value(l.rows[0]!)).toBe(3)
    const r = importReportSpec([{ row: 1, employee_number: 'E1', full_name: 'x', ok: false, id: null, errors: ['HR_NUMBER_TAKEN'] }], (c) => (c === 'HR_NUMBER_TAKEN' ? 'مكرر' : c))
    expect(r.columns.find((c) => c.key === 'errors')!.value(r.rows[0]!)).toBe('مكرر'); expect(r.columns.find((c) => c.key === 'ok')!.value(r.rows[0]!)).toBe('مرفوض')
  })
})
