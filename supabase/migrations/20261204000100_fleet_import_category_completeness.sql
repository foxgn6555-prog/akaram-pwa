-- 20261204000100 · إكمال تصنيفات استيراد الآليات + الاستيراد مبدأ «لا تلمس ما ليس في الملف»
-- ────────────────────────────────────────────────────────────────────────────────
-- المشكلة: 00182/00320 تعرفان 9 تصنيفات بينما public.vehicle_categories فيه 16
-- (كيا، كنتر، تك، سكس، نسافة، ناقلة حاويات مكبسية، كابسة وسط). فتُسجَّل «أخرى» خطأً.
-- الحل: التصنيف يُحلّ من جدول التصنيفات مباشرة (مصدر واحد) + مرادفات عربية مختصرة.
--
-- وأيضاً: p_partial_update — عند التحديث لا يُمَس عمود لم يرده الملف.
-- هذه الحماية تمنع محوَ العقود/المؤجّر/السائق من ملف استرداد لا يحملها (عيب مُثبَت).

create or replace function app.vehicle_category_resolve(p_text text) returns text
language plpgsql stable security definer set search_path = public, app as $$
declare t text := app.fleet_norm_text(coalesce(p_text, '')); c text;
begin
  if t = '' then return null; end if;
  -- ① رمز معتمد كما هو (أو باختلاف حالة الأحرف)
  select vc.code into c from public.vehicle_categories vc
   where vc.active and lower(vc.code) = lower(trim(p_text)) limit 1;
  if c is not null then return c; end if;
  -- ② اسم معتمد كما هو في جدول التصنيفات
  select vc.code into c from public.vehicle_categories vc
   where vc.active and app.fleet_norm_text(vc.label) = t limit 1;
  if c is not null then return c; end if;
  -- ③ مرادفات عربية شائعة لا تطابق الاسم المعتمد حرفياً
  c := case
    when t in ('كابسه صغيره', 'كابسة صغيرة') then 'compactor_small'
    when t in ('كابسه وسط', 'كابسه متوسطه', 'كابسه متوسط') then 'compactor_medium'
    when t in ('كابسه كبيره', 'كابسه كبيره 12', 'كباسه') then 'compactor_large'
    when t like 'كابس%' then 'compactor_large'
    when t in ('كميون', 'شاحنه', 'لوري') then 'truck'
    when t in ('شفل كبير', 'شفل صغير', 'باكو') then 'shovel'
    when t in ('قلاب', 'دبابه') then 'tipper'
    when t in ('تنكر', 'صهريج', 'حوضيه', 'تنكر ماء') then 'tanker'
    when t in ('كناسه', 'مكنسه', 'كناسه شوارع') then 'sweeper'
    when t in ('سترات', 'استريت') then 'strat'
    when t in ('كيا', 'كيا سكس') then 'kia'
    when t in ('كنتر', 'كنتر 5 طن') then 'canter'
    when t in ('تك', 'تك 7 طن') then 'tak'
    when t in ('سكس', 'سكس 10 طن') then 'six'
    when t in ('نسافه', 'نسافه ماء') then 'nasafa'
    when t in ('ناقله حاويات', 'ناقله حاويات مكبسيه', 'حاويات') then 'container_carrier'
    else null end;
  if c is not null and exists (select 1 from public.vehicle_categories vc where vc.code = c and vc.active) then
    return c;
  end if;
  return null;
end$$;

