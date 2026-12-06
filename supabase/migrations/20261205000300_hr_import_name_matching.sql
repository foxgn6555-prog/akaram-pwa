-- 20261205000300_hr_import_name_matching.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- استيراد الموظفين من Excel: مطابقة أسماء الأقسام/الفروع/الشفتات/المسمّيات
-- كانت ترفض صفوفاً سليمة لأسباب شكلية
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## البلاغ (٢٠٢٦-١٢-٠٥، فحص الاستيراد على بيانات الإنتاج)
--   ثلاث حالات مقيسة على قاعدة الإنتاج رفضت صفوفاً صحيحة:
--
--   ① **الفرع «الشركة» مرفوض دائماً.**
--      الفرع الحقيقي في الجدول اسمه `'الشركة '` — بمسافة زائدة في نهايته.
--      والمطابقة `name = t` بعد `trim()` على المدخل فقط ⇒ لا تتساوى أبداً.
--      ⇒ كل صف يكتب «الشركة» يحصل على HR_IMPORT_BRANCH_UNKNOWN.
--      (مقيس: `length('الشركة ') = 7` و`'الشركة'` = 6.)
--
--   ② **اسم المسمّى الوظيفي يتكرر في أقسام مختلفة.**
--      «عامل» موجود في: العمليات الميدانية · المحطة والمكبس.
--      «متعهد» موجود في: العمليات الميدانية · ورشة الصيانة.
--      المطابقة `limit 1` بلا `order by` حاسم ⇒ تُختار واحدة عشوائياً،
--      والقسم يُشتق من المسمى ⇒ قد يُنسب الموظف إلى القسم الخطأ بصمت.
--
--   ③ **لا سبيل لكتابة المسمّى مع قسمه** لإزالة الالتباس في ②.
--
-- ## الإصلاح
--   مطابقة نصية موحّدة `app.hr_match_key(text)`:
--     trim + مطّ المسافات + توحيد الهمزات (أ إ آ ⇒ ا) والتاء المربوطة (ة ⇒ ه)
--     والياء (ى ⇒ ي) + تخفيض الحالة.
--   تُطبَّق على **الطرفين** (قيمة الملف والعمود في الجدول) ⇒ مسافة زائدة أو همزة
--   مختلفة لم تعد تُسقط الصف.
--
--   والمسمّى يقبل الآن صيغة **«المسمى — القسم»** (أو بشرطة عادية) لإزالة الالتباس:
--     `سائق`              ⇒ إن كان فريداً يُطابَق، وإن تكرر يُشتق القسم من عمود «القسم»
--     `عامل — المحطة والمكبس` ⇒ يُطابق داخل القسم المذكور حصراً
--   وإن تكرر الاسم بلا تحديد وبلا عمود قسم ⇒ **تحذير** HR_IMPORT_JOB_TITLE_AMBIGUOUS
--   مع بقاء الصف صالحاً (سلوك أقدم كان يُسقطه أو يختار عشوائياً).
--
--   ما لا يتغيّر: نفس قائمة الرموز، نفس صلاحيات الدالة، نفس الترتيب في الرد،
--   ونفس رسالة HR_IMPORT_JOB_TITLE_UNKNOWN عند عدم وجود المسمى إطلاقاً.
--
-- ## التراجع
--   `create or replace function public.hr_employees_import(jsonb, boolean)` من 00153.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─── دالة المطابقة النصية الموحّدة ───
create or replace function app.hr_match_key(p_text text)
returns text language sql immutable set search_path = public, app as $$
  -- ملاحظة: لا نستخدم translate() — فهي تعمل بايتاً-بايتاً على ترميز UTF-8 للمحارف
  -- العربية متعددة البايتات فتفسد النص (مقيس: 'إدارة' خرجت 'اداري'). replace() آمنة.
  select nullif(
    lower(
      replace(replace(replace(replace(replace(
        btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')),  -- المسافات الداخلية والمحيطية
        'أ', 'ا'), 'إ', 'ا'), 'آ', 'ا'), 'ة', 'ه'), 'ى', 'ي')
    ),
    ''
  );
$$;
comment on function app.hr_match_key(text) is
  'مفتاح مطابقة نصية عربي: trim + مسافات + همزات + تاء مربوطة + ياء + حالة. 20261205000300';

