# سجل النشر إلى الإنتاج — الجولات ١–٨

**التاريخ:** 2026-11-20 · **المشروع:** `rzpitdsuwgprzfvrlkdn` · **الفرع:** `arena/0065458d-akaram-pwa` (من `0f16d60`)

## ① النطاق المعتمَد

وافق المستخدم على البنود ①–④ وبقاء البند ⑤ مطفأً:

| # | البند | الحالة |
|---|-------|--------|
| ① | دمج الفرع في `port-00134` | نُفِّذ عبر طلب دمج |
| ② | تطبيق الترحيلات التسعة على قاعدة الإنتاج | ✅ 9/9 مطبَّقة |
| ③ | نشر الدالة الحدّية `staff-login` | ✅ v13 → v14 |
| ④ | نشر الواجهة (تلقائي مع الدمج) | `.github/workflows/deploy.yml` |
| ⑤ | إبقاء فرض حد الجلسات مطفأً | ✅ `enforce_on = 0` |

الترتيب المنفَّذ: **قاعدة البيانات ← الدالة الحدّية ← الواجهة**، لأن أي دفع إلى `port-00134` ينشر الواجهة فوراً
(`deploy.yml` بلا مُرشِّح مسارات)، فلا يجوز أن تصل واجهة تستدعي دوالاً غير موجودة.

## ② الترحيلات التسعة — من الملف إلى نسخة الإنتاج

| # | ملف المستودع | نسخة `schema_migrations` | التحقق بعد التطبيق |
|---|--------------|--------------------------|--------------------|
| 1 | `20261120120000_session_security_core.sql` | `20261120171034 session_security_core_r1` | `security_events` · `account_session_policy` · `app.require_it_admin` · `security_events_list` موجودة |
| 2 | `20261120130000_sensitive_roles_policy.sql` | `20261120171251 sensitive_roles_policy_r1` | 9 أدوار (9 نشطة) · الحارس يقرأ الجدول · `app.set_user_role` مُرقَّع |
| 3 | `20261120140000_role_grants_it_only.sql` | `20261120171302 role_grants_it_only_r1` | شرط `hr_officer` أُزيل · مسار `app.role_grant_approved` باقٍ |
| 4 | `20261120150000_session_devices.sql` | `20261120171314 session_devices_r1` | 7 دوال جلسات موجودة وقواعد الوصول صحيحة |
| 5 | `20261120160000_sensitive_device_code.sql` | `20261120171328 sensitive_device_code_r1` | `device_switch_codes` + رموز الأجهزة الحساسة |
| 6 | `20261120170000_support_tickets.sql` | `20261120171341 support_tickets_r1` | الجدول فارغ (0) · الحاوية `support-attachments` · سياستان على `storage.objects` |
| 7 | `20261120180000_account_page_levels.sql` | `20261120171356 account_page_levels_r1` | `app.can` صار يحترم السقف (`app.level_permits`) |
| 8 | `20261120190000_security_timeline.sql` | `20261120171409 security_timeline_r1` | `it_security_timeline` + `it_security_overview` |
| 9 | `20261120200000_round8_hardening.sql` | `20261120171419 round8_hardening_r1` | الجداول الأربعة: `authenticated:SELECT` فقط · `anon` بلا قراءة |

الإجمالي بعد النشر: **433 ترحيلة** (424 قبلها + 9)، ولا نسخة مكرّرة.

### اكتشاف أثناء النشر — تعارض المرساة (أُصلح قبل التطبيق)

الترحيلة ② تُرقّع نص `app.set_user_role` بمرساة نصية. المرساة الأصلية كانت تضم سطر تعليق
(`-- V-36: …`) + سطر الشرط. قاعدة الإنتاج كانت قد طُبِّقت عليها الترحيلات السابقة بمسار **يجرّد
تعليقات SQL**، فنص الدالة في الإنتاج يخلو من سطر التعليق ⇒ المرساة تُطابق **صفر مرة** وترفع الاستثناء
`SENSITIVE_ROLES_PRECHECK: مرساة الترقيع غير موجودة مرة واحدة بالضبط`، فيُلغى التطبيق بالكامل.

