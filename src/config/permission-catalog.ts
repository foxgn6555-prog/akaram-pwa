/**
 * كتالوج الصلاحيات (00350) — المصدر الوحيد للحقيقة للواجهة وقاعدة البيانات معاً.
 *  · الوحدات تُشتق تلقائياً من PORTAL_UNITS (الشريط الجانبي): كل مسار = وحدة بمفتاح ثابت `portal.segment.segment`
 *    (مثال: '/hr/employees' ⇒ 'hr.employees'، والرئيسية '/hr' ⇒ 'hr'). لا قائمة يدوية تتقادم.
 *  · لكل وحدة إجراءاتها المنطبقة: «عرض» دائماً + ما يُعلن هنا في UNIT_ACTIONS.
 *  · الدور الثابت لكل بوابة (PORTAL_ROLE) = مرآة routes.config (اختبار عقد يضمن التطابق).
 *  · قاعدة البيانات تُزرع من هذا الملف عبر scripts/gen-permission-catalog.ts ⇒ جدول permission_units
 *    (اختبار عقد يضمن أن آخر ترحيل للكتالوج مطابق لهذا الملف).
 */
import { PORTALS, type PortalId } from '@lib/constants/portals.constants'
import {
  MANUAL_ATTENDANCE_PORTALS,
  MANUAL_ATTENDANCE_SEGMENT,
  PORTAL_UNITS,
  type SidebarUnit,
} from './portals.config'
import type { Role } from '@lib/constants/roles.constants'

export const PERMISSION_ACTIONS = [
  'view',
  'create',
  'edit',
  'decide',
  'execute',
  'export',
  'delete',
] as const
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number]

export const PERMISSION_ACTION_LABELS: Readonly<Record<PermissionAction, string>> = {
  view: 'عرض',
  create: 'إنشاء/إرسال',
  edit: 'تعديل',
  decide: 'اعتماد/قرار',
  execute: 'تنفيذ/تسليم',
  export: 'تصدير/طباعة',
  delete: 'حذف/أرشفة',
}

/** الدور الثابت لكل بوابة؛ it_admin يتجاوز الحارس العام — مرآة routes.config */
export const PORTAL_ROLE: Readonly<Record<Exclude<PortalId, 'public'>, Role>> = {
  [PORTALS.EMPLOYEE]: 'employee',
  [PORTALS.HR]: 'hr_officer',
  [PORTALS.MANAGER]: 'department_manager',
  [PORTALS.FINANCE]: 'finance_officer',
  [PORTALS.IT]: 'it_admin',
  [PORTALS.ADMIN]: 'super_admin',
  [PORTALS.FIELD_OPS]: 'field_ops',
  [PORTALS.ADMIN_OPS]: 'admin_ops',
  [PORTALS.MAINTENANCE]: 'maintenance',
  [PORTALS.TRANSFER_STATION]: 'transfer_station',
  [PORTALS.EXECUTIVE]: 'executive_director',
  [PORTALS.DEPUTY]: 'deputy_director',
  [PORTALS.OPS_ROOM]: 'ops_room',
  [PORTALS.OPS_ROOM_MANAGER]: 'ops_room_manager', // 00400
  [PORTALS.COMPLAINTS]: 'complaints_officer',
  [PORTALS.MEDIA]: 'media_officer',
  [PORTALS.CENTRAL_GARAGE]: 'central_garage_officer',
  [PORTALS.FOLLOW_UP]: 'follow_up',
  [PORTALS.BAGHDAD_AMANAH]: 'baghdad_amanah',
}

/**
 * الإجراءات الإضافية لكل وحدة (غير «عرض»). ما ليس هنا = وحدة عرض فقط.
 * المفاتيح يجب أن تطابق وحدات PORTAL_UNITS (اختبار عقد يرفض مفتاحاً يتيماً).
 */
