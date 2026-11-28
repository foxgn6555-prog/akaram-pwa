-- 20261203000810 — إعادة كتابة كشف المستحقات ليشمل الشحنة والوردية
--
-- يوسّع app.rented_settlement_rows إلى أربعة أوضاع أجر:
--   monthly       · الراتب × (أيام الحضور ÷ أيام الشهر)
--   daily         · الأجر اليومي × أيام الحضور
--   per_shipment  · Σ الشحنات المحتسبة × سعر الشحنة  (المصدر: المحطة التحويلية)
--   per_shift     · Σ الورديات المحتسبة × سعر الوردية (للآليات التي لا تذهب للمحطة)
--
-- السعر: أجر السائق (إن حُدّد) ← وإلا سعر المالية العام الفعّال لتاريخ الشهر ← وإلا تجاوز الآلية.
-- الترتيب المختار: أجر السائق الخاص أولاً لأنه الأدق، ثم تجاوز الآلية، ثم السعر العام.
--
-- لا يمسّ شهراً مصروفاً: المبالغ تُحسب عند القراءة، والسعر يُؤخذ للسطر الفعّال في أول الشهر.

begin;

-- تغيير نوع الإرجاع يستلزم الإسقاط أولاً (create or replace لا يسمح بإضافة أعمدة).
-- الإسقاط آمن: الدالة داخلية في app، ولا يعتمد عليها إلا كشف المستحقات نفسه.
drop function if exists app.rented_settlement_rows(date);

