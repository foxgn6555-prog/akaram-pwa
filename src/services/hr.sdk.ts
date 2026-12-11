/**
 * SDK الموارد البشرية (00142):
 *   · HR: الشفتات، الموظفون (إنشاء/تحديث/إنهاء)، المستمسكات، الإجازات المعتمدة، اللوحة.
 *   · غرفة العمليات: الحضوريات (قائمة/تعديل/خصومات/تصدير الشهر).
 *   · المالية: ملفات الرواتب (حصراً) + كشف الشهر + تعديل/اعتماد.
 */
import { sdkGuard, sdkVoid, supabase } from './client'
import type { OvertimeOverview, OvertimeDay, OvertimeRateRow, OvertimeHistoryRow, OvertimePayout, OvertimeMemberEvent, SettlementRow, SettlementDetail, SettlementsSummary, LetterRow, OfficialLetter, LetterRef,
  HourBankRow, FinancePayrollGate, DeputyPayrollMonth, DeputyReviewRow, DeputyDeductionKind, DeputyReviewAudit,
  AttendanceAudit, AttendanceAuditRow, EmployeeMonthDay, AttendanceDayRow, AttendanceDeduction, AttendanceFilters, CreateEmployeeInput, DocType, DocumentsExpirySummary, EmployeeDocument, ExpiringDocument, ManagerCandidate, NowBoardRow,
  FinanceNotice, HrDashboardStats, HrEmployeeFull, HrEmployeeRow, HrLeave, HrShift, MonthExport, OpsExportRow, PayrollSheetRow, PayrollReconcileRow,
  SalaryProfile, ShiftAssignment, TerminationType, HrDepartment, HrJobTitle, ImportEmployeeRow, ImportResult,
  HrPolicy, BehaviorEmployeeReport, BehaviorPeriodKind, BehaviorReport, BehaviorSeries, CreditTiers, DeductionRule, DeductionRuleSettings, DeductionTargetType, DeductionExemption, DeductionEmployeeRow, DeductionSimulation, DeductionSimulationV2, DeductionSimCase, DeductionAuditRow, LeaveType, LeaveBalance, LeaveLedgerEntry, LeaveRequestRow, LeaveRequestInput, LeaveScope, OpsLeavesSummary, OpsLeaveEmployee, HrAlert, LeavesDashboard, MyEmployee,
  MonthExportStatus, EmployeeMonthDeduction, AttendanceGridRow, AttendanceConfirmation, RentedTaxOverview, RentedTaxAudit, RentedTaxPreviewRow, HrHireRequest, HrHireRequestStatusFilter, BulkGrantFilter, BulkGrantRow, BulkGrantResult } from '@features/hr/types'

export interface MissingPunchRegisterRow {
  employee_id: string; employee_number: string; full_name: string; work_date: string
  department_name: string | null; branch_name: string | null; original_punch: string | null
  missing_side: 'in' | 'out' | null; detected_by: 'manual_correction' | 'daily_snapshot' | 'audit_backfill' | 'real_arrival' | 'current'
  detected_at: string | null; correction_audit_id: string | null; needs_review: boolean; later_punch: string | null
  current_status: string | null; approved_leave: boolean; deputy_decision: 'confirmed' | 'excluded' | null
}
export interface MissingPunchRegisterResult { month: string; total: number; rows: MissingPunchRegisterRow[]; automatic_capture_scheduled: boolean }
export interface MissingPunchPreviewDay { date: string; classification: 'confirmed' | 'review' | 'leave' | 'pending' | 'excluded'; source: string }
export interface MissingPunchPreviewRow {
  employee_id: string; employee_number: string; full_name: string; department_name: string | null; branch_name: string | null
  confirmed_days: number; review_days: number; excluded_leave_days: number; excluded_review_days: number; pending_days: number; current_unrecorded_days: number
  threshold_reached: number | null; proposed_amount: number | null; dates: MissingPunchPreviewDay[]
}
export interface MissingPunchPreviewResult {
  month: string; month_ended: boolean; finance_locked: boolean; settings_configured: boolean
  threshold: number | null; fixed_amount: number | null; total_employees: number; total_confirmed_days: number
  total_review_days: number; total_pending_days: number; total_proposed_amount: number | null; rows: MissingPunchPreviewRow[]
}

export type MissingPunchDraftResult = { month: string; exists: false; finance_locked: boolean } | (MissingPunchPreviewResult & { exists: true; id: string; revision: number; saved_at: string; status: 'draft' | 'sent'; sent_at: string | null })

export type MissingPunchReportResult = { month: string; exists: false; finance_locked: boolean; automatic_send_scheduled: boolean } | (MissingPunchPreviewResult & { exists: true; id: string; revision: number; sent_at: string; results_changed: boolean; automatic_send_scheduled: boolean; has_evidence: boolean; evidence_changed: boolean; rechecked_at: string | null })

export interface MissingPunchReportCase {
  employee_id: string; work_date: string; register_id: string | null; source: string
  shift: { shift_name: string; start_time: string; end_time: string; kind: string } | null
  evidence: { register: { original: string; later: string | null } | null; context: { skipped?: string; count?: number; real?: string | null; last?: string | null }; leave: boolean; attendance: { check_in: string | null; check_out: string | null; expected_in: string | null; expected_out: string | null } | null; punches: { id: string; at: string; device: string; direction: string; method: string; received_at: string }[] }
  last_decision: { decision: 'confirmed' | 'excluded'; reason: string; decided_at: string } | null
}

export interface MissingPunchReviewRow {
  id: string; employee_id: string; employee_number: string; full_name: string; work_date: string
  department_name: string | null; branch_name: string | null; original_punch: string; later_punch: string | null
  detected_by: string; evidence_hash: string; evidence: {
    leave: boolean; context: { skipped?: string; count?: number; real?: string | null; last?: string | null }
    punches: { id: string; at: string; device: string; direction: string; method: string; received_at: string }[]
  }
  current_decision: 'confirmed' | 'excluded' | null; last_decision: 'confirmed' | 'excluded' | null
  last_reason: string | null; last_decided_at: string | null; last_actor_name: string | null
}
export interface MissingPunchReviewResult { month: string; finance_locked: boolean; total: number; rows: MissingPunchReviewRow[] }

const EMPLOYEE_FULL_COLUMNS = `id, employee_number, full_name, email, phone, phone2, department_id, branch_id, manager_id, job_title, job_title_id, is_driver, hire_date,
  employment_status, contract_type, mother_name, gender, birth_date, birth_place, marital_status, education, national_id_number,
  residence_card_number, governorate, address, emergency_contact_name, emergency_contact_phone, blood_type, biometric_pin, photo_path,
  terminated_at, termination_type, termination_reason, termination_attachment_path`

