-- 20261203000840-B — تسجيل الأجر اليومي في كتالوج الصلاحيات وحرس الكتابة
--
-- سببه: 20261203000840 أضافت دالتي كتابة عامتين (rented_daily_rate_save/_clear). كل دالة كتابة
-- في public يجب أن تكون مربوطة بوحدة+إجراء أو معفاة بسبب موثّق، وإلا بقيت منفَّذة لأي مسجَّل.
-- كما أُضيفت وحدة /finance/rented-rates إلى الشريط الجانبي، فيجب أن تدخل الكتالوج معها.
--
-- 840-B-A  إعادة تعريف app.guarded_write_functions() بالقائمة السابقة + الدالتين (16 للآليات المؤجرة).
-- 840-B-B  تحديث كتلتي الكتالوج والربط المولَّدتين.
-- 840-B-C  إعادة تعريف كتالوج الاحتفاظ (وصف الجدول صار يذكر الأجر اليومي — لا جدول جديد).
-- 840-B-D  فحص ذاتي: 16 دالة rented_* محروسة ومربوطة، والوحدة الجديدة مربوطة، ولا ربط بإجراء غير متاح.

begin;

-- ── 840-B-A ──
create or replace function app.guarded_write_functions() returns text[] language sql immutable as $$

  select array[
    'approval_decide_request','hr_leave_decide','hr_leave_request','hr_leave_cancel','supply_request_decide','supply_request_deliver','supply_request_create',
    'termination_request_create','termination_request_decide','disclosure_submit','disclosure_decide','advance_request_create','advance_decide','advance_deliver','advance_settle_cash',
    'hire_request_create','hire_request_decide','hire_request_cancel','hire_request_complete','hr_employee_create','hr_employee_terminate',
    'cold_archive_package_create','cold_archive_purge_request','cold_archive_purge_decide','cold_archive_purge_approve','cold_archive_purge_confirm',
    'complaint_report_decide','complaint_approve_report','complaint_decide_deletion','complaint_create_item_from_inbox','complaint_batch_create_items_from_inbox',
    'complaint_start_item','complaint_complete_item','complaint_start_assignment_ticket','complaint_complete_assignment_ticket',
    'finance_payroll_approve','finance_payroll_adjust','finance_payroll_reconcile','finance_treasury_confirm','exec_treasury_record','deputy_payroll_approve',
    'ops_attendance_confirm','ops_contractor_month_approve','ops_deduction_add','it_deduction_exemption_add','contractor_checkin',
    'garage_record_departure','garage_record_return','garage_record_shift_departure','garage_decide_maintenance_dispatch','garage_decide_tank_zero',
    'sector_confirm_vehicle_arrival','sector_confirm_vehicle_site_return','sector_submit_breakdown','sector_submit_supply','sector_supply_submit','sector_support_request_create',
    'station_confirm_vehicle_arrival','station_record_exit','ts_record_weighing','ts_complete_weighing',
    'maintenance_approve_readiness','maintenance_complete_case','maintenance_confirm_arrival','maintenance_inventory_create','maintenance_purchase_create',
    'media_design_create','media_design_complete','media_template_create','citizen_complaint_submit','citizen_chat_request',
    'attendance_edit_create','attendance_edit_decide','attendance_edit_hr_apply','attendance_edit_revert',
    'platform_reset_request','platform_reset_approve','platform_reset_decide','platform_reset_cancel',
    'disbursement_decide','disbursement_pay','disbursement_resubmit','finance_contractor_wages_close',
    'attendance_manual_activate','attendance_manual_deactivate','manual_att_sheet_save',
    -- 20261203000100–000400: الآليات المؤجرة
    'rented_attendance_set_day','rented_discharge_save','rented_month_submit',
    'rented_tax_save','rented_tax_clear','rented_month_decide_deputy',
    'rented_salary_save','rented_month_pay',
    -- 20261203000820: أسعار الشحنة/الوردية وتعديل الوحدات
    'rented_rates_save','rented_vehicle_rate_save','rented_vehicle_rate_clear',
    'rented_day_units_set','rented_day_units_release','rented_sync_station_range',
    -- 20261203000840: الأجر اليومي لكل آلية
    'rented_daily_rate_save','rented_daily_rate_clear'
  ]
$$;

revoke all on function app.guarded_write_functions() from public, anon;
grant execute on function app.guarded_write_functions() to authenticated, service_role;

comment on function app.guarded_write_functions() is
  '102 دالة كتابة محمية (100 + دالتا الأجر اليومي من 20261203000840). أي دالة كتابة جديدة تُضاف هنا وتُربط في permission_write_bindings.';