create or replace function app.rented_settlement_rows(p_month date)
returns table (
  driver_external_id uuid, driver_name text, contractor_name text,
  vehicle_id uuid, db_number text, vehicle_name text, garage_parent_sector text,
  present_days int, absent_days int, days_in_month int,
  salary_mode text, monthly_amount numeric, daily_amount numeric, daily_value numeric,
  base_amount numeric, absence_deduction numeric, tax_mode text, tax_value numeric, tax_amount numeric,
  net_amount numeric, tons_discharged numeric, monthly_target_tons numeric, tons_per_trip numeric,
  trips_required int, has_salary boolean, tax_set boolean,
  -- 20261203000810: حقول الأجر بالوحدة
  shipments_counted numeric, shifts_counted numeric,
  shipment_price numeric, shift_price numeric,
  shipment_amount numeric, shift_amount numeric, piece_amount numeric
)
language sql stable security definer set search_path = public, app as $$
  with m as (
    select date_trunc('month', p_month)::date as first_day,
           (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date as last_day,
           extract(day from (date_trunc('month', p_month) + interval '1 month' - interval '1 day'))::int as dim
  ),
  att as (
    select a.driver_external_id, a.vehicle_id,
           count(*) filter (where a.status = 'present')::int as present_days,
           count(*) filter (where a.status = 'absent')::int  as absent_days,
           coalesce(sum(a.tons_discharged), 0) as tons,
           coalesce(sum(coalesce(a.shipments_counted, a.trips_count)), 0) as shipments,
           coalesce(sum(coalesce(a.shifts_counted,
                                 case when a.departures_count > 0 then 1 else 0 end)), 0) as shifts
      from public.rented_attendance_days a, m
     where a.day between m.first_day and m.last_day
     group by a.driver_external_id, a.vehicle_id
  ),
  -- السعر الفعّال للشهر: آخر سطر سريانه <= أول الشهر
  rate as (
    select r.* from public.rented_shipment_rates r, m
     where r.effective_from <= m.first_day
     order by r.effective_from desc
     limit 1
  ),
  keys as (
    select a.driver_external_id, a.vehicle_id from att a
    union
    select s.driver_external_id, s.vehicle_id from public.rented_driver_salaries s, m where s.month = m.first_day
  ),
  -- دمج السعر: تجاوز الآلية يتقدّم على العام (الحقل غير الفارغ فقط)
  pr as (
    select k.driver_external_id, k.vehicle_id,
           coalesce(o.shipment_price,       r.shipment_price)       as shipment_price,
           coalesce(o.extra_shipment_price, r.extra_shipment_price) as extra_shipment_price,
           coalesce(o.free_shipments,       r.free_shipments)       as free_shipments,
           coalesce(o.shipment_minimum,     r.shipment_minimum)     as shipment_minimum,
           coalesce(o.shift_price,          r.shift_price)          as shift_price,
           coalesce(o.extra_shift_price,    r.extra_shift_price)    as extra_shift_price,
           coalesce(o.free_shifts,          r.free_shifts)          as free_shifts,
           coalesce(o.shift_minimum,        r.shift_minimum)        as shift_minimum
      from keys k
      cross join rate r
      left join public.rented_vehicle_rate_overrides o on o.vehicle_id = k.vehicle_id
  ),
  calc as (
    select k.driver_external_id, k.vehicle_id, m.dim,
           pr.shipment_price, pr.extra_shipment_price, pr.free_shipments, pr.shipment_minimum,
           pr.shift_price, pr.extra_shift_price, pr.free_shifts, pr.shift_minimum,
           coalesce(att.present_days, 0) as p_days,
           coalesce(att.absent_days, 0)  as a_days,
           coalesce(att.tons, 0)         as tons,
           coalesce(att.shipments, 0)    as shipments,
           coalesce(att.shifts, 0)       as shifts,
           s.salary_mode, s.monthly_amount, s.daily_amount,
           -- سعر السائق الخاص يتقدّم على السعر العام عند الوحدة
           case when coalesce(s.shipment_amount, 0) > 0 then s.shipment_amount else pr.shipment_price end as eff_shipment_price,
           case when coalesce(s.shift_amount, 0)    > 0 then s.shift_amount    else pr.shift_price    end as eff_shift_price
      from keys k
      cross join m
      join pr on pr.driver_external_id = k.driver_external_id and pr.vehicle_id = k.vehicle_id
      left join att on att.driver_external_id = k.driver_external_id and att.vehicle_id = k.vehicle_id
      left join public.rented_driver_salaries s
             on s.driver_external_id = k.driver_external_id and s.vehicle_id = k.vehicle_id and s.month = m.first_day
  )
  select c.driver_external_id,
         ed.full_name,
         ed.contractor_name,
         c.vehicle_id,
         v.db_number,
         v.vehicle_name,
         v.garage_parent_sector,
         c.p_days,
         c.a_days,
         c.dim,
         c.salary_mode,
         c.monthly_amount,
         c.daily_amount,
         -- قيمة اليوم (للعرض)
         case when c.salary_mode = 'monthly' then round(c.monthly_amount / c.dim, 2)
              when c.salary_mode = 'daily'   then c.daily_amount
              else 0 end as daily_value,

         -- الأساسي حسب الوضع
         case c.salary_mode
           when 'monthly'      then round(c.monthly_amount * c.p_days / c.dim, 2)
           when 'daily'        then round(c.daily_amount * c.p_days, 2)
           when 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
           when 'per_shift'    then app.rented_calc_piece_pay(c.shifts,    c.eff_shift_price,    c.extra_shift_price,    c.free_shifts,    c.shift_minimum)
           else 0 end as base_amount,

         -- خصم الغياب: للشهري فقط (الوحدة تُحتسب بما وُجد فعلاً)
         case when c.salary_mode = 'monthly'
              then greatest(round(c.monthly_amount - (c.monthly_amount * c.p_days / c.dim), 2), 0)
              else 0 end as absence_deduction,

         t.mode,
         coalesce(t.fixed_amount, t.pct),
         -- الضريبة تُحسب من الأساسي الفعلي (أي وضع)
         case when t.mode = 'fixed' then t.fixed_amount
              when t.mode = 'percent' then round(
                (case c.salary_mode
                   when 'monthly'      then round(c.monthly_amount * c.p_days / c.dim, 2)
                   when 'daily'        then round(c.daily_amount * c.p_days, 2)
                   when 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
                   when 'per_shift'    then app.rented_calc_piece_pay(c.shifts,    c.eff_shift_price,    c.extra_shift_price,    c.free_shifts,    c.shift_minimum)
                   else 0 end) * t.pct / 100, 2)
              else 0 end as tax_amount,

         -- الصافي = الأساسي − الضريبة (لا يقل عن صفر)
         case when c.salary_mode is null then 0
              else greatest(
                (case c.salary_mode
                   when 'monthly'      then round(c.monthly_amount * c.p_days / c.dim, 2)
                   when 'daily'        then round(c.daily_amount * c.p_days, 2)
                   when 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
                   when 'per_shift'    then app.rented_calc_piece_pay(c.shifts,    c.eff_shift_price,    c.extra_shift_price,    c.free_shifts,    c.shift_minimum)
                   else 0 end)
                - (case when t.mode = 'fixed' then coalesce(t.fixed_amount, 0)
                        when t.mode = 'percent' then round(
                          (case c.salary_mode
                             when 'monthly'      then round(c.monthly_amount * c.p_days / c.dim, 2)
                             when 'daily'        then round(c.daily_amount * c.p_days, 2)
                             when 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
                             when 'per_shift'    then app.rented_calc_piece_pay(c.shifts,    c.eff_shift_price,    c.extra_shift_price,    c.free_shifts,    c.shift_minimum)
                             else 0 end) * t.pct / 100, 2)
                        else 0 end), 0) end as net_amount,

         c.tons,
         coalesce(ds.monthly_target_tons, 0),
         ds.tons_per_trip,
         case when ds.tons_per_trip is null or ds.tons_per_trip = 0 then null
              else ceil(coalesce(ds.monthly_target_tons, 0) / ds.tons_per_trip)::int end,

         c.salary_mode is not null,
         t.vehicle_id is not null,

         -- حقول الوحدة
         c.shipments,
         c.shifts,
         c.eff_shipment_price,
         c.eff_shift_price,
         case when c.salary_mode = 'per_shipment' then c.eff_shipment_price else 0 end,
         case when c.salary_mode = 'per_shift'    then c.eff_shift_price    else 0 end,
         case when c.salary_mode in ('per_shipment', 'per_shift')
              then (case c.salary_mode
                      when 'per_shipment' then app.rented_calc_piece_pay(c.shipments, c.eff_shipment_price, c.extra_shipment_price, c.free_shipments, c.shipment_minimum)
                      else app.rented_calc_piece_pay(c.shifts, c.eff_shift_price, c.extra_shift_price, c.free_shifts, c.shift_minimum)
                    end)
              else 0 end
    from calc c
    join public.station_external_drivers ed on ed.id = c.driver_external_id
    join public.garage_vehicles v           on v.id  = c.vehicle_id
    left join public.rented_vehicle_taxes t on t.vehicle_id = c.vehicle_id
    left join public.rented_vehicle_discharge_settings ds on ds.vehicle_id = c.vehicle_id
$$;

revoke all on function app.rented_settlement_rows(date) from public, anon;

commit;
