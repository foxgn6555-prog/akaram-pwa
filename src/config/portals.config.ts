/**
 * تعريف البوابات: الألوان + العنوان + وحدات الشريط الجانبي لكل بوابة.
 * القاعدة: كل بوابة تعرض وحداتها هي فقط — والصلاحية النهائية دائماً RLS في DB.
 * التسميات عبر i18n (sidebar namespace) — المنصة عربية 100%.
 */
import {
  PORTAL_DEFINITIONS,
  PORTALS,
  type PortalDefinition,
  type PortalId,
} from '@lib/constants/portals.constants'
import type { IconName } from '@components/ui/Icon/Icon'

export interface PortalTheme {
  label: string
  icon: IconName
  colorVar: string
  /** CSS class للحاوية (ألوان البوابة من portals.css) */
  themeClass: string
}

export interface SidebarUnit {
  path: string
  labelKey: string
  icon: IconName
  /** مطابقة تامة للمسار (بدون بادئة) — للصفحة الرئيسية للوحدة */
  exact?: boolean
  /** صفحات الوحدة — تظهر متداخلة تحت الوحدة في الشريط */
  children?: readonly SidebarUnit[]
  /** مسار بديل مؤقت عند منع صفحة المجموعة مع السماح بابنٍ منها (يُضاف أثناء ترشيح الصلاحيات فقط) */
  navigationPath?: string
}

export const portalThemes: Record<PortalId, PortalTheme> = {
  [PORTALS.PUBLIC]: {
    label: 'البوابة العامة',
    icon: 'home',
    colorVar: '--portal-public',
    themeClass: 'portal-public',
  },
  [PORTALS.EMPLOYEE]: {
    label: 'بوابة المتعهد',
    icon: 'users',
    colorVar: '--portal-employee',
    themeClass: 'portal-employee',
  },
  [PORTALS.HR]: {
    label: 'الموارد البشرية',
    icon: 'users',
    colorVar: '--portal-hr',
    themeClass: 'portal-hr',
  },
  [PORTALS.MANAGER]: {
    label: 'مسؤول قسم',
    icon: 'layout-grid',
    colorVar: '--portal-manager',
    themeClass: 'portal-manager',
  },
  [PORTALS.FINANCE]: {
    label: 'الشؤون المالية',
    icon: 'wallet',
    colorVar: '--portal-finance',
    themeClass: 'portal-finance',
  },
  [PORTALS.IT]: {
    label: 'التطوير المركزية',
    icon: 'life-buoy',
    colorVar: '--portal-it',
    themeClass: 'portal-it',
  },
  [PORTALS.ADMIN]: {
    label: 'مدير مفوض',
    icon: 'shield',
    colorVar: '--portal-admin',
    themeClass: 'portal-admin',
  },
  // ── البوابات السبع الجديدة (فارغة — الوحدات تُضاف لاحقاً في PORTAL_UNITS) ──
  [PORTALS.FIELD_OPS]: {
    label: 'العمليات الميدانية',
    icon: 'truck',
    colorVar: '--portal-field-ops',
    themeClass: 'portal-field-ops',
  },
  [PORTALS.ADMIN_OPS]: {
    label: 'مسؤول القاطع',
    icon: 'clipboard',
    colorVar: '--portal-admin-ops',
    themeClass: 'portal-admin-ops',
  },
  [PORTALS.MAINTENANCE]: {
    label: 'الصيانة',
    icon: 'check-square',
    colorVar: '--portal-maintenance',
    themeClass: 'portal-maintenance',
  },
  [PORTALS.TRANSFER_STATION]: {
    label: 'المحطة التحويلية',
    icon: 'map-pin',
    colorVar: '--portal-transfer-station',
    themeClass: 'portal-transfer-station',
  },
  [PORTALS.EXECUTIVE]: {
    label: 'المدير التنفيذي',
    icon: 'shield',
    colorVar: '--portal-executive',
    themeClass: 'portal-executive',
  },
  [PORTALS.DEPUTY]: {
    label: 'معاون المدير المفوض',
    icon: 'user',
    colorVar: '--portal-deputy',
    themeClass: 'portal-deputy',
  },
  [PORTALS.OPS_ROOM]: {
    label: 'غرفة العمليات',
    icon: 'activity',
    colorVar: '--portal-ops-room',
    themeClass: 'portal-ops-room',
  },
  [PORTALS.OPS_ROOM_MANAGER]: {
    label: 'مدير غرفة العمليات',
    icon: 'activity',
    colorVar: '--portal-ops-room-manager',
    themeClass: 'portal-ops-room-manager',
  },
  [PORTALS.COMPLAINTS]: {
    label: 'بوابة الشكاوى',
    icon: 'clipboard',
    colorVar: '--portal-complaints',
    themeClass: 'portal-complaints',
  },
  [PORTALS.MEDIA]: {
    label: 'بوابة الإعلام',
    icon: 'camera',
    colorVar: '--portal-media',
    themeClass: 'portal-media',
  },
  [PORTALS.CENTRAL_GARAGE]: {
    label: 'بوابة الكراج المركزي',
    icon: 'truck',
    colorVar: '--portal-central-garage',
    themeClass: 'portal-central-garage',
  },
  [PORTALS.FOLLOW_UP]: {
    label: 'بوابة المتابعة',
    icon: 'eye',
    colorVar: '--portal-follow-up',
    themeClass: 'portal-follow-up',
  },
  [PORTALS.BAGHDAD_AMANAH]: {
    label: 'أمانة بغداد',
    icon: 'map-pin',
    colorVar: '--portal-baghdad-amanah',
    themeClass: 'portal-baghdad-amanah',
  },
}