- الإصلاح (التزام `84fb1f7`): المرساة صارت **سطر الشرط وحده** — وهو يظهر مرة واحدة بالضبط في النسختين
  (الإنتاج بلا تعليقات: `p_role_line_span = 80`، والمستودع بتعليقات).
- إثبات محلي: إعادة بناء كاملة `OK applied=420`، **ومحاكاة إنتاج** (دالة أُعيد إنشاؤها بلا تعليقات ثم
  تطبيق الترحيلات ② و③ مجرّدة التعليقات) نجحت، ثم 8/9 حزم DB ناجحة والحزمة التاسعة
  (`sensitive-role-approval`) بفشلها القائم سابقاً نفسه `GARAGE_UNAUTHENTICATED` المطابق للأساس `0f16d60`.

## ③ التحقق بعد التطبيق (قراءة فقط على الإنتاج)

**الحالة العامة**

| المقياس | القيمة |
|---------|--------|
| ترحيلات | 433 |
| صفوف `account_session_policy` | 0 · المفروضة (`enforce`) = **0** |
| `sensitive_roles` | 9 صفوف · 9 نشطة |
| `permission_units` | 241 (بلا تغيير) |
| `user_roles` | 54 (بلا تغيير — لم تُكتب أي بيانات) |
| `security_events` / `support_tickets` / `device_switch_codes` / `account_page_levels` | 0 / 0 / 0 / 0 |

**مصفوفة تنفيذ الدوال (27 دالة جديدة/مُعدَّلة)**

| الفئة | الدوال | `anon` | `authenticated` | `service_role` |
|-------|--------|--------|-----------------|----------------|
| ذاتية فقط | `my_sessions` · `session_end` · `session_end_others` · `device_switch_code_create` · `my_unit_levels` · `support_contact` · `support_ticket_create` | ✗ | ✓ | — |
| تقنية المعلومات فقط | `security_events_list` · `session_policy_get/set` · `admin_session_list/end` · `sensitive_roles_list` · `sensitive_role_set` · `support_tickets_list` · `support_ticket_decide` · `it_account_levels` · `it_account_level_set` · `it_account_level_clear` · `it_security_timeline` · `it_security_overview` | ✗ | ✓ (الحارس داخلي) | — |
| داخلية (بلا منح) | `session_gate_check` · `session_switch_apply` · `session_revoke_new` · `session_is_sensitive` · `device_switch_code_verify` · `security_event_record` | ✗ | ✗ | ✓ |

**الجداول** — RLS مفعّل على العشرة، والجداول الستة الجديدة بلا أي صلاحية لـ`anon`/`authenticated`،
والجداول الأربعة المُصلَّبة (`permission_audit`, `role_grant_requests`, `user_permission_overrides`,
`user_permission_template`) تحتفظ بـ`authenticated:SELECT` فقط — وهو ما تتوقعه الواجهة.

## ④ الدالة الحدّية `staff-login`

| البند | قبل | بعد |
|-------|-----|-----|
| النسخة | 13 | **14** |
| `verify_jwt` | false | false (بلا تغيير) |
| المصدر | لا يطابق المستودع | مطابق لـ`supabase/functions/staff-login/index.ts` |
| متغيّرات البيئة | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `ALLOWED_ORIGINS` | لا حاجة لمفتاح جديد |

كل RPC تستدعيه الدالة منفَّذة لـ`service_role` (تحقّق صريح): `security_event_record`,
`login_guard_status/record_failure/record_success`, `session_gate_check`, `session_is_sensitive`,
`device_switch_code_verify`, `session_revoke_new`, `session_switch_apply`.

ملاحظة شفافية: في حمولة تطبيق الترحيلة ⑦ تكرّر تعريف `it_account_level_set` مرتين متطابقتين
(`create or replace` + منح مكرّر غير ضار). التعريفان متطابقان ونفس الملف في المستودع يحتوي نسخة واحدة،
والحالة النهائية في الإنتاج مطابقة للمستودع.

## ⑤ الواجهة

النشر يتم آلياً بدفع `port-00134` (`deploy.yml`: `npm ci` ← `env:check` ← `build` ← رفع فرع `deploy`).
لا يعمل هذا المسار على الفرع `arena/…`، ولا تُشغَّل `ci.yml`/`db-tests.yml` على `port-00134`.

