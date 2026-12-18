-- 0006: tính giờ làm việc – chuyển 1-1 từ src/WorkTime.gs.
-- Chỉ tính khung giờ hành chính (config WORK_HOURS), ngày làm việc (WORK_DAYS, 1 = Thứ 2 … 7 = CN),
-- bỏ ngày trong bảng holidays. Giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7, không có giờ mùa hè).
-- Bản TypeScript cùng quy tắc: web/src/lib/worktime.ts. Test: supabase/tests/tuan1_test.sql, web/tests/worktime.test.ts.

-- Khung giờ làm việc dạng mảng [bắt đầu, kết thúc] (giờ trong ngày). Sai định dạng → mặc định 07:30-11:30,13:30-17:00.
create or replace function public.work_windows()
returns table (w_start time, w_end time)
language sql
stable
set search_path = ''
as $$
  with raw as (
    select trim(part) as part
    from unnest(string_to_array(coalesce((select value from public.config where key = 'WORK_HOURS'), ''), ',')) as part
  ), parsed as (
    select split_part(part, '-', 1)::time as a, split_part(part, '-', 2)::time as b
    from raw
    where part ~ '^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$'
  ), valid as (
    select a, b from parsed where b > a
  )
  select a, b from valid
  union all
  select * from (values ('07:30'::time, '11:30'::time), ('13:30'::time, '17:00'::time)) d(a, b)
  where not exists (select 1 from valid)
$$;

-- Ngày làm việc trong tuần (ISO: 1 = Thứ 2 … 7 = Chủ nhật). Sai/trống → Thứ 2–6.
create or replace function public.work_days()
returns int[]
language sql
stable
set search_path = ''
as $$
  select coalesce(
    nullif(array(
      select trim(x)::int
      from unnest(string_to_array(coalesce((select value from public.config where key = 'WORK_DAYS'), ''), ',')) x
      where trim(x) ~ '^[1-7]$'
    ), '{}'),
    array[1, 2, 3, 4, 5])
$$;

create or replace function public.is_work_day(p_day date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select extract(isodow from p_day)::int = any (public.work_days())
     and not exists (select 1 from public.holidays h where h.date = p_day)
$$;

-- Số giờ làm việc trong [p_from, p_to), làm tròn 2 chữ số (giống WorkTime.hours).
create or replace function public.work_hours(p_from timestamptz, p_to timestamptz)
returns numeric
language plpgsql
stable
set search_path = ''
as $$
declare
  a     timestamp := p_from at time zone 'Asia/Ho_Chi_Minh';
  b     timestamp := p_to at time zone 'Asia/Ho_Chi_Minh';
  days  int[] := public.work_days();
  hol   date[];
  total interval := interval '0';
  d     date;
  w     record;
  st    timestamp;
  en    timestamp;
begin
  if p_from is null or p_to is null or b <= a then
    return 0;
  end if;
  if b - a > interval '4000 days' then
    raise exception 'Khoảng thời gian quá dài (> 4000 ngày)';
  end if;
  hol := array(select h.date from public.holidays h where h.date between a::date and b::date);
  for d in select g::date from generate_series(a::date, b::date, interval '1 day') g loop
    continue when not (extract(isodow from d)::int = any (days)) or d = any (hol);
    for w in select * from public.work_windows() loop
      st := greatest(a, d + w.w_start);
      en := least(b, d + w.w_end);
      if en > st then
        total := total + (en - st);
      end if;
    end loop;
  end loop;
  return round(extract(epoch from total) / 3600.0, 2);
end
$$;

-- Số giờ của một ngày làm việc (mặc định 7,5).
create or replace function public.hours_per_day()
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(round(sum(extract(epoch from (w_end - w_start))) / 3600.0, 2), 0), 7.5)
  from public.work_windows()
$$;

-- Ngày sau n ngày làm việc kể từ ngày của p_start (không tính ngày bắt đầu) – dùng tính hạn SLA, ngưỡng cảnh báo.
create or replace function public.add_work_days(p_start timestamptz, p_n int)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  d      date := (p_start at time zone 'Asia/Ho_Chi_Minh')::date;
  cnt    int := 0;
  guard  int := 0;
begin
  while cnt < coalesce(p_n, 0) and guard < 800 loop
    d := d + 1;
    guard := guard + 1;
    if public.is_work_day(d) then
      cnt := cnt + 1;
    end if;
  end loop;
  return d;
end
$$;

-- Số ngày làm việc từ hôm nay tới hạn: 0 = hạn hôm nay; số âm = đã quá hạn bấy nhiêu ngày làm việc.
create or replace function public.work_days_until(p_due date, p_now timestamptz default now())
returns int
language plpgsql
stable
set search_path = ''
as $$
declare
  today  date := (p_now at time zone 'Asia/Ho_Chi_Minh')::date;
  d      date;
  cnt    int := 0;
begin
  if p_due is null then
    return null;
  end if;
  if p_due = today then
    return 0;
  end if;
  if p_due > today then
    for d in select g::date from generate_series(today + 1, p_due, interval '1 day') g loop
      if public.is_work_day(d) then cnt := cnt + 1; end if;
    end loop;
    return cnt;
  end if;
  -- Đã quá hạn: đếm ngày làm việc trong [hạn, hôm qua] (hạn rơi vào thứ 6, hôm nay thứ 7 → -1)
  for d in select g::date from generate_series(p_due, today - 1, interval '1 day') g loop
    if public.is_work_day(d) then cnt := cnt + 1; end if;
  end loop;
  return -cnt;
end
$$;