/** وحدات كل بوابة (قبل إضافة وحدة الحضور اليدوي العامة) */
const BASE_PORTAL_UNITS: Record<PortalId, readonly SidebarUnit[]> = {
  [PORTALS.PUBLIC]: [],

  // بوابة المتعهد (00258): الرئيسية · إثبات التواجد والعدد · إرسال الصور
  [PORTALS.EMPLOYEE]: [
    { path: '/employee', labelKey: 'nav.dashboard', icon: 'home' },
    { path: '/employee/attendance', labelKey: 'nav.contractor_attendance', icon: 'check-square' },
    { path: '/employee/photos', labelKey: 'nav.contractor_photos', icon: 'camera' },
    { path: '/employee/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // بوابة الموارد البشرية
  // بوابة الموارد البشرية — الوحدات الست المعتمدة (البيانات فقط؛ التقني في بوابة التطوير المركزية)
  [PORTALS.HR]: [
    { path: '/hr', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/hr/recruitment', labelKey: 'nav.hr_recruitment', icon: 'user-plus' },
    { path: '/hr/hire-requests', labelKey: 'nav.hr_hire_requests', icon: 'clipboard' }, // 00348 (B)
    { path: '/hr/employees', labelKey: 'nav.employees', icon: 'users' },
    { path: '/hr/attendance', labelKey: 'nav.attendance', icon: 'calendar' },
    { path: '/hr/now', labelKey: 'nav.hr_now', icon: 'clock' }, // 00389-ب
    { path: '/hr/attendance-monthly', labelKey: 'nav.hr_attendance_monthly', icon: 'bar-chart' }, // 00389-ب
    { path: '/hr/attendance-edits', labelKey: 'nav.hr_attendance_edits', icon: 'check-square' }, // 00397-ب
    { path: '/hr/leaves', labelKey: 'nav.hr_leaves', icon: 'clipboard' },
    { path: '/hr/documents', labelKey: 'nav.hr_documents', icon: 'file-text' }, // 00389-أ
    { path: '/hr/biometric', labelKey: 'nav.hr_biometric_ledger', icon: 'fingerprint' },
    { path: '/hr/org', labelKey: 'nav.hr_org', icon: 'folder' },
    { path: '/hr/behavior', labelKey: 'nav.hr_behavior', icon: 'gauge' }, // 00249
    { path: '/hr/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // بوابة مسؤول القسم (قواطع/شفتات)
  [PORTALS.MANAGER]: [
    { path: '/manager', labelKey: 'nav.dashboard', icon: 'home' },
    { path: '/manager/team', labelKey: 'nav.team', icon: 'users' },
    { path: '/manager/request', labelKey: 'nav.mgr_request', icon: 'send' },
    { path: '/manager/leaves', labelKey: 'nav.mgr_leaves', icon: 'clipboard' },
    { path: '/manager/breakdown', labelKey: 'nav.mgr_breakdown', icon: 'alert-triangle' },
    { path: '/manager/vehicle-trips', labelKey: 'nav.mgr_vehicle_trips', icon: 'truck' },
    { path: '/manager/support', labelKey: 'nav.mgr_support', icon: 'send' },
    { path: '/manager/gbs-containers', labelKey: 'nav.mgr_gbs_containers', icon: 'box' },
    { path: '/manager/complaints', labelKey: 'nav.mgr_complaints', icon: 'clipboard' },
    {
      path: '/manager/citizen-complaints',
      labelKey: 'nav.mgr_citizen_complaints',
      icon: 'life-buoy',
    },
    { path: '/manager/photos', labelKey: 'nav.mgr_photos', icon: 'photo' },
    { path: '/manager/archive', labelKey: 'nav.mgr_archive', icon: 'archive-box' },
    { path: '/manager/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // بوابة المالية
  [PORTALS.FINANCE]: [
    { path: '/finance', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/finance/reports', labelKey: 'nav.exec_reports', icon: 'bar-chart' },
    { path: '/finance/payroll', labelKey: 'nav.payroll', icon: 'wallet' },
    { path: '/finance/contractor-wages', labelKey: 'nav.contractor_wages', icon: 'users' },
    { path: '/finance/rented-salaries', labelKey: 'nav.finance_rented_salaries', icon: 'coins' }, // 20261203000400
    { path: '/finance/rented-rates', labelKey: 'nav.finance_rented_daily_rates', icon: 'coins' }, // 20261203000840: الأجر اليومي لكل آلية
    { path: '/finance/disbursements', labelKey: 'nav.finance_disbursements', icon: 'wallet' }, // مسار الصرف: أوامر الصرف المعتمدة من المدير المفوض
    { path: '/finance/advances', labelKey: 'nav.finance_advances', icon: 'wallet' },
    { path: '/finance/settlements', labelKey: 'nav.finance_settlements', icon: 'user-x' }, // 00355
    { path: '/finance/letters', labelKey: 'nav.finance_letters', icon: 'file-text' }, // 00356
    { path: '/finance/purchases', labelKey: 'nav.maintenance_purchases', icon: 'shopping-cart' },
    { path: '/finance/budget', labelKey: 'nav.budget', icon: 'pie-chart' },
    { path: '/finance/expenses', labelKey: 'nav.finance_expenses', icon: 'wallet' }, // 00358
    { path: '/finance/announcements', labelKey: 'nav.announcements', icon: 'send' },
    { path: '/finance/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // بوابة التطوير المركزية (تقنية المعلومات سابقاً) — مركز التحكم الكامل:
  // ① الرئيسية: إحصائيات حية وروابط سريعة
  // ② إدارة المستخدمين: حسابات + أدوار + هيكل تنظيمي
  // ③ قاعدة البيانات: مراقبة الجداول وتفاصيلها + أخطاء التطبيق
  [PORTALS.IT]: [
    {
      path: '/it',
      labelKey: 'nav.dashboard',
      icon: 'home',
      exact: true,
    },
    {
      // الوحدة → صفحتها المركزية (Hub): أيقونات صفحاتها + تقاريرها
      path: '/it/user-management',
      labelKey: 'nav.user_management',
      icon: 'users',
      children: [
        { path: '/it/user-management/list', labelKey: 'nav.users_list', icon: 'users' },
        { path: '/it/user-management/create', labelKey: 'nav.create_user', icon: 'user-plus' },
        {
          path: '/it/user-management/approval-chains',
          labelKey: 'nav.approval_chains',
          icon: 'flow',
        },
        {
          path: '/it/user-management/approval-performance',
          labelKey: 'nav.approval_performance',
          icon: 'gauge',
        }, // 00337
        { path: '/it/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' }, // 00338: خطوات السلاسل التي تصل حسابات IT (حذف الأرشيف البارد وغيرها)
        {
          path: '/it/user-management/disclosure-types',
          labelKey: 'nav.disclosure_types',
          icon: 'file-text',
        },
        {
          path: '/it/user-management/maintenance-workshops',
          labelKey: 'nav.maintenance_workshops',
          icon: 'settings',
        }, // 00274
        // الهيكل التنظيمي (الأقسام) يُدار حصراً من بوابة الموارد البشرية /hr/org — لا نسخة هنا لتفادي التداخل
      ],
    },
    {
      path: '/it/database',
      labelKey: 'nav.database',
      icon: 'database',
      children: [{ path: '/it/database/tables', labelKey: 'nav.tables', icon: 'list' }],
    },
    // ── الوحدات الجديدة (الجولة 4) ──
    {
      path: '/it/branches',
      labelKey: 'nav.branches',
      icon: 'layout-grid',
      exact: true,
    },
    // 00393: القطاعات والمناطق (ديناميكية)
    {
      path: '/it/sectors',
      labelKey: 'nav.sectors_areas',
      icon: 'map-pin',
      exact: true,
    },
    {
      path: '/it/permissions',
      labelKey: 'nav.page_permissions',
      icon: 'shield',
      exact: true,
    },
    {
      path: '/it/integrations',
      labelKey: 'nav.integrations',
      icon: 'wifi-off',
      children: [
        { path: '/it/integrations/biometric', labelKey: 'nav.biometric', icon: 'fingerprint' },
        {
          path: '/it/integrations/biometric/unmatched',
          labelKey: 'nav.hr_unmatched_people',
          icon: 'alert-triangle',
        },
        {
          path: '/it/integrations/biometric/attendance-audit',
          labelKey: 'nav.hr_attendance_audit',
          icon: 'clipboard',
        },
        {
          path: '/it/integrations/attendance-manual',
          labelKey: 'nav.it_attendance_manual',
          icon: 'fingerprint',
        }, // الحضور اليدوي عند تعطل البصمة (التفعيل/الإيقاف)
        { path: '/it/integrations/gps', labelKey: 'nav.gps_tracking', icon: 'map-pin' },
        { path: '/it/integrations/gps-health', labelKey: 'nav.gps_health', icon: 'activity' }, // 00211
        { path: '/it/integrations/hr-policy', labelKey: 'nav.hr_policy', icon: 'calendar' },
        {
          path: '/it/integrations/auto-deductions',
          labelKey: 'nav.it_auto_deductions',
          icon: 'clipboard',
        },
        { path: '/it/integrations/advances', labelKey: 'nav.it_advances', icon: 'wallet' },
        {
          path: '/it/integrations/live-tracking',
          labelKey: 'nav.it_live_tracking',
          icon: 'map-pin',
        }, // 00288
      ],
    },
    {
      path: '/it/notification-policies',
      labelKey: 'nav.notification_policies',
      icon: 'bell',
      exact: true,
    },
    {
      path: '/it/updates',
      labelKey: 'nav.updates',
      icon: 'refresh',
      exact: true,
    },
    {
      path: '/it/archive',
      labelKey: 'nav.archive',
      icon: 'database',
      exact: true,
      children: [
        {
          path: '/it/central-garage-approvals',
          labelKey: 'nav.garage_zero_approvals',
          icon: 'droplet',
        },
        {
          path: '/it/cold-archive',
          labelKey: 'nav.cold_archive',
          icon: 'box',
        },
        {
          path: '/it/data-retention',
          labelKey: 'nav.data_retention',
          icon: 'database',
        },
      ],
    },
    {
      path: '/it/console',
      labelKey: 'nav.console',
      icon: 'activity',
      exact: true,
    },
    {
      // 00275: دليل التشغيل التقني — Git/الترحيلات/الاختبارات/الاستضافة/البصمة في الإنتاج
      path: '/it/devops',
      labelKey: 'nav.devops_guide',
      icon: 'file-text',
      children: [
        { path: '/it/devops/git', labelKey: 'nav.devops_git', icon: 'upload' },
        { path: '/it/devops/database', labelKey: 'nav.devops_database', icon: 'database' },
        { path: '/it/devops/tests', labelKey: 'nav.devops_tests', icon: 'check-square' },
        { path: '/it/devops/hosting', labelKey: 'nav.devops_hosting', icon: 'globe' },
        { path: '/it/devops/status', labelKey: 'nav.devops_status', icon: 'activity' },
      ],
    },
    {
      // 00398: التصفير — تصفير بيانات المنصة بالفئات (كلمة سر + سلسلة «تصفير المنصة»)
      path: '/it/platform-reset',
      labelKey: 'nav.platform_reset',
      icon: 'trash',
      exact: true,
    },
  ],

  // بوابة المدير المفوض — أعمال صافية (لا شيء تقني؛ التقني كله في /it)
  [PORTALS.ADMIN]: [
    { path: '/admin', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/admin/reports', labelKey: 'nav.exec_reports', icon: 'bar-chart' },
    { path: '/admin/announcements', labelKey: 'nav.announcements', icon: 'bell' },
    { path: '/admin/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
    { path: '/admin/disbursements', labelKey: 'nav.admin_disbursements', icon: 'wallet' }, // مسار الصرف: طلبات صرف الرواتب والأجور بانتظار قرار المدير المفوض
    { path: '/admin/approval-performance', labelKey: 'nav.approval_performance', icon: 'gauge' }, // 00337
    { path: '/admin/procedures', labelKey: 'nav.procedures', icon: 'flow' },
    { path: '/admin/disclosures', labelKey: 'nav.admin_disclosures', icon: 'alert-triangle' },
    { path: '/admin/company', labelKey: 'nav.admin_company_data', icon: 'database' }, // كل بيانات الشركة: أسطول/وقود · GPS · إعلام · متعهدون · سجل تدقيق
  ],

  // ═══ البوابات السبع الجديدة — فارغة (صفحة رئيسية Placeholder فقط،
  //     والوحدات الفعلية تُضاف هنا عند بنائها) ═══
  // العمليات الميدانية (00161): تعلو مسؤولي القواطع — نطاقها كل القواطع، بلا أي بيانات مالية — 6 وحدات ثابتة
  [PORTALS.FIELD_OPS]: [
    { path: '/field-ops', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/field-ops/requests', labelKey: 'nav.sm_team_requests', icon: 'check-square' },
    { path: '/field-ops/sectors', labelKey: 'nav.fo_sectors', icon: 'users' },
    { path: '/field-ops/reports', labelKey: 'nav.sm_reports', icon: 'bar-chart' },
    { path: '/field-ops/notify', labelKey: 'nav.sm_notify', icon: 'send' },
    { path: '/field-ops/procedures', labelKey: 'nav.procedures', icon: 'clipboard' },
    { path: '/field-ops/my-requests', labelKey: 'nav.my_requests', icon: 'calendar' },
  ],
  // مسؤول القاطع (00160): مصمم للهاتف أولاً — 5 وحدات ثابتة
  [PORTALS.ADMIN_OPS]: [
    { path: '/admin-ops', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/admin-ops/requests', labelKey: 'nav.sm_team_requests', icon: 'check-square' },
    { path: '/admin-ops/reports', labelKey: 'nav.sm_reports', icon: 'bar-chart' },
    { path: '/admin-ops/notify', labelKey: 'nav.sm_notify', icon: 'send' },
    { path: '/admin-ops/procedures', labelKey: 'nav.procedures', icon: 'clipboard' },
    { path: '/admin-ops/disclosures', labelKey: 'nav.sm_disclosures', icon: 'alert-triangle' }, // 00210
    { path: '/admin-ops/contractors', labelKey: 'nav.sm_contractors', icon: 'users' }, // 00261
    { path: '/admin-ops/my-requests', labelKey: 'nav.my_requests', icon: 'calendar' },
  ],
  [PORTALS.MAINTENANCE]: [
    { path: '/maintenance', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    {
      path: '/maintenance/purchases',
      labelKey: 'nav.maintenance_purchases',
      icon: 'shopping-cart',
    },
    { path: '/maintenance/inventory', labelKey: 'nav.maintenance_inventory', icon: 'box' },
    { path: '/maintenance/vehicle-cases', labelKey: 'nav.maintenance_cases', icon: 'settings' },
    { path: '/maintenance/employees', labelKey: 'nav.ts_employees', icon: 'users' }, // 00223
    { path: '/maintenance/requests', labelKey: 'nav.ts_requests', icon: 'calendar' }, // 00223
    { path: '/maintenance/procedures', labelKey: 'nav.procedures', icon: 'flow' }, // 00223
    { path: '/maintenance/archive', labelKey: 'nav.maintenance_archive', icon: 'archive-box' },
    { path: '/maintenance/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],
  [PORTALS.TRANSFER_STATION]: [
    { path: '/transfer-station', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    {
      path: '/transfer-station/weights',
      labelKey: 'nav.ts_weights',
      icon: 'scale',
      children: [
        {
          path: '/transfer-station/weights/log',
          labelKey: 'nav.ts_weights_log',
          icon: 'clipboard',
        },
      ],
    },
    { path: '/transfer-station/saksat', labelKey: 'nav.ts_saksat', icon: 'send' },
    { path: '/transfer-station/carrier', labelKey: 'nav.ts_carrier', icon: 'truck' },
    {
      path: '/transfer-station/vehicle-movements',
      labelKey: 'nav.ts_vehicle_movements',
      icon: 'truck',
    },
    { path: '/transfer-station/employees', labelKey: 'nav.ts_employees', icon: 'users' }, // 00211
    { path: '/transfer-station/requests', labelKey: 'nav.ts_requests', icon: 'calendar' }, // 00212
    { path: '/transfer-station/procedures', labelKey: 'nav.procedures', icon: 'flow' }, // 00213
    { path: '/transfer-station/disclosures', labelKey: 'nav.sm_disclosures', icon: 'clipboard' }, // 00214
    { path: '/transfer-station/fines', labelKey: 'nav.ts_fines', icon: 'alert-triangle' },
    { path: '/transfer-station/archive', labelKey: 'nav.ts_archive', icon: 'archive-box' },
    { path: '/transfer-station/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],
  // المدير التنفيذي (00220): نفس ترتيب المدير المفوض ثم وحدات القاصة الأربع
  [PORTALS.EXECUTIVE]: [
    { path: '/executive', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/executive/reports', labelKey: 'nav.exec_reports', icon: 'bar-chart' },
    { path: '/executive/announcements', labelKey: 'nav.announcements', icon: 'bell' },
    { path: '/executive/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
    { path: '/executive/procedures', labelKey: 'nav.procedures', icon: 'flow' },
    { path: '/executive/receivables', labelKey: 'nav.exec_receivables', icon: 'wallet' },
    { path: '/executive/gps-payments', labelKey: 'nav.exec_gps_payments', icon: 'map-pin' },
    { path: '/executive/rewards', labelKey: 'nav.exec_rewards', icon: 'user-plus' },
    { path: '/executive/letters', labelKey: 'nav.exec_letters', icon: 'file-text' }, // 00357
    { path: '/executive/events', labelKey: 'nav.exec_events', icon: 'photo' },
    { path: '/executive/behavior', labelKey: 'nav.hr_behavior', icon: 'gauge' }, // 00249 قراءة
    { path: '/executive/stop-hotspots', labelKey: 'nav.stop_hotspots', icon: 'globe' }, // 00362 قراءة
    { path: '/executive/attendance-edits', labelKey: 'nav.attendance_edits', icon: 'calendar' }, // 00397-ج قراءة
  ],
  // معاون المدير المفوض (00220): الرئيسية والتقارير والتبليغات، ثم وحدات الميدان الأربع، ثم المكافآت والموافقات والإجراءات
  [PORTALS.DEPUTY]: [
    { path: '/deputy', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/deputy/reports', labelKey: 'nav.exec_reports', icon: 'bar-chart' },
    { path: '/deputy/announcements', labelKey: 'nav.announcements', icon: 'bell' },
    { path: '/deputy/statements', labelKey: 'nav.disc_statements', icon: 'alert-triangle' },
    { path: '/deputy/deductions', labelKey: 'nav.deputy_deductions', icon: 'wallet' }, // 00248
    // تجميع للتنقّل فقط: صفحة السائقين الخارجيين وضريبتهم مستقلة عن ضريبة موظفي HR، ولكل مسار وصلاحية وحساباته.
    {
      path: '/deputy/rented-vehicles',
      labelKey: 'nav.deputy_rented_vehicles',
      icon: 'receipt',
      children: [
        { path: '/deputy/rented-tax', labelKey: 'nav.deputy_rented_tax', icon: 'truck' }, // 00251 — ضريبة موظفي HR
      ],
    }, // 20261203000400 — الآليات المؤجرة
    { path: '/deputy/overtime', labelKey: 'nav.deputy_overtime', icon: 'clock' }, // 00353
    { path: '/deputy/attendance-edits', labelKey: 'nav.attendance_edits', icon: 'calendar' }, // 00397-ج
    { path: '/deputy/sector-supplies', labelKey: 'nav.deputy_sector_supplies', icon: 'send' },
    { path: '/deputy/station-folders', labelKey: 'nav.deputy_station_folders', icon: 'folder' },
    { path: '/deputy/data-analysis', labelKey: 'nav.dep_data_analysis', icon: 'activity' },
    { path: '/deputy/rewards', labelKey: 'nav.exec_rewards', icon: 'user-plus' }, // 00203
    { path: '/deputy/letters', labelKey: 'nav.exec_letters', icon: 'file-text' }, // 00357
    { path: '/deputy/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
    { path: '/deputy/procedures', labelKey: 'nav.procedures', icon: 'flow' },
    { path: '/deputy/behavior', labelKey: 'nav.hr_behavior', icon: 'gauge' }, // 00249 قراءة
    { path: '/deputy/stop-hotspots', labelKey: 'nav.stop_hotspots', icon: 'globe' }, // 00362 قراءة
  ],
  [PORTALS.OPS_ROOM]: [
    { path: '/ops-room', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/ops-room/operations-data', labelKey: 'nav.ops_operations_data', icon: 'bar-chart' },
    { path: '/ops-room/station-daily', labelKey: 'nav.ops_station_daily', icon: 'scale' },
    { path: '/ops-room/station-fleet', labelKey: 'nav.ops_station_fleet', icon: 'truck' }, // 00329
    { path: '/ops-room/station-outbound', labelKey: 'nav.ops_station_outbound', icon: 'map-pin' }, // 00331
    {
      path: '/ops-room/vehicles-database',
      labelKey: 'nav.ops_vehicles_database',
      icon: 'database',
    },
    {
      path: '/ops-room/vehicles-archive',
      labelKey: 'nav.ops_vehicles_archive',
      icon: 'archive-box',
    },
    { path: '/ops-room/gps', labelKey: 'nav.ops_gps_data', icon: 'map-pin' },
    { path: '/ops-room/gbs-containers', labelKey: 'nav.ops_gbs_containers', icon: 'box' },
    { path: '/ops-room/attendance', labelKey: 'nav.ops_attendance', icon: 'check-square' },
    {
      path: '/ops-room/rented-attendance',
      labelKey: 'nav.ops_rented_attendance',
      icon: 'calendar-check',
    }, // 20261203000400
    { path: '/ops-room/store', labelKey: 'nav.ops_store', icon: 'box' },
    { path: '/ops-room/campaigns', labelKey: 'nav.ops_campaigns', icon: 'camera' },
    {
      path: '/ops-room/citizen-complaints',
      labelKey: 'nav.ops_citizen_complaints',
      icon: 'life-buoy',
    },
    { path: '/ops-room/disclosures', labelKey: 'nav.ops_disclosures', icon: 'file-text' },
    { path: '/ops-room/advances', labelKey: 'nav.ops_advances', icon: 'wallet' },
    {
      path: '/ops-room/contractor-headcounts',
      labelKey: 'nav.ops_contractor_headcounts',
      icon: 'users',
    }, // 00262
    { path: '/ops-room/contractor-proofs', labelKey: 'nav.ops_contractor_proofs', icon: 'camera' }, // إثباتات التواجد — قراءة فقط
    { path: '/ops-room/leaves', labelKey: 'nav.ops_leaves', icon: 'calendar' }, // 00239
    {
      path: '/ops-room/live-tracking',
      labelKey: 'nav.ops_live_tracking',
      icon: 'map-pin',
      exact: true,
    }, // 00287
    { path: '/ops-room/live-tracking/data', labelKey: 'nav.ops_live_tracking_data', icon: 'list' }, // 00288
    { path: '/ops-room/waste-map', labelKey: 'nav.ops_waste_map', icon: 'globe' }, // 00384
    // ═══ التخطيط الجغرافي — وحدة واحدة بعشر صفحات تابعة ═══
    //
    // كانت سبعة مدخلات **مسطّحة** في الشريط الجانبي بلا أب، فتُربك القارئ:
    // سبعة أسطر متجاورة بمستوى واحد، لا يُعرف أيّها الوحدة الرئيسية وأيّها
    // صفحة تابعة. وهي الوحيدة في البوابة بلا تجميع (كل وحدة أخرى لها Hub).
    //
    // الآن: الأب هو صفحة المحرّر نفسها (`/ops-room/map-planning`) وأبناؤه
    // عشر صفحات. النقر على «محرّر الخريطة» يفتح المحرّر، والنقر على الصفحة
    // الفرعية يفتحها — وكلاهما تحت سطر واحد.
    //
    // ⛔ **لا تُضِف الأب كابناً لنفسه.** جُرِّب وسقط عقد كتالوج الصلاحيات:
    //    مفتاح الصلاحية يُشتق من المسار (`unitKeyFromPath`)، فالابن بنفس مسار
    //    الأب يُنتج مفتاحاً مكرّراً `ops-room.map-planning` مرتين — فيصير
    //    PERMISSION_CATALOG بلا مفاتيح فريدة، ويُكسَر `my_permissions`.
    //    تغطية صفحة المحرّر تأتي من الأب نفسه، لا من ابن مطابق.
    //
    // ملاحظة: `exact: true` على الأب ضروري — وإلا التقطت بادئته كل مسارات
    // الصفحات الفرعية فتُظلّل جميعها «نشطة» معاً.
    {
      path: '/ops-room/map-planning',
      labelKey: 'nav.map_editor',
      icon: 'map-pin',
      exact: true,
      children: [
        { path: '/ops-room/map-planning/table', labelKey: 'nav.map_table', icon: 'list' },
        { path: '/ops-room/map-planning/visits', labelKey: 'nav.map_visits', icon: 'map-pin' },
        { path: '/ops-room/map-planning/coverage', labelKey: 'nav.map_coverage', icon: 'globe' },
        {
          path: '/ops-room/map-planning/closed-alleys',
          labelKey: 'nav.closed_alleys',
          icon: 'alert-triangle',
        },
        {
          path: '/ops-room/map-planning/plans',
          labelKey: 'nav.map_plans',
          icon: 'clipboard',
          exact: true,
        },
        {
          path: '/ops-room/map-planning/plans/activation',
          labelKey: 'nav.map_plan_activation',
          icon: 'calendar-check',
          exact: true,
        },
        {
          path: '/ops-room/map-planning/plans/results',
          labelKey: 'nav.map_plan_results',
          icon: 'gauge',
          exact: true,
        },
        {
          path: '/ops-room/map-planning/vehicle-visits',
          labelKey: 'nav.map_vehicle_visits',
          icon: 'truck',
        },
        {
          path: '/ops-room/map-planning/grouped-report',
          labelKey: 'nav.map_grouped_report',
          icon: 'file-text',
        }, // 20261127000200: التقرير المعتمد
        { path: '/ops-room/map-planning/import', labelKey: 'nav.map_import', icon: 'upload' }, // آخر خطوة عملياً
      ],
    },
    { path: '/ops-room/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // ═══ 00400: بوابة مدير غرفة العمليات — وحدتان فقط: الموافقات + تقارير الوقود ═══
  [PORTALS.OPS_ROOM_MANAGER]: [
    { path: '/ops-room-manager', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/ops-room-manager/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
    { path: '/ops-room-manager/fuel-reports', labelKey: 'nav.fuel_reports', icon: 'bar-chart' },
  ],

  // ═══ وحدة الكشوفات ═══
  [PORTALS.COMPLAINTS]: [
    { path: '/complaints', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    {
      path: '/complaints/karrada-sector',
      labelKey: 'nav.complaints_karrada',
      icon: 'map-pin',
      exact: true,
    },
    {
      path: '/complaints/zaafaraniya-sector',
      labelKey: 'nav.complaints_zaafaraniya',
      icon: 'map-pin',
      exact: true,
    },
    {
      path: '/complaints/assignment',
      labelKey: 'nav.complaints_assignment',
      icon: 'send',
      exact: true,
    },
    {
      path: '/complaints/processing',
      labelKey: 'nav.complaints_processing',
      icon: 'check-square',
      exact: true,
    },
    {
      path: '/complaints/templates',
      labelKey: 'nav.complaints_templates',
      icon: 'file-text',
      exact: true,
    },
    { path: '/complaints/data', labelKey: 'nav.complaints_data', icon: 'database', exact: true },
    {
      path: '/complaints/database',
      labelKey: 'nav.complaints_database',
      icon: 'clipboard',
      exact: true,
    },
    {
      path: '/complaints/pages-contact-settings',
      labelKey: 'nav.complaints_pages_contact',
      icon: 'settings',
      exact: true,
    },
    {
      path: '/complaints/archive',
      labelKey: 'nav.complaints_archive',
      icon: 'archive-box',
      exact: true,
    },
    {
      path: '/complaints/technical-support',
      labelKey: 'nav.complaints_support',
      icon: 'life-buoy',
      exact: true,
    },
    // ⑫: دليل موظف الشكاوى — كان يعمل بلا مدخل (يُفتح بكتابة العنوان فقط)
    {
      path: '/complaints/guidance',
      labelKey: 'nav.complaints_guidance',
      icon: 'file-text',
      exact: true,
    },
    { path: '/complaints/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // ═══ بوابة الإعلام ═══
  [PORTALS.MEDIA]: [
    { path: '/media', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    {
      path: '/media/karrada-sector',
      labelKey: 'nav.media_karrada_sector',
      icon: 'map-pin',
      exact: true,
    },
    {
      path: '/media/zaafaraniya-sector',
      labelKey: 'nav.media_zaafaraniya_sector',
      icon: 'map-pin',
      exact: true,
    },
    {
      path: '/media/zaafaraniya-folder',
      labelKey: 'nav.media_zaafaraniya_folder',
      icon: 'folder',
      exact: true,
    },
    {
      path: '/media/karrada-folder',
      labelKey: 'nav.media_karrada_folder',
      icon: 'folder',
      exact: true,
    },
    {
      path: '/media/design-templates',
      labelKey: 'nav.media_design_templates',
      icon: 'layout-grid',
      exact: true,
    },
    // ⑫: وحدة التصاميم — كانت تعمل بلا مدخل
    { path: '/media/designs', labelKey: 'nav.media_designs', icon: 'layout-grid', exact: true },
    { path: '/media/archive', labelKey: 'nav.archive', icon: 'archive-box', exact: true },
    { path: '/media/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // ═══ بوابة الكراج المركزي ═══
  [PORTALS.CENTRAL_GARAGE]: [
    { path: '/central-garage', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    {
      path: '/central-garage/drivers-dispatch',
      labelKey: 'nav.garage_drivers_dispatch',
      icon: 'truck',
      exact: true,
    },
    // 20261206000100: دليل السائقين بفلاتر القاطع والشفت
    {
      path: '/central-garage/drivers',
      labelKey: 'nav.garage_drivers',
      icon: 'users',
      exact: true,
    },
    {
      path: '/central-garage/maintenance-coordination',
      labelKey: 'nav.garage_maintenance_coordination',
      icon: 'settings',
      exact: true,
    },
    {
      path: '/central-garage/vehicles-database',
      labelKey: 'nav.garage_vehicles_database',
      icon: 'database',
      exact: true,
    },
    {
      path: '/central-garage/fuel',
      labelKey: 'nav.garage_fuel',
      icon: 'droplet',
      exact: true,
      children: [
        { path: '/central-garage/fuel/gas-oil', labelKey: 'nav.garage_gas_oil', icon: 'droplet' },
        {
          path: '/central-garage/fuel/hydraulic',
          labelKey: 'nav.garage_hydraulic',
          icon: 'droplet',
        },
        { path: '/central-garage/fuel/grease', labelKey: 'nav.garage_grease', icon: 'droplet' },
        { path: '/central-garage/fuel/c-oil', labelKey: 'nav.garage_c_oil', icon: 'droplet' },
      ],
    },
    {
      path: '/central-garage/employees',
      labelKey: 'nav.garage_employees',
      icon: 'users',
      exact: true,
    }, // 00207
    {
      path: '/central-garage/requests',
      labelKey: 'nav.garage_requests',
      icon: 'calendar',
      exact: true,
    }, // 00208
    {
      path: '/central-garage/procedures',
      labelKey: 'nav.garage_procedures',
      icon: 'flow',
      exact: true,
    }, // 00209
    {
      path: '/central-garage/disclosures',
      labelKey: 'nav.garage_disclosures',
      icon: 'alert-triangle',
      exact: true,
    }, // 00206
    {
      path: '/central-garage/reports',
      labelKey: 'nav.garage_reports',
      icon: 'bar-chart',
      exact: true,
    },
    { path: '/central-garage/archive', labelKey: 'nav.archive', icon: 'archive-box', exact: true },
    { path: '/central-garage/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // 00259/00260: بوابة المتابعة — الرئيسية · متابعة الحاويات · متابعة العمال
  [PORTALS.FOLLOW_UP]: [
    { path: '/follow-up', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    { path: '/follow-up/containers', labelKey: 'nav.follow_up_containers', icon: 'box' },
    { path: '/follow-up/workers', labelKey: 'nav.follow_up_workers', icon: 'users' },
    { path: '/follow-up/approvals', labelKey: 'nav.approval_tasks', icon: 'check-square' },
  ],

  // بوابة أمانة بغداد — تخطيط جغرافي مستقل، عرض فقط للمحرر، بلا واجهة تعديل
  [PORTALS.BAGHDAD_AMANAH]: [
    { path: '/baghdad-amanah', labelKey: 'nav.dashboard', icon: 'home', exact: true },
    {
      path: '/baghdad-amanah/map-planning',
      labelKey: 'nav.map_editor',
      icon: 'map-pin',
      exact: true,
      children: [
        {
          path: '/baghdad-amanah/map-planning/visits',
          labelKey: 'nav.amanah_map_visits',
          icon: 'activity',
        },
        {
          path: '/baghdad-amanah/map-planning/coverage',
          labelKey: 'nav.amanah_map_coverage',
          icon: 'globe',
        },
        {
          path: '/baghdad-amanah/map-planning/approved-alley-report',
          labelKey: 'nav.amanah_map_approved_report',
          icon: 'file-text',
        },
        {
          path: '/baghdad-amanah/map-planning/closed-alleys',
          labelKey: 'nav.closed_alleys',
          icon: 'alert-triangle',
        },
      ],
    },
  ],
}

/**
 * الحضور اليدوي البديل عند تعطل جهاز البصمة: صفحة عامة تُضاف لبوابات الموظفين، باستثناء العامة والمتعهد وبوابة الخرائط الخارجية.
 * تظهر في الشريط الجانبي فقط ما دام للبوابة تفعيل ساريٍ أو كشف ناقص (features/attendance-manual) — الوحدة نفسها ثابتة في كتالوج الصلاحيات.
 */
export const MANUAL_ATTENDANCE_SEGMENT = 'manual-attendance'
export const MANUAL_ATTENDANCE_PORTALS: readonly PortalId[] = [
  PORTALS.HR,
  PORTALS.MANAGER,
  PORTALS.FINANCE,
  PORTALS.IT,
  PORTALS.ADMIN,
  PORTALS.FIELD_OPS,
  PORTALS.ADMIN_OPS,
  PORTALS.MAINTENANCE,
  PORTALS.TRANSFER_STATION,
  PORTALS.EXECUTIVE,
  PORTALS.DEPUTY,
  PORTALS.OPS_ROOM,
  PORTALS.OPS_ROOM_MANAGER,
  PORTALS.COMPLAINTS,
  PORTALS.MEDIA,
  PORTALS.CENTRAL_GARAGE,
  PORTALS.FOLLOW_UP,
]
export const isManualAttendancePath = (path: string): boolean =>
  path.endsWith(`/${MANUAL_ATTENDANCE_SEGMENT}`)

function withManualAttendance(
  base: Record<PortalId, readonly SidebarUnit[]>,
): Record<PortalId, readonly SidebarUnit[]> {
  const out = { ...base }
  for (const portal of MANUAL_ATTENDANCE_PORTALS) {
    out[portal] = [
      ...base[portal],
      {
        path: `/${portal}/${MANUAL_ATTENDANCE_SEGMENT}`,
        labelKey: 'nav.manual_attendance',
        icon: 'fingerprint',
      },
    ]
  }
  return out
}

/** وحدات كل بوابة — تظهر في شريطها الجانبي حصراً */
export const PORTAL_UNITS: Record<PortalId, readonly SidebarUnit[]> =
  withManualAttendance(BASE_PORTAL_UNITS)

export const portalsConfig = {
  definitions: PORTAL_DEFINITIONS,
  themes: portalThemes,
  units: PORTAL_UNITS,
} as const

export type { PortalDefinition, PortalId }
