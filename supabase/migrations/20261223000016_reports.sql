-- Tuần 5 – báo cáo: Dashboard (report_dashboard), báo cáo thời gian DEV / BA / Team Lead (report_time),
-- xuất Excel danh sách (task_search thêm chế độ export: không phân trang, tối đa 20.000 dòng, thêm nội dung và giờ từng chặng).

-- ---------- Danh sách: thêm chế độ xuất Excel (q.export = true) ----------
-- Giữ nguyên bộ lọc như trang Danh sách để file xuất đúng những gì đang xem.
create or replace function public.task_search(q jsonb default '{}')
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_lead   boolean := public.is_lead();
  v_today  date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_quick  text := nullif(q ->> 'quick', '');
  v_status text[] := public._text_array(q -> 'status');
  v_unit   text[] := public._text_array(q -> 'unit');
  v_type   text[] := public._text_array(q -> 'type');
  v_module text[] := public._text_array(q -> 'module');
  v_prio   text[] := public._text_array(q -> 'priority');
  v_asg    text[] := public._text_array(q -> 'assignee');
  v_rep    text[] := public._text_array(q -> 'reporter');
  v_mode   text := nullif(q ->> 'approval_mode', '');
  v_from   date;
  v_to     date;
  v_text   text := public.f_unaccent(trim(coalesce(q ->> 'text', '')));
  v_tsq    tsquery;
  v_idq    text;
  v_like   text;
  v_sort   text := coalesce(nullif(q ->> 'sort', ''), 'updated_desc');
  v_export boolean := coalesce((q ->> 'export')::boolean, false);
  v_size   int := case when coalesce((q ->> 'export')::boolean, false) then 20000
                       else least(100, greatest(5, coalesce(nullif(q ->> 'page_size', '')::int, 50))) end;
  v_page   int := greatest(1, coalesce(nullif(q ->> 'page', '')::int, 1));
  v_words  text;
  v_total  bigint;
  v_items  jsonb;
  v_dev    numeric;
  v_ba     numeric;
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
begin
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();
  if v_quick is not null and v_quick not in ('open', 'mine', 'assigned', 'myApproval', 'myConfirm', 'selfApproved',
      'needInfo', 'myTest', 'newForMe', 'myFix', 'overdue', 'returned2', 'threshold') then
    perform public._fail('VALIDATION', 'Bộ lọc nhanh không hợp lệ.');
  end if;
  if v_sort not in ('updated_desc', 'created_desc', 'created_asc', 'due_asc', 'priority') then v_sort := 'updated_desc'; end if;
  begin
    v_from := nullif(q ->> 'from', '')::date;
    v_to   := nullif(q ->> 'to', '')::date;
  exception when others then
    perform public._fail('VALIDATION', 'Khoảng ngày không hợp lệ.');
  end;

  -- Tìm kiếm: gõ dạng mã (DTP-123 / dtp123) → tìm theo mã; còn lại: mọi từ khớp đầu từ (không dấu),
  -- hoặc cả cụm nằm giữa tiêu đề.
  if v_text <> '' then
    if v_text ~ '^[a-z]+[- ]?\d+$' then
      v_idq := upper(regexp_replace(v_text, '^([a-z]+)[- ]?0*(\d+)$', '\1')) || '-'
               || lpad(regexp_replace(v_text, '^([a-z]+)[- ]?0*(\d+)$', '\2'), 4, '0');
    end if;
    select string_agg(w || ':*', ' & ') into v_words
      from regexp_split_to_table(v_text, '[^a-z0-9]+') w where w <> '';
    if v_words is not null then v_tsq := to_tsquery('simple', v_words); end if;
    v_like := '%' || replace(replace(v_text, '%', ''), '_', '') || '%';
  end if;

  with f as (
    select t.*
      from public.tasks t
     where not t.is_deleted
       and (cardinality(v_status) = 0 or t.status = any (v_status))
       and (cardinality(v_unit)   = 0 or t.unit_codes && v_unit)
       and (cardinality(v_type)   = 0 or t.type = any (v_type))
       and (cardinality(v_module) = 0 or t.module = any (v_module))
       and (cardinality(v_prio)   = 0 or t.priority::text = any (v_prio))
       and (cardinality(v_asg)    = 0 or t.assignee::text = any (v_asg) or ('none' = any (v_asg) and t.assignee is null))
       and (cardinality(v_rep)    = 0 or t.reporter::text = any (v_rep))
       and (v_mode is null or t.approval_mode = v_mode)
       and (v_from is null or (t.created_at at time zone 'Asia/Ho_Chi_Minh')::date >= v_from)
       and (v_to   is null or (t.created_at at time zone 'Asia/Ho_Chi_Minh')::date <= v_to)
       and (v_text = '' or t.id = v_idq or t.search @@ v_tsq or public.f_unaccent(t.title) like v_like)
       and case v_quick
             when 'open'         then t.status <> 'DONE'
             when 'mine'         then t.reporter = v_me
             when 'assigned'     then t.assignee = v_me
             when 'myApproval'   then v_lead and t.status = 'PENDING_APPROVAL'
             when 'myConfirm'    then v_lead and t.status = 'TEST_OK'
             when 'selfApproved' then t.approval_mode = 'SELF' and t.status <> 'DONE'
             when 'needInfo'     then t.reporter = v_me and t.status = 'NEED_INFO'
             when 'myTest'       then t.tester = v_me and t.status = 'READY_TEST'
             when 'newForMe'     then t.assignee = v_me and t.status = 'TODO'
             when 'myFix'        then t.assignee = v_me and t.status = 'TEST_FAIL'
             when 'overdue'      then t.status <> 'DONE' and t.due_date < v_today
             when 'returned2'    then t.return_count + t.reopen_count > 2
             when 'threshold'    then t.status in ('TODO', 'TEST_FAIL', 'READY_TEST')
                                      and public._alert(t.status, public._wh(public._entered_at(t.id, t.status, t.created_at), now(), v_ws, v_we, v_days, v_hol), v_dev, v_ba) is not null
             else true end
  ), keyed as (
    select f.*,
           case when v_sort = 'due_asc' then coalesce(f.due_date, date '9999-12-31') end as s1,
           case when v_sort = 'priority' then case f.priority when 'URGENT' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 else 3 end end as s2,
           case v_sort when 'created_asc' then extract(epoch from f.created_at)
                       when 'created_desc' then -extract(epoch from f.created_at) end as s3,
           count(*) over () as n_total
      from f
  ), c as (
    select * from keyed
     order by s1, s2, s3, updated_at desc, created_at desc, id desc
     offset (v_page - 1) * v_size limit v_size
  )
  select max(c.n_total),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'title', c.title, 'type', c.type, 'module', c.module, 'unit_codes', c.unit_codes,
           'priority', c.priority, 'status', c.status, 'reporter', c.reporter, 'assignee', c.assignee, 'tester', c.tester,
           'approval_mode', c.approval_mode, 'due_date', c.due_date, 'created_at', c.created_at, 'updated_at', c.updated_at,
           'return_count', c.return_count, 'reopen_count', c.reopen_count, 'labels', c.labels, 'rpt_code', c.rpt_code,
           'menu_path', c.menu_path, 'version', c.version, 'is_test', coalesce(c.legacy_ref = 'LOADTEST', false),
           'approved_at', c.approved_at, 'dev_done_at', c.dev_done_at,
           'alert', case when c.status in ('TODO', 'TEST_FAIL', 'READY_TEST') then public._alert(c.status,
                      public._wh(public._entered_at(c.id, c.status, c.created_at), now(), v_ws, v_we, v_days, v_hol), v_dev, v_ba) end)
           || case when v_export then jsonb_build_object(
                'description', c.description, 'expectation', c.expectation, 'approver', c.approver,
                'submitted_at', c.submitted_at, 'test_ok_at', c.test_ok_at, 'confirmed_at', c.confirmed_at,
                'lead_wait_hours', c.lead_wait_hours, 'dev_hours', c.dev_hours, 'ba_test_hours', c.ba_test_hours,
                'total_hours', c.total_hours) else '{}'::jsonb end
           order by c.s1, c.s2, c.s3, c.updated_at desc, c.created_at desc, c.id desc), '[]')
    into v_total, v_items
    from c;

  -- Trang vượt quá số trang (ví dụ vừa đổi bộ lọc): vẫn trả tổng đúng.
  if v_total is null and v_page > 1 then
    return public.task_search(q || jsonb_build_object('page', 1));
  end if;

  return jsonb_build_object('total', coalesce(v_total, 0), 'page', v_page, 'page_size', v_size, 'items', v_items);
