-- 20261203000800 — أجر الآليات المؤجرة بالشحنة والوردية (مرن بالكامل)
--
-- المطلوب (قرار المستخدم 2026-11-27):
--   · الآلية المؤجرة التي تذهب للمحطة التحويلية: أجرها **بالشحنة** لا براتب ثابت.
--     كل زيارة مكتملة الوزن = شحنة واحدة (مهما كان الوزن).
--     مثال: شحنتان = 50,000 د.ع (السعر يُدخل من بوابة المالية ويُعدَّل هناك).
--   · الآلية التي لا تذهب للمحطة (شفل، تنكر…): أجرها **بالوردية** (عدد الورديات × أجر الوردية).
--   · الشحنة/الوردية الإضافية تأخذ سعراً مستقلاً، والشحنة الأولى قد تكون مجانية (تحميل أول).
--   · المرونة هي المطلب: كل رقم قابل للتعديل، ولكل آلية تجاوز سعري اختياري،
--     والتعديل اليدوي محميّ من الطمس، والتغيير لا يمسّ شهراً مصروفاً.
--
-- ⚠️ الفجوة التي يُغلقها هذا الترحيل:
--   المحطة تسجّل كل شحنة بدقة (ts_visit_weighing_steps)، لكن `trips_count` و`tons_discharged`
--   في rented_attendance_days كانا **يبقيان صفراً دائماً** — لا كود يكتب فيهما. فالحساب
--   بالشحنة كان مستحيلاً. هنا يُبنى الجسر: عند اكتمال الوزن تُحدَّث أيام الحضور آلياً.
--
-- يعتمد على: 20261203000100–000700 (المطبقّة على الإنتاج).

begin;