grant execute on function app.hr_match_key(text) to authenticated, anon;

create or replace function public.hr_employees_import(p_rows jsonb, p_dry_run boolean default false)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  r jsonb; i int := 0; results jsonb := '[]'::jsonb; errs text[]; warns text[];
  v_dept uuid; v_branch uuid; v_shift uuid; v_title uuid; v_title_dept uuid; v_id uuid; p jsonb; t text; v_key text; v_parts text[]; v_dup int;
  seen_numbers text[] := '{}'; seen_pins text[] := '{}'; seen_ids text[] := '{}';
begin
  if not app.has_role(array['hr_officer', 'super_admin']) then raise exception 'HR_FORBIDDEN'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'HR_IMPORT_EMPTY'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'HR_IMPORT_TOO_LARGE'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; errs := '{}'; warns := '{}'; v_dept := null; v_branch := null; v_shift := null; v_title := null; v_title_dept := null; v_id := null;
    p := r - 'department' - 'branch' - 'shift' - 'job_title';

    if coalesce(trim(r ->> 'employee_number'), '') = '' then errs := array_append(errs, 'HR_NUMBER_REQUIRED');
    elsif trim(r ->> 'employee_number') = any (seen_numbers) then errs := array_append(errs, 'HR_IMPORT_DUP_IN_FILE');
    elsif exists (select 1 from public.employees where employee_number = trim(r ->> 'employee_number')) then errs := array_append(errs, 'HR_NUMBER_TAKEN'); end if;
    seen_numbers := array_append(seen_numbers, coalesce(trim(r ->> 'employee_number'), ''));
    if coalesce(trim(r ->> 'full_name'), '') = '' then errs := array_append(errs, 'HR_NAME_REQUIRED'); end if;

    t := nullif(trim(coalesce(r ->> 'biometric_pin', '')), '');
    if t is not null then
      if t = any (seen_pins) then errs := array_append(errs, 'HR_IMPORT_DUP_PIN_IN_FILE');
      elsif exists (select 1 from public.employees where biometric_pin = t) then errs := array_append(errs, 'BIO_PIN_TAKEN'); end if;
      seen_pins := array_append(seen_pins, t);
    end if;
    t := nullif(trim(coalesce(r ->> 'national_id_number', '')), '');
    if t is not null then
      if t = any (seen_ids) then errs := array_append(errs, 'HR_IMPORT_DUP_ID_IN_FILE');
      elsif exists (select 1 from public.employees where national_id_number = t) then errs := array_append(errs, 'employees_national_id_uq'); end if;
      seen_ids := array_append(seen_ids, t);
    end if;

    if (r ->> 'contract_type') is not null and (r ->> 'contract_type') not in ('monthly', 'daily') then errs := array_append(errs, 'HR_CONTRACT_INVALID'); end if;
    if (r ->> 'gender') is not null and (r ->> 'gender') not in ('male', 'female') then errs := array_append(errs, 'HR_GENDER_INVALID'); end if;
    if (r ->> 'marital_status') is not null and (r ->> 'marital_status') not in ('single', 'married', 'divorced', 'widowed') then errs := array_append(errs, 'HR_MARITAL_INVALID'); end if;
    begin perform (r ->> 'hire_date')::date; perform (r ->> 'birth_date')::date; exception when others then errs := array_append(errs, 'HR_DATE_INVALID'); end;

    -- ─── ① القسم: مطابقة متسامحة (كانت name = t بعد trim على المدخل فقط) ───
    t := nullif(trim(coalesce(r ->> 'department', '')), '');
    if t is not null then
      select d.id into v_dept
        from public.departments d
       where d.archived_at is null and d.is_active and not d.is_job_title
         and (app.hr_match_key(d.name) = app.hr_match_key(t) or upper(btrim(coalesce(d.code, ''))) = upper(btrim(t)))
       order by (app.hr_match_key(d.name) = app.hr_match_key(t)) desc, d.name
       limit 1;
      if v_dept is null then errs := array_append(errs, 'HR_IMPORT_DEPT_UNKNOWN'); end if;
    end if;

    -- ─── ② المسمى: يقبل «المسمى — القسم»، ويُطابَق داخل القسم المحدد أولاً ───
    t := nullif(trim(coalesce(r ->> 'job_title', '')), '');
    if t is not null then
      -- صيغة «المسمى — القسم» (شرطة عريضة أو عادية محاطة بمسافات)
      v_parts := regexp_split_to_array(t, '\s+[-–—]\s+');
      if array_length(v_parts, 1) = 2 then
        declare v_tname text := btrim(v_parts[1]); v_dname text := btrim(v_parts[2]); v_did uuid;
        begin
          select d.id into v_did from public.departments d
           where d.archived_at is null and not d.is_job_title
             and (app.hr_match_key(d.name) = app.hr_match_key(v_dname) or upper(btrim(coalesce(d.code, ''))) = upper(btrim(v_dname)))
           limit 1;
          if v_did is null then
            errs := array_append(errs, 'HR_IMPORT_DEPT_UNKNOWN');
          else
            -- القسم المذكور يحكم: يُستخدم للقسم إن لم يُذكر عمود قسم
            v_dept := coalesce(v_dept, v_did);
            t := v_tname;  -- الاسم وحده للمطابقة أدناه
            select d.id into v_title from public.departments d
             where d.archived_at is null and d.is_active and d.is_job_title
               and app.hr_match_key(d.name) = app.hr_match_key(t)
               and d.parent_id = v_did
             limit 1;
            if v_title is null then warns := array_append(warns, 'HR_IMPORT_JOB_TITLE_UNKNOWN'); end if;
          end if;
        end;
      else
        -- اسم مجرد: داخل القسم المحدد أولاً، ثم أي قسم
        select d.id, d.parent_id into v_title, v_title_dept from public.departments d
         where d.archived_at is null and d.is_active and d.is_job_title
           and (app.hr_match_key(d.name) = app.hr_match_key(t) or upper(btrim(coalesce(d.code, ''))) = upper(btrim(t)))
           and (v_dept is null or d.parent_id = v_dept)
         order by (v_dept is not null and d.parent_id = v_dept) desc, d.name
         limit 1;
        if v_title is null then
          warns := array_append(warns, 'HR_IMPORT_JOB_TITLE_UNKNOWN');
        elsif v_dept is null then
          -- ③ الاسم يتكرر في أكثر من قسم ولا قسم محدَّد ⇒ تنبيه بدل اختيار صامت
          select count(*) into v_dup from public.departments d
           where d.archived_at is null and d.is_active and d.is_job_title
             and app.hr_match_key(d.name) = app.hr_match_key(t);
          if v_dup > 1 then warns := array_append(warns, 'HR_IMPORT_JOB_TITLE_AMBIGUOUS'); end if;
        end if;
      end if;
    end if;

    -- ─── ④ الفرع: مطابقة متسامحة (جذر: فرع اسمه 'الشركة ' بمسافة زائدة) ───
    t := nullif(trim(coalesce(r ->> 'branch', '')), '');
    if t is not null then
      select b.id into v_branch from public.branches b
       where b.archived_at is null
         and (app.hr_match_key(b.name) = app.hr_match_key(t) or upper(btrim(coalesce(b.code, ''))) = upper(btrim(t)))
       order by (app.hr_match_key(b.name) = app.hr_match_key(t)) desc, b.name
       limit 1;
      if v_branch is null then errs := array_append(errs, 'HR_IMPORT_BRANCH_UNKNOWN'); end if;
    end if;

    -- ─── ⑤ الشفت ───
    t := nullif(trim(coalesce(r ->> 'shift', '')), '');
    if t is not null then
      select s.id into v_shift from public.hr_shifts s
       where s.is_active and app.hr_match_key(s.name) = app.hr_match_key(t)
       limit 1;
      if v_shift is null then errs := array_append(errs, 'HR_IMPORT_SHIFT_UNKNOWN'); end if;
    end if;

    if cardinality(errs) = 0 and not p_dry_run then
      p := p || jsonb_strip_nulls(jsonb_build_object('department_id', v_dept, 'branch_id', v_branch, 'shift_id', v_shift, 'job_title_id', v_title));
      begin
        v_id := public.hr_employee_create(p);
      exception when others then
        errs := array_append(errs, sqlerrm);
      end;
    end if;

    results := results || jsonb_build_object('row', i, 'employee_number', r ->> 'employee_number', 'full_name', r ->> 'full_name',
      'ok', cardinality(errs) = 0, 'id', v_id, 'errors', to_jsonb(errs), 'warnings', to_jsonb(warns),
      'department_id', v_dept, 'branch_id', v_branch, 'shift_id', v_shift, 'job_title_id', v_title);
  end loop;

  return jsonb_build_object('dry_run', p_dry_run, 'total', i,
    'ok', (select count(*) from jsonb_array_elements(results) x where (x ->> 'ok')::boolean),
    'failed', (select count(*) from jsonb_array_elements(results) x where not (x ->> 'ok')::boolean),
    'warned', (select count(*) from jsonb_array_elements(results) x where jsonb_array_length(x -> 'warnings') > 0),
    'rows', results);