/** رسائل عربية ثابتة لرموز HR_* */
export const HR_ERROR_MESSAGES: Record<string, string> = {
  DUPLICATE_SUBMIT: 'نُفِّذت هذه العملية قبل لحظات — لم تُكرَّر.', // 00349: حارس التكرار في قاعدة البيانات
  PERMISSION_DENIED: 'ليست لديك صلاحية هذا الإجراء — راجع التطوير المركزية.', // 00350: إنفاذ الصلاحيات في الخادم
  HR_FORBIDDEN: 'ليست لديك صلاحية هذا الإجراء',
  HR_NAME_REQUIRED: 'اسم الموظف مطلوب',
  HR_NUMBER_REQUIRED: 'الرقم الوظيفي مطلوب',
  HR_NUMBER_TAKEN: 'الرقم الوظيفي مستخدم لموظف آخر',
  HIRE_NOT_APPROVED: 'طلب التعيين غير معتمد بعد — لا يُكمَل قبل اكتمال الموافقات',
  HIRE_ALREADY_COMPLETED: 'هذا الطلب أُكمل سابقاً ونزل موظفه للنظام',
  PROCEDURE_NOT_FOUND: 'الطلب غير موجود',
  BIO_PIN_TAKEN: 'رقم البصمة مرتبط بموظف آخر',
  HR_FIELD_NOT_ALLOWED: 'حقل غير مسموح بتعديله من هنا',
  HR_NOT_FOUND: 'السجل غير موجود',
  HR_REASON_REQUIRED: 'السبب مطلوب',
  HR_MONTH_LOCKED: 'هذا الشهر مقفول — اعتمدت المالية رواتبه ولا يمكن تعديله',
  HR_MISSING_DRAFT_DELETE_CONFIRM: 'يوجد كشف أو مسودة بصمات ناقصة غير معتمدة؛ أعد محاولة الاعتماد واختر الحذف عند قفل المالية.',
  HR_CRON_UNAVAILABLE: 'إضافة pg_cron غير مفعّلة. فعّلها أولاً في Supabase ثم أعد تفعيل الجدولة.',
  HR_MISSING_MONTH_NOT_ENDED: 'لا يمكن حفظ مسودة نهاية الشهر قبل انتهاء الشهر.',
  HR_MISSING_SETTINGS_REQUIRED: 'يجب ضبط الحد والمبلغ في التطوير قبل حفظ المسودة.',
  OVERTIME_DISABLED: 'نظام الساعات الإضافية المدفوعة متوقف — يفعّله التطوير المركزية من سياسة الموارد البشرية',
  OVERTIME_NOTHING_TO_PAY: 'لا دقائق مستحقة للصرف لهذا الموظف في هذا الشهر',
  OVERTIME_NO_RATE: 'لا يمكن احتساب أجر الساعة — لا ملف راتب معرَّف ولا أجر ثابت',
  OVERTIME_ALREADY_DECIDED: 'سبق البتّ في ساعات هذا الموظف لهذا الشهر — ألغِ القرار أولاً',
  OVERTIME_NO_OPEN_MONTH: 'لا شهر راتب مفتوح لصرف المبلغ فيه',
  OVERTIME_REASON_REQUIRED: 'السبب إلزامي (3 أحرف على الأقل)',
  OVERTIME_RATE_INVALID: 'أجر الساعة الثابت يجب أن يكون أكبر من صفر عند التفعيل',
  OVERTIME_NOT_MEMBER: 'هذا الموظف غير مشمول بالصرف النقدي — أدرجه أولاً من تبويب «المشمولون»',
  OVERTIME_MEMBER_UNCHANGED: 'الحالة لم تتغير — الموظف بالفعل على هذه الحالة',
  SETTLEMENT_NOT_FOUND: 'ملف التصفية غير موجود',
  SETTLEMENT_FROZEN: 'ملف التصفية معتمد — بنوده مجمّدة ولا تُعاد',
  SETTLEMENT_NOT_APPROVED: 'اعتمد التصفية أولاً قبل تأكيد التسليم',
  SETTLEMENT_NOT_DEBT: 'هذا الملف ليس ذمة مفتوحة',
  SETTLEMENT_NO_SALARY_PROFILE: 'لا ملف راتب معرَّف لهذا الموظف — عرِّفه من «ملفات الرواتب» ثم أعد الاحتساب',
  SETTLEMENT_REASON_REQUIRED: 'سبب الإعفاء إلزامي (3 أحرف على الأقل)',
  SETTLEMENT_DEBT_MODE_INVALID: 'إجراء الذمة غير صالح',
  SETTLEMENT_NOT_TERMINATED: 'الموظف ليس منتهي الخدمة',
  LETTER_NOT_FOUND: 'الكتاب غير موجود',
  LETTER_IMMUTABLE: 'الكتب الرسمية لا تُعدَّل ولا تُحذف بعد صدورها',
  LETTER_FORBIDDEN: 'إصدار كتب التنبيه والإنذار للمدير المفوض ومعاونه فقط',
  LETTER_KIND_INVALID: 'نوع الكتاب غير صالح',
  LETTER_REASON_REQUIRED: 'اكتب سبب الكتاب (5 أحرف على الأقل)',
  LETTER_EMPLOYEE_INVALID: 'الموظف غير موجود أو منتهية خدمته',
  HR_MONTH_FUTURE: 'لا يمكن تصدير شهر لم يبدأ',
  HR_APPROVED_LEAVE_CONFLICT: 'هذا اليوم لديه إجازة معتمدة؛ لا يمكن استبدالها بتعديل حضور يدوي',
  HR_ATTENDANCE_CONFIRMED: 'حضورية هذا الشهر معتمدة — أعد فتحها بسبب من المرحلة الثانية قبل أي تعديل',
  HR_ATTENDANCE_NOT_CONFIRMED: 'يجب اعتماد حضورية الشهر (المرحلة 1) قبل التصدير إلى المالية؛ وإن وُجدت تغييرات معلّقة فأعد الاعتماد',
  HR_ATTENDANCE_UNEVALUATED: 'توجد أيام غير محتسبة — أعد المحاولة بعد اكتمال الاحتساب',
  ATT_MANUAL_SHEETS_PENDING: 'لا يمكن اعتماد حضورية الشهر — توجد أيام بانتظار كشف الحضور اليدوي (عددها: {n}). اطلب من أصحاب البوابة المعطّلة بصمتها إكمال الكشف؛ التفاصيل في الشريط الأصفر أعلى الصفحة', // الحضور اليدوي: يمنع الاعتماد حتى اكتمال الكشوف
  HR_RANGE_INVALID: 'النطاق غير صالح (حتى 62 يوماً)',
  HR_STATUS_INVALID: 'حالة الحضور غير صالحة',
  HR_TIMES_INVALID: 'وقت الخروج يجب أن يكون بعد الدخول',
  HR_DEDUCTION_INVALID: 'الخصم يحتاج مبلغاً أو أياماً',
  HR_EXPORT_NOT_EDITABLE: 'هذا الكشف لم يعد قابلاً للتعديل (مُعتمد أو مُستبدل)',
  HR_WAIVE_NOT_ALLOWED: 'الإعفاء من الاستقطاع ليس من صلاحية غرفة العمليات — يقرّره معاون المدير المفوض في مرحلة المراجعة',
  HR_EDIT_LIMITED: 'اليوم ليس بصمة واحدة ناقصة قابلة للتعديل؛ راجع سجل البصمات أو الإجازة',
  HR_EDIT_APPROVAL_REQUIRED: 'الحضور بلا بصمة يحتاج طلباً وموافقة، ولا يُنفَّذ مباشرة',
  HR_EDIT_SHIFT_BOUNDS: 'الوقت المضاف يجب أن يقع ضمن حدود الشفت الفعلي',
  HR_EDIT_PUNCH_PRESERVE: 'لا يمكن تغيير البصمة الحقيقية؛ صحّح الطرف الناقص فقط',
  HR_EDIT_STATUS_OR_TIME: 'اختر تصحيح البصمة الناقصة؛ لا يمكن تعيين الحالة يدوياً',
  ATT_EDIT_CHANGED_SINCE_APPLY: 'تغيّر اليوم بعد تنفيذ الطلب؛ راجع التدقيق قبل التراجع',
  HR_DEPUTY_REVIEW_PENDING: 'كشف الشهر بانتظار اعتماد معاون المدير المفوض — لا يُعرض ولا يُعتمد في المالية قبل ذلك',
  HR_REVIEW_APPROVED: 'اعتُمدت المراجعة — أعد فتحها بسبب لتعديل الاستقطاعات',
  HR_REVIEW_NOT_APPROVED: 'المراجعة غير معتمدة أصلاً',
  HR_AMOUNT_ABOVE_ORIGINAL: 'المبلغ المعدَّل لا يتجاوز الاستقطاع الأصلي',
  HR_NOTHING_TO_WAIVE: 'لا استقطاعات على هذا الموظف هذا الشهر',
  HR_PCT_INVALID: 'النسبة بين 0 و100',
  HR_KIND_INVALID: 'نوع استقطاع غير معروف',
  HR_MODE_INVALID: 'إجراء غير معروف',
  HR_ADVANCE_STALE: 'تغيّرت سلف موظف بعد هذا التصدير (سداد نقدي أو سلفة جديدة) فقسط الكشف لا يطابق الواقع — يلزم إعادة التصدير من غرفة العمليات قبل الاعتماد',
  HR_EXPORT_STALE: 'حدثت تغييرات في الحضورية بعد هذا التصدير — اطلب من غرفة العمليات إعادة التصدير أو أكّد الاعتماد صراحةً',
  HR_DEDUCTION_FROM_DISCLOSURE: 'هذا الاستقطاع ناتج عن كشف معتمد — يُدار من وحدة الكشوفات ولا يُحذف من هنا',
  HR_SALARY_MISSING: 'يوجد موظفون بلا راتب نهائي — عرّف رواتبهم أو أدخل مبلغاً نهائياً قبل الاعتماد',
  HR_AMOUNT_INVALID: 'المبلغ غير صالح',
  HR_FINAL_ABOVE_GROSS: 'الصافي المعتمد لا يمكن أن يتجاوز الإجمالي قبل الاستقطاع',
  HR_PAYROLL_RECONCILE_MISMATCH: 'الكشف يحتوي صفوفاً أرقامها غير متطابقة حسابياً — راجع تبويب «التحقق الحسابي» واطلب إعادة التصدير',
  HR_PAY_TYPE_INVALID: 'نوع الأجر غير صالح',
  HR_RULE_INVALID: 'بيانات القاعدة غير صالحة (الاسم مطلوب والإعدادات ضمن الحدود)',
  HR_RULE_DEFAULT_REQUIRED: 'القاعدة الافتراضية لا تُحذف ولا تُعطَّل',
  HR_RULE_DEFAULT_NO_TARGETS: 'القاعدة الافتراضية تُطبَّق تلقائياً على من لا قاعدة له — لا تحتاج نطاقاً',
  HR_TERMINATION_TYPE_INVALID: 'نوع الإنهاء غير صالح',
  HR_ALREADY_TERMINATED: 'خدمة هذا الموظف منتهية أصلاً',
  HR_DATE_INVALID: 'تاريخ غير صالح (الصيغة المطلوبة YYYY-MM-DD)',
  HR_CONTRACT_INVALID: 'نوع التعاقد يجب أن يكون شهري أو يومي',
  HR_GENDER_INVALID: 'الجنس يجب أن يكون ذكر أو أنثى',
  HR_MARITAL_INVALID: 'الحالة الاجتماعية غير صالحة',
  HR_IMPORT_EMPTY: 'الملف لا يحتوي صفوفاً',
  HR_IMPORT_TOO_LARGE: 'الحد الأقصى 2000 صف في الاستيراد الواحد',
  HR_IMPORT_DUP_IN_FILE: 'الرقم الوظيفي مكرر داخل الملف',
  HR_IMPORT_DUP_PIN_IN_FILE: 'رقم البصمة مكرر داخل الملف',
  HR_IMPORT_DUP_ID_IN_FILE: 'رقم البطاقة الموحدة مكرر داخل الملف',
  HR_IMPORT_DEPT_UNKNOWN: 'القسم غير موجود (اكتب الاسم أو الرمز كما في الهيكل التنظيمي)',
  HR_IMPORT_BRANCH_UNKNOWN: 'الفرع غير موجود',
  HR_IMPORT_SHIFT_UNKNOWN: 'الشفت غير موجود',
  HR_IMPORT_JOB_TITLE_UNKNOWN: 'المسمى الوظيفي غير معرَّف في الهيكل التنظيمي — استُورد الموظف بلا مسمى؛ عيّنه من ملفه',
  HR_IMPORT_JOB_TITLE_AMBIGUOUS: 'هذا المسمى موجود في أكثر من قسم — القسم لم يُحدَّد، فقد يُنسب الموظف لقسم غير المقصود. اكتب المسمى بصيغة «المسمى — القسم» أو املأ عمود القسم',
  HR_JOB_TITLE_FREE_TEXT_FORBIDDEN: 'المسمى الوظيفي لا يُكتب نصاً — يُختار من الهيكل التنظيمي',
  HR_JOB_TITLE_INVALID: 'المسمى الوظيفي غير موجود أو معطّل في الهيكل التنظيمي',
  HR_JOB_TITLE_INACTIVE: 'هذا المسمى معطّل — فعّله من الهيكل أو اختر غيره',
  HR_JOB_TITLE_PARENT_REQUIRED: 'المسمى الوظيفي يجب أن يتفرع من قسم أب',
  HR_JOB_TITLE_NAME_TAKEN: 'يوجد مسمى بالاسم نفسه داخل هذا القسم',
  HR_JOB_TITLE_HAS_CHILDREN: 'لا يمكن تحويل قسم له فروع إلى مسمى وظيفي',
  HR_JOB_TITLE_IN_USE: 'لا يمكن تحويل مسمى عليه موظفون إلى قسم — انقلهم أولاً',
  HR_DEPT_PARENT_IS_JOB_TITLE: 'المسمى الوظيفي لا يكون أباً لأي قسم أو مسمى',
  FLEET_DRIVER_NOT_DRIVER_TITLE: 'هذا الموظف ليس على مسمى وظيفي «يقود آليات الشركة» — راجع الهيكل التنظيمي في الموارد البشرية',
  HR_DEPT_NAME_REQUIRED: 'اسم القسم مطلوب',
  HR_DEPT_CODE_REQUIRED: 'رمز القسم مطلوب',
  HR_DEPT_CODE_TAKEN: 'رمز القسم مستخدم لقسم آخر',
  HR_DEPT_CYCLE: 'لا يمكن جعل القسم تابعاً لنفسه أو لأحد أقسامه الفرعية',
  HR_DEPT_PARENT_INVALID: 'القسم الأب غير موجود',
  HR_DEPT_MANAGER_INVALID: 'مدير القسم غير موجود أو منتهية خدمته',
  HR_DEPT_HAS_EMPLOYEES: 'لا يمكن تعطيل قسم فيه موظفون نشطون — انقلهم أولاً',
  HR_DEPT_HAS_CHILDREN: 'لا يمكن تعطيل قسم له أقسام فرعية نشطة',
  HR_POLICY_INVALID: 'قيم السياسة غير صالحة (راجع الأرقام)',
  HR_TIERS_INVALID: 'شرائح الاستقطاع غير صالحة: يجب أن تكون متتالية بلا فجوات تبدأ من الدقيقة 1 وآخرها مفتوح، ولكل شريحة دقائق أو كسر يوم',
  HR_LEAVE_TYPE_INVALID: 'نوع الإجازة غير صالح أو معطّل',
  HR_NO_BIOMETRIC: 'لا يوجد رقم بصمة مسجّل لهذا الموظف — رصيد الإجازات والطلبات لموظفي البصمة (الموارد البشرية تستطيع الإدخال نيابةً)',
  HR_MANAGER_SELF: 'لا يمكن أن يكون الموظف مديرًا لنفسه',
  HR_MANAGER_CYCLE: 'هذا الاختيار يُنشئ حلقة: المدير المختار هو أحد مرؤوسي الموظف',
  HR_MANAGER_INVALID: 'المدير المختار غير فعّال أو منتهي الخدمة',
  HR_CONTRACT_TYPE_INVALID: 'نوع العقد غير صالح',
  HR_EMPLOYMENT_STATUS_INVALID: 'حالة التوظيف غير صالحة — إنهاء الخدمة له مساره الخاص',
  HR_EMPLOYEE_TERMINATED: 'الموظف منتهي الخدمة — لا يمكن تغيير حالته من هنا',
  HR_NO_MANAGER: 'تعذّر تحديد من يبتّ في الطلب — يُحال إلى الموارد البشرية؛ راجع التطوير المركزية إن تكرر',   // 00396: لم يعد يُرفع من hr_leave_request
  HR_ATTACHMENT_REQUIRED: 'هذا النوع يتطلب مرفقاً (مثل تقرير طبي)',
  HR_BACKDATED_DISABLED: 'الطلب ليوم سابق موقوف من التطوير المركزية — راجع الموارد البشرية',
  HR_BACKDATED_TOO_OLD: 'اليوم المطلوب أقدم من المهلة المسموح بها للطلب بأثر رجعي — راجع الموارد البشرية',
  HR_BACKDATED_REASON_REQUIRED: 'اكتب سبب الطلب ليوم سابق (5 أحرف على الأقل)',
  HR_PERMIT_TIME_INVALID: 'الزمنية تحتاج يوماً واحداً ووقت بداية ونهاية صحيحين',
  HR_PERMIT_TOO_LONG: 'مدة الزمنية تتجاوز الحد المسموح',
  HR_PERMIT_MONTH_LIMIT: 'بلغت الحد الشهري للزمنيات',
  HR_LEAVE_TOO_LONG: 'عدد الأيام يتجاوز الحد المسموح لهذا النوع',
  HR_LEAVE_OVERLAP: 'يوجد طلب آخر (معلّق أو معتمد) يتداخل مع هذه الفترة',
  HR_BALANCE_INSUFFICIENT: 'الرصيد غير كافٍ لهذا الطلب',
  HR_LEAVE_NOT_PENDING: 'هذا الطلب لم يعد معلّقاً',
  HR_LEAVE_STARTED: 'لا يمكن إلغاء إجازة بدأت — راجع الموارد البشرية',
  employees_national_id_uq: 'رقم البطاقة الموحدة مسجل لموظف آخر',
  employees_employee_number_key: 'الرقم الوظيفي مستخدم لموظف آخر',
}
/** أول رمز معروف في نص الخطأ ⇒ رسالته العربية؛ العلامة {n} تُستبدل بالرقم الذي يلي «الرمز: » في نص الخطأ (إن وُجد) — وإلا null */
export function lookupErrorMessage(text: string, table: Readonly<Record<string, string>>): string | null {
  const code = Object.keys(table).find((k) => text.includes(k))
  const msg = code ? table[code] : undefined
  if (!code || !msg) return null
  if (!msg.includes('{n}')) return msg
  return msg.replace('{n}', new RegExp(`${code}: (\\d+)`).exec(text)?.[1] ?? '—')
}
export function hrErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : JSON.stringify(error ?? '')
  return lookupErrorMessage(text, HR_ERROR_MESSAGES) || text || 'خطأ غير معروف'
}

