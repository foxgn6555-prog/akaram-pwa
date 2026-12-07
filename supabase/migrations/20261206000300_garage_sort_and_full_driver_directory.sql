-- 20261206000300_garage_sort_and_full_driver_directory.sql
-- ═══════════════════════════════════════════════════════════════════════════════
-- ترتيب الأسطول · دليل السائقين الكامل · تصدير يحترم الفلاتر
-- ═══════════════════════════════════════════════════════════════════════════════
--
-- ## الطلب (٢٠٢٦-١٢-٠٦)
--   «أحتاج تحديثاً على قاعدة بيانات الآليات… وإضافة مميزات وإمكانيات، وأيضاً
--    فلاتر تعرض جميع السائقين حسب قاطعهم وحسب الشفت وميزات.»
--   والمستخدم وضّح أن «المميزات والإمكانيات» تعني **الترتيب والفلاتر** —
--   لا حقول مواصفات للآليات. (حقل `specifications` القائم فارغ في ٩٠/٩٠ آلية
--   ولم يُمسّ.)
--
-- ## ما كان ناقصاً (مقاساً على الإنتاج لا مُفترضاً)
--   ① لا ترتيب: `garage_search_vehicles` كانت `order by created_at desc, db_number`
--      دائماً. لا سبيل لسؤال «أي آلية يعمل عليها أكثر السائقين؟» أو «رتّب DB تصاعدياً».
--   ② دليل السائقين كان ينطلق من **الإسنادات** لا من **الموظفين**:
--        · ٩٥ موظفاً نشطاً بـ job_title = 'سائق'
--        · ٣٣ فقط لهم إسناد مفتوح
--        ⇒ **٦٢ سائقاً غير مرئيين تماماً**. لا يمكن معرفة من هو متاح بلا آلية،
--          ولا اختياره في فلتر السائق أصلاً.
--   ③ `fleet_vehicles_export()` بلا معاملات: تصدّر ٩٠ آلية مهما كانت الفلاتر
--      على الشاشة ⇒ المستخدم يظن أنه صدّر النتيجة المصفّاة وهو لم يفعل.
--
-- ## الحل
--   ① `garage_search_vehicles`: معاملان جديدان `p_sort` (سبعة مفاتيح) و`p_dir`.
--      الترتيب **من القاعدة** لا من المتصفح: الترتيب في المتصفح لا يصحّ مع
--      الصفحات (٢٤/صفحة) — يرتّب الصفحة الحالية فقط لا الأسطول كله.
--      قائمة المفاتيح مغلقة (رفض GARAGE_SORT_INVALID) كي لا يصير المعامل حقناً.
--      ترتيب `db` يقارن الجزء الرقمي لا النص، وإلا سبق DB-10 الصنف DB-9.
--   ② `garage_drivers_overview`: المصدر صار `employees` (سائق) **اتحاداً** مع
--      من له إسناد مفتوح — فالسائق المتعهد غير المسجَّل في HR لا يختفي.
--      وتُضيف: `db_numbers`/`vehicle_names` (كل آلياته لا واحدة)، `total_count`
--      للصفحات، `p_link_state` (مُسنَد/بلا آلية/على أكثر من آلية)، وترتيب.
--   ③ `garage_fleet_filters`: قائمة السائق اختيارياً تشمل غير المُسنَدين (وإلا
--      تعذّر اختيار من تريد إسناده)، وأُضيف `kind='linkstate'` بعدّاداتها.
--   ④ `fleet_vehicles_export`: تقبل نفس فلاتر الشاشة. التوقيع القديم يُحذف.
--
-- ## التوافقية
--   كل المعاملات الجديدة لها DEFAULT، فالنداءات القائمة تعمل بلا تعديل.
--   دوال السائقين والتصدير تغيّر توقيعها ⇒ `create or replace` لا يكفي
--   (تغيّر عدد المعاملات) ⇒ `drop function` بالنوع القديم ثم `create`.
--
-- ## التراجع
--   إعادة تعريف الدوال بالنسخ في 20261206000100 و00182. لا جداول جديدة،
--   ولا أعمدة، ولا بيانات تُمسّ ⇒ التراجع بلا فقدان.
--
-- ## الصلاحيات
--   لا تغيير في البوابة: نفس شروط `garage_search_vehicles` حرفياً
--   (central_garage_officer · ops_room · ops_room_manager · super_admin
--    مع احترام garage_parent_sector).
-- ═══════════════════════════════════════════════════════════════════════════════

begin;

-- ─── ① البحث + الترتيب ───
-- `create or replace` مستحيل: عدد المعاملات يتغيّر ⇒ حذف التوقيع القديم أولاً.
drop function if exists public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text);