end;
$$;

-- ---------- Thống kê: n, trung bình, trung vị, lớn nhất (giờ làm việc) ----------
create or replace function public._stats(a numeric[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(cardinality(a), 0) = 0
    then jsonb_build_object('n', 0, 'avg', null, 'median', null, 'max', null)
    else (select jsonb_build_object('n', count(*), 'avg', round(avg(x), 2),
                                    'median', round((percentile_cont(0.5) within group (order by x))::numeric, 2),
                                    'max', round(max(x), 2))
            from unnest(a) x)
  end
$$;

-- ---------- Dashboard (ReportService.dashboard) ----------
-- q: {unit}. SECURITY INVOKER: RLS chỉ đưa task người xem được; DEV chỉ tính task mình làm hoặc mình tạo.
-- Hoàn thành / tạo trong tháng tính theo tháng hiện tại (giờ Việt Nam).
create or replace function public.report_dashboard(q jsonb default '{}')
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_role  public.app_role := public._require_active();
  v_me    uuid := auth.uid();
  v_unit  text := nullif(q ->> 'unit', '');
  v_m0    timestamptz := date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh';
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_dev   numeric;
  v_ba    numeric;
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
  v_out   jsonb;
begin
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();

  with r as materialized (
    select t.id, t.title, t.status, t.priority, t.unit_codes, t.reporter, t.assignee, coalesce(t.tester, t.reporter) as tester,
           t.due_date, t.legacy_ref, s.category as cat,
           t.status <> 'DONE' as open,
           t.status = 'DONE' and coalesce(t.confirmed_at, t.updated_at) >= v_m0 as done_m,
           t.created_at >= v_m0 as created_m,
           t.status <> 'DONE' and t.due_date < v_today as overdue,
           case when t.status in ('TODO', 'TEST_FAIL', 'READY_TEST')
                then public._wh(public._entered_at(t.id, t.status, t.created_at), now(), v_ws, v_we, v_days, v_hol) end as age
      from public.tasks t join public.statuses s on s.code = t.status
     where not t.is_deleted
       and (v_role <> 'DEV' or v_me in (t.reporter, t.assignee))
       and (v_unit is null or v_unit = any (t.unit_codes))
  ), a as materialized (
    select r.*, public._alert(r.status, coalesce(r.age, 0), v_dev, v_ba) as alert from r
  )
  select jsonb_build_object(
    'month', to_char(v_m0 at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM'),
    'hours_per_day', public.hours_per_day(),
    'totals', (select jsonb_build_object(
        'open', count(*) filter (where open),
        'done_month', count(*) filter (where done_m),
        'created_month', count(*) filter (where created_m),
        'overdue', count(*) filter (where overdue),
        'alerts', count(*) filter (where alert is not null),
        'legacy', count(*) filter (where open and legacy_ref is not null and legacy_ref <> 'LOADTEST')) from a),
    'by_status', (select jsonb_agg(jsonb_build_object('code', s.code,
                    'count', (select count(*) from a where a.status = s.code and (s.code <> 'DONE' or a.done_m)))
                    order by s.sort_order) from public.statuses s),
    'by_dev', coalesce((select jsonb_agg(x order by (x ->> 'open')::int desc, x ->> 'user') from (
        select jsonb_build_object('user', assignee,
          'todo', count(*) filter (where open and cat = 'TODO'),
          'in_progress', count(*) filter (where open and cat = 'IN_PROGRESS'),
          'testing', count(*) filter (where open and cat = 'TESTING'),
          'verify', count(*) filter (where open and cat = 'VERIFY'),
          'open', count(*) filter (where open),
          'done_month', count(*) filter (where done_m),
          'alerts', count(*) filter (where open and alert = 'Quá hạn nhận'),
          'overdue', count(*) filter (where overdue)) as x
          from a where assignee is not null and cat <> 'APPROVAL'
         group by assignee
        having count(*) filter (where open or done_m) > 0) d), '[]'),
    'by_ba', case when v_role = 'DEV' then '[]'::jsonb else coalesce((select jsonb_agg(x order by (x ->> 'open')::int desc, x ->> 'user') from (
        select jsonb_build_object('user', reporter,
          'approval', count(*) filter (where open and cat = 'APPROVAL'),
          'in_dev', count(*) filter (where open and cat <> 'APPROVAL' and status <> 'READY_TEST'),
          'wait_test', count(*) filter (where status = 'READY_TEST'),
          'open', count(*) filter (where open),
          'done_month', count(*) filter (where done_m),
          'created_month', count(*) filter (where created_m)) as x
          from a group by reporter
        having count(*) filter (where open or done_m or created_m) > 0) b), '[]') end,
    'by_unit', coalesce((select jsonb_agg(x order by (x ->> 'open')::int desc, x ->> 'unit') from (
        select jsonb_build_object('unit', u, 'open', count(*) filter (where open), 'done_month', count(*) filter (where done_m)) as x
          from a cross join unnest(a.unit_codes) u
         group by u
        having count(*) filter (where open or done_m) > 0) un), '[]'),
    'alerts', coalesce((select jsonb_agg(x.j order by x.age desc) from (
        select jsonb_build_object('id', id, 'title', title, 'status', status, 'priority', priority, 'unit_codes', unit_codes,
                                  'assignee', assignee, 'tester', tester, 'due_date', due_date, 'age_hours', age, 'alert', alert) as j, age
          from a where alert is not null order by age desc limit 50) x), '[]'),
    'overdue', coalesce((select jsonb_agg(x.j order by x.due_date, x.id) from (
        select jsonb_build_object('id', id, 'title', title, 'status', status, 'priority', priority, 'unit_codes', unit_codes,
                                  'assignee', assignee, 'tester', tester, 'due_date', due_date, 'age_hours', age, 'alert', alert) as j,
               due_date, id
          from a where overdue order by due_date, id limit 50) x), '[]')
  ) into v_out;
  return v_out;
end;
$$;

-- ---------- Báo cáo thời gian DEV / BA / Team Lead (ReportService.timeReport) ----------
-- q: {month 'YYYY-MM' (trống = tất cả), unit, type}. Số liệu lấy từ status_log (giờ làm việc từng chặng).
-- Như bản cũ: tính trên mọi task (không chỉ task người xem thấy) nhưng chỉ trả số liệu tổng hợp;
-- DEV chỉ thấy dòng của mình, không thấy bảng BA và Team Lead. Task chuyển từ Excel không tính (không có dữ liệu từng bước).
create or replace function public.report_time(q jsonb default '{}')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role  public.app_role := public._require_active();
  v_me    uuid := auth.uid();
  v_month text := case when coalesce(q ->> 'month', '') ~ '^\d{4}-\d{2}$' then q ->> 'month' end;
  v_unit  text := nullif(q ->> 'unit', '');
  v_type  text := nullif(q ->> 'type', '');
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
  v_out   jsonb;
begin
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();

  with t as materialized (
    select x.id, x.status, x.reporter, coalesce(x.tester, x.reporter) as tester, x.assignee, x.created_at, x.title,
           (v_month is null or to_char(x.created_at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM') = v_month) as per
      from public.tasks x
     where not x.is_deleted and (x.legacy_ref is null or x.legacy_ref = 'LOADTEST')
       and (v_unit is null or v_unit = any (x.unit_codes))
       and (v_type is null or x.type = v_type)
  ), l as materialized (
    select g.task_id, g.from_status as f, g.to_status as tt, g.duration_in_from_hours as h,
           coalesce(g.assignee_at_time, t.assignee) as owner, t.reporter, t.tester,
           (v_month is null or to_char(g.at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM') = v_month) as per,
           row_number() over (partition by g.task_id, g.from_status order by g.at, g.id) as k,
           count(*) filter (where g.from_status = 'READY_TEST' and g.to_status = 'TEST_FAIL')
             over (partition by g.task_id order by g.at, g.id rows between unbounded preceding and 1 preceding) as fails_before,
           count(*) filter (where g.to_status = 'TEST_FAIL') over (partition by g.task_id) as rounds
      from public.status_log g join t on t.id = g.task_id
     where g.from_status is not null
  ), dev as (
    select owner as u,
           count(*) filter (where per and tt = 'TODO') as received,
           count(*) filter (where per and tt = 'DONE') as done,
           array_agg(h) filter (where per and f = 'TODO') as pickup,
           array_agg(h) filter (where per and f = 'IN_PROGRESS' and k = 1) as implement,
           count(*) filter (where per and f = 'READY_TEST' and tt = 'TEST_OK') as tested,
           count(*) filter (where per and f = 'READY_TEST' and tt = 'TEST_OK' and fails_before = 0) as first_pass,
           avg(rounds) filter (where per and tt = 'DONE') as avg_rounds
      from l where owner is not null group by owner
  ), fix as (
    select u, array_agg(s) as fix from (
      select owner as u, task_id, sum(h) as s from l
       where owner is not null and per and ((f = 'IN_PROGRESS' and k > 1) or f = 'TEST_FAIL')
       group by owner, task_id) y group by u
  ), hold as (
    select assignee as u, count(*) as open_now,
           (array_agg(jsonb_build_object('id', id, 'title', title, 'status', status, 'hours', age) order by age desc))[1] as holding
      from (select t.*, public._wh(public._entered_at(t.id, t.status, t.created_at), now(), v_ws, v_we, v_days, v_hol) as age
              from t where t.status in ('TODO', 'IN_PROGRESS', 'TEST_FAIL') and t.assignee is not null) o
     group by assignee
  ), dev_rows as (
    select p.id, p.name, jsonb_build_object(
             'user', p.id, 'received', coalesce(d.received, 0), 'done', coalesce(d.done, 0), 'open_now', coalesce(hd.open_now, 0),
             'pickup', public._stats(d.pickup), 'implement', public._stats(d.implement), 'fix', public._stats(fx.fix),
             'tested', coalesce(d.tested, 0),
             'first_pass_rate', case when d.tested > 0 then round(d.first_pass * 100.0 / d.tested, 1) end,
             'avg_rounds', round(d.avg_rounds, 2), 'holding', hd.holding) as j
      from (select u from dev union select u from fix union select u from hold) us
      join public.profiles p on p.id = us.u
      left join dev d on d.u = us.u left join fix fx on fx.u = us.u left join hold hd on hd.u = us.u
     where p.role <> 'BA' and (v_role <> 'DEV' or p.id = v_me)
  ), ba as (
    select reporter as u,
           count(*) filter (where per and f = 'DRAFT' and tt = 'TODO') as self,
           count(*) filter (where per and f = 'DRAFT' and tt = 'PENDING_APPROVAL') as to_lead,
           count(*) filter (where per and f = 'PENDING_APPROVAL' and tt = 'NEED_INFO') as returned,
           array_agg(h) filter (where per and f = 'NEED_INFO') as need_info
      from l group by reporter
  ), ba_test as (
    select tester as u, array_agg(h) as test from l where per and f = 'READY_TEST' group by tester
  ), ba_created as (
    select reporter as u, count(*) as created from t where per group by reporter
  ), ba_wait as (
    select tester as u, count(*) as waiting_test from t where status = 'READY_TEST' group by tester
  ), ba_rows as (
    select p.id, p.name, jsonb_build_object(
             'user', p.id, 'created', coalesce(c.created, 0), 'self', coalesce(b.self, 0), 'to_lead', coalesce(b.to_lead, 0),
             'self_rate', case when coalesce(b.self, 0) + coalesce(b.to_lead, 0) > 0
                               then round(b.self * 100.0 / (b.self + b.to_lead), 1) end,
             'returned', coalesce(b.returned, 0),
             'return_rate', case when b.to_lead > 0 then round(b.returned * 100.0 / b.to_lead, 1) end,
             'test', public._stats(bt.test), 'need_info', public._stats(b.need_info),
             'waiting_test', coalesce(w.waiting_test, 0)) as j
      from (select u from ba union select u from ba_test union select u from ba_created union select u from ba_wait) us
      join public.profiles p on p.id = us.u
      left join ba b on b.u = us.u left join ba_test bt on bt.u = us.u
      left join ba_created c on c.u = us.u left join ba_wait w on w.u = us.u
     where p.role <> 'DEV' and v_role <> 'DEV'
       and (coalesce(c.created, 0) + coalesce(b.self, 0) + coalesce(b.to_lead, 0) + coalesce(cardinality(bt.test), 0)
            + coalesce(cardinality(b.need_info), 0) + coalesce(w.waiting_test, 0)) > 0
  )
  select jsonb_build_object(
    'month', v_month,
    'hours_per_day', public.hours_per_day(),
    'dev', coalesce((select jsonb_agg(j order by name, id) from dev_rows), '[]'),
    'ba', coalesce((select jsonb_agg(j order by name, id) from ba_rows), '[]'),
    'lead', case when v_role = 'DEV' then null else (
      select jsonb_build_object('approve', public._stats(array_agg(h) filter (where f = 'PENDING_APPROVAL')),
                                'confirm', public._stats(array_agg(h) filter (where f = 'TEST_OK')))
        from l where per) end,
    'months', coalesce((select jsonb_agg(m order by m desc) from (
        select distinct to_char(at at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM') as m from public.status_log) ms), '[]')
  ) into v_out;
  return v_out;
end;
$$;

revoke all on function public._stats(numeric[]), public.report_dashboard(jsonb), public.report_time(jsonb) from public, anon;
grant execute on function public._stats(numeric[]), public.report_dashboard(jsonb), public.report_time(jsonb) to authenticated;
