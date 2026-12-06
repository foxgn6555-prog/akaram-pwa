-- 20261205000200_hr_employee_update_no_null_overwrite.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- ملف الموظف: حفظ أي حقل كان يُسقط الطلب كله عند قيمة null في عمود NOT NULL
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ (٢٠٢٦-١٢-٠٥، من الميدان)
--   في ملف الموظف EMP-020، ضغط المستخدم «حفظ» فظهر:
--     null value in column "hire_date" of relation "employees" violates not-null constraint
--   ولم يُحفظ **أي** حقل — لا الهاتف ولا غيره.
--
-- ## الجذر (مقيس)
--   `hr_employee_update` تكتب كل حقل مذكور في `p` بلا حماية من الفراغ:
--     hire_date = case when p ? 'hire_date' then (p ->> 'hire_date')::date else hire_date end
--   و`p ? 'hire_date'` تعني «**المفتاح موجود**» — لا «القيمة غير فارغة».
--   فإذا وصل المفتاح بقيمة `null` (أو نص فارغ `''`) كُتب NULL فوق القيمة السليمة.
--
--   والواجهة (`EmployeeDetail.tsx`) تحوّل كل حقل فارغ إلى `null` صريح:
--     Object.entries(p).map(([k, v]) => [k, v === '' ? null : v])
--   فتمرّ الحقول الفارغة في الحمولة.
--
--   ⚠ ليست `hire_date` وحدها: **أربعة** أعمدة مسموح تعديلها وهي NOT NULL في
--   `employees`: full_name · hire_date · contract_type · employment_status.
--   الثلاثة الأولى تُكتب مباشرةً من `p` بلا `coalesce`، فأي واحدة منها تُفرَّغ
--   تُسقط الطلب كله. (full_name محمي بـ coalesce مسبقاً — لكن الفراغ كان يمرّ
--   إلى `trim(null)` ثم coalesce فينجو؛ نُبقيه صريحاً للاتساق.)
--
--   والأثر الحقيقي أسوأ من رسالة خطأ: **الحفظ كله يفشل**، فيظن المستخدم أن
--   تعديله حُفظ وهو لم يُحفظ شيء (المعاملة تُرجَع كاملة).
--
-- ## الإصلاح — قاعدة واحدة في الخادم لا تُخترق من أي واجهة
--   لكل عمود NOT NULL: `coalesce(nullif(<القيمة>, ''), <العمود الحالي>)`
--   أي: `null` أو `''` **لا يكتبان فوق قيمة موجودة** أبداً.
--   والأعمدة القابلة لـNULL تبقى كما هي: إرسال `null` لها **يمسحها** — سلوك
--   مقصود (المستخدم قد يريد محو رقم هاتف)، ولا نلمسه.
--   وفي `hire_date` بالتحديد: القيمة الفارغة تحتفظ بالتاريخ الحالي بدل رفض الطلب.
--   والتحويل إلى `date` صار على `nullif(...,'')` كي لا يفشل على النص الفارغ.
--
--   ما لا يتغيّر: نفس قائمة الحقول المسموحة، نفس الحرّاس (المدير/الحلقة/نوع
--   العقد/حالة التوظيف)، نفس التدقيق، نفس رسائل الخطأ، ونفس الصلاحيات.
--   الأعمدة القابلة لـNULL (الهاتف، تاريخ الولادة، …) تبقى قابلة للتفريغ عمداً:
--   المستخدم قد يريد محو رقم هاتف — وهذا سلوك مقصود لا عطب.
--
-- ## التراجع
--   `create or replace function public.hr_employee_update(uuid, jsonb)` من
--   00336 (يعيد السلوك المعطوب — لا يُنصح به).
-- ═══════════════════════════════════════════════════════════════════════════════

