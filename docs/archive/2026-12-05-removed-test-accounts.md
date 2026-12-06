# حذف ١٣ حساباً تجريبياً — 2026-12-05

بإذن المستخدم: «حذف حسابات التجربة فقط وإبقاء الحقيقية».

## ما حُذف

| # | البريد | الموظف | الدور | أيام حضور |
|---|---|---|---|---|
| ١ | admops@akram.iq | ADO-TEST-1 مسؤول إداري عمليات | admin_ops | ٠ |
| ٢ | comp@akram.iq | CMP-TEST-1 موظف شكاوى | complaints_officer | ٠ |
| ٣ | exec@akram.iq | EMP-EXEC-1 مدير تنفيذي | executive_director | ٠ |
| ٤ | field@akram.iq | FLD-TEST-1 مسؤول عمليات ميدانية | field_ops | ٠ |
| ٥ | fin@akram.iq | FIN-TEST-1 موظف مالية | finance_officer | ٠ |
| ٦ | follow@akram.iq | FLW-TEST-1 موظف متابعة | follow_up | ٠ |
| ٧ | hr@akram.iq | HR-TEST-1 موظف موارد بشرية | hr_officer | ٠ |
| ٨ | lvn@akram.iq | OPS-LVN-1 lvn | ops_room | ٠ |
| ٩ | ops2@akram.iq | OPS-TEST-2 علي حسن | ops_room | ٠ |
| ١٠ | media@akram.iq | MED-TEST-1 موظف إعلام | media_officer | ٠ |
| ١١ | ops3@akram.iq | OPS-TEST-3 حسين كاظم | ops_room | ٠ |
| ١٢ | garage@akram.iq | GRG-TEST-1 موظف الكراج المركزي | central_garage_officer | ٠ |
| ١٣ | emp@akram.iq | EMP-TEST-1 عامل | employee | **٢٩** |

## ما بقي

٩ حسابات: karar (admin@) · jasem@ · baqir@ · nn@ · imad@ · ms1@ · siaf@ · ss@ · adm@

## الأرشفة

كل صف محذوف (المستخدم + الموظف + الأدوار + أيام الحضور + إسنادات الشفت)
محفوظ كاملاً في الجدول `public.removed_accounts_archive`
مع `context.reason` و`dumped_at`. أُضيفت سجلات المتعهد في `context` كذلك.

## نقل الملكية بدل المسح

٨ سجلات كانت ستمنع الحذف بسبب قيود مرجعية. نُقلت ملكيتها إلى karar
بدل مسحها:

| الجدول | العدد |
|---|---|
| contractor_audit_log.actor_id | ٢ |
| garage_tanks.created_by | ١ |
| garage_driver_assignments.assigned_by | ١ |
| garage_vehicles.created_by | ١ |
| garage_vehicle_shift_assignments.created_by | ١ |
| media_design_templates.created_by | ١ |
| contractor_daily_counts.entered_by | ١ |

## ما مُسح فعلياً (بإذن منفصل)

سجلات المتعهد التجريبي لـemp@akram.iq — كلها مؤرشفة أولاً:
contractor_profiles (١) · station_external_drivers (١) ·
contractor_daily_counts (٤) · contractor_checkins (١) · contractor_rates (١)

## الأثر

| | قبل | بعد |
|---|---|---|
| حسابات الدخول | ٢٢ | **٩** |
| الأدوار | ٧٠ | **٥٧** |
| الموظفون | ٢٤ | **٢٤** (لم يتغيّر — الربط SET NULL) |
| ملفات رواتب معرَّفة | ٣ | **٣** |
| أيام الحضور | ٥٩ | **٥٩** |