-- ── 840-B-B: مخرجات المولّد (لا تُحرَّر يدوياً) ──
-- <<catalog>>  (مولَّد — لا يُحرَّر يدوياً: npx vite-node scripts/gen-permission-catalog.ts)
-- upsert (لا حذف+إدراج) كي لا تُفقد قواعد القوالب والاستثناءات المرتبطة بالوحدات الباقية
insert into public.permission_units (key, portal, path, label, parent_key, actions, sort) values
  ('employee', 'employee', '/employee', 'الرئيسية', null, '{view}', 0),
  ('employee.attendance', 'employee', '/employee/attendance', 'إثبات التواجد والعدد', null, '{view,create}', 1),
  ('employee.photos', 'employee', '/employee/photos', 'إرسال الصور', null, '{view,create}', 2),
  ('employee.approvals', 'employee', '/employee/approvals', 'طلبات الموافقة', null, '{view}', 3),
  ('hr', 'hr', '/hr', 'الرئيسية', null, '{view}', 4),
  ('hr.recruitment', 'hr', '/hr/recruitment', 'التوظيف وإنهاء الخدمات', null, '{view,create,execute}', 5),
  ('hr.hire-requests', 'hr', '/hr/hire-requests', 'تعيينات بانتظار الإكمال', null, '{view,execute}', 6),
  ('hr.employees', 'hr', '/hr/employees', 'الموظفون', null, '{view,create,edit,export,execute}', 7),
  ('hr.attendance', 'hr', '/hr/attendance', 'الحضور والانصراف', null, '{view,edit,export}', 8),
  ('hr.now', 'hr', '/hr/now', 'من في الدوام الآن', null, '{view}', 9),
  ('hr.attendance-monthly', 'hr', '/hr/attendance-monthly', 'تقرير الحضور الشهري', null, '{view,export}', 10),
  ('hr.attendance-edits', 'hr', '/hr/attendance-edits', 'طلبات تعديل الحضور', null, '{view,edit,decide}', 11),
  ('hr.leaves', 'hr', '/hr/leaves', 'الإجازات والزمنيات', null, '{view,create,decide,export}', 12),
  ('hr.documents', 'hr', '/hr/documents', 'وثائق الموظفين', null, '{view,edit,export}', 13),
  ('hr.biometric', 'hr', '/hr/biometric', 'دفتر البصمة', null, '{view,export}', 14),
  ('hr.org', 'hr', '/hr/org', 'الهيكل التنظيمي', null, '{view,create,edit,delete}', 15),
  ('hr.behavior', 'hr', '/hr/behavior', 'تقارير سلوك الموظفين', null, '{view,export}', 16),
  ('hr.approvals', 'hr', '/hr/approvals', 'طلبات الموافقة', null, '{view}', 17),
  ('hr.manual-attendance', 'hr', '/hr/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 18),
  ('manager', 'manager', '/manager', 'الرئيسية', null, '{view}', 19),
  ('manager.team', 'manager', '/manager/team', 'فريقي', null, '{view}', 20),
  ('manager.request', 'manager', '/manager/request', 'إنشاء طلب', null, '{view,create}', 21),
  ('manager.leaves', 'manager', '/manager/leaves', 'إجازات فريقي', null, '{view,create,decide}', 22),
  ('manager.breakdown', 'manager', '/manager/breakdown', 'عطل آلية', null, '{view,create}', 23),
  ('manager.vehicle-trips', 'manager', '/manager/vehicle-trips', 'حركة آليات الوردية', null, '{view,execute}', 24),
  ('manager.support', 'manager', '/manager/support', 'طلبات الدعم', null, '{view,create}', 25),
  ('manager.gbs-containers', 'manager', '/manager/gbs-containers', 'مواقع الحاويات', null, '{view}', 26),
  ('manager.complaints', 'manager', '/manager/complaints', 'الشكاوى المسندة', null, '{view,create,execute}', 27),
  ('manager.citizen-complaints', 'manager', '/manager/citizen-complaints', 'شكاوى المواطنين', null, '{view,execute}', 28),
  ('manager.photos', 'manager', '/manager/photos', 'إرسال صور', null, '{view,create}', 29),
  ('manager.archive', 'manager', '/manager/archive', 'الأرشيف', null, '{view}', 30),
  ('manager.approvals', 'manager', '/manager/approvals', 'طلبات الموافقة', null, '{view}', 31),
  ('manager.manual-attendance', 'manager', '/manager/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 32),
  ('finance', 'finance', '/finance', 'الرئيسية', null, '{view}', 33),
  ('finance.reports', 'finance', '/finance/reports', 'التقارير', null, '{view,export}', 34),
  ('finance.payroll', 'finance', '/finance/payroll', 'الرواتب', null, '{view,edit,decide,execute,export}', 35),
  ('finance.contractor-wages', 'finance', '/finance/contractor-wages', 'أجور المتعهدين', null, '{view,edit,decide,export}', 36),
  ('finance.rented-salaries', 'finance', '/finance/rented-salaries', 'رواتب الآليات المؤجرة', null, '{view,edit,decide,execute,export}', 37),
  ('finance.rented-rates', 'finance', '/finance/rented-rates', 'الأجر اليومي للآليات المؤجرة', null, '{view,edit}', 38),
  ('finance.disbursements', 'finance', '/finance/disbursements', 'أوامر الصرف', null, '{view,create,execute}', 39),
  ('finance.advances', 'finance', '/finance/advances', 'السلف', null, '{view,execute,export}', 40),
  ('finance.settlements', 'finance', '/finance/settlements', 'المنتهية خدماتهم والتصفية', null, '{view,decide,execute,export}', 41),
  ('finance.letters', 'finance', '/finance/letters', 'سجل الكتب الرسمية', null, '{view,export}', 42),
  ('finance.purchases', 'finance', '/finance/purchases', 'مشتريات قطع الصيانة', null, '{view,decide}', 43),
  ('finance.budget', 'finance', '/finance/budget', 'القاصة', null, '{view,create,edit,decide}', 44),
  ('finance.expenses', 'finance', '/finance/expenses', 'المصاريف', null, '{view,create,edit,export}', 45),
  ('finance.announcements', 'finance', '/finance/announcements', 'التبليغات', null, '{view,create}', 46),
  ('finance.approvals', 'finance', '/finance/approvals', 'طلبات الموافقة', null, '{view}', 47),
  ('finance.manual-attendance', 'finance', '/finance/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 48),
  ('it', 'it', '/it', 'الرئيسية', null, '{view}', 49),
  ('it.user-management', 'it', '/it/user-management', 'إدارة المستخدمين', null, '{view}', 50),
  ('it.user-management.list', 'it', '/it/user-management/list', 'المستخدمون', 'it.user-management', '{view,edit}', 51),
  ('it.user-management.create', 'it', '/it/user-management/create', 'إنشاء مستخدم', 'it.user-management', '{view,create}', 52),
  ('it.user-management.approval-chains', 'it', '/it/user-management/approval-chains', 'سلاسل الموافقات', 'it.user-management', '{view,edit,delete}', 53),
  ('it.user-management.approval-performance', 'it', '/it/user-management/approval-performance', 'أداء الموافقات', 'it.user-management', '{view}', 54),
  ('it.approvals', 'it', '/it/approvals', 'طلبات الموافقة', 'it.user-management', '{view,decide}', 55),
  ('it.user-management.disclosure-types', 'it', '/it/user-management/disclosure-types', 'أنواع الكشوفات', 'it.user-management', '{view,edit}', 56),
  ('it.user-management.maintenance-workshops', 'it', '/it/user-management/maintenance-workshops', 'ورش الصيانة', 'it.user-management', '{view,edit}', 57),
  ('it.database', 'it', '/it/database', 'قاعدة البيانات', null, '{view}', 58),
  ('it.database.tables', 'it', '/it/database/tables', 'الجداول والأعمدة', 'it.database', '{view}', 59),
  ('it.branches', 'it', '/it/branches', 'فروع الشركة', null, '{view,create,edit}', 60),
  ('it.sectors', 'it', '/it/sectors', 'القطاعات والمناطق', null, '{view,create,edit}', 61),
  ('it.permissions', 'it', '/it/permissions', 'قوالب الصلاحيات', null, '{view,edit}', 62),
  ('it.integrations', 'it', '/it/integrations', 'التكاملات', null, '{view}', 63),
  ('it.integrations.biometric', 'it', '/it/integrations/biometric', 'أجهزة البصمة', 'it.integrations', '{view,edit,execute}', 64),
  ('it.integrations.biometric.unmatched', 'it', '/it/integrations/biometric/unmatched', 'الأشخاص غير المطابقين', 'it.integrations', '{view}', 65),
  ('it.integrations.biometric.attendance-audit', 'it', '/it/integrations/biometric/attendance-audit', 'سجل تعديلات الحضور', 'it.integrations', '{view}', 66),
  ('it.integrations.attendance-manual', 'it', '/it/integrations/attendance-manual', 'الحضور اليدوي (تعطل البصمة)', 'it.integrations', '{view,execute}', 67),
  ('it.integrations.gps', 'it', '/it/integrations/gps', 'تتبع الشاحنات', 'it.integrations', '{view,edit,execute}', 68),
  ('it.integrations.gps-health', 'it', '/it/integrations/gps-health', 'سلامة تكامل GPS', 'it.integrations', '{view}', 69),
  ('it.integrations.hr-policy', 'it', '/it/integrations/hr-policy', 'سياسة الحضور والإجازات', 'it.integrations', '{view,edit}', 70),
  ('it.integrations.auto-deductions', 'it', '/it/integrations/auto-deductions', 'الاستقطاعات التلقائية', 'it.integrations', '{view,edit}', 71),
  ('it.integrations.advances', 'it', '/it/integrations/advances', 'السلف — الأنواع والسياسة', 'it.integrations', '{view,edit}', 72),
  ('it.integrations.live-tracking', 'it', '/it/integrations/live-tracking', 'البث المباشر — الإعدادات', 'it.integrations', '{view,edit}', 73),
  ('it.notification-policies', 'it', '/it/notification-policies', 'سياسات الإشعارات والانطلاقات', null, '{view,edit,delete}', 74),
  ('it.updates', 'it', '/it/updates', 'التحديثات والمراقبة', null, '{view,execute}', 75),
  ('it.archive', 'it', '/it/archive', 'الأرشيف', null, '{view,delete}', 76),
  ('it.central-garage-approvals', 'it', '/it/central-garage-approvals', 'موافقات تصفير خزانات الكراج', 'it.archive', '{view,decide}', 77),
  ('it.cold-archive', 'it', '/it/cold-archive', 'الأرشيف البارد', 'it.archive', '{view,create,decide,delete}', 78),
  ('it.data-retention', 'it', '/it/data-retention', 'الاحتفاظ بالبيانات', 'it.archive', '{view,edit,delete}', 79),
  ('it.console', 'it', '/it/console', 'Console — رصد الأخطاء', null, '{view}', 80),
  ('it.devops', 'it', '/it/devops', 'دليل التشغيل التقني', null, '{view}', 81),
  ('it.devops.git', 'it', '/it/devops/git', 'Git ورفع التحديثات', 'it.devops', '{view}', 82),
  ('it.devops.database', 'it', '/it/devops/database', 'قاعدة البيانات والترحيلات', 'it.devops', '{view}', 83),
  ('it.devops.tests', 'it', '/it/devops/tests', 'الاختبارات', 'it.devops', '{view}', 84),
  ('it.devops.hosting', 'it', '/it/devops/hosting', 'الاستضافة والبصمة في الإنتاج', 'it.devops', '{view}', 85),
  ('it.devops.status', 'it', '/it/devops/status', 'لوحة الحالة الحية', 'it.devops', '{view}', 86),
  ('it.platform-reset', 'it', '/it/platform-reset', 'التصفير', null, '{view,execute}', 87),
  ('it.manual-attendance', 'it', '/it/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 88),
  ('admin', 'admin', '/admin', 'الرئيسية', null, '{view}', 89),
  ('admin.reports', 'admin', '/admin/reports', 'التقارير', null, '{view}', 90),
  ('admin.announcements', 'admin', '/admin/announcements', 'التبليغات', null, '{view,create}', 91),
  ('admin.approvals', 'admin', '/admin/approvals', 'طلبات الموافقة', null, '{view,decide}', 92),
  ('admin.disbursements', 'admin', '/admin/disbursements', 'طلبات الصرف', null, '{view,decide}', 93),
  ('admin.approval-performance', 'admin', '/admin/approval-performance', 'أداء الموافقات', null, '{view}', 94),
  ('admin.procedures', 'admin', '/admin/procedures', 'الإجراءات', null, '{view,execute}', 95),
  ('admin.disclosures', 'admin', '/admin/disclosures', 'الكشوفات', null, '{view,decide}', 96),
  ('admin.company', 'admin', '/admin/company', 'بيانات الشركة', null, '{view}', 97),
  ('admin.manual-attendance', 'admin', '/admin/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 98),
  ('field-ops', 'field-ops', '/field-ops', 'الرئيسية', null, '{view}', 99),
  ('field-ops.requests', 'field-ops', '/field-ops/requests', 'طلبات فريقي', null, '{view,decide}', 100),
  ('field-ops.sectors', 'field-ops', '/field-ops/sectors', 'القواطع والمسؤولون', null, '{view}', 101),
  ('field-ops.reports', 'field-ops', '/field-ops/reports', 'التقارير', null, '{view}', 102),
  ('field-ops.notify', 'field-ops', '/field-ops/notify', 'التبليغ', null, '{view,create}', 103),
  ('field-ops.procedures', 'field-ops', '/field-ops/procedures', 'الإجراءات', null, '{view,execute}', 104),
  ('field-ops.my-requests', 'field-ops', '/field-ops/my-requests', 'طلباتي', null, '{view,create}', 105),
  ('field-ops.manual-attendance', 'field-ops', '/field-ops/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 106),
  ('admin-ops', 'admin-ops', '/admin-ops', 'الرئيسية', null, '{view}', 107),
  ('admin-ops.requests', 'admin-ops', '/admin-ops/requests', 'طلبات فريقي', null, '{view,create,decide}', 108),
  ('admin-ops.reports', 'admin-ops', '/admin-ops/reports', 'التقارير', null, '{view}', 109),
  ('admin-ops.notify', 'admin-ops', '/admin-ops/notify', 'التبليغ', null, '{view,create}', 110),
  ('admin-ops.procedures', 'admin-ops', '/admin-ops/procedures', 'الإجراءات', null, '{view,create,execute}', 111),
  ('admin-ops.disclosures', 'admin-ops', '/admin-ops/disclosures', 'الكشوفات', null, '{view,create,decide}', 112),
  ('admin-ops.contractors', 'admin-ops', '/admin-ops/contractors', 'متابعة المتعهدين والعمال', null, '{view,decide}', 113),
  ('admin-ops.my-requests', 'admin-ops', '/admin-ops/my-requests', 'طلباتي', null, '{view,create}', 114),
  ('admin-ops.manual-attendance', 'admin-ops', '/admin-ops/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 115),
  ('maintenance', 'maintenance', '/maintenance', 'الرئيسية', null, '{view}', 116),
  ('maintenance.purchases', 'maintenance', '/maintenance/purchases', 'مشتريات قطع الصيانة', null, '{view,create}', 117),
  ('maintenance.inventory', 'maintenance', '/maintenance/inventory', 'مخزون قطع الصيانة', null, '{view,create,edit}', 118),
  ('maintenance.vehicle-cases', 'maintenance', '/maintenance/vehicle-cases', 'صيانة الآليات', null, '{view,create,decide,execute}', 119),
  ('maintenance.employees', 'maintenance', '/maintenance/employees', 'الموظفون', null, '{view,edit}', 120),
  ('maintenance.requests', 'maintenance', '/maintenance/requests', 'الطلبات', null, '{view,create}', 121),
  ('maintenance.procedures', 'maintenance', '/maintenance/procedures', 'الإجراءات', null, '{view,create,execute}', 122),
  ('maintenance.archive', 'maintenance', '/maintenance/archive', 'أرشيف الصيانة', null, '{view,delete}', 123),
  ('maintenance.approvals', 'maintenance', '/maintenance/approvals', 'طلبات الموافقة', null, '{view}', 124),
  ('maintenance.manual-attendance', 'maintenance', '/maintenance/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 125),
  ('transfer-station', 'transfer-station', '/transfer-station', 'الرئيسية', null, '{view}', 126),
  ('transfer-station.weights', 'transfer-station', '/transfer-station/weights', 'الأوزان', null, '{view,create,execute}', 127),
  ('transfer-station.weights.log', 'transfer-station', '/transfer-station/weights/log', 'تسجيل الأوزان', 'transfer-station.weights', '{view,export}', 128),
  ('transfer-station.saksat', 'transfer-station', '/transfer-station/saksat', 'السكسات والنسافات الخارجة', null, '{view,create,export}', 129),
  ('transfer-station.carrier', 'transfer-station', '/transfer-station/carrier', 'ناقلات الحاويات المكبسية', null, '{view,create,export}', 130),
  ('transfer-station.vehicle-movements', 'transfer-station', '/transfer-station/vehicle-movements', 'حركة آليات المواقع', null, '{view,execute}', 131),
  ('transfer-station.employees', 'transfer-station', '/transfer-station/employees', 'الموظفون', null, '{view,edit}', 132),
  ('transfer-station.requests', 'transfer-station', '/transfer-station/requests', 'الطلبات', null, '{view,create}', 133),
  ('transfer-station.procedures', 'transfer-station', '/transfer-station/procedures', 'الإجراءات', null, '{view,create,execute}', 134),
  ('transfer-station.disclosures', 'transfer-station', '/transfer-station/disclosures', 'الكشوفات', null, '{view,create}', 135),
  ('transfer-station.fines', 'transfer-station', '/transfer-station/fines', 'الغرامات', null, '{view,create}', 136),
  ('transfer-station.archive', 'transfer-station', '/transfer-station/archive', 'أرشيف المحطة', null, '{view,delete}', 137),
  ('transfer-station.approvals', 'transfer-station', '/transfer-station/approvals', 'طلبات الموافقة', null, '{view}', 138),
  ('transfer-station.manual-attendance', 'transfer-station', '/transfer-station/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 139),
  ('executive', 'executive', '/executive', 'الرئيسية', null, '{view}', 140),
  ('executive.reports', 'executive', '/executive/reports', 'التقارير', null, '{view,export}', 141),
  ('executive.announcements', 'executive', '/executive/announcements', 'التبليغات', null, '{view,create}', 142),
  ('executive.approvals', 'executive', '/executive/approvals', 'طلبات الموافقة', null, '{view,decide}', 143),
  ('executive.procedures', 'executive', '/executive/procedures', 'الإجراءات', null, '{view,execute}', 144),
  ('executive.receivables', 'executive', '/executive/receivables', 'مستحقات الشركة', null, '{view,create,edit,execute}', 145),
  ('executive.gps-payments', 'executive', '/executive/gps-payments', 'تسديد مستحقات GPS', null, '{view,create,edit}', 146),
  ('executive.rewards', 'executive', '/executive/rewards', 'المكافآت', null, '{view,create}', 147),
  ('executive.letters', 'executive', '/executive/letters', 'كتب الشكر والتنبيه', null, '{view,create}', 148),
  ('executive.events', 'executive', '/executive/events', 'فعاليات الشركة', null, '{view,create}', 149),
  ('executive.behavior', 'executive', '/executive/behavior', 'تقارير سلوك الموظفين', null, '{view,export}', 150),
  ('executive.stop-hotspots', 'executive', '/executive/stop-hotspots', 'خريطة النفايات (بقع التوقف)', null, '{view}', 151),
  ('executive.attendance-edits', 'executive', '/executive/attendance-edits', 'تعديلات الحضور', null, '{view}', 152),
  ('executive.manual-attendance', 'executive', '/executive/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 153),
  ('deputy', 'deputy', '/deputy', 'الرئيسية', null, '{view}', 154),
  ('deputy.reports', 'deputy', '/deputy/reports', 'التقارير', null, '{view,export}', 155),
  ('deputy.announcements', 'deputy', '/deputy/announcements', 'التبليغات', null, '{view,create}', 156),
  ('deputy.statements', 'deputy', '/deputy/statements', 'الكشوفات', null, '{view,decide}', 157),
  ('deputy.deductions', 'deputy', '/deputy/deductions', 'مراجعة الاستقطاعات', null, '{view,decide,edit}', 158),
  ('deputy.rented-tax', 'deputy', '/deputy/rented-tax', 'ضريبة الآليات المؤجرة', null, '{view,edit}', 159),
  ('deputy.rented-vehicles', 'deputy', '/deputy/rented-vehicles', 'الآليات المؤجرة', null, '{view,edit,decide}', 160),
  ('deputy.overtime', 'deputy', '/deputy/overtime', 'الساعات الإضافية المدفوعة', null, '{view,decide,edit}', 161),
  ('deputy.attendance-edits', 'deputy', '/deputy/attendance-edits', 'تعديلات الحضور', null, '{view,create,execute}', 162),
  ('deputy.sector-supplies', 'deputy', '/deputy/sector-supplies', 'كتب مستلزمات القواطع', null, '{view,decide}', 163),
  ('deputy.station-folders', 'deputy', '/deputy/station-folders', 'فولدرات المحطة', null, '{view}', 164),
  ('deputy.data-analysis', 'deputy', '/deputy/data-analysis', 'تحليل البيانات', null, '{view}', 165),
  ('deputy.rewards', 'deputy', '/deputy/rewards', 'المكافآت', null, '{view,create}', 166),
  ('deputy.letters', 'deputy', '/deputy/letters', 'كتب الشكر والتنبيه', null, '{view,create}', 167),
  ('deputy.approvals', 'deputy', '/deputy/approvals', 'طلبات الموافقة', null, '{view,decide}', 168),
  ('deputy.procedures', 'deputy', '/deputy/procedures', 'الإجراءات', null, '{view,execute}', 169),
  ('deputy.behavior', 'deputy', '/deputy/behavior', 'تقارير سلوك الموظفين', null, '{view,export}', 170),
  ('deputy.stop-hotspots', 'deputy', '/deputy/stop-hotspots', 'خريطة النفايات (بقع التوقف)', null, '{view}', 171),
  ('deputy.manual-attendance', 'deputy', '/deputy/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 172),
  ('ops-room', 'ops-room', '/ops-room', 'الرئيسية', null, '{view}', 173),
  ('ops-room.operations-data', 'ops-room', '/ops-room/operations-data', 'بيانات وتقارير العمليات', null, '{view,edit,export}', 174),
  ('ops-room.station-daily', 'ops-room', '/ops-room/station-daily', 'التقرير اليومي للمحطة', null, '{view,create,export}', 175),
  ('ops-room.station-fleet', 'ops-room', '/ops-room/station-fleet', 'أسطول المحطة التحويلية', null, '{view,create,edit}', 176),
  ('ops-room.station-outbound', 'ops-room', '/ops-room/station-outbound', 'متابعة خروج آليات المحطة', null, '{view,execute}', 177),
  ('ops-room.vehicles-database', 'ops-room', '/ops-room/vehicles-database', 'قاعدة بيانات الآليات', null, '{view,create,edit,export}', 178),
  ('ops-room.vehicles-archive', 'ops-room', '/ops-room/vehicles-archive', 'أرشيف الآليات', null, '{view,delete}', 179),
  ('ops-room.gps', 'ops-room', '/ops-room/gps', 'بيانات أجهزة GPS', null, '{view,edit,execute,export}', 180),
  ('ops-room.gbs-containers', 'ops-room', '/ops-room/gbs-containers', 'مواقع الحاويات', null, '{view,edit}', 181),
  ('ops-room.attendance', 'ops-room', '/ops-room/attendance', 'الحضوريات', null, '{view,edit,decide,export}', 182),
  ('ops-room.rented-attendance', 'ops-room', '/ops-room/rented-attendance', 'حضوريات الآليات المؤجرة', null, '{view,edit,decide,export}', 183),
  ('ops-room.store', 'ops-room', '/ops-room/store', 'المخزن', null, '{view,create,edit,execute}', 184),
  ('ops-room.campaigns', 'ops-room', '/ops-room/campaigns', 'متابعة الحملات', null, '{view,create,export}', 185),
  ('ops-room.citizen-complaints', 'ops-room', '/ops-room/citizen-complaints', 'استقبال الشكاوى', null, '{view,execute,delete}', 186),
  ('ops-room.disclosures', 'ops-room', '/ops-room/disclosures', 'الكشوفات', null, '{view,create,decide}', 187),
  ('ops-room.advances', 'ops-room', '/ops-room/advances', 'السلف', null, '{view,create}', 188),
  ('ops-room.contractor-headcounts', 'ops-room', '/ops-room/contractor-headcounts', 'حضوريات العمال', null, '{view,decide}', 189),
  ('ops-room.contractor-proofs', 'ops-room', '/ops-room/contractor-proofs', 'إثباتات تواجد المتعهدين', null, '{view}', 190),
  ('ops-room.leaves', 'ops-room', '/ops-room/leaves', 'طلبات الإجازة', null, '{view,decide}', 191),
  ('ops-room.live-tracking', 'ops-room', '/ops-room/live-tracking', 'البث المباشر', null, '{view}', 192),
  ('ops-room.live-tracking.data', 'ops-room', '/ops-room/live-tracking/data', 'بيانات البث المباشر', null, '{view}', 193),
  ('ops-room.waste-map', 'ops-room', '/ops-room/waste-map', 'خريطة النفايات (بقع التوقف)', null, '{view,export}', 194),
  ('ops-room.map-planning', 'ops-room', '/ops-room/map-planning', 'محرّر الخريطة', null, '{view}', 195),
  ('ops-room.map-planning.table', 'ops-room', '/ops-room/map-planning/table', 'جدول الأزقة', 'ops-room.map-planning', '{view}', 196),
  ('ops-room.map-planning.visits', 'ops-room', '/ops-room/map-planning/visits', 'زيارات الأزقة', 'ops-room.map-planning', '{view}', 197),
  ('ops-room.map-planning.coverage', 'ops-room', '/ops-room/map-planning/coverage', 'تغطية الأزقة', 'ops-room.map-planning', '{view}', 198),
  ('ops-room.map-planning.vehicle-visits', 'ops-room', '/ops-room/map-planning/vehicle-visits', 'زيارات الآليات', 'ops-room.map-planning', '{view}', 199),
  ('ops-room.map-planning.grouped-report', 'ops-room', '/ops-room/map-planning/grouped-report', 'الأزقة المزارة (المعتمد)', 'ops-room.map-planning', '{view}', 200),
  ('ops-room.map-planning.import', 'ops-room', '/ops-room/map-planning/import', 'استيراد الخريطة', 'ops-room.map-planning', '{view}', 201),
  ('ops-room.approvals', 'ops-room', '/ops-room/approvals', 'طلبات الموافقة', null, '{view}', 202),
  ('ops-room.manual-attendance', 'ops-room', '/ops-room/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 203),
  ('ops-room-manager', 'ops-room-manager', '/ops-room-manager', 'الرئيسية', null, '{view}', 204),
  ('ops-room-manager.approvals', 'ops-room-manager', '/ops-room-manager/approvals', 'طلبات الموافقة', null, '{view,decide,export}', 205),
  ('ops-room-manager.fuel-reports', 'ops-room-manager', '/ops-room-manager/fuel-reports', 'تقارير الوقود', null, '{view,export}', 206),
  ('ops-room-manager.manual-attendance', 'ops-room-manager', '/ops-room-manager/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 207),
  ('complaints', 'complaints', '/complaints', 'الرئيسية', null, '{view}', 208),
  ('complaints.karrada-sector', 'complaints', '/complaints/karrada-sector', 'قاطع الكرادة', null, '{view,create,edit}', 209),
  ('complaints.zaafaraniya-sector', 'complaints', '/complaints/zaafaraniya-sector', 'قاطع الزعفرانية', null, '{view,create,edit}', 210),
  ('complaints.assignment', 'complaints', '/complaints/assignment', 'فرز وإسناد الشكاوى', null, '{view,create,edit}', 211),
  ('complaints.processing', 'complaints', '/complaints/processing', 'معالجة الشكاوى', null, '{view,decide,execute}', 212),
  ('complaints.templates', 'complaints', '/complaints/templates', 'القوالب', null, '{view,edit}', 213),
  ('complaints.data', 'complaints', '/complaints/data', 'بيانات الشكاوى', null, '{view,export}', 214),
  ('complaints.database', 'complaints', '/complaints/database', 'قاعدة بيانات الشكاوى', null, '{view,export}', 215),
  ('complaints.pages-contact-settings', 'complaints', '/complaints/pages-contact-settings', 'إعدادات الصفحات والتواصل', null, '{view,edit}', 216),
  ('complaints.archive', 'complaints', '/complaints/archive', 'أرشيف الشكاوى', null, '{view,execute,delete}', 217),
  ('complaints.technical-support', 'complaints', '/complaints/technical-support', 'الدعم الفني', null, '{view,create}', 218),
  ('complaints.guidance', 'complaints', '/complaints/guidance', 'دليل موظف الشكاوى', null, '{view}', 219),
  ('complaints.approvals', 'complaints', '/complaints/approvals', 'طلبات الموافقة', null, '{view}', 220),
  ('complaints.manual-attendance', 'complaints', '/complaints/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 221),
  ('media', 'media', '/media', 'الرئيسية', null, '{view}', 222),
  ('media.karrada-sector', 'media', '/media/karrada-sector', 'قاطع الكرادة', null, '{view,create}', 223),
  ('media.zaafaraniya-sector', 'media', '/media/zaafaraniya-sector', 'الزعفرانية', null, '{view,create}', 224),
  ('media.zaafaraniya-folder', 'media', '/media/zaafaraniya-folder', 'فولدر الزعفرانية', null, '{view,create,export}', 225),
  ('media.karrada-folder', 'media', '/media/karrada-folder', 'فولدر الكرادة', null, '{view,create,export}', 226),
  ('media.design-templates', 'media', '/media/design-templates', 'قوالب التصميم', null, '{view,create,edit,delete}', 227),
  ('media.designs', 'media', '/media/designs', 'التصاميم', null, '{view}', 228),
  ('media.archive', 'media', '/media/archive', 'الأرشيف', null, '{view,delete}', 229),
  ('media.approvals', 'media', '/media/approvals', 'طلبات الموافقة', null, '{view}', 230),
  ('media.manual-attendance', 'media', '/media/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 231),
  ('central-garage', 'central-garage', '/central-garage', 'الرئيسية', null, '{view}', 232),
  ('central-garage.drivers-dispatch', 'central-garage', '/central-garage/drivers-dispatch', 'انطلاقية السائقين', null, '{view,create,execute}', 233),
  ('central-garage.maintenance-coordination', 'central-garage', '/central-garage/maintenance-coordination', 'تنسيق حركات الصيانة', null, '{view,create,decide,execute}', 234),
  ('central-garage.vehicles-database', 'central-garage', '/central-garage/vehicles-database', 'قاعدة بيانات الآليات', null, '{view,create,edit}', 235),
  ('central-garage.fuel', 'central-garage', '/central-garage/fuel', 'الوقود', null, '{view,create}', 236),
  ('central-garage.fuel.gas-oil', 'central-garage', '/central-garage/fuel/gas-oil', 'الكاز', 'central-garage.fuel', '{view,create}', 237),
  ('central-garage.fuel.hydraulic', 'central-garage', '/central-garage/fuel/hydraulic', 'الهيدروليك', 'central-garage.fuel', '{view,create}', 238),
  ('central-garage.fuel.grease', 'central-garage', '/central-garage/fuel/grease', 'الدهن', 'central-garage.fuel', '{view,create}', 239),
  ('central-garage.fuel.c-oil', 'central-garage', '/central-garage/fuel/c-oil', 'C-Oil', 'central-garage.fuel', '{view,create}', 240),
  ('central-garage.employees', 'central-garage', '/central-garage/employees', 'الموظفون', null, '{view,edit}', 241),
  ('central-garage.requests', 'central-garage', '/central-garage/requests', 'الطلبات', null, '{view,create}', 242),
  ('central-garage.procedures', 'central-garage', '/central-garage/procedures', 'الإجراءات', null, '{view,create,execute}', 243),
  ('central-garage.disclosures', 'central-garage', '/central-garage/disclosures', 'الكشوفات', null, '{view,create}', 244),
  ('central-garage.reports', 'central-garage', '/central-garage/reports', 'تقارير الكراج', null, '{view,export}', 245),
  ('central-garage.archive', 'central-garage', '/central-garage/archive', 'الأرشيف', null, '{view,delete}', 246),
  ('central-garage.approvals', 'central-garage', '/central-garage/approvals', 'طلبات الموافقة', null, '{view}', 247),
  ('central-garage.manual-attendance', 'central-garage', '/central-garage/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 248),
  ('follow-up', 'follow-up', '/follow-up', 'الرئيسية', null, '{view}', 249),
  ('follow-up.containers', 'follow-up', '/follow-up/containers', 'متابعة الحاويات', null, '{view,edit}', 250),
  ('follow-up.workers', 'follow-up', '/follow-up/workers', 'متابعة العمال', null, '{view,edit}', 251),
  ('follow-up.approvals', 'follow-up', '/follow-up/approvals', 'طلبات الموافقة', null, '{view}', 252),
  ('follow-up.manual-attendance', 'follow-up', '/follow-up/manual-attendance', 'الحضور اليدوي', null, '{view,create}', 253)
on conflict (key) do update set portal = excluded.portal, path = excluded.path, label = excluded.label, parent_key = excluded.parent_key, actions = excluded.actions, sort = excluded.sort;
-- لا تُحذف الوحدات الأخرى أو قواعدها أثناء تحديث الكتالوج.
insert into public.permission_portal_roles (portal, role) values
  ('employee', 'employee'),
  ('hr', 'hr_officer'),
  ('manager', 'department_manager'),
  ('finance', 'finance_officer'),
  ('it', 'it_admin'),
  ('admin', 'super_admin'),
  ('field-ops', 'field_ops'),
  ('admin-ops', 'admin_ops'),
  ('maintenance', 'maintenance'),
  ('transfer-station', 'transfer_station'),
  ('executive', 'executive_director'),
  ('deputy', 'deputy_director'),
  ('ops-room', 'ops_room'),
  ('ops-room-manager', 'ops_room_manager'),
  ('complaints', 'complaints_officer'),
  ('media', 'media_officer'),
  ('central-garage', 'central_garage_officer'),
  ('follow-up', 'follow_up')
on conflict (portal) do update set role = excluded.role;
-- <<catalog/>>

-- <<bindings>>  (مولَّد — لا يُحرَّر يدوياً: npx vite-node scripts/gen-permission-catalog.ts)
delete from public.permission_write_bindings;
insert into public.permission_write_bindings (fn, unit_key, action) values
  ('hr_employee_create', 'hr.employees', 'create'),
  ('hr_employee_terminate', 'hr.recruitment', 'execute'),
  ('hire_request_complete', 'hr.hire-requests', 'execute'),
  ('attendance_edit_hr_apply', 'hr.attendance-edits', 'decide'),
  ('platform_reset_request', 'it.platform-reset', 'execute'),
  ('platform_reset_cancel', 'it.platform-reset', 'execute'),
  ('supply_request_deliver', 'ops-room.store', 'execute'),
  ('advance_request_create', 'ops-room.advances', 'create'),
  ('ops_attendance_confirm', 'ops-room.attendance', 'decide'),
  ('ops_contractor_month_approve', 'ops-room.contractor-headcounts', 'decide'),
  ('advance_deliver', 'finance.advances', 'execute'),
  ('advance_settle_cash', 'finance.advances', 'execute'),
  ('finance_payroll_approve', 'finance.payroll', 'decide'),
  ('finance_payroll_adjust', 'finance.payroll', 'edit'),
  ('finance_payroll_reconcile', 'finance.payroll', 'execute'),
  ('finance_treasury_confirm', 'finance.budget', 'decide'),
  ('finance_contractor_wages_close', 'finance.contractor-wages', 'decide'),
  ('disbursement_decide', 'admin.disbursements', 'decide'),
  ('disbursement_pay', 'finance.disbursements', 'execute'),
  ('disbursement_resubmit', 'finance.disbursements', 'create'),
  ('attendance_manual_activate', 'it.integrations.attendance-manual', 'execute'),
  ('attendance_manual_deactivate', 'it.integrations.attendance-manual', 'execute'),
  ('cold_archive_package_create', 'it.cold-archive', 'create'),
  ('cold_archive_purge_request', 'it.cold-archive', 'delete'),
  ('cold_archive_purge_approve', 'it.cold-archive', 'decide'),
  ('cold_archive_purge_confirm', 'it.cold-archive', 'delete'),
  ('it_deduction_exemption_add', 'it.integrations.auto-deductions', 'edit'),
  ('garage_decide_tank_zero', 'it.central-garage-approvals', 'decide'),
  ('complaint_approve_report', 'complaints.processing', 'decide'),
  ('complaint_create_item_from_inbox', 'complaints.assignment', 'create'),
  ('complaint_batch_create_items_from_inbox', 'complaints.assignment', 'create'),
  ('complaint_start_assignment_ticket', 'manager.complaints', 'execute'),
  ('complaint_complete_assignment_ticket', 'manager.complaints', 'execute'),
  ('sector_confirm_vehicle_arrival', 'manager.vehicle-trips', 'execute'),
  ('sector_confirm_vehicle_site_return', 'manager.vehicle-trips', 'execute'),
  ('sector_submit_breakdown', 'manager.breakdown', 'create'),
  ('sector_support_request_create', 'manager.support', 'create'),
  ('garage_record_departure', 'central-garage.drivers-dispatch', 'execute'),
  ('garage_record_return', 'central-garage.drivers-dispatch', 'execute'),
  ('garage_record_shift_departure', 'central-garage.drivers-dispatch', 'execute'),
  ('garage_decide_maintenance_dispatch', 'central-garage.maintenance-coordination', 'decide'),
  ('station_confirm_vehicle_arrival', 'transfer-station.vehicle-movements', 'execute'),
  ('station_record_exit', 'transfer-station.vehicle-movements', 'execute'),
  ('maintenance_approve_readiness', 'maintenance.vehicle-cases', 'decide'),
  ('maintenance_complete_case', 'maintenance.vehicle-cases', 'execute'),
  ('maintenance_confirm_arrival', 'maintenance.vehicle-cases', 'execute'),
  ('maintenance_inventory_create', 'maintenance.inventory', 'create'),
  ('maintenance_purchase_create', 'maintenance.purchases', 'create'),
  ('media_template_create', 'media.design-templates', 'create'),
  ('rented_attendance_set_day', 'ops-room.rented-attendance', 'edit'),
  ('rented_discharge_save', 'ops-room.rented-attendance', 'edit'),
  ('rented_month_submit', 'ops-room.rented-attendance', 'decide'),
  ('rented_tax_save', 'deputy.rented-vehicles', 'edit'),
  ('rented_tax_clear', 'deputy.rented-vehicles', 'edit'),
  ('rented_month_decide_deputy', 'deputy.rented-vehicles', 'decide'),
  ('rented_salary_save', 'finance.rented-salaries', 'edit'),
  ('rented_month_pay', 'finance.rented-salaries', 'execute'),
  ('rented_rates_save', 'finance.rented-salaries', 'edit'),
  ('rented_vehicle_rate_save', 'finance.rented-salaries', 'edit'),
  ('rented_vehicle_rate_clear', 'finance.rented-salaries', 'edit'),
  ('rented_daily_rate_save', 'finance.rented-rates', 'edit'),
  ('rented_daily_rate_clear', 'finance.rented-rates', 'edit'),
  ('rented_day_units_set', 'ops-room.rented-attendance', 'edit'),
  ('rented_day_units_release', 'ops-room.rented-attendance', 'edit'),
  ('rented_sync_station_range', 'ops-room.rented-attendance', 'edit');
-- <<bindings/>>

-- ── 840-B-C: كتالوج الاحتفاظ (وصف الجدول تحدّث — لا جدول جديد) ──
create or replace function app.data_retention_catalog_rented_only() returns table(
  data_key text, portal_key text, label text, description text, table_name text,
  time_column text, keep_where text, safety_lock text, deletable boolean,
  default_months integer, default_export_required boolean
)
language sql immutable as $$
  select 'rented_attendance_days', 'ops',
    'أيام حضور الآليات المؤجرة',
    'صف لكل سائق × آلية × يوم: حاضر/غائب، عدد الانطلاقات، الطن المفّرغ، وتعديل يدوي بسبب.',
    'rented_attendance_days', null::text, null::text,
    'سجل حضور ومالي محمي — يُخصم على أساسه من الرواتب، ولا يُحذف زمنياً', false, 0, false
  union all select 'rented_vehicle_discharge_settings', 'ops',
    'إعدادات تفريغ الآليات المؤجرة',
    'طن التفريغة والطن المطلوب شهرياً لكل آلية مؤجرة (أساس حساب عدد الذهاب).',
    'rented_vehicle_discharge_settings', null::text, null::text,
    'إعدادات مرجعية محمية — تغييرها يغيّر حساب المستحقات', false, 0, false
  union all select 'rented_vehicle_taxes', 'finance',
    'ضريبة الآليات المؤجرة (لكل آلية)',
    'مبلغ ثابت أو نسبة يقرّها معاون المدير المفوض لكل آلية، مع السبب.',
    'rented_vehicle_taxes', null::text, null::text,
    'قرار مالي محمي — يُخصم من مستحق السائق', false, 0, false
  union all select 'rented_driver_salaries', 'finance',
    'رواتب سائقي الآليات المؤجرة',
    'أجر شهري أو يومي أو بالشحنة أو بالوردية لكل سائق × آلية × شهر، ومن حدّده ومتى.',
    'rented_driver_salaries', null::text, null::text,
    'سجل مالي محمي — أساس الصرف', false, 0, false
  union all select 'rented_attendance_months', 'finance',
    'حالة اعتماد شهري الآليات المؤجرة',
    'مراحل الشهر: مسودة ← اعتماد المعاون ← دفع المالية، ومن قرّر ومتى وبأي ملاحظة.',
    'rented_attendance_months', null::text, null::text,
    'سجل قرارات مالي محمي — لا يُعاد فتح شهر مدفوع', false, 0, false
  union all select 'rented_attendance_audit', 'finance',
    'تدقيق حضوريات الآليات المؤجرة',
    'كل تعديل على يوم أو ضريبة أو إعداد تفريغ أو راتب: القيمة قبل وبعد والسبب والمُعدِّل.',
    'rented_attendance_audit', null::text, null::text,
    'سجل تدقيق محمي — لا يُحذف ولا يُعدَّل', false, 0, false
  union all select 'rented_vehicle_daily_rates', 'finance',
    'الأجر اليومي لكل آلية مؤجرة',
    'أجر اليوم الواحد لكل آلية بتاريخ سريانه — سطر لكل (آلية، تاريخ)، فلا يطمس سعرٌ جديد أجر الشهر الماضي.',
    'rented_vehicle_daily_rates', null::text, null::text,
    'سجل مالي محمي — أساس احتساب الكشوف، ولا يُحذف زمنياً', false, 0, false
  union all select 'rented_shipment_rates', 'finance',
    'أسعار الشحنة والوردية للآليات المؤجرة',
    'سعر الشحنة والوردية والإضافية والمجاني والأرضية، بتاريخ سريان — تغييره يغيّر مستحقات كل شهر لاحق.',
    'rented_shipment_rates', null::text, null::text,
    'مرجع مالي محمي — تعديله بأثر رجعي يغيّر رواتب شهرية كاملة', false, 0, false
  union all select 'rented_vehicle_rate_overrides', 'finance',
    'سعر الآلية المؤجرة الخاص وأجرها اليومي',
    'سعر خاص لآلية واحدة يتقدّم على السعر العام، وأجرها اليومي (840) بتاريخ سريان؛ الحقل الفارغ يعني اتباع السعر العام.',
    'rented_vehicle_rate_overrides', null::text, null::text,
    'مرجع مالي محمي — يغيّر مستحق آلية بعينها', false, 0, false
$$;
revoke all on function app.data_retention_catalog_rented_only() from public, anon, authenticated;

-- ── 840-B-D: فحص ذاتي ──
do $check$ declare v_n int; v_bad text;
begin
  if not exists (select 1 from app.data_retention_catalog_rented_only() c
                  where c.data_key = 'rented_vehicle_daily_rates' and c.deletable = false) then
    raise exception 'RENTED_DAILY_GUARD: جدول الأجر اليومي غير مدرج في كتالوج الاحتفاظ';
  end if;

  select count(*) into v_n from unnest(app.guarded_write_functions()) g(fn) where g.fn like 'rented\_%';
  if v_n <> 16 then
    raise exception 'RENTED_DAILY_GUARD: حرس الكتابة يحوي % دوال rented_* بدل 16', v_n;
  end if;

  select string_agg(g.fn, ', ') into v_bad
    from unnest(app.guarded_write_functions()) g(fn)
   where g.fn like 'rented\_%'
     and not exists (select 1 from public.permission_write_bindings b where b.fn = g.fn);
  if v_bad is not null then
    raise exception 'RENTED_DAILY_GUARD: دوال بلا ربط: %', v_bad;
  end if;

  if not exists (select 1 from public.permission_units where key = 'finance.rented-rates') then
    raise exception 'RENTED_DAILY_GUARD: وحدة finance.rented-rates غير مسجَّلة في الكتالوج';
  end if;
  if not exists (select 1 from public.permission_units where key = 'finance.rented-rates' and 'edit' = any (actions)) then
    raise exception 'RENTED_DAILY_GUARD: الوحدة finance.rented-rates بلا إجراء edit';
  end if;

  select string_agg(b.fn, ', ') into v_bad
    from public.permission_write_bindings b
   where not exists (select 1 from public.permission_units u where u.key = b.unit_key and b.action = any (u.actions));
  if v_bad is not null then
    raise exception 'RENTED_DAILY_GUARD: ربط بإجراء غير متاح: %', v_bad;
  end if;
end $check$;

commit;