const rpc = <T,>(fn: string, args: Record<string, unknown>) => sdkGuard(supabase.rpc(fn, args as never)) as Promise<T>

export const hr = {
  // ─────────── الشفتات ───────────
  async listShifts(includeInactive = false): Promise<HrShift[]> {
    let q = supabase.from('hr_shifts').select('id, name, start_time, end_time, grace_minutes, work_days, is_active, kind, required_hours').order('start_time')
    if (!includeInactive) q = q.eq('is_active', true)
    return (await sdkGuard(q)) as HrShift[]
  },
  async saveShift(input: Partial<HrShift> & Pick<HrShift, 'name' | 'start_time' | 'end_time'>): Promise<HrShift> {
    const { id, ...rest } = input
    const q = id
      ? supabase.from('hr_shifts').update(rest as never).eq('id', id).select().single()
      : supabase.from('hr_shifts').insert(rest as never).select().single()
    return (await sdkGuard(q)) as HrShift
  },
  async listAssignments(employeeId: string): Promise<ShiftAssignment[]> {
    return (await sdkGuard(
      supabase.from('employee_shift_assignments').select('*').eq('employee_id', employeeId).order('effective_from', { ascending: false }),
    )) as ShiftAssignment[]
  },
  assignShift(v: { employeeId: string; shiftId: string; from: string; start?: string | null; end?: string | null; grace?: number | null; days?: number[] | null; note?: string }) {
    return rpc<string>('hr_employee_assign_shift', {
      p_employee: v.employeeId, p_shift: v.shiftId, p_from: v.from, p_start: v.start || null, p_end: v.end || null,
      p_grace: v.grace ?? null, p_days: v.days ?? null, p_note: v.note || null,
    })
  },

  // ─────────── الموظفون ───────────
  listEmployees(f: { search?: string; departmentId?: string | null; branchId?: string | null; status?: string | null; shiftId?: string | null } = {}) {
    return rpc<HrEmployeeRow[]>('hr_employees_list', {
      p_search: f.search?.trim() || null, p_department: f.departmentId || null, p_branch: f.branchId || null,
      p_status: f.status || null, p_shift: f.shiftId || null, p_limit: 2000,
    })
  },
  async getEmployee(id: string): Promise<HrEmployeeFull> {
    const [row, list] = await Promise.all([
      sdkGuard(supabase.from('employees').select(EMPLOYEE_FULL_COLUMNS).eq('id', id).single()),
      rpc<HrEmployeeRow[]>('hr_employees_list', { p_search: null, p_department: null, p_branch: null, p_status: null, p_shift: null, p_limit: 5000 }),
    ])
    const summary = list.find((e) => e.id === id)
    const full = { ...(row as unknown as HrEmployeeFull), ...(summary ?? {}) } as HrEmployeeFull
    full.manager_name = full.manager_id ? (list.find((e) => e.id === full.manager_id)?.full_name ?? null) : null   // 00390
    return full
  },
  /** 00390: المرشحون للمدير المباشر (يستثني الموظف ومرؤوسيه والمنتهين) */
  managerCandidates(employeeId: string, q: string) { return rpc<ManagerCandidate[]>('hr_manager_candidates', { p_employee: employeeId, p_q: q.trim() || null }) },
  createEmployee(input: CreateEmployeeInput) {
    const clean = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== '' && v !== undefined))
    return rpc<string>('hr_employee_create', { p: clean })
  },
  /* ─── 00348 (B): طلبات التعيين المعتمدة — الإكمال من الموارد البشرية (الرقم الوظيفي يدوي) ─── */
  hireRequests(status: HrHireRequestStatusFilter = 'approved') {
    return rpc<HrHireRequest[]>('hire_requests_for_hr', { p_status: status })
  },
  employeeNumberAvailable(number: string) {
    return rpc<boolean>('hr_employee_number_available', { p_number: number })
  },
  /** الموظف يُنشأ هنا فقط (عبر hr_employee_create في الخادم) ثم يُبلَّغ الطالب */
  completeHireRequest(requestId: string, input: CreateEmployeeInput) {
    const clean = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== '' && v !== undefined))
    return rpc<string>('hire_request_complete', { p_id: requestId, p: clean })
  },
  updateEmployee(id: string, patch: Record<string, unknown>) {
    return sdkVoid(supabase.rpc('hr_employee_update', { p_id: id, p: patch } as never))
  },
  terminateEmployee(v: { id: string; type: TerminationType; lastDay: string; reason: string; attachmentPath?: string | null }) {
    return sdkVoid(supabase.rpc('hr_employee_terminate', {
      p_employee: v.id, p_type: v.type, p_last_day: v.lastDay, p_reason: v.reason, p_attachment: v.attachmentPath ?? null,
    } as never))
  },

  // ─────────── المستمسكات ───────────
  async listDocuments(employeeId: string): Promise<EmployeeDocument[]> {
    return (await sdkGuard(
      supabase.from('employee_documents').select('*').eq('employee_id', employeeId).order('created_at', { ascending: false }),
    )) as EmployeeDocument[]
  },
  async uploadDocument(employeeId: string, docType: DocType, file: File, title?: string): Promise<EmployeeDocument> {
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `${employeeId}/${docType}-${Date.now()}.${ext}`
    await sdkGuard(supabase.storage.from('employee-documents').upload(path, file, { contentType: file.type, upsert: false }))
    const row = (await sdkGuard(
      supabase.from('employee_documents').insert({
        employee_id: employeeId, doc_type: docType, title: title || null, storage_path: path, mime_type: file.type, size_bytes: file.size,
      } as never).select().single(),
    )) as EmployeeDocument
    if (docType === 'photo') await hr.updateEmployee(employeeId, { photo_path: path })
    return row
  },
  async deleteDocument(doc: EmployeeDocument) {
    await supabase.storage.from('employee-documents').remove([doc.storage_path])
    await sdkVoid(supabase.from('employee_documents').delete().eq('id', doc.id))
  },
  // 00389-أ: تواريخ الوثائق ولوحة الانتهاء
  async setDocumentDates(id: string, issuedOn: string | null, expiresOn: string | null) {
    return sdkVoid(supabase.rpc('hr_document_set_dates', { p_id: id, p_issued_on: issuedOn || null, p_expires_on: expiresOn || null } as never))
  },
  documentsExpiring(withinDays: number | null, departmentId: string | null, search: string | null) {
    return rpc<ExpiringDocument[]>('hr_documents_expiring', { p_within_days: withinDays, p_department: departmentId || null, p_search: search || null })
  },
  /** 00389-ب */
  nowBoard(branchId: string | null, departmentId: string | null, search: string | null) {
    return rpc<NowBoardRow[]>('hr_now_board', { p_branch: branchId || null, p_department: departmentId || null, p_search: search || null })
  },
  documentsExpirySummary() { return rpc<DocumentsExpirySummary>('hr_documents_expiry_summary', {}) },
  documentsExpiryRunNow() { return rpc<number>('hr_documents_expiry_run_now', {}) },
  async signedUrl(path: string, seconds = 600): Promise<string | null> {
    const { data } = await supabase.storage.from('employee-documents').createSignedUrl(path, seconds)
    return data?.signedUrl ?? null
  },

  // ─────────── الإجازات والزمنيات (عرض المعتمد) ───────────
  async listLeaves(f: { from: string; to: string; approvedOnly?: boolean; employeeId?: string | null } ): Promise<HrLeave[]> {
    let q = supabase.from('hr_leaves')
      .select('*, employees!hr_leaves_employee_id_fkey(full_name, employee_number, department_id)')  // علاقتان (employee_id + manager_id) → تحديد المفتاح وإلا PGRST201
      .lte('start_date', f.to).gte('end_date', f.from)
      .order('start_date', { ascending: false })
    if (f.approvedOnly !== false) q = q.eq('status', 'approved')
    if (f.employeeId) q = q.eq('employee_id', f.employeeId)
    return (await sdkGuard(q)) as HrLeave[]
  },

  // ─────────── الحضور ───────────
  listAttendance(f: AttendanceFilters) {
    return rpc<AttendanceDayRow[]>('ops_attendance_list', {
      p_from: f.from, p_to: f.to, p_branch: f.branchId || null, p_department: f.departmentId || null,
      p_status: f.status || null, p_search: f.search?.trim() || null, p_limit: f.limit ?? 3000,
    })
  },
  evaluateAttendance(from: string, to: string, employeeId?: string | null) {
    return rpc<number>('hr_attendance_evaluate', { p_from: from, p_to: to, p_employee: employeeId ?? null })
  },
  /** 00186 — احتساب كل أيام الشهر (حتى أمس) لكل الموظفين أصحاب البصمة */
  evaluateMonth(month: string) { return rpc<number>('hr_attendance_evaluate_month', { p_month: month }) },
  dashboard() { return rpc<HrDashboardStats | null>('hr_dashboard_stats', {}) },

  // ─────────── غرفة العمليات: التدقيق ───────────
  correctionOptions(employeeId: string, date: string) {
    return rpc<{ skipped?: string; count?: number; real?: string | null; shift_start?: string; shift_end?: string; expected_in?: string; expected_out?: string; flexible?: boolean }>('ops_attendance_correction_options', { p_employee: employeeId, p_date: date })
  },
  editAttendance(v: { employeeId: string; date: string; checkIn: string | null; checkOut: string | null; status: string; reason: string }) {
    return sdkVoid(supabase.rpc('ops_attendance_edit', {
      p_employee: v.employeeId, p_date: v.date, p_check_in: v.checkIn, p_check_out: v.checkOut, p_status: v.status, p_reason: v.reason,
    } as never))
  },
  resetAttendance(employeeId: string, date: string, reason: string) {
    return sdkVoid(supabase.rpc('ops_attendance_reset', { p_employee: employeeId, p_date: date, p_reason: reason } as never))
  },
  async listDeductions(month: string, employeeId?: string | null): Promise<AttendanceDeduction[]> {
    let q = supabase.from('hr_attendance_deductions').select('*, employees(full_name, employee_number), disclosure:disclosures!hr_attendance_deductions_source_disclosure_id_fkey(ref_no)').eq('period_month', month).order('created_at', { ascending: false })
    if (employeeId) q = q.eq('employee_id', employeeId)
    return (await sdkGuard(q)) as AttendanceDeduction[]
  },
  async listAudit(f: { employeeId?: string | null; from?: string; to?: string; limit?: number } = {}): Promise<AttendanceAudit[]> {
    let q = supabase.from('hr_attendance_audit').select('*').order('created_at', { ascending: false }).limit(f.limit ?? 200)
    if (f.employeeId) q = q.eq('employee_id', f.employeeId)
    if (f.from) q = q.gte('work_date', f.from)
    if (f.to) q = q.lte('work_date', f.to)
    return (await sdkGuard(q)) as AttendanceAudit[]
  },
  /** أيام موظف في شهر — لتفاصيل كشف المالية (المالية/العمليات/HR/التطوير) */
  employeeMonthDays(employeeId: string, month: string) {
    return rpc<EmployeeMonthDay[]>('hr_employee_month_days', { p_employee: employeeId, p_month: month })
  },
  /** سجل التدقيق بأسماء الموظف والمدقّق — لكل الجهات المخولة (غرفة العمليات/HR/المالية/التطوير المركزية) */
  listAuditNamed(f: { from?: string | null; to?: string | null; employeeId?: string | null; limit?: number } = {}) {
    return rpc<AttendanceAuditRow[]>('hr_attendance_audit_list', { p_from: f.from ?? null, p_to: f.to ?? null, p_employee: f.employeeId ?? null, p_limit: f.limit ?? 300 })
  },
  async listExports(month?: string): Promise<MonthExport[]> {
    let q = supabase.from('hr_month_exports').select('*').order('period_month', { ascending: false }).order('version', { ascending: false })
    if (month) q = q.eq('period_month', month)
    return (await sdkGuard(q)) as MonthExport[]
  },
  exportMonth(month: string) { return rpc<string>('ops_month_export', { p_month: month }) },
  /** 00193 — شبكة الشهر (موظف × أيام) للمرحلتين */
  monthGrid(f: { month: string; branchId?: string | null; departmentId?: string | null; search?: string | null }) {
    return rpc<AttendanceGridRow[]>('ops_attendance_month_grid', { p_month: f.month, p_branch: f.branchId || null, p_department: f.departmentId || null, p_search: f.search?.trim() || null })
  },
  /** 00193 — حالة اعتماد حضورية الشهر / اعتماد / إعادة فتح بسبب */
  hourBankMonth(month: string) { return rpc<HourBankRow[]>('ops_hour_bank_month', { p_month: month }) },
  attendanceConfirmation(month: string) { return rpc<AttendanceConfirmation>('ops_attendance_confirmation', { p_month: month }) },
  confirmAttendanceMonth(month: string) { return rpc<AttendanceConfirmation>('ops_attendance_confirm', { p_month: month }) },
  reopenAttendanceMonth(month: string, reason: string) { return rpc<AttendanceConfirmation>('ops_attendance_reopen', { p_month: month, p_reason: reason }) },
  exportRows(exportId: string) { return rpc<OpsExportRow[]>('ops_month_export_rows', { p_export: exportId }) },

  // ─────────── المالية ───────────
  payrollSheet(month: string) { return rpc<PayrollSheetRow[]>('finance_payroll_sheet', { p_month: month }) },
  /** 00194 — التحقق الحسابي: كل صف مُعاد احتسابه من مكوّناته + مطابقة الحضورية الحية */
  payrollReconcile(month: string) { return rpc<PayrollReconcileRow[]>('finance_payroll_reconcile', { p_month: month }) },
  adjustPayroll(rowId: string, finalNet: number, note: string) {
    return sdkVoid(supabase.rpc('finance_payroll_adjust', { p_row: rowId, p_final_net: finalNet, p_note: note } as never))
  },
  approvePayroll(exportId: string, force = false) { return sdkVoid(supabase.rpc('finance_payroll_approve', { p_export: exportId, p_force: force } as never)) },
  financeMissingPunchDraftExists(month: string) { return rpc<boolean>('finance_missing_punch_draft_exists', { p_month: month }) },
  approvePayrollDiscardMissingDraft(exportId: string, force = false) { return sdkVoid(supabase.rpc('finance_payroll_approve_discard_missing_draft', { p_export: exportId, p_force: force, p_discard: true } as never)) },
  /** 00247 — بوابة المالية: الكشف غير مرئي قبل اعتماد معاون المدير المفوض */
  payrollGate(month: string) { return rpc<FinancePayrollGate>('finance_payroll_gate', { p_month: month }) },
  /** 00247 — وحدة معاون المدير المفوض: مراجعة الاستقطاعات قبل المالية */
  deputyMonths() { return rpc<DeputyPayrollMonth[]>('deputy_payroll_months', {}) },
  deputyReview(month: string) { return rpc<DeputyReviewRow[]>('deputy_deduction_review', { p_month: month }) },
  deputyAdjust(rowId: string, kind: DeputyDeductionKind, mode: 'waive' | 'amount' | 'clear', amount: number | null, reason: string | null) {
    return rpc<DeputyReviewRow['breakdown']>('deputy_deduction_adjust', { p_row: rowId, p_kind: kind, p_mode: mode, p_amount: amount, p_reason: reason })
  },
  /** 00249 — إعفاء موظف بعينه من كل استقطاعات الشهر (الآخرون لا يتأثرون) / إلغاء إعفائه */
  deputyEmployeeWaive(rowId: string, reason: string) { return rpc<DeputyReviewRow['breakdown']>('deputy_employee_waive', { p_row: rowId, p_reason: reason }) },
  deputyEmployeeRestore(rowId: string) { return rpc<DeputyReviewRow['breakdown']>('deputy_employee_restore', { p_row: rowId }) },
  deputyPercent(exportId: string, pct: number, reason: string) { return sdkVoid(supabase.rpc('deputy_deduction_percent', { p_export: exportId, p_pct: pct, p_reason: reason } as never)) },
  deputyNote(rowId: string, note: string) { return sdkVoid(supabase.rpc('deputy_deduction_note', { p_row: rowId, p_note: note } as never)) },
  deputyApprove(exportId: string) { return rpc<{ export_id: string; rows: number; relief_total: number; rows_with_relief: number }>('deputy_payroll_approve', { p_export: exportId }) },
  deputyReopen(exportId: string, reason: string) { return sdkVoid(supabase.rpc('deputy_review_reopen', { p_export: exportId, p_reason: reason } as never)) },
  deputyAudit(exportId: string) { return rpc<DeputyReviewAudit[]>('deputy_review_audit', { p_export: exportId }) },
  // 00353 — الساعات الإضافية المدفوعة (المعاون)
  overtimeOverview(month: string) { return rpc<OvertimeOverview>('deputy_overtime_overview', { p_month: month }) },
  overtimeDays(employeeId: string, month: string) { return rpc<OvertimeDay[]>('deputy_overtime_days', { p_employee: employeeId, p_month: month }) },
  overtimePay(employeeId: string, month: string, note: string | null) { return rpc<OvertimePayout>('deputy_overtime_pay', { p_employee: employeeId, p_month: month, p_note: note }) },
  overtimeReject(employeeId: string, month: string, note: string) { return rpc<OvertimePayout>('deputy_overtime_reject', { p_employee: employeeId, p_month: month, p_note: note }) },
  overtimeCancel(payoutId: string, note: string) { return sdkVoid(supabase.rpc('deputy_overtime_cancel', { p_payout: payoutId, p_note: note } as never)) },
  overtimeRateSet(employeeId: string, enabled: boolean, amount: number, note: string | null) { return rpc<unknown>('deputy_overtime_rate_set', { p_employee: employeeId, p_enabled: enabled, p_amount: amount, p_note: note }) },
  overtimeRates() { return rpc<OvertimeRateRow[]>('deputy_overtime_rates', {}) },
  overtimeMemberSet(employeeId: string, active: boolean, note: string | null) { return rpc<unknown>('deputy_overtime_member_set', { p_employee: employeeId, p_active: active, p_note: note }) },
  overtimeMemberEvents(limit = 200) { return rpc<OvertimeMemberEvent[]>('deputy_overtime_member_events', { p_limit: limit }) },
  // 00355 — التصفية النهائية (المالية)
  settlementsList(status: string | null, q: string | null, limit = 300) { return rpc<SettlementRow[]>('finance_settlements_list', { p_status: status, p_q: q, p_limit: limit }) },
  settlementsSummary() { return rpc<SettlementsSummary | null>('finance_settlements_summary', {}) },
  settlementGet(id: string) { return rpc<SettlementDetail>('finance_settlement_get', { p_id: id }) },
  settlementRecompute(id: string) { return rpc<SettlementDetail>('finance_settlement_recompute', { p_id: id }) },
  settlementApprove(id: string, note: string | null) { return rpc<SettlementDetail>('finance_settlement_approve', { p_id: id, p_note: note }) },
  settlementDeliver(id: string, note: string | null) { return rpc<SettlementDetail>('finance_settlement_deliver', { p_id: id, p_note: note }) },
  settlementDebtClose(id: string, mode: 'paid' | 'waived', note: string | null) { return rpc<SettlementDetail>('finance_settlement_debt_close', { p_id: id, p_mode: mode, p_note: note }) },
  // 00356 — الكتب الرسمية
  lettersList(kind: string | null, year: number | null, q: string | null, limit = 300) { return rpc<LetterRow[]>('letters_list', { p_kind: kind, p_year: year, p_q: q, p_limit: limit }) },
  letterGet(id: string) { return rpc<OfficialLetter>('letter_get', { p_id: id }) },
  lettersForSource(sourceKind: string, sourceId: string) { return rpc<LetterRef[]>('letters_for_source', { p_source_kind: sourceKind, p_source_id: sourceId }) },
  lettersYears() { return rpc<number[]>('letters_years', {}) },
  /** 00357: كتاب تنبيه/إنذار يدوي (المدير المفوض/المعاون) */
  letterIssueDisciplinary(employeeId: string, kind: 'notice' | 'warning', reason: string) { return rpc<OfficialLetter>('letter_issue_disciplinary', { p_employee: employeeId, p_kind: kind, p_reason: reason }) },
  overtimeHistory(limit = 200) { return rpc<OvertimeHistoryRow[]>('deputy_overtime_history', { p_limit: limit }) },
  // 00251 — ضريبة الآليات المؤجرة (المعاون)
  rentedTaxOverview() { return rpc<RentedTaxOverview>('deputy_rented_tax_overview', {}) },
  rentedTaxSetPct(pct: number, reason: string) { return rpc<{ pct: number; previous: number }>('deputy_rented_tax_set_pct', { p_pct: pct, p_reason: reason }) },
  rentedTaxOverrideSet(employeeId: string, mode: 'exempt' | 'custom', pct: number | null, reason: string, validTo: string | null) { return rpc<unknown>('deputy_rented_tax_override_set', { p_employee: employeeId, p_mode: mode, p_pct: pct, p_reason: reason, p_valid_to: validTo }) },
  rentedTaxOverrideClear(employeeId: string, reason: string) { return sdkVoid(supabase.rpc('deputy_rented_tax_override_clear', { p_employee: employeeId, p_reason: reason } as never)) },
  rentedTaxAudit(limit = 200) { return rpc<RentedTaxAudit[]>('deputy_rented_tax_audit', { p_limit: limit }) },
  rentedTaxPreview(month: string) { return rpc<RentedTaxPreviewRow[]>('deputy_rented_tax_preview', { p_month: month }) },
  /** 00185 — حالة آخر تصدير للشهر والتغييرات بعده (العمليات/المالية/HR/التطوير) */
  monthExportStatus(month: string) { return rpc<MonthExportStatus>('hr_month_export_status', { p_month: month }) },
  /** 00185 — استقطاعات موظف في شهر مع مرجع الكشف */
  employeeMonthDeductions(employeeId: string, month: string) {
    return rpc<EmployeeMonthDeduction[]>('hr_employee_month_deductions', { p_employee: employeeId, p_month: month })
  },
  async getSalaryProfile(employeeId: string): Promise<SalaryProfile | null> {
    const rows = (await sdkGuard(supabase.from('employee_salary_profiles').select('*').eq('employee_id', employeeId))) as SalaryProfile[]
    return rows[0] ?? null
  },
  setSalary(v: { employeeId: string; payType: 'monthly' | 'daily'; base: number; daily: number; allowances: Record<string, number>; fixedDeductions: Record<string, number>; notes?: string }) {
    return sdkVoid(supabase.rpc('finance_salary_set', {
      p_employee: v.employeeId, p_pay_type: v.payType, p_base: v.base, p_daily: v.daily,
      p_allowances: v.allowances, p_fixed_deductions: v.fixedDeductions, p_notes: v.notes || null,
    } as never))
  },
  async listNotices(): Promise<FinanceNotice[]> {
    return (await sdkGuard(
      supabase.from('finance_hr_notices').select('*, employees(full_name, employee_number, contract_type)').eq('is_done', false).order('created_at', { ascending: false }),
    )) as FinanceNotice[]
  },
  // ─────────── الاستيراد والهيكل التنظيمي (00143) ───────────
  importEmployees(rows: ImportEmployeeRow[], dryRun: boolean) {
    return rpc<ImportResult>('hr_employees_import', { p_rows: rows, p_dry_run: dryRun })
  },
  listDepartments() { return rpc<HrDepartment[]>('hr_departments_overview', {}) },
  saveDepartment(v: { id?: string | null; name: string; code: string; parentId?: string | null; isActive?: boolean; managerId?: string | null; isJobTitle?: boolean; drivesVehicles?: boolean; maintenanceSpecialty?: string | null }) {
    return rpc<string>('hr_department_save', {
      p_id: v.id ?? null, p_name: v.name, p_code: v.code, p_parent: v.parentId || null, p_is_active: v.isActive ?? true, p_manager: v.managerId || null,
      p_is_job_title: v.isJobTitle ?? false, p_drives_vehicles: (v.isJobTitle ?? false) && (v.drivesVehicles ?? false),
      p_maintenance_specialty: (v.isJobTitle ?? false) ? v.maintenanceSpecialty || null : null,
    })
  },
  /** 00153: المسميات الوظيفية من الهيكل (للاختيار في التوظيف/ملف الموظف/الاستيراد) */
  listJobTitles(includeInactive = false) { return rpc<HrJobTitle[]>('hr_job_titles', { p_include_inactive: includeInactive }) },
  // ─────────── 00144: السياسة · أنواع الإجازات · الأرصدة · الطلبات · التنبيهات ───────────
  policy() { return rpc<HrPolicy>('hr_policy_get', {}) },
  // ─────────── 00195: وحدة الاستقطاعات التلقائية (التطوير المركزية) ───────────
  deductionRules() { return rpc<DeductionRule[]>('it_deduction_rules', {}) },
  behaviorReport(f: { kind: BehaviorPeriodKind; anchor: string; departmentId?: string | null; branchId?: string | null }) {
    return rpc<BehaviorReport>('hr_behavior_report', { p_kind: f.kind, p_anchor: f.anchor, p_department: f.departmentId || null, p_branch: f.branchId || null })
  },
  behaviorEmployee(employeeId: string, kind: BehaviorPeriodKind, anchor: string) { return rpc<BehaviorEmployeeReport>('hr_behavior_employee', { p_employee: employeeId, p_kind: kind, p_anchor: anchor }) },
  behaviorSeries(f: { kind: BehaviorPeriodKind; anchor: string; count: number; departmentId?: string | null; branchId?: string | null }) {
    return rpc<BehaviorSeries>('hr_behavior_series', { p_kind: f.kind, p_anchor: f.anchor, p_count: f.count, p_department: f.departmentId || null, p_branch: f.branchId || null })
  },
  creditTiers() { return rpc<CreditTiers>('it_credit_tiers_get', {}) },
  setCreditTiers(v: CreditTiers) { return rpc<CreditTiers>('it_credit_tiers_set', { p_early: v.early_in, p_late: v.late_out }) },
  saveDeductionRule(v: { id?: string | null; name: string; description?: string | null; is_active?: boolean; settings: Partial<DeductionRuleSettings> }) { return rpc<string>('it_deduction_rule_save', { p: v }) },
  deleteDeductionRule(id: string) { return sdkVoid(supabase.rpc('it_deduction_rule_delete', { p_id: id } as never)) },
  setDeductionTargets(ruleId: string, targets: { target_type: DeductionTargetType; target_id: string }[]) { return rpc<number>('it_deduction_targets_set', { p_rule: ruleId, p_targets: targets }) },
  deductionExemptions() { return rpc<DeductionExemption[]>('it_deduction_exemptions', {}) },
  addDeductionExemption(v: { target_type: DeductionTargetType; target_id: string; reason: string; from_date?: string | null; to_date?: string | null }) {
    return rpc<string>('it_deduction_exemption_add', { p_type: v.target_type, p_target: v.target_id, p_reason: v.reason, p_from: v.from_date || null, p_to: v.to_date || null })
  },
  removeDeductionExemption(id: string) { return sdkVoid(supabase.rpc('it_deduction_exemption_remove', { p_id: id } as never)) },
  deductionEmployees(f: { month?: string | null; branchId?: string | null; departmentId?: string | null; search?: string | null } = {}) {
    return rpc<DeductionEmployeeRow[]>('it_deduction_employees', { p_month: f.month || null, p_branch: f.branchId || null, p_department: f.departmentId || null, p_search: f.search?.trim() || null })
  },
  simulateDeductionV2(v: { settings: Partial<DeductionRuleSettings> | null; scenario: Partial<DeductionSimCase> }) {
    return rpc<DeductionSimulationV2>('it_deduction_simulate_v2', { p_settings: v.settings, p_case: v.scenario })
  },
  simulateDeduction(v: { settings: Partial<DeductionRuleSettings> | null; shortfall: number; shiftMinutes?: number; baseSalary?: number; absentDays?: number; incompleteDays?: number }) {
    return rpc<DeductionSimulation>('it_deduction_simulate', { p_settings: v.settings, p_shortfall: v.shortfall, p_shift_minutes: v.shiftMinutes ?? 480, p_base_salary: v.baseSalary ?? 0, p_absent_days: v.absentDays ?? 0, p_incomplete_days: v.incompleteDays ?? 0 })
  },
  deductionAudit(limit = 200) { return rpc<DeductionAuditRow[]>('it_deduction_audit', { p_limit: limit }) },
  setPolicy(patch: Partial<HrPolicy>) { return rpc<HrPolicy>('hr_policy_set', { p_patch: patch }) },
  repairMissingPunchSchedule() { return sdkVoid(supabase.rpc('it_missing_punch_schedule_repair' as never)) },
  setMissingPunchSettings(threshold: number, amount: number) { return rpc<HrPolicy>('it_missing_punch_settings_set', { p_threshold: threshold, p_amount: amount }) },
  deputyMissingPunchReportRecheck(month: string, revision: number) { return rpc<{ id: string; revision: number; saved_at: string }>('deputy_missing_punch_report_recheck', { p_month: month, p_revision: revision }) },
  deputyMissingPunchReportCase(month: string, revision: number, employee: string, date: string) { return rpc<MissingPunchReportCase>('deputy_missing_punch_report_case', { p_month: month, p_revision: revision, p_employee: employee, p_date: date }) },
  deputyMissingPunchReport(month: string, limit = 100, offset = 0) { return rpc<MissingPunchReportResult>('deputy_missing_punch_report', { p_month: month, p_limit: limit, p_offset: offset }) },
  missingPunchDraftGet(month: string, limit = 100, offset = 0) { return rpc<MissingPunchDraftResult>('ops_missing_punch_draft_get', { p_month: month, p_limit: limit, p_offset: offset }) },
  missingPunchDraftSave(month: string) { return rpc<{ id: string; revision: number }>('ops_missing_punch_draft_save', { p_month: month }) },
  missingPunchRegister(month: string, limit = 100, offset = 0) { return rpc<MissingPunchRegisterResult>('ops_missing_punch_register', { p_month: month, p_limit: limit, p_offset: offset }) },
  deputyMissingPunchReviews(month: string, limit = 50, offset = 0) { return rpc<MissingPunchReviewResult>('deputy_missing_punch_reviews', { p_month: month, p_limit: limit, p_offset: offset }) },
  deputyMissingPunchReviewDecide(id: string, decision: 'confirmed' | 'excluded', reason: string, evidenceHash: string) { return sdkVoid(supabase.rpc('deputy_missing_punch_review_decide', { p_id: id, p_decision: decision, p_reason: reason, p_evidence_hash: evidenceHash } as never)) },
  missingPunchMonthPreview(month: string, limit = 100, offset = 0) { return rpc<MissingPunchPreviewResult>('ops_missing_punch_month_preview', { p_month: month, p_limit: limit, p_offset: offset }) },
  async listLeaveTypes(includeInactive = false): Promise<LeaveType[]> {
    let q = supabase.from('hr_leave_types').select('*').order('sort_order').order('name')
    if (!includeInactive) q = q.eq('is_active', true)
    return (await sdkGuard(q)) as LeaveType[]
  },
  saveLeaveType(v: Partial<LeaveType>) { return rpc<string>('hr_leave_type_save', { p: v }) },
  balance(employeeId: string, year?: number | null) { return rpc<LeaveBalance>('hr_leave_balance', { p_employee: employeeId, p_year: year ?? null }) },
  async ledger(employeeId: string, year?: number | null): Promise<LeaveLedgerEntry[]> {
    let q = supabase.from('hr_leave_ledger').select('*').eq('employee_id', employeeId).order('created_at', { ascending: false })
    if (year) q = q.eq('year', year)
    return (await sdkGuard(q)) as LeaveLedgerEntry[]
  },
  setGrant(employeeId: string, year: number, days: number, note?: string | null) {
    return sdkVoid(supabase.rpc('hr_balance_set_grant', { p_employee: employeeId, p_year: year, p_days: days, p_note: note || null } as never))
  },
  /** 20261211000300: منح/تعديل رصيد جماعي — قسم · قسم فرعي · مسمى · شفت · أفراد */
  bulkGrantPreview(f: BulkGrantFilter) {
    return rpc<BulkGrantRow[]>('hr_balance_bulk_preview', {
      p_year: f.year ?? null, p_department: f.departmentId || null, p_branch: f.branchId || null,
      p_job_title: f.jobTitleId || null, p_shift: f.shiftId || null,
      p_employee_ids: f.employeeIds?.length ? f.employeeIds : null,
      p_exclude_ids: f.excludeIds?.length ? f.excludeIds : null,
    })
  },
  bulkGrant(f: BulkGrantFilter & { days: number; mode: 'set' | 'add'; note?: string | null }) {
    return rpc<BulkGrantResult>('hr_balance_bulk_grant', {
      p_days: f.days, p_year: f.year ?? null, p_department: f.departmentId || null,
      p_branch: f.branchId || null, p_job_title: f.jobTitleId || null, p_shift: f.shiftId || null,
      p_employee_ids: f.employeeIds?.length ? f.employeeIds : null,
      p_exclude_ids: f.excludeIds?.length ? f.excludeIds : null,
      p_mode: f.mode, p_note: f.note || null,
    })
  },
  adjustBalance(employeeId: string, year: number, days: number, reason: string) {
    return rpc<string>('hr_balance_adjust', { p_employee: employeeId, p_year: year, p_days: days, p_reason: reason })
  },
  requestLeave(v: LeaveRequestInput) {
    return rpc<string>('hr_leave_request', {
      p_employee: v.employeeId, p_type: v.typeId, p_start: v.start, p_end: v.end, p_start_time: v.startTime || null, p_end_time: v.endTime || null,
      p_notes: v.notes || null, p_attachment: v.attachment || null, p_backdated_reason: v.backdatedReason || null,
    })
  },
  decideLeave(id: string, approve: boolean, note?: string | null) {
    return sdkVoid(supabase.rpc('hr_leave_decide', { p_leave: id, p_approve: approve, p_note: note || null } as never))
  },
  cancelLeave(id: string, reason?: string | null) { return sdkVoid(supabase.rpc('hr_leave_cancel', { p_leave: id, p_reason: reason || null } as never)) },
  listLeaveRequests(f: { scope: LeaveScope; from?: string | null; to?: string | null; status?: string | null; departmentId?: string | null; search?: string | null; limit?: number }) {
    return rpc<LeaveRequestRow[]>('hr_leaves_list', {
      p_scope: f.scope, p_from: f.from || null, p_to: f.to || null, p_status: f.status || null, p_department: f.departmentId || null,
      p_search: f.search?.trim() || null, p_limit: f.limit ?? 500,
    })
  },
  /** 00239: غرفة العمليات — ملخص الطلبات وبحث كل الملاك */
  opsLeavesSummary() { return rpc<OpsLeavesSummary>('ops_leaves_summary', {}) },
  opsLeaveEmployeeLookup(q: string) { return rpc<OpsLeaveEmployee[]>('ops_leave_employee_lookup', { p_q: q.trim() || null }) },
  waiveDeduction(employeeId: string, date: string, waive: boolean, reason: string) {
    return sdkVoid(supabase.rpc('ops_deduction_waive', { p_employee: employeeId, p_date: date, p_waive: waive, p_reason: reason } as never))
  },
  listAlerts(month?: string | null, onlyOpen = true) { return rpc<HrAlert[]>('hr_alerts_list', { p_month: month || null, p_only_open: onlyOpen }) },
  ackAlert(id: string) { return sdkVoid(supabase.rpc('hr_alert_ack', { p_alert: id } as never)) },
  myEmployee() { return rpc<MyEmployee | null>('hr_my_employee', {}) },
  leavesDashboard() { return rpc<LeavesDashboard | null>('hr_leaves_dashboard', {}) },
  async uploadLeaveAttachment(employeeId: string, file: File): Promise<string> {
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `${employeeId}/leave-${Date.now()}.${ext}`
    await sdkGuard(supabase.storage.from('employee-documents').upload(path, file, { contentType: file.type, upsert: false }))
    return path
  },
  markNoticeDone(id: string) {
    return sdkVoid(supabase.from('finance_hr_notices').update({ is_done: true, done_at: new Date().toISOString() } as never).eq('id', id))
  },
}