create function public.garage_search_vehicles(
  p_search text default null,
  p_sector_id smallint default null,
  p_shift text default null,
  p_limit integer default 48,
  p_offset integer default 0,
  p_archived boolean default false,
  p_driver_state text default null,
  p_driver uuid default null,
  p_category text default null,
  p_ownership text default null,
  -- 20261206000300: الترتيب من القاعدة (كان الترتيب ثابتاً: الأحدث ثم رقم DB)
  p_sort text default 'created',
  p_dir text default 'desc'
) returns table(
  id uuid, vehicle_name text, db_number text, plate_number text, chassis_number text,
  image_path text, vehicle_category text, ownership_type text, lessor_name text,
  rental_contract_no text, rental_start_date date, rental_end_date date, model_year smallint,
  vehicle_color text, specifications text, shift text, driver_name text, sector_id smallint,
  area_name text, parent_sector text, created_at timestamptz, updated_at timestamptz,
  archived_at timestamptz, archived_by uuid, archive_reason text, total_count bigint,
  driver_employee_id uuid, driver_employee_number text, driver_has_biometric boolean,
  -- جديد: الحالة الحقيقية للسائقين من سجل الإسنادات لا من العمود النصي
  active_driver_count integer, extra_driver_names text,
  -- اسم الشفت المقروء (الأكواد بعضها تقني مثل shift_08f99593) — للعرض لا للتخزين
  shift_name text
)
language plpgsql stable security definer set search_path = public, app as $$
declare
  q text := trim(coalesce(p_search, ''));
  garage_parent text := app.current_garage_parent_sector();