## ⑥ التراجع (إن لزم)

| الطبقة | الخطوة |
|--------|--------|
| الواجهة | إعادة نشر بناء سابق من فرع `deploy` |
| الدالة الحدّية | إعادة نشر النسخة 13 |
| قاعدة البيانات | تراجع بترتيب عكسي ⑨→① (كلها إضافية) — الاستثناء ⑦ (`app.can`) يُعاد بإعادة تطبيق نص `00371` |
| البيانات | لا تراجع مطلوب: لم تُكتب أي بيانات تشغيلية في هذه العملية |

## ⑦ نقاط مراقبة بعد النشر

1. `enforce` يبقى `false` — أي تفعيل لاحق يمر بجولة مستقلة وموافقة صريحة.
2. أول دخول بعد النشر: `staff-login` v14 يسجّل في `security_events` (تسجيل غير حاجب: أي فشل في السجل لا يمنع الدخول).
3. `sensitive-role-approval` فشل محلي قائم سابقاً (غير مرتبط بهذه الجولة) — يحتاج جولة إصلاح مستقلة.

## 2026-12-12 — 00377-H: `esm.sh` معطوب على المنصة ⇒ BOOT_ERROR 503

**العَرَض:** المتصفح يعرض «blocked by CORS policy … preflight does not have HTTP ok status» عند إنشاء مستخدم.

**التشخيص (بالدليل، لا بالحدس):** قياس حيّ عبر Edge Function مجسّ أرسلت `OPTIONS` إلى أربع دوال:

| الدالة | استيراد | `OPTIONS` |
|---|---|---|
| `admin-users` | `https://esm.sh/...` | **503 BOOT_ERROR** |
| `mailgun-send` | `https://esm.sh/...` | 200 |
| `notification-push-dispatch` | `https://esm.sh/...` | 200 |
| `staff-login` | `npm:@supabase/...` | 200 |

ثم دالتان اختباريتان بمحتوى متطابق:

- `import ... from 'npm:@supabase/supabase-js@2'` ⇒ **200 `npm-ok`**
- `import ... from 'https://esm.sh/@supabase/supabase-js@2'` ⇒ **503 BOOT_ERROR**

**السبب:** `esm.sh` لم يعد يُحمَّل على المنصة. فشل الاستيراد = فشل إقلاع = 503 قبل تشغيل أي كود، فلا تُعاد ترويسات CORS إطلاقاً (والبوابة تضيف `acao: *` بديلاً بلا `Allow-Methods`)، فيفسّر المتصفح ذلك كإخفاق preflight.

**⚠️ خطأ في التشخيص الأول:** ظُنّ أن `/**` مفقودة من جسم الدالة المنشورة. غير صحيح — `get_edge_function` يعيد `body` **بلا أول حرفين**. المصدر في الريبو سليم.

**الإصلاح:** `admin-users/index.ts` يستورد من `npm:` بدل `https://esm.sh/`. نُشرت النسخة ٣٢ واختُبرت حياً: `OPTIONS` ⇒ **200** · `acao: https://jazirat-alakarim.com` · `ok`.

**⚠️ تصحيح ٢ (مهم):** العطل **لا يخصّ `esm.sh` كله**، بل **الاستيراد غير المثبَّت (`@2`)** عبر `esm.sh`. القياس:

| الحالة | النتيجة |
|---|---|
| `https://esm.sh/@supabase/supabase-js@2` (غير مثبّت) | **503 BOOT_ERROR** |
| `https://esm.sh/@supabase/supabase-js@2.114.0` (مثبَّت) | **503 BOOT_ERROR** |
| `https://esm.sh/lodash-es@4.17.21` (مثبَّت، حزمة أخرى) | **503 BOOT_ERROR** |
| `npm:@supabase/supabase-js@2` | **200** |

⇒ **`esm.sh` كله محجوب على المنصة، مثبَّتاً كان أو غير مثبَّت** — لا علاقة للإصدار.

**فحص حيّ لكل الدوال (١٧ دالة، `OPTIONS`) — كلها `OK` عدا** الجداول:

| OK | ليس OK |
|---|---|
| `admin-users`, `biometric-bridge`, `biometric-pull`, `complaint-generate-report`, `gps-warehouse`, `lvn-gps-sync`, `mailgun-send`, `notification-push-dispatch`, `staff-login`, `login-support`, `webhooks`, `complaint-permanent-delete` | `t-pinned` = 503 (اختبار مثبَّت على esm.sh) |

**كيف تعمل ١١ دالة على `esm.sh` وواحدة تفشل؟** التفسير الوحيد المتسق مع القياس: الاستيراد يُحلّ **لحظة بناء الحزمة (deploy)** لا لحظة التشغيل، والحزمة تُخزَّن. الدوال الحيّة تحمل نسخة مبنية قديماً (قبل حجب `esm.sh`)، والدوال المنشورة **الآن** تفشل. ⇒ **الخطر ليس عشوائياً: أي إعادة نشر لأي دالة على `esm.sh` ستُسقطها بـ503.**

## 2026-12-12 — 00377-I: مزامنة GPS — تصحيح قياس، وتسجيل الرفض، والتوقف عند الفشل الدائم

**الشكوى:** أخطاء `403` متكررة على `lvn-gps-sync` + `401` على RPC + `403` على logout.

### ما ثبت بالقياس (وما نُقض)

| الادعاء | الحكم | الدليل |
|---|---|---|
| المؤقت يُطلق طلباً كل ثانية | **خطأ** | ٨٠٢ تشغيلاً/ساعتين = ~١٤/دقيقة. متوسط المدة ٢.٠٧ث، و٠ من ١٣٣ متداخلة (حارس `running` يعمل). الفجوة الفعلية ٤.٣٤ث |
| الخطأ يُبتلع بلا أثر | **صحيح، وأسوأ** | الرفض (سطر ٥٨٢) يسبق إدراج `gps_sync_runs` (سطر ٦٣٢) ⇒ **لا صف يُكتب**، فتعليق الكود «السجل المرئي يُبلّغ» غير صحيح |
| `GPS_SYNC_FORBIDDEN` مترجم للمستخدم | **خطأ** | غير موجود في `lvn-errors.ts` إطلاقاً ⇒ «خطأ غير مصنّف» |
| 401 يُعطي رسالة مفهومة | **خطأ** | جسم البوابة `{code,message}` بلا `error` ⇒ يسقط إلى «non-2xx status code» |
| سبب تكرار 401 على RPC | **صحيح** | `sectors_tree`/`shift_options` ممنوحة لـ`authenticated` فقط (`anon_ok=false`) ⇒ أي طلب بلا رمز صالح = 401 |

**سبب تكرار 403 عند المستخدم:** حسابه يحمل `ops_room` (فحص `user_roles`)، فالرفض ليس نقص دور بل رمز ميت في تلك اللحظة — ولهذا ظهرت 401 على RPC في نفس الطلب.

### الإصلاحات

| # | الملف | التغيير |
|---|---|---|
| ١ | `src/services/gps-lvn.sdk.ts` | `LvnSyncError.status` + تصنيف: 401⇒`LVN_SESSION_INVALID`، 403⇒`GPS_SYNC_FORBIDDEN`، شبكة⇒`LVN_NETWORK`، ويُقرأ `body.code` لا `body.error` وحده |
| ٢ | `src/features/gps-lvn/lvn-errors.ts` | إضافة `GPS_SYNC_FORBIDDEN` · `GPS_SYNC_FORBIDDEN_NO_TOKEN` · `LVN_SESSION_INVALID` · `LVN_NETWORK` برسائل عربية |
| ٣ | `src/features/gps-lvn/hooks.ts` | `setInterval` ١٠٠٠ ⇒ ٥٠٠٠ (أطول من أقصى مدة مقيسة ٤.٨٩ث، ويساوي `GPS_SCREEN_REFRESH_MS`) + `blocked` يتوقف عند 403/401 بدل محاولة أبدية |
| ٤ | `supabase/functions/lvn-gps-sync/index.ts` | عند الرفض: إدراج صف `failed` بـ`error_code='GPS_SYNC_FORBIDDEN'` — فصار السجل المرئي يُبلّغ فعلاً. محاط بـ`try/catch` فلا يُسقط الرد |