export const UNIT_ACTIONS: Readonly<Record<string, readonly PermissionAction[]>> = {
  // الحضور اليدوي: صفحة الكشف في كل بوابة تملك موظفين — «إنشاء» = تسجيل الكشف (حاضر/غائب)
  ...Object.fromEntries(
    MANUAL_ATTENDANCE_PORTALS.map((p) => [
      `${p}.${MANUAL_ATTENDANCE_SEGMENT}`,
      ['create'] as const,
    ]),
  ),
  // المتعهد
  'employee.attendance': ['create'],
  'employee.photos': ['create'],
  // الموارد البشرية
  'hr.recruitment': ['create', 'execute'],
  'hr.hire-requests': ['execute'],
  'hr.employees': ['create', 'edit', 'export', 'execute'],
  'hr.attendance': ['edit', 'export'],
  'hr.attendance-edits': ['edit', 'decide'], // 00397: مراجعة بنود طلبات التعديل الجماعي واعتمادها
  'deputy.attendance-edits': ['create', 'execute'], // 00397-ج: تعديل مباشر + تراجع
  'hr.attendance-monthly': ['export'], // 00389-ب
  'hr.leaves': ['create', 'decide', 'export'],
  'hr.documents': ['edit', 'export'], // 00389-أ
  'hr.biometric': ['export'],
  'hr.org': ['create', 'edit', 'delete'],
  'hr.behavior': ['export'],
  // مسؤول القسم
  'manager.request': ['create'],
  'manager.leaves': ['create', 'decide'],
  'manager.breakdown': ['create'],
  'manager.vehicle-trips': ['execute'],
  'manager.support': ['create'],
  'manager.complaints': ['create', 'execute'],
  'manager.citizen-complaints': ['execute'],
  'manager.photos': ['create'],
  // المالية
  'finance.reports': ['export'],
  'finance.payroll': ['edit', 'decide', 'execute', 'export'],
  'finance.contractor-wages': ['edit', 'decide', 'export'],
  'finance.rented-salaries': ['edit', 'decide', 'execute', 'export'], // 20261203000400: رواتب الآليات المؤجرة
  'finance.rented-rates': ['edit'], // 20261203000840: الأجر اليومي لكل آلية والمحطة
  'finance.disbursements': ['create', 'execute'], // مسار الصرف: إعادة الإرسال بعد الرفض + صرف المالية من القاصة
  'finance.advances': ['execute', 'export'],
  'finance.settlements': ['decide', 'execute', 'export'],
  'finance.letters': ['export'],
  'finance.expenses': ['create', 'edit', 'export'],
  'finance.purchases': ['decide'],
  'finance.budget': ['create', 'edit', 'decide'],
  'finance.announcements': ['create'],
  // التطوير المركزية
  'it.user-management.list': ['edit'],
  'it.user-management.create': ['create'],
  'it.user-management.approval-chains': ['edit', 'delete'],
  'it.user-management.disclosure-types': ['edit'],
  'it.user-management.maintenance-workshops': ['edit'],
  'it.approvals': ['decide'],
  'it.branches': ['create', 'edit'],
  'it.sectors': ['create', 'edit'],
  'it.platform-reset': ['execute'], // 00398: طلب التصفير وإلغاؤه
  'it.permissions': ['edit'],
  'it.integrations.biometric': ['edit', 'execute'],
  'it.integrations.gps': ['edit', 'execute'],
  'it.integrations.hr-policy': ['edit'],
  'it.integrations.auto-deductions': ['edit'],
  'it.integrations.advances': ['edit'],
  'it.integrations.live-tracking': ['edit'],
  'it.integrations.attendance-manual': ['execute'], // الحضور اليدوي: التفعيل/الإيقاف لدور it_admin فقط؛ شرط الدور يُفرض في الخادم ولا يتجاوزه استثناء فردي
  'it.notification-policies': ['edit', 'delete'],
  'it.updates': ['execute'],
  'it.archive': ['delete'],
  'it.central-garage-approvals': ['decide'],
  'it.cold-archive': ['create', 'decide', 'delete'],
  'it.data-retention': ['edit', 'delete'],
  // المدير المفوض
  'admin.announcements': ['create'],
  'admin.approvals': ['decide'],
  'admin.disbursements': ['decide'], // مسار الصرف: قرار المدير المفوض (اعتماد/رفض بسبب)
  'admin.procedures': ['execute'],
  'admin.disclosures': ['decide'],
  // العمليات الميدانية
  'field-ops.requests': ['decide'],
  'field-ops.notify': ['create'],
  'field-ops.procedures': ['execute'],
  'field-ops.my-requests': ['create'],
  // مسؤول القاطع
  'admin-ops.requests': ['create', 'decide'],
  'admin-ops.notify': ['create'],
  'admin-ops.procedures': ['create', 'execute'],
  'admin-ops.disclosures': ['create', 'decide'],
  'admin-ops.contractors': ['decide'],
  'admin-ops.my-requests': ['create'],
  // الصيانة
  'maintenance.purchases': ['create'],
  'maintenance.inventory': ['create', 'edit'],
  'maintenance.vehicle-cases': ['create', 'decide', 'execute'],
  'maintenance.employees': ['edit'],
  'maintenance.requests': ['create'],
  'maintenance.procedures': ['create', 'execute'],
  'maintenance.archive': ['delete'],
  // المحطة التحويلية
  'transfer-station.weights': ['create', 'execute'],
  'transfer-station.weights.log': ['export'],
  'transfer-station.saksat': ['create', 'export'],
  'transfer-station.carrier': ['create', 'export'],
  'transfer-station.vehicle-movements': ['execute'],
  'transfer-station.employees': ['edit'],
  'transfer-station.requests': ['create'],
  'transfer-station.procedures': ['create', 'execute'],
  'transfer-station.disclosures': ['create'],
  'transfer-station.fines': ['create'],
  'transfer-station.archive': ['delete'],
  // المدير التنفيذي
  'executive.reports': ['export'],
  'executive.announcements': ['create'],
  'executive.approvals': ['decide'],
  'executive.procedures': ['execute'],
  'executive.receivables': ['create', 'edit', 'execute'],
  'executive.gps-payments': ['create', 'edit'],
  'executive.rewards': ['create'],
  'executive.letters': ['create'],
  'executive.events': ['create'],
  'executive.behavior': ['export'],
  // معاون المدير المفوض
  'deputy.reports': ['export'],
  'deputy.announcements': ['create'],
  'deputy.statements': ['decide'],
  'deputy.deductions': ['decide', 'edit'],
  'deputy.rented-tax': ['edit'],
  'deputy.rented-vehicles': ['edit', 'decide'], // 20261203000400: ضريبة كل آلية + اعتماد حضوريات المؤجرة
  'deputy.overtime': ['decide', 'edit'],
  'deputy.sector-supplies': ['decide'],
  'deputy.rewards': ['create'],
  'deputy.letters': ['create'],
  'deputy.approvals': ['decide'],
  'deputy.procedures': ['execute'],
  'deputy.behavior': ['export'],
  // مدير غرفة العمليات (00400) — قرار الموافقات + تصدير تقارير الوقود
  'ops-room-manager.approvals': ['decide', 'export'],
  'ops-room-manager.fuel-reports': ['export'],
  // غرفة العمليات
  'ops-room.operations-data': ['edit', 'export'],
  'ops-room.station-daily': ['create', 'export'],
  'ops-room.station-fleet': ['create', 'edit'],
  'ops-room.station-outbound': ['execute'],
  'ops-room.vehicles-database': ['create', 'edit', 'export'],
  'ops-room.vehicles-archive': ['delete'],
  'ops-room.gps': ['edit', 'execute', 'export'],
  'ops-room.gbs-containers': ['edit'],
  'ops-room.attendance': ['edit', 'decide', 'export'],
  'ops-room.rented-attendance': ['edit', 'decide', 'export'], // 20261203000400: حضوريات الآليات المؤجرة
  'ops-room.store': ['create', 'edit', 'execute'],
  'ops-room.campaigns': ['create', 'export'],
  'ops-room.citizen-complaints': ['execute', 'delete'],
  'ops-room.disclosures': ['create', 'decide'],
  'ops-room.advances': ['create'],
  'ops-room.contractor-headcounts': ['decide'],
  'ops-room.map-planning.plans': ['create', 'edit', 'execute', 'export', 'delete'], // تصدير القوالب والنتائج
  'ops-room.map-planning.closed-alleys': ['edit'],
  'ops-room.leaves': ['decide'],
  'ops-room.waste-map': ['export'], // 00384/00385
  // الشكاوى
  'complaints.karrada-sector': ['create', 'edit'],
  'complaints.zaafaraniya-sector': ['create', 'edit'],
  'complaints.assignment': ['create', 'edit'],
  'complaints.processing': ['decide', 'execute'],
  'complaints.templates': ['edit'],
  'complaints.data': ['export'],
  'complaints.database': ['export'],
  'complaints.pages-contact-settings': ['edit'],
  'complaints.archive': ['execute', 'delete'],
  'complaints.technical-support': ['create'],
  // الإعلام
  'media.karrada-sector': ['create'],
  'media.zaafaraniya-sector': ['create'],
  'media.zaafaraniya-folder': ['create', 'export'],
  'media.karrada-folder': ['create', 'export'],
  'media.design-templates': ['create', 'edit', 'delete'],
  'media.archive': ['delete'],
  // الكراج المركزي
  'central-garage.drivers-dispatch': ['create', 'execute'],
  'central-garage.maintenance-coordination': ['create', 'decide', 'execute'],
  'central-garage.vehicles-database': ['create', 'edit'],
  'central-garage.fuel': ['create'],
  'central-garage.fuel.gas-oil': ['create'],
  'central-garage.fuel.hydraulic': ['create'],
  'central-garage.fuel.grease': ['create'],
  'central-garage.fuel.c-oil': ['create'],
  'central-garage.employees': ['edit'],
  'central-garage.requests': ['create'],
  'central-garage.procedures': ['create', 'execute'],
  'central-garage.disclosures': ['create'],
  'central-garage.reports': ['export'],
  'central-garage.archive': ['delete'],
  // المتابعة
  'follow-up.containers': ['edit'],
  'follow-up.workers': ['edit'],
  // أمانة بغداد: العرض والتصدير فقط؛ لا تُعرّف أي دالة كتابة لهذا الدور
  'baghdad-amanah.map-planning': ['export'],
  'baghdad-amanah.map-planning.visits': ['export'],
  'baghdad-amanah.map-planning.coverage': ['export'],
  'baghdad-amanah.map-planning.approved-alley-report': ['export'],
  'baghdad-amanah.map-planning.closed-alleys': ['export'],
}