-- الاستيراد: تصنيف إلزامي + إصلاح التصنيف عبر الجدول + عدم المسّ بما ليس في الملف
create or replace function public.fleet_vehicles_import(p_rows jsonb, p_dry_run boolean, p_update_existing boolean, p_partial_update boolean)
returns jsonb language plpgsql security definer set search_path = public, app as $$
declare
  u uuid := app.require_fleet_master_actor();
  r jsonb; i int := 0; results jsonb := '[]'::jsonb; errs text[]; warns text[]; seen text[] := '{}';
  v_db text; v_name text; v_plate text; v_chassis text; v_sector smallint; v_shift text; v_cat text; v_own text; v_lessor text; v_year smallint; v_action text; v_id uuid;
  e public.employees; v_driver text; existing public.garage_vehicles; t text;
  h_own boolean; h_let boolean; h_start boolean; h_end boolean;   -- عيّنها المستخدم؟ (للحماية من المحو)
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'FLEET_IMPORT_EMPTY'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'FLEET_IMPORT_TOO_LARGE'; end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1; errs := '{}'; warns := '{}'; v_action := 'skipped'; v_id := null; e := null; existing := null;
    v_db := nullif(trim(coalesce(r ->> 'db_number', '')), '');
    v_name := nullif(trim(coalesce(r ->> 'vehicle_name', '')), '');
    if v_db is null then errs := array_append(errs, 'FLEET_IMPORT_DB_REQUIRED');
    elsif lower(v_db) = any(seen) then errs := array_append(errs, 'FLEET_IMPORT_DUP_IN_FILE'); end if;
    seen := array_append(seen, lower(coalesce(v_db, '')));

    -- التصنيف: إلزامي (لا يُستبدل بـ«أخرى» صامتاً)
    if nullif(trim(coalesce(r ->> 'vehicle_category', '')), '') is null then
      errs := array_append(errs, 'FLEET_IMPORT_CATEGORY_REQUIRED');
      v_cat := null;
    else
      v_cat := app.vehicle_category_resolve(r ->> 'vehicle_category');
      if v_cat is null then errs := array_append(errs, 'FLEET_IMPORT_CATEGORY_UNKNOWN'); end if;
    end if;

    -- اسم الآلية: إلزامي
    if v_name is null then errs := array_append(errs, 'FLEET_IMPORT_NAME_REQUIRED'); end if;

    -- اللوحة والشاصي: اختياريان → قيمة مؤقتة ظاهرة
    v_plate := nullif(trim(coalesce(r ->> 'plate_number', '')), '');
    if v_plate is null and v_db is not null then v_plate := 'بلا-لوحة-' || v_db; warns := array_append(warns, 'FLEET_IMPORT_PLATE_PLACEHOLDER'); end if;
    v_chassis := nullif(trim(coalesce(r ->> 'chassis_number', '')), '');
    if v_chassis is null and v_db is not null then v_chassis := 'بلا-شاصي-' || v_db; warns := array_append(warns, 'FLEET_IMPORT_CHASSIS_PLACEHOLDER'); end if;

    -- المنطقة من اسم الورقة (الواجهة تضعها) أو رقمها
    v_sector := app.fleet_resolve_sector(coalesce(nullif(trim(coalesce(r ->> 'area', '')), ''), r ->> 'sector_id'));
    if v_sector is null then errs := array_append(errs, 'FLEET_IMPORT_AREA_UNKNOWN'); end if;

    -- الشفت: إلزامي ونقبل الاسم أو الرمز من hr_shifts
    if nullif(trim(coalesce(r ->> 'shift', '')), '') is null then
      errs := array_append(errs, 'FLEET_IMPORT_SHIFT_REQUIRED');
    else
      v_shift := app.shift_resolve(r ->> 'shift');
      if v_shift is null then errs := array_append(errs, 'FLEET_IMPORT_SHIFT_INVALID'); end if;
    end if;

    -- الملكية: إلزامي
    t := app.fleet_norm_text(r ->> 'ownership_type');
    v_own := case when t in ('owned', 'ذاتيه', 'اليه ذاتيه', 'مملوكه', 'ملك', 'ذاتي') then 'owned'
                  when t in ('rented', 'مؤجره', 'موجره', 'اليه مؤجره', 'ايجار', 'مستأجره', 'مستاجره') then 'rented'
                  else null end;
    if v_own is null then errs := array_append(errs, 'FLEET_IMPORT_OWNERSHIP_REQUIRED'); end if;

    -- قراءة الحالة القائمة قبل قرارات الاسترداد (المؤجّر/الشفت لا يُمحيان)
    if v_db is not null then select * into existing from public.garage_vehicles where lower(trim(db_number)) = lower(v_db); end if;

    -- المؤجّر: يبقى إلزامياً للمؤجرة (قيد قاعدة البيانات)، ويُقبل «غير محدد» كقيمة معتمدة تُكمل يدوياً
    v_lessor := nullif(trim(coalesce(r ->> 'lessor_name', '')), '');
    -- المؤجّر غير المذكور في الملف: للمؤجرة الجديدة تُوضع قيمة مؤقتة (قيد القاعدة يمنع الفارغ)،
    -- وللمؤجرة القائمة يبقى مؤجّرها — لا يُستبدل بـ«غير محدد» (عيب أثبته اختبار العقد).
    if v_own = 'rented' and coalesce(length(v_lessor), 0) < 2 then
      if existing.id is null then v_lessor := 'غير محدد'; warns := array_append(warns, 'FLEET_IMPORT_LESSOR_PLACEHOLDER'); end if;
    end if;

    h_own := v_own is not null;
    h_let := nullif(trim(coalesce(r ->> 'lessor_name', '')), '') is not null;
    h_start := nullif(trim(coalesce(r ->> 'rental_start_date', '')), '') is not null;
    h_end := nullif(trim(coalesce(r ->> 'rental_end_date', '')), '') is not null;

    begin perform (r ->> 'rental_start_date')::date; perform (r ->> 'rental_end_date')::date; exception when others then errs := array_append(errs, 'FLEET_IMPORT_DATE_INVALID'); end;
    begin v_year := nullif(trim(coalesce(r ->> 'model_year', '')), '')::smallint; if v_year is not null and (v_year < 1950 or v_year > 2100) then errs := array_append(errs, 'FLEET_IMPORT_YEAR_INVALID'); end if; exception when others then errs := array_append(errs, 'FLEET_IMPORT_YEAR_INVALID'); end;

    -- السائق (اختياري)
    v_driver := nullif(trim(coalesce(r ->> 'driver', '')), '');
    e := app.fleet_resolve_driver(coalesce(nullif(trim(coalesce(r ->> 'driver_employee_number', '')), ''), v_driver));
    if e.id is null and v_driver is not null then e := app.fleet_resolve_driver(v_driver); end if;
    if e.id is null then
      if v_driver is null then v_driver := 'غير مسنَد'; warns := array_append(warns, 'FLEET_IMPORT_DRIVER_MISSING'); else warns := array_append(warns, 'FLEET_IMPORT_DRIVER_NOT_LINKED'); end if;
    else v_driver := e.full_name; end if;

    if existing.id is not null then
      if existing.archived_at is not null then errs := array_append(errs, 'FLEET_IMPORT_DB_ARCHIVED');
      elsif not p_update_existing then v_action := 'skipped'; warns := array_append(warns, 'FLEET_IMPORT_EXISTS_SKIPPED');
      else v_action := 'updated'; end if;
    elsif cardinality(errs) = 0 then v_action := 'inserted'; end if;

    if cardinality(errs) = 0 and not p_dry_run and v_action <> 'skipped' then
      begin
        if v_action = 'inserted' then
          insert into public.garage_vehicles (vehicle_name, db_number, plate_number, chassis_number, image_path, shift, driver_name, driver_employee_id, sector_id, created_by, vehicle_category, ownership_type, lessor_name, rental_contract_no, rental_start_date, rental_end_date, model_year, vehicle_color, specifications)
          values (v_name, v_db, v_plate, v_chassis, 'import/no-photo', v_shift, v_driver, e.id, v_sector, u, v_cat, v_own,
                  case when v_own = 'rented' then v_lessor end, case when v_own = 'rented' then nullif(trim(coalesce(r ->> 'rental_contract_no', '')), '') end,
                  case when v_own = 'rented' then (r ->> 'rental_start_date')::date end, case when v_own = 'rented' then (r ->> 'rental_end_date')::date end,
                  v_year, nullif(trim(coalesce(r ->> 'vehicle_color', '')), ''), nullif(trim(coalesce(r ->> 'specifications', '')), ''))
          returning id into v_id;
          if e.id is not null then
            insert into public.garage_driver_assignments (vehicle_id, driver_name, driver_employee_id, shift, sector_id, assigned_by, change_reason) values (v_id, e.full_name, e.id, v_shift, v_sector, u, 'استرداد من Excel');
          end if;
          warns := array_append(warns, 'FLEET_IMPORT_PHOTO_MISSING');
        else
          v_id := existing.id;
          update public.garage_vehicles set
            vehicle_name = v_name,
            vehicle_category = v_cat,
            -- الملكية: لا تُمس إن لم يحملها الملف (تمنع محو العقد والمؤجّر)
            ownership_type = case when h_own then v_own else ownership_type end,
            lessor_name = case when not h_own then lessor_name when v_own = 'rented' then coalesce(v_lessor, lessor_name) else null end,
            rental_contract_no = case when not h_own then rental_contract_no
                                      when v_own = 'rented' and r ? 'rental_contract_no' then nullif(trim(coalesce(r ->> 'rental_contract_no', '')), '')
                                      when v_own = 'owned' then null else rental_contract_no end,
            rental_start_date = case when not h_own or v_own = 'owned' then case when v_own = 'owned' then null else rental_start_date end
                                     when h_start then (r ->> 'rental_start_date')::date else rental_start_date end,
            rental_end_date = case when not h_own or v_own = 'owned' then case when v_own = 'owned' then null else rental_end_date end
                                   when h_end then (r ->> 'rental_end_date')::date else rental_end_date end,
            -- الشفت: لا يُمَس أثناء وجود الآلية في الميدان (رحلة مفتوحة)
            shift = case when exists (select 1 from public.garage_departures d where d.vehicle_id = existing.id and d.returned_at is null)
                         then shift else v_shift end,
            plate_number = case when r ? 'plate_number' and nullif(trim(coalesce(r ->> 'plate_number', '')), '') is not null then v_plate else plate_number end,
            chassis_number = case when r ? 'chassis_number' and nullif(trim(coalesce(r ->> 'chassis_number', '')), '') is not null then v_chassis else chassis_number end,
            sector_id = v_sector,
            model_year = coalesce(v_year, model_year),
            vehicle_color = coalesce(nullif(trim(coalesce(r ->> 'vehicle_color', '')), ''), vehicle_color),
            specifications = coalesce(nullif(trim(coalesce(r ->> 'specifications', '')), ''), specifications),
            driver_name = case when e.id is not null then e.full_name else driver_name end,
            driver_employee_id = coalesce(e.id, driver_employee_id),
            updated_at = now()
          where id = existing.id;
          if e.id is not null and (existing.driver_employee_id is distinct from e.id or existing.shift <> v_shift or existing.sector_id <> v_sector) then
            if not exists (select 1 from public.garage_departures d where d.vehicle_id = existing.id and d.returned_at is null) then
              update public.garage_driver_assignments set ends_at = now(), change_reason = 'استرداد من Excel' where vehicle_id = existing.id and ends_at is null;
              insert into public.garage_driver_assignments (vehicle_id, driver_name, driver_employee_id, shift, sector_id, assigned_by, change_reason) values (existing.id, e.full_name, e.id, v_shift, v_sector, u, 'استرداد من Excel');
            else warns := array_append(warns, 'FLEET_IMPORT_VEHICLE_IN_FIELD'); end if;
          end if;
        end if;
      exception when unique_violation then errs := array_append(errs, 'GARAGE_VEHICLE_IDENTIFIER_DUPLICATE'); v_action := 'skipped';
        when others then errs := array_append(errs, sqlerrm); v_action := 'skipped';
      end;
    end if;
    if cardinality(errs) > 0 then v_action := 'skipped'; end if;

    results := results || jsonb_build_object('row', i, 'db_number', v_db, 'vehicle_name', v_name, 'area', (select name from public.sectors where id = v_sector), 'driver', v_driver, 'driver_linked', e.id is not null,
      'action', v_action, 'ok', cardinality(errs) = 0, 'id', v_id, 'errors', to_jsonb(errs), 'warnings', to_jsonb(warns));
  end loop;

  if not p_dry_run then
    insert into public.notifications (user_id, title, body, type, category, priority, link, dedupe_key)
    select n.user_id, 'استرداد قاعدة بيانات الآليات من Excel', app.manager_display_name(u) || ' · مُدرج ' || (select count(*) from jsonb_array_elements(results) x where x ->> 'action' = 'inserted') || ' · محدَّث ' || (select count(*) from jsonb_array_elements(results) x where x ->> 'action' = 'updated'), 'info', 'system', 'normal', '/ops-room/vehicles-database', 'fleet_import:' || now()::text || ':' || n.user_id::text
    from unnest(app.ops_room_users()) as n(user_id) where n.user_id <> u
    on conflict do nothing;
  end if;

  return jsonb_build_object('dry_run', p_dry_run, 'total', i,
    'inserted', (select count(*) from jsonb_array_elements(results) x where x ->> 'action' = 'inserted'),
    'updated', (select count(*) from jsonb_array_elements(results) x where x ->> 'action' = 'updated'),
    'skipped', (select count(*) from jsonb_array_elements(results) x where x ->> 'action' = 'skipped'),
    'failed', (select count(*) from jsonb_array_elements(results) x where not (x ->> 'ok')::boolean),
    'rows', results);
end$$;
revoke all on function public.fleet_vehicles_import(jsonb, boolean, boolean, boolean) from public, anon;
grant execute on function public.fleet_vehicles_import(jsonb, boolean, boolean, boolean) to authenticated;

-- الإصدار القديم بثلاث وسائط يبقى (توافقية) ويحوّل إلى الجديد
create or replace function public.fleet_vehicles_import(p_rows jsonb, p_dry_run boolean = true, p_update_existing boolean = true)
returns jsonb language sql security definer set search_path = public, app as $$
  select public.fleet_vehicles_import(p_rows, p_dry_run, p_update_existing, true)
$$;
revoke all on function public.fleet_vehicles_import(jsonb, boolean, boolean) from public, anon;
grant execute on function public.fleet_vehicles_import(jsonb, boolean, boolean) to authenticated;

comment on function app.vehicle_category_resolve(text) is
  '20261204000100: حلّ تصنيف الآلية من public.vehicle_categories (16 تصنيفاً) + مرادفات عربية. مصدر واحد لا يتخلف.';