**نُشرت الدالة — النسخة ٢٨**، ومعه تحويل الاستيراد إلى `npm:` (قاعدة 00377-H).
**تحقق حيّ:** `OPTIONS` ⇒ **200** · `acao: https://jazirat-alakarim.com` · لا `BOOT_ERROR`.

### اختبارات
- `gps-lvn.sdk.test.ts` **٢٧/٢٧** (٥ جديدة: 401/403/403 بلا جسم/شبكة/500)
- `auto-sync.test.tsx` **٥/٥** (جديد: التوقف عند 403، عند 401، الاستمرار عند الشبكة، دورة ٥ ثوانٍ، `enabled=false`)
- عقد الأمان `lvn-gps-contract.test.ts` **١٨/١٨** — حُدِّث بالسبب المقيس بدل تثبيت `1_000`
- الاختبار الكامل: **٤٩٨١ ناجح · ٠ فشل** · `tsc` نظيف · `eslint --max-warnings 0` صفر

### ما لم يُصلح (بوعي)
- **حارس `blocked` لا يُصفَّر تلقائياً.** إن أُسند الدور لاحقاً أثناء فتح الصفحة، تعود المزامنة بإعادة التحميل فقط. تصفيره تلقائياً يحتاج إشارة من الخادم لم تُبنَ بعد.
- **الدوال الأخرى ما زالت على `esm.sh`** — تعمل الآن لكن أي إعادة نشر لها يسقطها (00377-H).

## 2026-12-13 — 00412: مرونة الأسطول — «خارج الخدمة» وفك إسناد السائق الأساسي

**المشكلة المقيسة (بلاغ المستخدم):** الآلية **١٠٤** معطّلة فعلياً ولا يعمل عليها أحد، وسائقها **سعد محمد كامل** يريد العمل على الآلية **٩٦** — فيظهر خطأ يمنع الإسناد.

### القياس على الإنتاج

| البند | القيمة المقيسة |
|---|---|
| ١٠٤ | `f8aa57f8…` · شفت `shift_08f99593` · **غير مؤرشفة** · `out_of_service` **غير موجود** (العمود لم يكن موجوداً) |
| إسناد السعد على ١٠٤ | `primary` نشط — `e4b97d74…` |
| ٩٦ | `e4c9cd4a…` · `driver_employee_id = null` · نفس الشفت |
| محاولة الإسناد على ٩٦ | **`FLEET_DRIVER_ALREADY_ASSIGNED`** (detail = `104`) |
| فك إسناده | **`FLEET_PRIMARY_CANNOT_BE_REMOVED`** |
| عدد الدوال التي تُنهي إسنادات الشفت | **٤ فقط**: `sync_initial_garage_shift_assignment` · `garage_archive_vehicle` · `garage_end_vehicle_shift_assignment` · `garage_set_vehicle_shift_assignment` — **لا واحدة منها في مسار الصيانة** |
| مسار الصيانة | `sector_send_vehicle_to_maintenance` ← `garage_record_shift_departure__raw` ← `assert_departure_driver` — **لا تلمس إسنادات الشفت** ⇒ السائق يبقى مجمَّداً طوال الصيانة |
| `vehicle_maintenance_cases` | **٠ صف** · و`departure_id NOT NULL` ⇒ لا صيانة إلا من انطلاقية جارية |

**السبب الجذري:** `garage_vehicles` لا يعرف إلا `archived_at` (أرشفة نهائية). لا حالة بين «تعمل» و«حُذفت». فآلية معطّلة تبقى «سليمة» في نظر الحارس، وسائقها «مشغول» — والحلقة مقفلة من الجهتين.

### الإصلاح