export interface PermissionUnit {
  key: string
  portal: Exclude<PortalId, 'public'>
  path: string
  labelKey: string
  /** مفتاح الوحدة الأم (للصفحات المتداخلة) */
  parentKey: string | null
  actions: readonly PermissionAction[]
  sort: number
}

/** '/hr/employees' ⇒ 'hr.employees' · '/hr' ⇒ 'hr' */
export function unitKeyFromPath(path: string): string {
  return path.replace(/^\/+/, '').replace(/\/+$/, '').split('/').filter(Boolean).join('.')
}

/** مفتاح الوحدة الأقرب لمسار فعلي (يدعم المسارات الفرعية مثل /hr/employees/123) */
export function unitKeyForRoute(pathname: string, keys: ReadonlySet<string>): string | null {
  const segs = pathname.replace(/^\/+/, '').split('/').filter(Boolean)
  for (let n = segs.length; n >= 1; n--) {
    const k = segs.slice(0, n).join('.')
    if (keys.has(k)) return k
  }
  return null
}

/** الكتالوج المسطّح بترتيب الشريط الجانبي */
export function buildPermissionCatalog(): PermissionUnit[] {
  const out: PermissionUnit[] = []
  let sort = 0
  const walk = (
    portal: Exclude<PortalId, 'public'>,
    units: readonly SidebarUnit[],
    parentKey: string | null,
  ): void => {
    for (const u of units) {
      const key = unitKeyFromPath(u.path)
      out.push({
        key,
        portal,
        path: u.path,
        labelKey: u.labelKey,
        parentKey,
        actions: ['view', ...(UNIT_ACTIONS[key] ?? [])],
        sort: sort++,
      })
      if (u.children) walk(portal, u.children, key)
    }
  }
  for (const [portal, units] of Object.entries(PORTAL_UNITS) as [
    PortalId,
    readonly SidebarUnit[],
  ][]) {
    if (portal === PORTALS.PUBLIC) continue
    walk(portal, units, null)
  }
  return out
}