-- ═══ ① أسعار الشحنات والورديات — يضبطها مسؤول المالية ═══════════════════════════
-- سعر واحد فعّال في أي لحظة (نطاق زمني): التاريخ الجديد لا يغيّر حساب الشهر الماضي.
create table if not exists public.rented_shipment_rates (
  id                    uuid primary key default gen_random_uuid(),
  effective_from        date not null unique,
  shipment_price        numeric(14, 2) not null default 0 check (shipment_price >= 0),
  extra_shipment_price  numeric(14, 2) check (extra_shipment_price is null or extra_shipment_price >= 0),
  free_shipments        int not null default 0 check (free_shipments >= 0),
  shipment_minimum      numeric(14, 2) not null default 0 check (shipment_minimum >= 0),
  shift_price           numeric(14, 2) not null default 0 check (shift_price >= 0),
  extra_shift_price     numeric(14, 2) check (extra_shift_price is null or extra_shift_price >= 0),
  free_shifts           int not null default 0 check (free_shifts >= 0),
  shift_minimum         numeric(14, 2) not null default 0 check (shift_minimum >= 0),
  note                  text check (note is null or length(note) <= 500),
  set_by                uuid references auth.users(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
comment on table public.rented_shipment_rates is
  '20261203000800: سعر الشحنة والوردية للآليات المؤجرة. نطاق زمني بـeffective_from — التغيير يسري من تاريخه ولا يمسّ شهراً سابقاً. يضبطه مسؤول المالية.';
comment on column public.rented_shipment_rates.extra_shipment_price is
  'سعر الشحنة الإضافية (فراغ = نفس سعر الشحنة). يسمح بـ«شحنتان = 50 ألف» مع سعر مختلف للثالثة.';
comment on column public.rented_shipment_rates.free_shipments is
  'عدد شحنات الشهر بلا مقابل (مثلاً تحميل أول). تُطرح من المحتسب قبل الضرب.';
comment on column public.rented_shipment_rates.shipment_minimum is
  'أرضية مستحق الشحنات في الشهر — يُدفع الفرق إن كان المحسوب أقل.';

-- سطر ابتدائي حتى لا يكون الجدول فارغاً (كل الأرقام صفر ويُعدّلها المالية)
insert into public.rented_shipment_rates (effective_from, note)
values ('2026-01-01', 'السطر الافتراضي — تُدخل الأسعار من بوابة المالية')
on conflict (effective_from) do nothing;

-- تجاوز سعري اختياري لكل آلية (المرونة: الكابسة قد تختلف عن التنكر)
create table if not exists public.rented_vehicle_rate_overrides (
  vehicle_id            uuid primary key references public.garage_vehicles(id) on delete cascade,
  shipment_price        numeric(14, 2) check (shipment_price is null or shipment_price >= 0),
  extra_shipment_price  numeric(14, 2) check (extra_shipment_price is null or extra_shipment_price >= 0),
  free_shipments        int check (free_shipments is null or free_shipments >= 0),
  shipment_minimum      numeric(14, 2) check (shipment_minimum is null or shipment_minimum >= 0),
  shift_price           numeric(14, 2) check (shift_price is null or shift_price >= 0),
  extra_shift_price     numeric(14, 2) check (extra_shift_price is null or extra_shift_price >= 0),
  free_shifts           int check (free_shifts is null or free_shifts >= 0),
  shift_minimum         numeric(14, 2) check (shift_minimum is null or shift_minimum >= 0),
  note                  text check (note is null or length(note) <= 500),
  set_by                uuid references auth.users(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
comment on table public.rented_vehicle_rate_overrides is
  '20261203000800: تجاوز سعري لكل آلية مؤجرة. الحقل الفارغ ⇒ يُستخدم السعر العام من rented_shipment_rates.';

-- ═══ ② توسيع نوع الأجر إلى أربعة ═══════════════════════════════════════════════
alter table public.rented_driver_salaries drop constraint if exists rented_driver_salaries_salary_mode_check;
alter table public.rented_driver_salaries drop constraint if exists rented_driver_salaries_value_check;
alter table public.rented_driver_salaries add constraint rented_driver_salaries_salary_mode_check
  check (salary_mode in ('monthly', 'daily', 'per_shipment', 'per_shift'));
-- كل وضع يتطلب رقمه الخاص > 0
alter table public.rented_driver_salaries add column if not exists shipment_amount numeric(14, 2) not null default 0
  check (shipment_amount >= 0);
alter table public.rented_driver_salaries add column if not exists shift_amount numeric(14, 2) not null default 0
  check (shift_amount >= 0);
-- الوضعان بالوحدة يسمحان بمبلغ صفر: الصفر يعني «استخدم سعر المالية العام»
-- (وهو القرار المتَّخذ: السعر يُدخل من بوابة المالية، لا لكل سائق).
-- بخلاف الشهري/اليومي: لا معنى لهما بلا رقم.
alter table public.rented_driver_salaries add constraint rented_driver_salaries_value_check check (
  (salary_mode = 'monthly'      and monthly_amount  > 0)
  or (salary_mode = 'daily'     and daily_amount    > 0)
  or (salary_mode = 'per_shipment')
  or (salary_mode = 'per_shift')
);
comment on column public.rented_driver_salaries.shipment_amount is
  '20261203000800: أجر السائق لكل شحنة عند salary_mode=per_shipment. لو صفر ⇒ يُستخدم سعر المالية العام.';
comment on column public.rented_driver_salaries.shift_amount is
  '20261203000800: أجر السائق لكل وردية عند salary_mode=per_shift. لو صفر ⇒ يُستخدم سعر المالية العام.';

-- ═══ ②-ب توسيع قائمة كيانات سجل التدقيق ════════════════════════════════════
-- السجل يقبل أنواعاً محددة؛ الأنواع الجديدة (أسعار، تجاوز، وحدات يوم) تحتاج دخولاً.
alter table public.rented_attendance_audit drop constraint if exists rented_attendance_audit_entity_check;
alter table public.rented_attendance_audit add constraint rented_attendance_audit_entity_check
  check (entity in ('day', 'tax', 'discharge', 'salary', 'month', 'rates', 'vehicle_rate', 'day_units'));

-- ═══ ③ الجسر: المحطة ← كشف الحضور ═════════════════════════════════════════════
-- محتسب الشحنة لكل يوم: محميّ من المزامنة، ويُعاد حسابه عند تغيّر المحطة أو التعديل اليدوي.
alter table public.rented_attendance_days add column if not exists shipments_counted numeric(10, 2)
  check (shipments_counted is null or shipments_counted >= 0);
alter table public.rented_attendance_days add column if not exists shifts_counted numeric(10, 2)
  check (shifts_counted is null or shifts_counted >= 0);
alter table public.rented_attendance_days add column if not exists shipment_manual_override boolean not null default false;
alter table public.rented_attendance_days add column if not exists shipment_manual_reason text
  check (shipment_manual_reason is null or length(trim(shipment_manual_reason)) between 3 and 300);
alter table public.rented_attendance_days add column if not exists shipment_manual_by uuid references auth.users(id) on delete set null;
alter table public.rented_attendance_days add column if not exists shipment_manual_at timestamptz;
comment on column public.rented_attendance_days.shipments_counted is
  '20261203000800: عدد الشحنات المحتسبة لهذا اليوم. مصدرها المحطة (كل زيارة مكتملة الوزن)، أو تعديل يدوي محميّ.';
comment on column public.rented_attendance_days.shifts_counted is
  '20261203000800: عدد الورديات المحتسبة (لأجر per_shift). انطلاق واحدة = وردية واحدة افتراضياً.';
comment on column public.rented_attendance_days.shipment_manual_override is
  '20261203000800: إن true فلا تُطمس القيم آلياً — يبقى تعديل المالية/العمليات.';

-- تعبئة أولية متوافقة مع البيانات القائمة: انطلاقة واحدة = وردية واحدة
update public.rented_attendance_days
   set shifts_counted = 1
 where shifts_counted is null and departures_count > 0;

-- عدد الشحنات الفعلي من المحطة لتاريخ معيّن (كل زيارة مكتملة الوزن = شحنة)
create or replace function app.rented_station_shipments(p_day date)
returns table (driver_external_id uuid, vehicle_id uuid, shipments int, tons numeric, first_at timestamptz)
language sql stable security definer set search_path = public, app as $$
  select d.driver_external_id,
         d.vehicle_id,
         count(*)::int,
         coalesce(sum(s.weight_tons), 0),
         min(s.completed_at)
    from public.ts_visit_weighing_steps s
    join public.vehicle_trip_legs l on l.id = s.visit_leg_id
    join public.garage_departures d on d.id = l.departure_id
    join public.garage_vehicles  v on v.id = d.vehicle_id
   where v.ownership_type = 'rented'
     and d.driver_external_id is not null
     and s.completed_at is not null
     and (s.completed_at at time zone 'Asia/Baghdad')::date = p_day
   group by d.driver_external_id, d.vehicle_id
$$;

-- مزامنة المحطة لمدة يوم: تُحدّث الشحنات والطن في أيام الحضور (لا تُنشئ صفوفاً جديدة)
create or replace function app.rented_attendance_sync_station(p_day date)
returns int
language plpgsql volatile security definer set search_path = public, app as $$
declare v_n int := 0; v_today date := (now() at time zone 'Asia/Baghdad')::date;
begin
  if p_day is null then raise exception 'RENTED_ATT_DAY_REQUIRED'; end if;
  if p_day > v_today then return 0; end if;   -- لا شحنات في يوم لم يحدث

  with st as (select * from app.rented_station_shipments(p_day))
  update public.rented_attendance_days a
     set trips_count      = coalesce(st.shipments, 0),
         tons_discharged  = coalesce(st.tons, 0),
         shipments_counted = coalesce(st.shipments, 0),
         updated_at       = now()
    from st
   where a.driver_external_id = st.driver_external_id
     and a.vehicle_id = st.vehicle_id
     and a.day = p_day
     and not a.shipment_manual_override;   -- تعديل يدوي محميّ لا يُطمس

  get diagnostics v_n = row_count;

  -- يوم بلا زيارة مكتملة: صفر شحنات (إن لم يكن هناك تعديل يدوي)
  update public.rented_attendance_days a
     set trips_count      = 0,
         tons_discharged  = 0,
         shipments_counted = 0,
         updated_at       = now()
   where a.day = p_day
     and not a.shipment_manual_override
     and (a.trips_count <> 0 or a.tons_discharged <> 0 or a.shipments_counted is distinct from 0)
     and not exists (select 1 from app.rented_station_shipments(p_day) st
                      where st.driver_external_id = a.driver_external_id and st.vehicle_id = a.vehicle_id);

  return v_n;
end$$;

-- مشغّل: عند اكتمال وزن في المحطة، حدّث شحنات يوم الحضور فوراً (بلا انتظار المزامنة الليلية)
create or replace function app.rented_sync_from_station_step()
returns trigger language plpgsql security definer set search_path = public, app as $$
declare v_day date; v_driver uuid; v_vehicle uuid;
begin
  if new.completed_at is null then return new; end if;
  -- أُكمل الآن فقط (أو تغيّر الاكتمال) — لا نعيد الحساب عند كل تحديث آخر
  if tg_op = 'UPDATE' and old.completed_at is not null and new.completed_at = old.completed_at then
    return new;
  end if;
  v_day := (new.completed_at at time zone 'Asia/Baghdad')::date;
  select d.driver_external_id, d.vehicle_id into v_driver, v_vehicle
    from public.vehicle_trip_legs l
    join public.garage_departures d on d.id = l.departure_id
   where l.id = new.visit_leg_id;
  if v_driver is null or v_vehicle is null then return new; end if;
  perform app.rented_attendance_sync_station(v_day);
  return new;
end$$;
drop trigger if exists trg_rented_sync_from_station on public.ts_visit_weighing_steps;
create trigger trg_rented_sync_from_station
  after insert or update of completed_at on public.ts_visit_weighing_steps
  for each row execute function app.rented_sync_from_station_step();

-- ═══ ④ الحساب المرن: مستحق الشحنات ومستحق الورديات ════════════════════════════
-- حاسبة صافية: تعطي المستحق من معايير صريحة (تُستدعى من الكشف وتُختبر وحدها)
create or replace function app.rented_calc_piece_pay(
  p_count            numeric,   -- عدد الشحنات/الورديات المحتسبة
  p_price            numeric,   -- سعر الوحدة
  p_extra_price      numeric,   -- سعر الوحدة الإضافية (null = نفس السعر)
  p_free             int,       -- وحدات مجانية
  p_minimum          numeric    -- أرضية المستحق
) returns numeric
language sql immutable as $$
  with n as (
    select greatest(coalesce(p_count, 0), 0) as c,
           greatest(coalesce(p_free, 0), 0)   as f
  ), split as (
    select greatest(c - f, 0) as billable, c from n
  )
  select greatest(
           case
             when billable <= 0 then 0
             -- الأولى بالسعر الأصلي، وما زاد بسعر الإضافة إن حُدّد
             when p_extra_price is null or billable <= 1 then round(billable * coalesce(p_price, 0), 2)
             else round(coalesce(p_price, 0) + (billable - 1) * p_extra_price, 2)
           end,
           coalesce(p_minimum, 0))
    from split
$$;
comment on function app.rented_calc_piece_pay(numeric, numeric, numeric, int, numeric) is
  '20261203000800: مستحق بالوحدة (شحنة/وردية). يُطرح المجاني، والأولى بالسعر الأساسي وما زاد بسعر الإضافة، ثم تُطبَّق الأرضية.';

-- ═══ ⑤ الصلاحيات ══════════════════════════════════════════════════════════════
alter table public.rented_shipment_rates           enable row level security;
alter table public.rented_vehicle_rate_overrides   enable row level security;

drop policy if exists "rented_rates: قراءة المالية والعمليات" on public.rented_shipment_rates;
create policy "rented_rates: قراءة المالية والعمليات" on public.rented_shipment_rates
  for select to authenticated
  using (app.has_role(array['finance_officer','deputy_director','executive_director','super_admin']));
drop policy if exists "rented_rates: منع الكتابة المباشرة" on public.rented_shipment_rates;
create policy "rented_rates: منع الكتابة المباشرة" on public.rented_shipment_rates
  for insert to authenticated with check (false);
drop policy if exists "rented_rates: منع التعديل المباشر" on public.rented_shipment_rates;
create policy "rented_rates: منع التعديل المباشر" on public.rented_shipment_rates
  for update to authenticated using (false);

drop policy if exists "rented_overrides: قراءة المالية والعمليات" on public.rented_vehicle_rate_overrides;
create policy "rented_overrides: قراءة المالية والعمليات" on public.rented_vehicle_rate_overrides
  for select to authenticated
  using (app.has_role(array['finance_officer','deputy_director','executive_director','super_admin']));
drop policy if exists "rented_overrides: منع الكتابة المباشرة" on public.rented_vehicle_rate_overrides;
create policy "rented_overrides: منع الكتابة المباشرة" on public.rented_vehicle_rate_overrides
  for insert to authenticated with check (false);
drop policy if exists "rented_overrides: منع التعديل المباشر" on public.rented_vehicle_rate_overrides;
create policy "rented_overrides: منع التعديل المباشر" on public.rented_vehicle_rate_overrides
  for update to authenticated using (false);

revoke all on function app.rented_calc_piece_pay(numeric, numeric, numeric, int, numeric) from public, anon;
revoke all on function app.rented_station_shipments(date) from public, anon;
revoke all on function app.rented_attendance_sync_station(date) from public, anon;

commit;

-- ── فحص ذاتي ─────────────────────────────────────────────────────────────────
do $verify$ declare v numeric;
begin
  -- شحنتان بسعر 25,000 وحد أدنى صفر ⇒ 50,000
  v := app.rented_calc_piece_pay(2, 25000, null, 0, 0);
  if v <> 50000 then raise exception 'RENTED_PAY: شحنتان × 25000 يجب أن تساوي 50000، وُجد %', v; end if;
  -- الشحنة المجانية تُطرح
  v := app.rented_calc_piece_pay(2, 25000, null, 2, 0);
  if v <> 0 then raise exception 'RENTED_PAY: شحنتان مجانيتان يجب أن تساوي 0، وُجد %', v; end if;
  -- الأولى 25,000 والثانية 30,000
  v := app.rented_calc_piece_pay(2, 25000, 30000, 0, 0);
  if v <> 55000 then raise exception 'RENTED_PAY: 25000+30000 يجب أن تساوي 55000، وُجد %', v; end if;
  -- الأرضية ترفع المستحق
  v := app.rented_calc_piece_pay(1, 10000, null, 0, 30000);
  if v <> 30000 then raise exception 'RENTED_PAY: الأرضية يجب أن ترفع إلى 30000، وُجد %', v; end if;
  -- صفر شحنات بلا أرضية ⇒ صفر
  v := app.rented_calc_piece_pay(0, 25000, null, 0, 0);
  if v <> 0 then raise exception 'RENTED_PAY: صفر شحنات يجب أن تساوي 0، وُجد %', v; end if;
end $verify$;