| # | التغيير |
|---|---|
| ١ | **`out_of_service_at / _reason / _by`** على `garage_vehicles` + فهرس جزئي. ليست أرشفة: الآلية تبقى في القاعدة بتاريخها |
| ٢ | **`app.guard_driver_shift_assignment`**: سطر واحد — `and v.out_of_service_at is null`. الآلية خارج الخدمة لا تحجز سائقها (كما لا تحجزه المؤرشفة) |
| ٣ | **`garage_set_out_of_service`**: تُنهي إسنادات الشفت والمحرك القديم بالسبب، وتُفرّغ رأس الآلية (`driver_name = 'بلا سائق'`) |
| ٤ | **`garage_return_to_service`**: تُنظّف الحالة الثلاثية وحدها — بلا إسناد تلقائي (قرار المستخدم) |
| ٥ | **`garage_end_vehicle_shift_assignment`**: فك **الأساسي** صار مسموحاً بضوابط: سبب **≥١٠ أحرف** · لا انطلاقية مفتوحة على الشفت (`GARAGE_SHIFT_IN_FIELD`) · رفض الآليات المؤرشفة/خارج الخدمة (`FLEET_VEHICLE_OFF_FLEET`) · تفريغ رأس الآلية · تسجيل عطل `إصلاح بيانات` في `sector_breakdowns` كأثر يراه مسؤول القسم. **الاحتياطي على مساره القديم حرفياً** |
| ٦ | **`garage_search_vehicles`**: تُعيد الأعمدة القديمة بترتيبها + `out_of_service_at/_reason`، وتقبل `p_service_state` |

### الواجهة

- `VehicleDetailPage`: شارة «خارج الخدمة» · زرّان (`خارج الخدمة` / `إعادة للخدمة`) · حوارَا سبب (≥٥ أحرف)
- `VehiclesDatabasePage`: فلتر **حالة الخدمة** (في الخدمة / خارج الخدمة) يثبت في الرابط
- `VehicleCard`: شارة «خارج الخدمة» على الكرت
- `SDK/Hooks/Types/error.handler`: `setOutOfService` · `returnToService` · `GarageServiceState` · ٧ رموز خطأ برسائل عربية

### التحقق الحي (قياس فعلي على الإنتاج)

| الفحص | النتيجة |
|---|---|
| إسناد السعد على ٩٦ **قبل** | `FLEET_DRIVER_ALREADY_ASSIGNED` ✅ (العطل مؤكَّد) |
| `garage_set_out_of_service(١٠٤)` | `driver_name = 'بلا سائق'` · السبب مخزَّن · **٠ إسناد نشط** على ١٠٤ |
| إسناد السعد على ٩٦ **بعد** | **نجح** (`ALLOWED_ID=07995e68…`) |
| فك أساسي بسبب قصير | `FLEET_PRIMARY_RELEASE_REASON_REQUIRED` ✅ |
| فك أساسي بسبب صحيح | نجح · الرأس صار «بلا سائق» · **١** عطل مسجَّل |
| `garage_search_vehicles(p_service_state=…)` | `CALL_OK all=48 oos=0` ✅ |

كل ذلك داخل معاملات **أُلغيت** — القاعدة بعدها: `oos=0` · ١٠٤ سائقها سعد · **٤٨** إسناداً نشطاً · ٠ عطل. **لم تُمسّ بيانات المستخدم.**

### اختبارات
- `tests/contract/fleet-out-of-service-00412.test.ts` — **١٧/١٧** (عقد يمنع التراجع الصامت)
- `tests/db/fleet-out-of-service-00412-test.sql` — ٩ فحوص سلوكية بـ`psql`
- تحديث ٣ ملفات اختبار قائمة (mocks الـhooks الجديدة + `p_service_state` في توقّع الـRPC)
- الاختبار الكامل: **٤٩٩٨ ناجح · ٠ فشل** · `tsc` نظيف · `eslint` صفر

### الترحيلات المطبَّقة على الإنتاج
`20261213143441_fleet_out_of_service_and_primary_release` · `20261213143454_fleet_search_service_state`

### أثر جانبي مقصود
`garage_departures.driver_name` يبقى `NOT NULL` — لذلك لم نُفرّغ رأس الآلية في الانطلاقيات، بل في `garage_vehicles` وحدها. الانطلاقيات السابقة تحتفظ باسم سائقها كما هو.

### ما لم يُفعل (بوعي)
- **لا أتمتة بين الصيانة والحالة.** الدخول للصيانة يشترط انطلاقية مفتوحة؛ ربطه آلياً كان سيجعل السائق يُجمَّد قبل الصيانة وبعدها. تحرير السائق يبقى قراراً صريحاً من مدير قاعدة الآليات.
- **العودة للخدمة لا تُسند سائقاً تلقائياً** — قرار المستخدم.