export const PERMISSION_CATALOG: readonly PermissionUnit[] = buildPermissionCatalog()
export const PERMISSION_UNIT_KEYS: ReadonlySet<string> = new Set(
  PERMISSION_CATALOG.map((u) => u.key),
)

/**
 * 00350-B — ربط دوال الكتابة المحمية (00291) بوحدة+إجراء: الخادم يرفض الاستدعاء (PERMISSION_DENIED) إن لم يملك المستخدم الإجراء.
 * تُربط فقط الدوال التي يستدعيها دور واحد من وحدة واحدة؛ الدوال المشتركة بين أدوار (سلاسل الموافقات، المواطن، المتعهد…) تبقى على
 * فحوصاتها الأصلية وتُدرج في WRITE_BINDINGS_EXEMPT مع السبب — اختبار عقد يضمن أن كل دالة محمية إمّا مربوطة أو معفاة بسبب.
 */
export const WRITE_BINDINGS: Readonly<
  Record<string, readonly [unit: string, action: PermissionAction]>
> = {
  // الموارد البشرية
  hr_employee_create: ['hr.employees', 'create'],
  hr_employee_terminate: ['hr.recruitment', 'execute'],
  hire_request_complete: ['hr.hire-requests', 'execute'],
  attendance_edit_hr_apply: ['hr.attendance-edits', 'decide'], // 00397
  platform_reset_request: ['it.platform-reset', 'execute'], // 00398
  platform_reset_cancel: ['it.platform-reset', 'execute'], // 00398
  // غرفة العمليات
  supply_request_deliver: ['ops-room.store', 'execute'],
  advance_request_create: ['ops-room.advances', 'create'],
  ops_attendance_confirm: ['ops-room.attendance', 'decide'],
  ops_contractor_month_approve: ['ops-room.contractor-headcounts', 'decide'],
  map_plan_template_create: ['ops-room.map-planning.plans', 'create'],
  map_plan_template_update: ['ops-room.map-planning.plans', 'edit'],
  map_plan_template_archive: ['ops-room.map-planning.plans', 'delete'],
  map_plan_assignment_create: ['ops-room.map-planning.plans', 'create'],
  map_plan_assignment_cancel: ['ops-room.map-planning.plans', 'delete'],
  map_plan_day_evaluate: ['ops-room.map-planning.plans', 'execute'],
  map_plan_day_exception_set: ['ops-room.map-planning.plans', 'edit'],
  // المالية
  advance_deliver: ['finance.advances', 'execute'],
  advance_settle_cash: ['finance.advances', 'execute'],
  finance_payroll_approve: ['finance.payroll', 'decide'],
  finance_payroll_adjust: ['finance.payroll', 'edit'],
  finance_payroll_reconcile: ['finance.payroll', 'execute'],
  finance_treasury_confirm: ['finance.budget', 'decide'],
  finance_contractor_wages_close: ['finance.contractor-wages', 'decide'], // مسار الصرف: «اعتماد وإرسال» أجور المتعهدين
  disbursement_decide: ['admin.disbursements', 'decide'], // مسار الصرف: قرار المدير المفوض
  disbursement_pay: ['finance.disbursements', 'execute'], // مسار الصرف: صرف المالية من القاصة
  disbursement_resubmit: ['finance.disbursements', 'create'], // مسار الصرف: إعادة الإرسال بعد الرفض
  // التطوير المركزية
  attendance_manual_activate: ['it.integrations.attendance-manual', 'execute'], // الحضور اليدوي: تفعيل تعطل بصمة بوابة
  attendance_manual_deactivate: ['it.integrations.attendance-manual', 'execute'], // الحضور اليدوي: إيقاف التفعيل وعودة البصمة
  cold_archive_package_create: ['it.cold-archive', 'create'],
  cold_archive_purge_request: ['it.cold-archive', 'delete'],
  cold_archive_purge_approve: ['it.cold-archive', 'decide'],
  cold_archive_purge_confirm: ['it.cold-archive', 'delete'],
  it_deduction_exemption_add: ['it.integrations.auto-deductions', 'edit'],
  garage_decide_tank_zero: ['it.central-garage-approvals', 'decide'],
  // الشكاوى
  complaint_approve_report: ['complaints.processing', 'decide'],
  complaint_create_item_from_inbox: ['complaints.assignment', 'create'],
  complaint_batch_create_items_from_inbox: ['complaints.assignment', 'create'],
  // مدير القاطع
  complaint_start_assignment_ticket: ['manager.complaints', 'execute'],
  complaint_complete_assignment_ticket: ['manager.complaints', 'execute'],
  sector_confirm_vehicle_arrival: ['manager.vehicle-trips', 'execute'],
  sector_confirm_vehicle_site_return: ['manager.vehicle-trips', 'execute'],
  sector_submit_breakdown: ['manager.breakdown', 'create'],
  sector_support_request_create: ['manager.support', 'create'],
  // الكراج المركزي
  garage_record_departure: ['central-garage.drivers-dispatch', 'execute'],
  garage_record_return: ['central-garage.drivers-dispatch', 'execute'],
  garage_record_shift_departure: ['central-garage.drivers-dispatch', 'execute'],
  garage_decide_maintenance_dispatch: ['central-garage.maintenance-coordination', 'decide'],
  // المحطة التحويلية
  station_confirm_vehicle_arrival: ['transfer-station.vehicle-movements', 'execute'],
  station_record_exit: ['transfer-station.vehicle-movements', 'execute'],
  // الصيانة
  maintenance_approve_readiness: ['maintenance.vehicle-cases', 'decide'],
  maintenance_complete_case: ['maintenance.vehicle-cases', 'execute'],
  maintenance_confirm_arrival: ['maintenance.vehicle-cases', 'execute'],
  maintenance_inventory_create: ['maintenance.inventory', 'create'],
  maintenance_purchase_create: ['maintenance.purchases', 'create'],
  // الإعلام
  media_template_create: ['media.design-templates', 'create'],
  // الآليات المؤجرة (20261203000100–000400)
  rented_attendance_set_day: ['ops-room.rented-attendance', 'edit'],
  rented_discharge_save: ['ops-room.rented-attendance', 'edit'],
  rented_month_submit: ['ops-room.rented-attendance', 'decide'],
  rented_tax_save: ['deputy.rented-vehicles', 'edit'],
  rented_tax_clear: ['deputy.rented-vehicles', 'edit'],
  rented_month_decide_deputy: ['deputy.rented-vehicles', 'decide'],
  rented_salary_save: ['finance.rented-salaries', 'edit'],
  rented_month_pay: ['finance.rented-salaries', 'execute'],
  // 20261203000820: أسعار الشحنة/الوردية + تعديل عدد الوحدات ليوم بعينه
  rented_rates_save: ['finance.rented-salaries', 'edit'],
  rented_vehicle_rate_save: ['finance.rented-salaries', 'edit'],
  rented_vehicle_rate_clear: ['finance.rented-salaries', 'edit'],
  rented_daily_rate_save: ['finance.rented-rates', 'edit'],
  rented_daily_rate_clear: ['finance.rented-rates', 'edit'],
  rented_day_units_set: ['ops-room.rented-attendance', 'edit'],
  rented_day_units_release: ['ops-room.rented-attendance', 'edit'],
  rented_sync_station_range: ['ops-room.rented-attendance', 'edit'],
}