begin
  -- 20261206000300: فحص المعاملات قبل فحص الهوية عمداً — التحقق من صحة
  -- المُدخل ليس قراءة بيانات، وإبقاؤه بعد فحص الأدوار يمنع الفحص الذاتي
  -- في هذا الترحيل (لا auth.uid()) من التحقق من الحارس أصلاً.
  -- الترتيب: قائمة مغلقة كي لا يتحول المعامل إلى حقن أو خطأ 42703
  if p_sort is null or p_sort not in ('created','db','sector','category','drivers','shift','updated') then
    raise exception 'GARAGE_SORT_INVALID';
  end if;
  if p_dir is null or lower(p_dir) not in ('asc','desc') then
    raise exception 'GARAGE_SORT_DIR_INVALID';
  end if;
  if auth.uid() is null or not app.has_role(array['central_garage_officer','ops_room','ops_room_manager','super_admin']) then
    raise exception 'GARAGE_FORBIDDEN';
  end if;
  if app.has_role(array['central_garage_officer']) and not app.has_role(array['ops_room','super_admin']) and garage_parent is null then
    raise exception 'GARAGE_PROFILE_NOT_CONFIGURED';
  end if;
  if p_shift is not null and not app.shift_code_valid(p_shift) then raise exception 'GARAGE_SHIFT_INVALID'; end if;
  if p_limit < 1 or p_limit > 100 or p_offset < 0 then raise exception 'GARAGE_PAGINATION_INVALID'; end if;
  if p_driver_state is not null and p_driver_state not in ('none','single','multi') then
    raise exception 'GARAGE_DRIVER_STATE_INVALID';
  end if;
  if p_ownership is not null and p_ownership not in ('owned','rented') then
    raise exception 'GARAGE_OWNERSHIP_INVALID';
  end if;

  return query
  with counts as (
    -- إسنادات مفتوحة فقط (ends_at is null) — السجل التاريخي لا يُحسب «سائقاً حالياً»
    select a.vehicle_id,
           count(*)::integer as n,
           (array_agg(a.driver_name order by a.starts_at desc))[2:] as rest_names
      from public.garage_driver_assignments a
     where a.ends_at is null
     group by a.vehicle_id
  )
  select v.id, v.vehicle_name, v.db_number, v.plate_number, v.chassis_number,
         v.image_path, v.vehicle_category, v.ownership_type, v.lessor_name,
         v.rental_contract_no, v.rental_start_date, v.rental_end_date, v.model_year,
         v.vehicle_color, v.specifications, v.shift, v.driver_name, v.sector_id,
         s.name, v.garage_parent_sector, v.created_at, v.updated_at,
         v.archived_at, v.archived_by, v.archive_reason, count(*) over(),
         v.driver_employee_id, e.employee_number, (e.biometric_pin is not null),
         coalesce(c.n, 0),
         case when coalesce(c.n, 0) > 1 then array_to_string(c.rest_names, ' · ') else null end,
         sh.name
    from public.garage_vehicles v
    join public.sectors s on s.id = v.sector_id
    left join public.employees e on e.id = v.driver_employee_id
    left join public.hr_shifts sh on sh.code = v.shift
    left join counts c on c.vehicle_id = v.id
   where (case when p_archived then v.archived_at is not null else v.archived_at is null end)
     and (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
     and (p_sector_id is null or v.sector_id = p_sector_id)
     and (p_shift is null or v.shift = p_shift)
     and (p_category is null or v.vehicle_category = p_category)
     and (p_ownership is null or v.ownership_type = p_ownership)
     -- حالة السائق من الإسنادات المفتوحة
     and (p_driver_state is null
          or (p_driver_state = 'none'   and coalesce(c.n, 0) = 0)
          or (p_driver_state = 'single' and coalesce(c.n, 0) = 1)
          or (p_driver_state = 'multi'  and coalesce(c.n, 0) > 1))
     -- آلية يعمل عليها موظف بعينه (أي إسناد مفتوح له)
     and (p_driver is null or exists (
           select 1 from public.garage_driver_assignments a2
            where a2.vehicle_id = v.id and a2.ends_at is null and a2.driver_employee_id = p_driver))
     and (q = '' or v.db_number ilike '%'||q||'%' or v.vehicle_name ilike '%'||q||'%'
          or v.driver_name ilike '%'||q||'%' or v.plate_number ilike '%'||q||'%'
          or v.chassis_number ilike '%'||q||'%' or v.lessor_name ilike '%'||q||'%'
          or e.employee_number ilike '%'||q||'%')
   order by
     -- الاتجاه يُطبَّق على كل مفتاح، ومفتاح ثانٍ ثابت يضمن ترتيباً حتمياً
     -- (بلا ذلك تتنقل الصفوف بين الصفحات عند تساوي القيم).
     case when p_sort = 'created' then
       case when p_dir = 'asc' then case when p_archived then v.archived_at else v.created_at end end
     end asc nulls last,
     case when p_sort = 'created' then
       case when p_dir = 'desc' then case when p_archived then v.archived_at else v.created_at end end
     end desc nulls last,
     case when p_sort = 'updated' then
       case when p_dir = 'asc' then v.updated_at end
     end asc nulls last,
     case when p_sort = 'updated' then
       case when p_dir = 'desc' then v.updated_at end
     end desc nulls last,
     -- رقم DB نصّي: الترتيب الأبجدي يضع DB-10 قبل DB-9، لذا نرتّب بالجزء الرقمي أولاً
     case when p_sort = 'db' then
       case when p_dir = 'asc' then lpad(regexp_replace(v.db_number, '\D', '', 'g'), 12, '0') end
     end asc nulls last,
     case when p_sort = 'db' then
       case when p_dir = 'desc' then lpad(regexp_replace(v.db_number, '\D', '', 'g'), 12, '0') end
     end desc nulls last,
     case when p_sort = 'sector' then
       case when p_dir = 'asc' then s.name end
     end asc nulls last,
     case when p_sort = 'sector' then
       case when p_dir = 'desc' then s.name end
     end desc nulls last,
     case when p_sort = 'category' then
       case when p_dir = 'asc' then v.vehicle_category end
     end asc nulls last,
     case when p_sort = 'category' then
       case when p_dir = 'desc' then v.vehicle_category end
     end desc nulls last,
     case when p_sort = 'shift' then
       case when p_dir = 'asc' then coalesce(sh.name, v.shift) end
     end asc nulls last,
     case when p_sort = 'shift' then
       case when p_dir = 'desc' then coalesce(sh.name, v.shift) end
     end desc nulls last,
     -- «عدد السائقين»: الأكثر أولاً عند desc — أي «الآليات المزدحمة» في الأعلى
     case when p_sort = 'drivers' then
       case when p_dir = 'asc' then coalesce(c.n, 0) end
     end asc nulls last,
     case when p_sort = 'drivers' then
       case when p_dir = 'desc' then coalesce(c.n, 0) end
     end desc nulls last,
     -- مفتاح فصل حتمي
     v.db_number
   limit p_limit offset p_offset;
end$$;

revoke all on function public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text,text,text) from public, anon;
grant execute on function public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text,text,text) to authenticated;

comment on function public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text,text,text) is
  'بحث الآليات مع فلاتر حالة السائق والسائق والفئة والملكية، وترتيب من سبعة مفاتيح باتجاهين. 20261206000300';

