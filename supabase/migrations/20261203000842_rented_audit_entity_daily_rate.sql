-- 20261203000842 — تصحيح: السماح بقيمة تدقيق 'daily_rate'
--
-- اكتُشف باختبار حقيقي على الإنتاج: 20261203000840 كتبت صفوف تدقيق بقيمة entity = 'daily_rate'
-- بينما قيد rented_attendance_audit_entity_check يسمح بثماني قيم فقط، فكانت كل محاولة
-- لحفظ أجر يومي تفشل بـ 23514 «new row for relation rented_attendance_audit violates check
-- constraint». لم يكن خطأً في الحساب بل في قائمة التدقيق المسموحة.
--
-- التصحيح: توسيع القيد ليشمل 'daily_rate' مع إبقاء القيم الثماني كما هي (لا حذف، لا إعادة كتابة).

begin;

alter table public.rented_attendance_audit
  drop constraint if exists rented_attendance_audit_entity_check;

alter table public.rented_attendance_audit
  add constraint rented_attendance_audit_entity_check
  check (entity = any (array[
    'day', 'tax', 'discharge', 'salary', 'month', 'rates', 'vehicle_rate', 'day_units',
    'daily_rate'   -- 20261203000842
  ]));

comment on constraint rented_attendance_audit_entity_check on public.rented_attendance_audit is
  '20261203000842: الكيانات القابلة للتدقيق. daily_rate أُضيفت مع الأجر اليومي لكل آلية (20261203000840).';

-- فحص ذاتي: القيمة الجديدة مقبولة والقيم القديمة لم تُفقد
do $check$
declare v_list text;
begin
  select pg_get_constraintdef(c.oid) into v_list
    from pg_constraint c
   where c.conrelid = 'public.rented_attendance_audit'::regclass
     and c.conname = 'rented_attendance_audit_entity_check';
  if v_list not like '%daily_rate%' then
    raise exception 'AUDIT_ENTITY_GUARD: daily_rate غير مسموح بعد التصحيح';
  end if;
  if v_list not like '%vehicle_rate%' or v_list not like '%day_units%' then
    raise exception 'AUDIT_ENTITY_GUARD: فُقدت قيمة قديمة أثناء إعادة بناء القيد';
  end if;
end $check$;

commit;