end$$;
revoke all on function public.hr_employees_import(jsonb, boolean) from public, anon;
grant execute on function public.hr_employees_import(jsonb, boolean) to authenticated;

comment on function public.hr_employees_import(jsonb, boolean) is
  'استيراد الموظفين من Excel. 20261205000300: مطابقة أسماء الأقسام/الفروع/الشفتات/المسمّيات '
  'تتسامح مع المسافات والهمزات (app.hr_match_key)، والمسمى يقبل «المسمى — القسم». '
  'يفكّ عطبين مقيسين: فرع اسمه «الشركة » بمسافة زائدة كان يُرفض دائماً، واسم مسمى متكرر '
  'في أقسام مختلفة كان يُختار منها عشوائياً.';

-- ─────────────────────────────────────────────────────────────────────────────
-- فحص ذاتي ثابت (لا يستدعي hr_employees_import: هي تشترط دور الموارد البشرية
-- وهوية تنفيذ الترحيل ليست كذلك — درس 20261205000200).
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  v_src  text := pg_get_functiondef('public.hr_employees_import(jsonb, boolean)'::regprocedure);
  v_owner text;
  v_bad  text[] := array[]::text[];
begin
  if v_src is null then raise exception 'HR_IMPORT_MATCH: الدالة غير موجودة'; end if;

  if position('app.hr_match_key(d.name) = app.hr_match_key(t)' in v_src) = 0 then
    v_bad := array_append(v_bad, 'department');
  end if;
  if position('app.hr_match_key(b.name) = app.hr_match_key(t)' in v_src) = 0 then
    v_bad := array_append(v_bad, 'branch');
  end if;
  if position('app.hr_match_key(s.name) = app.hr_match_key(t)' in v_src) = 0 then
    v_bad := array_append(v_bad, 'shift');
  end if;
  if position('HR_IMPORT_JOB_TITLE_AMBIGUOUS' in v_src) = 0 then
    v_bad := array_append(v_bad, 'ambiguous-warning');
  end if;
  -- الصيغة القديمة الضيقة يجب ألا تبقى
  if position($q$where archived_at is null and (name = t or upper(code) = upper(t))$q$ in v_src) > 0 then
    v_bad := array_append(v_bad, 'branch:legacy');
  end if;

  if array_length(v_bad, 1) > 0 then
    raise exception 'HR_IMPORT_MATCH: ناقص %', v_bad;
  end if;

  select r.rolname into v_owner from pg_proc pr join pg_roles r on r.oid = pr.proowner
   where pr.oid = 'public.hr_employees_import(jsonb, boolean)'::regprocedure;
  if v_owner is distinct from 'postgres' then
    raise exception 'HR_IMPORT_MATCH: مالك الدالة % وليس postgres', v_owner;
  end if;

  -- دالة المطابقة تحقّق سلوكاً صحيحاً على الحالات المقيسة
  if app.hr_match_key('الشركة ') is distinct from app.hr_match_key('الشركة') then
    raise exception 'HR_IMPORT_MATCH: المطابقة لا تتسامح مع المسافة الزائدة';
  end if;
  if app.hr_match_key('إدارة عامة') is distinct from app.hr_match_key('ادارة عامه') then
    raise exception 'HR_IMPORT_MATCH: المطابقة لا تتسامح مع الهمزة والتاء المربوطة';
  end if;

  raise notice 'HR_IMPORT_MATCH ok — مطابقة متسامحة للأقسام/الفروع/الشفتات/المسمّيات، والمالك %', v_owner;
end $$;