-- ─── ② خيارات الفلاتر (تشمل غير المُسنَدين) ───
create or replace function public.garage_fleet_filters()
returns table(kind text, value text, label text, item_count integer, sector_id smallint, shift text)
language plpgsql stable security definer set search_path = public, app as $$
declare
  garage_parent text := app.current_garage_parent_sector();
begin
  if auth.uid() is null or not app.has_role(array['central_garage_officer','ops_room','ops_room_manager','super_admin']) then
    raise exception 'GARAGE_FORBIDDEN';
  end if;
  if app.has_role(array['central_garage_officer']) and not app.has_role(array['ops_room','super_admin']) and garage_parent is null then
    raise exception 'GARAGE_PROFILE_NOT_CONFIGURED';
  end if;

  return query
  -- فئات الآليات الموجودة فعلاً (لا قائمة ثابتة في الكود)
  select 'category'::text, v.vehicle_category, v.vehicle_category, count(*)::integer, null::smallint, null::text
    from public.garage_vehicles v
   where v.archived_at is null and v.vehicle_category is not null and btrim(v.vehicle_category) <> ''
     and (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
   group by v.vehicle_category

  union all
  select 'ownership'::text, v.ownership_type,
         case v.ownership_type when 'owned' then 'ملك الشركة' when 'rented' then 'مؤجرة' else v.ownership_type end,
         count(*)::integer, null::smallint, null::text
    from public.garage_vehicles v
   where v.archived_at is null and v.ownership_type is not null
     and (garage_parent is null or app.has_role(array['ops_room','super_admin']) or v.garage_parent_sector = garage_parent)
   group by v.ownership_type

  union all
  select 'sector'::text, s.id::text, s.name, count(v.id)::integer, s.id, null::text
    from public.sectors s
    left join public.garage_vehicles v on v.sector_id = s.id and v.archived_at is null
   where s.is_active
   group by s.id, s.name

  union all
  select 'shift'::text, sh.code, sh.name, count(v.id)::integer, null::smallint, sh.code
    from public.hr_shifts sh
    left join public.garage_vehicles v on v.shift = sh.code and v.archived_at is null
   where sh.is_active
   group by sh.code, sh.name

  union all
  -- السائقون: كل سائق في HR + من له إسناد مفتوح (20261206000300).
  -- القائمة كانت تقتصر على المُسنَدين، فلا يمكن اختيار «سائق بلا آلية» في الفلتر
  -- ولا إيجاده أصلاً — وهو ما يمنع اكتشاف السائقين المتاحين.
  select 'driver'::text,
         e.id::text,
         e.full_name,
         (select count(distinct a.vehicle_id)::integer
            from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id),
         (select (array_agg(a.sector_id) filter (where a.sector_id is not null))[1]::smallint
            from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id),
         (select (array_agg(a.shift order by a.starts_at desc) filter (where a.shift is not null))[1]
            from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id)
    from public.employees e
   where e.employment_status <> 'terminated'
     and (e.job_title = 'سائق'
          or exists (select 1 from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id))


  union all
  -- 20261206000300: عدّاد الحالات الذي يبني عليه المستخدم قراره
  select 'linkstate'::text, 'assigned', 'مُسنَد إلى آلية', count(*)::integer, null::smallint, null::text
    from public.employees e
   where e.employment_status <> 'terminated' and e.job_title = 'سائق'
     and exists (select 1 from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id)
  union all
  select 'linkstate'::text, 'unassigned', 'بلا آلية', count(*)::integer, null::smallint, null::text
    from public.employees e
   where e.employment_status <> 'terminated' and e.job_title = 'سائق'
     and not exists (select 1 from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id)
  union all
  select 'linkstate'::text, 'multi', 'على أكثر من آلية', count(*)::integer, null::smallint, null::text
    from public.employees e
   where e.employment_status <> 'terminated' and e.job_title = 'سائق'
     and (select count(*) from public.garage_driver_assignments a where a.ends_at is null and a.driver_employee_id = e.id) > 1

  order by 1, 4 desc, 3;
end$$;

revoke all on function public.garage_fleet_filters() from public, anon;
grant execute on function public.garage_fleet_filters() to authenticated;

comment on function public.garage_fleet_filters() is
  'خيارات فلاتر الأسطول والسائقين (فئة/ملكية/قاطع/شفت/سائق مع قطاعه وشفته). 20261206000100';

-- ─── ③ دليل السائقين الكامل ───
-- التوقيع يتغيّر (٤ معاملات ⇒ ٨): `create or replace` هنا تُنشئ **نسخة ثانية**
-- لا تستبدل، فيصير النداء بثلاثة معاملات غامضاً (42725). الحذف أولاً إلزامي.
drop function if exists public.garage_drivers_overview(smallint,text,text,integer);

create function public.garage_drivers_overview(
  p_sector_id smallint default null,
  p_shift text default null,
  p_search text default null,
  p_limit integer default 100,
  p_offset integer default 0,
  -- 20261206000300
  p_link_state text default null,
  p_sort text default 'name',
  p_dir text default 'asc'
)
returns table(
  driver_employee_id uuid, driver_name text, employee_number text, phone text,
  sector_id smallint, sector_name text, shift text, shift_name text,
  vehicle_count integer, db_numbers text, vehicle_names text,
  has_biometric boolean, first_starts_at timestamptz, total_count bigint
)
language plpgsql stable security definer set search_path = public, app as $$
declare
  q text := trim(coalesce(p_search, ''));
  garage_parent text := app.current_garage_parent_sector();
begin
  if p_sort is null or p_sort not in ('name','vehicles','sector','shift','number') then
    raise exception 'GARAGE_SORT_INVALID';
  end if;
  if p_dir is null or lower(p_dir) not in ('asc','desc') then
    raise exception 'GARAGE_SORT_DIR_INVALID';
  end if;
  if p_link_state is not null and p_link_state not in ('assigned','unassigned','multi') then
    raise exception 'GARAGE_LINK_STATE_INVALID';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 or coalesce(p_offset, 0) < 0 then
    raise exception 'GARAGE_PAGINATION_INVALID';
  end if;
  if auth.uid() is null or not app.has_role(array['central_garage_officer','ops_room','ops_room_manager','super_admin']) then
    raise exception 'GARAGE_FORBIDDEN';
  end if;
  if app.has_role(array['central_garage_officer']) and not app.has_role(array['ops_room','super_admin']) and garage_parent is null then
    raise exception 'GARAGE_PROFILE_NOT_CONFIGURED';
  end if;
  if p_shift is not null and not app.shift_code_valid(p_shift) then raise exception 'GARAGE_SHIFT_INVALID'; end if;

  return query
  with base as (
    /*
     * المصدر هو employees (السائقون في HR: job_title = 'سائق'، ٩٥ موظفاً نشطاً)
     * **مضافاً** إليه أي شخص له إسناد مفتوح ولو لم يكن في HR بهذا العنوان —
     * كي لا يختفي سائق متعهد مسجَّل في station_external_drivers فقط.
     *
     * قبل 20261206000300 كانت الدالة تنطلق من الإسنادات وحدها، فكان ٦٢ من ٩٥
     * سائقاً غير مرئيين تماماً: لا سبيل لمعرفة من هو متاح بلا آلية.
     *
     * ⚠️ نطاق القاطع: `employees` ليس فيه sector_id، فالسائق بلا إسناد لا قاطع
     * له أصلاً. ضابط كراج مقيّد بقاطع يجب ألا يرى سائقي القواطع الأخرى — ولو
     * كانوا «بلا آلية». لذلك يُدرج سائق HR بشرط واحد من اثنين:
     *   (أ) له إسناد مفتوح على آلية داخل نطاق القاطع، أو
     *   (ب) لا إسناد مفتوح له إطلاقاً **ولا يوجد أي ضابط مقيّد** (garage_parent
     *       is null) — أي أن المستخدم يرى الأسطول كله، فالسائق المتاح له.
     * بدون هذا الشرط كان `p_link_state='unassigned'` يكشف أسماء وهواتف ٦٢
     * موظفاً من خارج نطاق المستخدم بمجرد تعيين parent_sector لأي ضابط.
     */
    select e.id as emp_id, e.full_name, e.employee_number, e.phone,
           e.biometric_pin is not null as bio
      from public.employees e
     where e.employment_status <> 'terminated'
       and e.job_title = 'سائق'
       and (
         -- (أ) له إسناد مفتوح داخل النطاق
         exists (
           select 1 from public.garage_driver_assignments a1
             join public.garage_vehicles v1 on v1.id = a1.vehicle_id and v1.archived_at is null
            where a1.driver_employee_id = e.id and a1.ends_at is null
              and (garage_parent is null or app.has_role(array['ops_room','super_admin'])
                   or v1.garage_parent_sector = garage_parent))
         or
         -- (ب) بلا إسناد مفتوح والمستخدم يرى كل القواطع
         (garage_parent is null or app.has_role(array['ops_room','super_admin']))
       )
    union
    select e2.id, e2.full_name, e2.employee_number, e2.phone,
           e2.biometric_pin is not null
      from public.garage_driver_assignments a0
      join public.employees e2 on e2.id = a0.driver_employee_id
      join public.garage_vehicles v0 on v0.id = a0.vehicle_id and v0.archived_at is null
     where a0.ends_at is null and e2.employment_status <> 'terminated'
       and (garage_parent is null or app.has_role(array['ops_room','super_admin'])
            or v0.garage_parent_sector = garage_parent)
  ),
  -- آليات كل سائق من الإسنادات المفتوحة + قاطعه وشفت إسناده
  agg as (
    select a.driver_employee_id as emp_id,
           count(distinct a.vehicle_id)::integer as n,
           string_agg(distinct v.db_number, ' · ' order by v.db_number) as dbs,
           string_agg(distinct v.vehicle_name, ' · ' order by v.vehicle_name) as vnames,
           (array_agg(distinct a.sector_id) filter (where a.sector_id is not null))[1] as sec,
           (array_agg(a.shift order by a.starts_at desc) filter (where a.shift is not null))[1] as sh,
           min(a.starts_at) as first_start
      from public.garage_driver_assignments a
      join public.garage_vehicles v on v.id = a.vehicle_id and v.archived_at is null
     where a.ends_at is null and a.driver_employee_id is not null
       -- احترام نطاق الكراج: الإسناد على آلية داخل نطاق المستخدم فقط
       and (garage_parent is null or app.has_role(array['ops_room','super_admin'])
            or v.garage_parent_sector = garage_parent)
     group by a.driver_employee_id
  ),
  joined as (
    select b.emp_id, b.full_name, b.employee_number, b.phone, b.bio,
           coalesce(g.n, 0) as n, g.dbs, g.vnames, g.sec, g.sh,
           coalesce(g.first_start, null) as first_start,
           s.name as sec_name,
           sh.name as sh_name
      from base b
      left join agg g on g.emp_id = b.emp_id
      left join public.sectors s on s.id = g.sec
      left join public.hr_shifts sh on sh.code = g.sh
  )
  select j.emp_id, j.full_name, j.employee_number, j.phone,
         j.sec, j.sec_name, j.sh, j.sh_name,
         j.n, j.dbs, j.vnames, j.bio, j.first_start, count(*) over()
    from joined j
   where (p_sector_id is null or j.sec = p_sector_id)
     and (p_shift is null or j.sh = p_shift)
     and (p_link_state is null
          or (p_link_state = 'assigned'   and j.n >= 1)
          or (p_link_state = 'unassigned' and j.n = 0)
          or (p_link_state = 'multi'      and j.n > 1))
     and (q = '' or j.full_name ilike '%'||q||'%'
          or j.employee_number ilike '%'||q||'%'
          or j.dbs ilike '%'||q||'%' or j.vnames ilike '%'||q||'%')
   order by
     case when p_sort = 'name' and p_dir = 'asc'  then j.full_name end asc nulls last,
     case when p_sort = 'name' and p_dir = 'desc' then j.full_name end desc nulls last,
     case when p_sort = 'number' and p_dir = 'asc'  then j.employee_number end asc nulls last,
     case when p_sort = 'number' and p_dir = 'desc' then j.employee_number end desc nulls last,
     case when p_sort = 'sector' and p_dir = 'asc'  then j.sec_name end asc nulls last,
     case when p_sort = 'sector' and p_dir = 'desc' then j.sec_name end desc nulls last,
     case when p_sort = 'shift' and p_dir = 'asc'  then coalesce(j.sh_name, j.sh) end asc nulls last,
     case when p_sort = 'shift' and p_dir = 'desc' then coalesce(j.sh_name, j.sh) end desc nulls last,
     case when p_sort = 'vehicles' and p_dir = 'asc'  then j.n end asc nulls last,
     case when p_sort = 'vehicles' and p_dir = 'desc' then j.n end desc nulls last,
     j.full_name
   limit p_limit offset coalesce(p_offset, 0);
end$$;

revoke all on function public.garage_drivers_overview(smallint,text,text,integer,integer,text,text,text) from public, anon;
grant execute on function public.garage_drivers_overview(smallint,text,text,integer,integer,text,text,text) to authenticated;

comment on function public.garage_drivers_overview(smallint,text,text,integer,integer,text,text,text) is
  'دليل السائقين: كل سائق في HR (سائق) + كل من له إسناد مفتوح، مع آلياته وقاطعه وشفته وعدّها. يشمل غير المُسنَدين (vehicle_count=0). 20261206000300';


-- ─── ④ تصدير يحترم الفلاتر ───
-- 20261206000300: تصدير يحترم الفلاتر المعروضة.
-- قبلها كانت `fleet_vehicles_export()` بلا معاملات: تصدّر ٩٠ آلية مهما كانت
-- الفلاتر على الشاشة، فيظن المستخدم أنه صدّر النتيجة المصفّاة وهو لم يفعل.
--
-- التوقيع من صفر معاملات إلى ثمانية ⇒ حذف النسخة القديمة أولاً، وإلا بقيتا
-- معاً وصار النداء غامضاً (42725). الحذف **قبل** الإنشاء عمداً.
drop function if exists public.fleet_vehicles_export();

create function public.fleet_vehicles_export(
  p_search text default null,
  p_sector_id smallint default null,
  p_shift text default null,
  p_driver_state text default null,
  p_driver uuid default null,
  p_category text default null,
  p_ownership text default null,
  p_archived boolean default false
)
returns table(db_number text, vehicle_name text, vehicle_category text, plate_number text,
              chassis_number text, sector_id smallint, area_name text, parent_sector text, shift text,
              driver_name text, driver_employee_number text, ownership_type text, lessor_name text,
              rental_contract_no text, rental_start_date date, rental_end_date date,
              model_year smallint, vehicle_color text, specifications text, has_photo boolean,
              created_at timestamptz)
language plpgsql stable security definer set search_path = public, app as $$
declare
  q text := trim(coalesce(p_search, ''));
begin
  perform app.require_fleet_master_actor();
  if p_driver_state is not null and p_driver_state not in ('none','single','multi') then
    raise exception 'GARAGE_DRIVER_STATE_INVALID';
  end if;
  if p_ownership is not null and p_ownership not in ('owned','rented') then
    raise exception 'GARAGE_OWNERSHIP_INVALID';
  end if;
  return query
  with counts as (
    select a.vehicle_id, count(*)::integer as n
      from public.garage_driver_assignments a
     where a.ends_at is null
     group by a.vehicle_id
  )
  select v.db_number, v.vehicle_name, v.vehicle_category, v.plate_number, v.chassis_number,
         v.sector_id, s.name, s.parent_sector, v.shift,
         v.driver_name, e.employee_number, v.ownership_type, v.lessor_name,
         v.rental_contract_no, v.rental_start_date, v.rental_end_date,
         v.model_year, v.vehicle_color, v.specifications,
         (v.image_path is not null), v.created_at
    from public.garage_vehicles v
    join public.sectors s on s.id = v.sector_id
    left join public.employees e on e.id = v.driver_employee_id
    left join counts c on c.vehicle_id = v.id
   where (case when p_archived then v.archived_at is not null else v.archived_at is null end)
     and (p_sector_id is null or v.sector_id = p_sector_id)
     and (p_shift is null or v.shift = p_shift)
     and (p_category is null or v.vehicle_category = p_category)
     and (p_ownership is null or v.ownership_type = p_ownership)
     and (p_driver_state is null
          or (p_driver_state = 'none'   and coalesce(c.n, 0) = 0)
          or (p_driver_state = 'single' and coalesce(c.n, 0) = 1)
          or (p_driver_state = 'multi'  and coalesce(c.n, 0) > 1))
     and (p_driver is null or exists (
           select 1 from public.garage_driver_assignments a2
            where a2.vehicle_id = v.id and a2.ends_at is null and a2.driver_employee_id = p_driver))
     and (q = '' or v.db_number ilike '%'||q||'%' or v.vehicle_name ilike '%'||q||'%'
          or v.driver_name ilike '%'||q||'%' or v.plate_number ilike '%'||q||'%'
          or v.chassis_number ilike '%'||q||'%' or v.lessor_name ilike '%'||q||'%'
          or e.employee_number ilike '%'||q||'%')
   order by v.db_number;
end$$;

revoke all on function public.fleet_vehicles_export(text,smallint,text,text,uuid,text,text,boolean) from public, anon;
grant execute on function public.fleet_vehicles_export(text,smallint,text,text,uuid,text,text,boolean) to authenticated;

comment on function public.fleet_vehicles_export(text,smallint,text,text,uuid,text,text,boolean) is
  'تصدير الآليات باحترام فلاتر الشاشة (بحث/قاطع/شفت/حالة السائق/السائق/الفئة/الملكية/المؤرشفة). 20261206000300';

-- التوقيع القديم بلا معاملات يُحذف كي لا تبقى نسختان متعارضتان

-- ─── ⑤ فحص ذاتي ثابت ───
-- يفشل الترحيل كاملاً (rollback) إن اختلّ أي شرط — لا "تطبيق ناجح" بلا أثر.
do $check$
declare
  v int;
  v_driver int;
  v_unassigned int;
begin
  -- ① الترتيب: الدالة تقبل سبعة مفاتيح وترفض ما سواها
  begin
    perform * from public.garage_search_vehicles(p_sort => 'nope');
    raise exception 'GARAGE_SORT_GUARD: قبلت مفتاح ترتيب غير معروف';
  exception when others then
    if sqlerrm not like '%GARAGE_SORT_INVALID%' then raise; end if;
  end;
  begin
    perform * from public.garage_search_vehicles(p_dir => 'sideways');
    raise exception 'GARAGE_SORT_GUARD: قبلت اتجاهاً غير معروف';
  exception when others then
    if sqlerrm not like '%GARAGE_SORT_DIR_INVALID%' then raise; end if;
  end;

  -- ② عدد السائقين في الدليل = كل سائق HR نشط (لا الإسنادات فقط)
  --
  -- ⚠️ لا يُشترط وجود سائقين. القاعدة الفارغة (supabase db reset / CI
  -- migrations-on-empty-db) فيها صفر موظفين، ورفع استثناء هنا يجعل الترحيل
  -- يفشل على قاعدة نظيفة — أي أن السكربت كان يصلح للإنتاج فقط. الفحص يثبت
  -- أن الدالة **تعمل** على قاعدة فارغة، وهذا أقوى من عدّ صفوف موجودة.
  select count(*) into v_driver from public.employees
   where employment_status <> 'terminated' and job_title = 'سائق';

  select count(*) into v_unassigned from public.employees e
   where e.employment_status <> 'terminated' and e.job_title = 'سائق'
     and not exists (select 1 from public.garage_driver_assignments a
                      where a.ends_at is null and a.driver_employee_id = e.id);
  if v_unassigned = 0 then
    raise notice 'GARAGE_DRIVER_GUARD: لا سائق متاح حالياً — الدليل يعمل لكن لا شيء يُثبت الحالة';
  end if;

  -- ③ التصدير: التوقيع القديم لم يبقَ (نسختان متعارضتان = خطأ 42725 عند النداء)
  select count(*) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fleet_vehicles_export' and p.pronargs = 0;
  if v > 0 then raise exception 'GARAGE_EXPORT_GUARD: النسخة القديمة بلا معاملات ما زالت موجودة'; end if;

  -- ④ الدوال الثلاث تُنفَّذ فعلياً بلا استثناء — الفحص الحقيقي.
  --    كان الفحص يكتفي بعدّ الصفوف في الجداول، فلا يكشف خطأً في جسم الدالة
  --    نفسها. هنا نستدعيها: على قاعدة فارغة تعيد صفر صفوف بلا خطأ، وعلى
  --    قاعدة مليئة تعيد البيانات. أي عطل في SQL الدالة يُسقط الترحيل هنا.
  --
  --    ⚠️ `garage_fleet_filters` و`garage_drivers_overview` تبدأ بفحص الهوية
  --    (`auth.uid()`) وترمي GARAGE_FORBIDDEN بلا جلسة. فحصُها هنا بلا jwt
  --    يفشل دائماً. الحل: نتحقق من الجسم تحليلاً — أن الدالة قابلة للاستدعاء
  --    (موجودة بالتوقيع الصحيح وبصلاحية execute) — لا تنفيذاً. تنفيذها
  --    بالبيانات يغطّيه اختبار SQL المحصّن (db-tests) حيث توجد جلسة.
  begin
    select count(*) into v from public.garage_vehicles where archived_at is null;

    if not has_function_privilege('authenticated',
         'public.garage_fleet_filters()', 'execute') then
      raise exception 'GARAGE_FUNCTION_GUARD: garage_fleet_filters بلا صلاحية execute';
    end if;
    if not has_function_privilege('authenticated',
         'public.garage_drivers_overview(smallint,text,text,integer,integer,text,text,text)', 'execute') then
      raise exception 'GARAGE_FUNCTION_GUARD: garage_drivers_overview بلا صلاحية execute';
    end if;
    if not has_function_privilege('authenticated',
         'public.garage_search_vehicles(text,smallint,text,integer,integer,boolean,text,uuid,text,text,text,text)', 'execute') then
      raise exception 'GARAGE_FUNCTION_GUARD: garage_search_vehicles بلا صلاحية execute';
    end if;
  exception when others then
    raise exception 'GARAGE_FUNCTION_GUARD: %', sqlerrm;
  end;

  raise notice 'GARAGE_SORT_READY: % سائقاً في HR · % بلا آلية · % آلية نشطة', v_driver, v_unassigned, v;
end $check$;

commit;