/** دوال محمية غير مربوطة بوحدة واحدة — السبب موثّق (تبقى على فحوصات الدور/السلسلة الأصلية) */
export const WRITE_BINDINGS_EXEMPT: Readonly<Record<string, string>> = {
  platform_reset_approve:
    'سلسلة موافقات «تصفير المنصة» — المعتمد يتحدد من السلسلة (كلمة سر «اعتماد تصفير») (00398)',
  platform_reset_decide: 'رفض طلب التصفير عبر محرك الموافقات (00398)',
  approval_decide_request: 'سلسلة موافقات — المعتمد يتحدد من السلسلة لا من وحدة',
  hr_leave_decide: 'سلسلة موافقات الإجازات (مدير/عمليات/موارد)',
  hr_leave_request: 'يستدعيها الموارد البشرية وغرفة العمليات ومدير القاطع',
  hr_leave_cancel: 'يستدعيها الموارد البشرية وغرفة العمليات ومسؤولو الكراج/المحطة/الصيانة',
  supply_request_decide: 'سلسلة موافقات',
  supply_request_create: 'يستدعيها مسؤولو عدة أقسام',
  termination_request_create: 'سلسلة موافقات — طلب من عدة بوابات',
  termination_request_decide: 'سلسلة موافقات',
  disclosure_submit: 'كشوفات من غرفة العمليات والكراج والمحطة ومديري القواطع (وحدة لكل بوابة)',
  disclosure_decide: 'سلسلة موافقات الكشوفات (المعاون)',
  advance_decide: 'سلسلة موافقات السلف',
  hire_request_create: 'طلب تعيين من الكراج/المحطة/الصيانة (00348)',
  hire_request_decide: 'سلسلة موافقات التعيين',
  hire_request_cancel: 'صاحب الطلب أو super_admin',
  attendance_edit_create: 'تعديل حضور جماعي — غرفة العمليات أو المعاون (00397)',
  attendance_edit_decide: 'سلسلة موافقات تعديل الحضور (00397)',
  attendance_edit_revert: 'المعاون أو المدير المفوض (00397)',
  cold_archive_purge_decide: 'سلسلة موافقات اختيارية',
  complaint_report_decide: 'سلسلة موافقات التقارير',
  complaint_decide_deletion: 'سلسلة موافقات الحذف',
  complaint_start_item: 'منفّذ الشكوى (عدة أدوار ميدانية)',
  complaint_complete_item: 'منفّذ الشكوى (عدة أدوار ميدانية)',
  exec_treasury_record: 'المعاون أو المدير المفوض',
  deputy_payroll_approve: 'سلسلة اعتماد الرواتب',
  ops_deduction_add: 'معطّلة (super_admin فقط)',
  contractor_checkin: 'حساب متعهد (ليس دوراً من بوابات الموظفين)',
  sector_submit_supply: 'يستدعيها مدير القاطع وغرفة العمليات',
  sector_supply_submit: 'مسار قديم (it_admin)',
  ts_record_weighing: 'المحطة أو غرفة العمليات',
  ts_complete_weighing: 'المحطة أو غرفة العمليات',
  media_design_create: 'يُنشأ من فولدر قاطع (وحدتان)',
  media_design_complete: 'يُنشأ من فولدر قاطع (وحدتان)',
  citizen_complaint_submit: 'مواطن',
  citizen_chat_request: 'مواطن',
  manual_att_sheet_save:
    'الحضور اليدوي: التفويض داخل الدالة بحسب بوابة التفعيل (app.manual_att_can_record = صلاحية «إنشاء» لوحدة <البوابة>.manual-attendance أو غرفة العمليات/المدير المفوض) — الربط الثابت لا يعبّر عن وحدة تتبدل بالبوابة',
}
