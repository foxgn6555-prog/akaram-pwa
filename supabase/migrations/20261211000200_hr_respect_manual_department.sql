-- ─────────────────────────────────────────────────────────────────────────────
-- 20261211000200_hr_respect_manual_department.sql
--
-- المشكلة:
--   app.derive_employee_job_title() يعمل BEFORE INSERT OR UPDATE على employees
--   وينفّذ دائماً:  new.department_id := t.parent_id   (قسم أب المسمى الوظيفي)
--
--   فيتجاهل أي قسم يختاره المستخدم من شاشة «المستخدمون» في التطوير المركزية.
--   شاشة تعديل المستخدم تُرسل department_id صراحةً، فيُحفظ ثم يُستبدل فوراً
--   بقسم أب المسمى — فيظن المستخدم أن الحفظ لم يعمل.
--
--   أُثبت على القاعدة: إرسال «الكراج المركزي» لموظف مسمّاه «مسؤول قسم»
--   (أبوه «العمليات الميدانية») كان يعيد «العمليات الميدانية» دائماً.
--
-- الإصلاح:
--   الاشتقاق يبقى هو السلوك الافتراضي، لكن **القسم المُرسل صراحةً يُحترم**
--   متى اختلف عن القيمة المخزّنة. عملياً:
--     · إدخال بمسمى بلا قسم صريح      ⇒ القسم = أب المسمى   (كما كان)
--     · تحديث بلا تغيير في القسم       ⇒ القسم = أب المسمى   (كما كان)
--     · تحديث بقسم صريح مختلف          ⇒ يُحترم اختيار المستخدم
--     · تغيير المسمى معاً              ⇒ الاشتقاق يعود لأن القسم يصبح stale
--
--   لماذا هذا آمن: أي مسار لم يُرسل فيه القسم صراحةً لا يتغيّر سلوكه إطلاقاً،
--   لأن Postgres لا يمرّر العمود في NEW إن لم يُذكر في UPDATE … SET.
--
--   job_title و is_driver يبقيان مشتقّين دائماً من المسمى — لا تغيير فيهما.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function app.derive_employee_job_title() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare t public.departments;
begin
  if new.job_title_id is not null then
    select * into t from public.departments where id = new.job_title_id;
    if not found or not t.is_job_title then raise exception 'HR_JOB_TITLE_INVALID'; end if;
    if tg_op = 'INSERT' or new.job_title_id is distinct from old.job_title_id then
      if not t.is_active or t.archived_at is not null then raise exception 'HR_JOB_TITLE_INACTIVE'; end if;
    end if;
    new.job_title := t.name;
    new.is_driver := t.drives_vehicles;

    -- 20261211000200: احترام القسم المُرسل صراحةً (شاشة المستخدمين / كادر HR)
    -- نشتق من المسمى فقط حين لم يُرسل قسم، أو حين أُرسل نفس القسم المخزّن
    -- (أي أن المستخدم لم يمسّه)، أو حين تغيّر المسمى نفسه.
    if tg_op = 'INSERT' then
      if new.department_id is null then
        new.department_id := t.parent_id;
      end if;
    elsif new.department_id is distinct from old.department_id then
      -- قسم صريح مختلف عن المخزّن ⇒ اختيار المستخدم يفوز
      null;
    elsif new.job_title_id is distinct from old.job_title_id then
      -- المسمى تغيّر ⇒ أعِد الاشتقاق كي لا يبقى القسم قديماً
      new.department_id := t.parent_id;
    else
      new.department_id := t.parent_id;
    end if;
  else
    new.job_title := null;
    new.is_driver := false;
  end if;
  return new;
end$$;

drop trigger if exists trg_derive_employee_job_title on public.employees;
create trigger trg_derive_employee_job_title before insert or update on public.employees
for each row execute function app.derive_employee_job_title();

revoke all on function app.derive_employee_job_title() from public, anon, authenticated;

-- ─── حارس: لا موظفين مكرّرين بالاسم التام داخل نفس الفرع ───────────────────
-- سبب التكرار المرصود: استيراد Excel مرتين متتاليتين (7 و8 كانون الأول)
-- أنشأ مجموعتين متطابقتين بأرقام وظيفية جديدة. الرقم الوظيفي فريد، والاسم
-- لم يكن محمياً. الحارس أدناه **لا يمنع** الاستيراد — يرفض فقط الإنشاء
-- المباشر لاسم قائم نشط في نفس الفرع بلا رقم قومي مميّز.
create or replace function app.guard_duplicate_employee_name() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.archived_at is not null then return new; end if;
  -- الرقم القومي المميّز يبرّر وجود اسم متطابق (أخوة بنفس الاسم مثلاً)
  if new.national_id_number is not null then return new; end if;
  if exists (
    select 1 from public.employees e
    where e.full_name = new.full_name
      and e.branch_id is not distinct from new.branch_id
      and e.archived_at is null
      and e.id is distinct from new.id
  ) then
    raise exception 'EMPLOYEE_NAME_DUPLICATE: يوجد موظف نشط بنفس الاسم في هذا الفرع (%). أضف الرقم القومي للتمييز أو راجع السجل القائم.', new.full_name;
  end if;
  return new;
end$$;

drop trigger if exists trg_guard_duplicate_employee_name on public.employees;
create trigger trg_guard_duplicate_employee_name before insert on public.employees
for each row execute function app.guard_duplicate_employee_name();

revoke all on function app.guard_duplicate_employee_name() from public, anon, authenticated;

comment on function app.derive_employee_job_title() is
  'يشتق job_title/is_driver من المسمى؛ يحترم department_id المُرسل صراحةً (20261211000200)';
comment on function app.guard_duplicate_employee_name() is
  'يمنع إنشاء موظف نشط بنفس الاسم في نفس الفرع بلا رقم قومي مميّز (20261211000200)';