create or replace function public.hr_employee_update(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = public, app as $$
declare k text; v_title uuid; v_mgr uuid; v_cur record; v_changes jsonb := '{}'::jsonb; allowed text[] := array['full_name','email','phone','phone2','department_id','branch_id','manager_id','job_title_id','hire_date','mother_name','gender',
  'birth_date','birth_place','marital_status','education','national_id_number','residence_card_number','governorate','address','emergency_contact_name',
  'emergency_contact_phone','blood_type','biometric_pin','photo_path','contract_type','employment_status'];
begin
  if not app.has_role(array['hr_officer', 'super_admin']) then raise exception 'HR_FORBIDDEN'; end if;
  if p ? 'job_title' then raise exception 'HR_JOB_TITLE_FREE_TEXT_FORBIDDEN'; end if;
  for k in select jsonb_object_keys(p) loop
    if not (k = any (allowed)) then raise exception 'HR_FIELD_NOT_ALLOWED: %', k; end if;
  end loop;

  -- ⚠ لا نحذف المفاتيح ذات القيمة null هنا: الأعمدة القابلة لـNULL
  -- (الهاتف، تاريخ الولادة، …) يجب أن تبقى قابلة **للمسح** بإرسال null —
  -- وهذا سلوك مقصود. الحماية محصورة في الأعمدة NOT NULL أدناه.
  p := coalesce(p, '{}'::jsonb);

  if (p ->> 'biometric_pin') is not null and exists (select 1 from public.employees where biometric_pin = trim(p ->> 'biometric_pin') and id <> p_id) then raise exception 'BIO_PIN_TAKEN'; end if;
  select id, manager_id, contract_type, employment_status, full_name into v_cur from public.employees where id = p_id;
  if v_cur.id is null then raise exception 'HR_NOT_FOUND'; end if;
  -- 00390: المدير المباشر — لا يكون الموظف مدير نفسه، ولا يُنشئ حلقة (مديره أحد مرؤوسيه)، ويجب أن يكون موظفًا فعّالًا غير مؤرشف
  if p ? 'manager_id' then
    v_mgr := nullif(p ->> 'manager_id', '')::uuid;
    if v_mgr is not null then
      if v_mgr = p_id then raise exception 'HR_MANAGER_SELF'; end if;
      if not exists (select 1 from public.employees m where m.id = v_mgr and m.archived_at is null and m.employment_status <> 'terminated') then raise exception 'HR_MANAGER_INVALID'; end if;
      if exists (
        with recursive up as (select m.id, m.manager_id, 1 as depth from public.employees m where m.id = v_mgr
                              union all select m.id, m.manager_id, up.depth + 1 from public.employees m join up on m.id = up.manager_id where up.depth < 50)
        select 1 from up where up.manager_id = p_id) then raise exception 'HR_MANAGER_CYCLE'; end if;
    end if;
    if v_mgr is distinct from v_cur.manager_id then v_changes := v_changes || jsonb_build_object('manager_id', jsonb_build_object('from', v_cur.manager_id, 'to', v_mgr)); end if;
  end if;
  -- 00390: نوع العقد (شهري/يومي) — يؤثر على الرواتب ⇒ يُسجَّل في التدقيق
  if p ? 'contract_type' then
    if (p ->> 'contract_type') not in ('monthly', 'daily') then raise exception 'HR_CONTRACT_TYPE_INVALID'; end if;
    if (p ->> 'contract_type') <> v_cur.contract_type then v_changes := v_changes || jsonb_build_object('contract_type', jsonb_build_object('from', v_cur.contract_type, 'to', p ->> 'contract_type')); end if;
  end if;
  -- 00390: حالة التوظيف — فعّال/إجازة طويلة/موقوف فقط؛ إنهاء الخدمة له مساره الخاص (hr_terminate_employee) ولا يُلغى من هنا
  if p ? 'employment_status' then
    if (p ->> 'employment_status') not in ('active', 'on_leave', 'suspended') then raise exception 'HR_EMPLOYMENT_STATUS_INVALID'; end if;
    if v_cur.employment_status = 'terminated' then raise exception 'HR_EMPLOYEE_TERMINATED'; end if;
    if (p ->> 'employment_status') <> v_cur.employment_status then v_changes := v_changes || jsonb_build_object('employment_status', jsonb_build_object('from', v_cur.employment_status, 'to', p ->> 'employment_status')); end if;
  end if;
  if p ? 'job_title_id' then
    v_title := nullif(p ->> 'job_title_id', '')::uuid;
    if v_title is not null and not exists (select 1 from public.departments where id = v_title and is_job_title and is_active and archived_at is null) then raise exception 'HR_JOB_TITLE_INVALID'; end if;
  end if;

  -- ⚠ 20261205000200: الأعمدة الأربعة NOT NULL لا تُكتب بـNULL أبداً.
  -- الفراغ يعني «لا تغيير»، لا «امسح القيمة».
  update public.employees set
    full_name = coalesce(nullif(trim(p ->> 'full_name'), ''), full_name),
    email = case when p ? 'email' then nullif(trim(p ->> 'email'), '') else email end,
    phone = case when p ? 'phone' then nullif(trim(p ->> 'phone'), '') else phone end,
    phone2 = case when p ? 'phone2' then nullif(trim(p ->> 'phone2'), '') else phone2 end,
    -- القسم يُشتق من المسمى عند وجوده؛ وإلا يُقبل التعديل المباشر
    department_id = case when p ? 'department_id' and coalesce(v_title, job_title_id) is null then nullif(p ->> 'department_id', '')::uuid else department_id end,
    branch_id = case when p ? 'branch_id' then nullif(p ->> 'branch_id', '')::uuid else branch_id end,
    manager_id = case when p ? 'manager_id' then nullif(p ->> 'manager_id', '')::uuid else manager_id end,
    job_title_id = case when p ? 'job_title_id' then v_title else job_title_id end,
    -- ✅ NOT NULL: فراغ ⇒ يبقى التاريخ الحالي (لا NULL، لا رفض للطلب كله)
    hire_date = coalesce(nullif(p ->> 'hire_date', '')::date, hire_date),
    mother_name = case when p ? 'mother_name' then nullif(trim(p ->> 'mother_name'), '') else mother_name end,
    gender = case when p ? 'gender' then nullif(p ->> 'gender', '') else gender end,
    birth_date = case when p ? 'birth_date' then nullif(p ->> 'birth_date', '')::date else birth_date end,
    birth_place = case when p ? 'birth_place' then nullif(trim(p ->> 'birth_place'), '') else birth_place end,
    marital_status = case when p ? 'marital_status' then nullif(p ->> 'marital_status', '') else marital_status end,
    education = case when p ? 'education' then nullif(trim(p ->> 'education'), '') else education end,
    national_id_number = case when p ? 'national_id_number' then nullif(trim(p ->> 'national_id_number'), '') else national_id_number end,
    residence_card_number = case when p ? 'residence_card_number' then nullif(trim(p ->> 'residence_card_number'), '') else residence_card_number end,
    governorate = case when p ? 'governorate' then nullif(trim(p ->> 'governorate'), '') else governorate end,
    address = case when p ? 'address' then nullif(trim(p ->> 'address'), '') else address end,
    emergency_contact_name = case when p ? 'emergency_contact_name' then nullif(trim(p ->> 'emergency_contact_name'), '') else emergency_contact_name end,
    emergency_contact_phone = case when p ? 'emergency_contact_phone' then nullif(trim(p ->> 'emergency_contact_phone'), '') else emergency_contact_phone end,
    blood_type = case when p ? 'blood_type' then nullif(trim(p ->> 'blood_type'), '') else blood_type end,
    biometric_pin = case when p ? 'biometric_pin' then nullif(trim(p ->> 'biometric_pin'), '') else biometric_pin end,
    photo_path = case when p ? 'photo_path' then nullif(trim(p ->> 'photo_path'), '') else photo_path end,
    -- ✅ NOT NULL: نفس القاعدة
    contract_type = coalesce(nullif(p ->> 'contract_type', ''), contract_type),
    employment_status = coalesce(nullif(p ->> 'employment_status', ''), employment_status),
    updated_at = now()
  where id = p_id;
  if not found then raise exception 'HR_NOT_FOUND'; end if;
  if v_changes <> '{}'::jsonb then
    insert into public.audit_logs (table_name, record_id, operation, new_row, actor_id, actor_role)
    values ('employees', p_id::text, 'UPDATE', v_changes || jsonb_build_object('employee', v_cur.full_name, 'kind', 'hr_sensitive_update'), auth.uid(), app.current_role());
  end if;
end$$;

revoke all on function public.hr_employee_update(uuid, jsonb) from public, anon;
grant execute on function public.hr_employee_update(uuid, jsonb) to authenticated;

comment on function public.hr_employee_update(uuid, jsonb) is
  'تعديل ملف الموظف. 20261205000200: الأعمدة NOT NULL الأربعة (full_name, hire_date, '
  'contract_type, employment_status) لا تُكتب بـNULL — الفراغ يعني «لا تغيير». '
  'هذا يمنع إسقاط الطلب كله بسبب حقل فارغ واحد في الواجهة.';

-- ─────────────────────────────────────────────────────────────────────────────
-- فحص ذاتي (static — لا يعتمد على هوية المنفّذ ولا يمسّ أي صف)
--   ملاحظة مهمة: أول صياغة لهذا الفحص كانت **تستدعي** hr_employee_update على
--   موظف حقيقي، لكن الدالة تبدأ بـ `app.has_role(...)`. هوية تنفيذ الترحيل
--   (`postgres` عبر لوحة Supabase / db push) ليست hr_officer ⇒ كان الفحص سيرمي
--   HR_FORBIDDEN ويُسقط الترحيل كله على الإنتاج. فاستُبدل بفحص ثابت مكافئ.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  v_src   text := pg_get_functiondef('public.hr_employee_update(uuid, jsonb)'::regprocedure);
  v_owner text;
  v_bad   text[] := array[]::text[];
  col     text;
begin
  if v_src is null then
    raise exception 'HR_NULL_GUARD: الدالة غير موجودة بعد التطبيق';
  end if;

  -- ① النص الفعّال يجب أن يحمل الحارس على الأعمدة الأربعة NOT NULL
  foreach col in array array['hire_date', 'contract_type', 'employment_status'] loop
    if position(format($f$coalesce(nullif(p ->> '%s', '')$f$, col) in v_src) = 0 then
      v_bad := array_append(v_bad, col);
    end if;
  end loop;
  if position($q$coalesce(nullif(trim(p ->> 'full_name'), ''), full_name)$q$ in v_src) = 0 then
    v_bad := array_append(v_bad, 'full_name');
  end if;
  -- ② لا يبقى أي أثر للصيغة المعطوبة القديمة
  if position($q$when p ? 'hire_date' then (p ->> 'hire_date')::date$q$ in v_src) > 0 then
    v_bad := array_append(v_bad, 'hire_date:legacy');
  end if;
  -- ③ ليست هناك أي كتابة مباشرة بـNULL على العمود
  if position($q$hire_date = (p ->> 'hire_date')$q$ in v_src) > 0 then
    v_bad := array_append(v_bad, 'hire_date:raw');
  end if;

  if array_length(v_bad, 1) > 0 then
    raise exception 'HR_NULL_GUARD: الحارس غائب عن %', v_bad;
  end if;

  -- ④ security definer يبقى مملوكاً لدور عالٍ، وإلا صار الحارس قابلاً للتجاوز
  select r.rolname into v_owner
    from pg_proc pr join pg_roles r on r.oid = pr.proowner
   where pr.oid = 'public.hr_employee_update(uuid, jsonb)'::regprocedure;
  if v_owner is distinct from 'postgres' then
    raise exception 'HR_NULL_GUARD: مالك الدالة % وليس postgres', v_owner;
  end if;

  raise notice 'HR_NULL_GUARD ok — الأربعة NOT NULL محميون بـcoalesce، والمالك %', v_owner;
end $$;
