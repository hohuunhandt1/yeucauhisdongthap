-- 0014: Tuần 4 – tăng tốc Board / Việc của tôi / lọc "Vượt ngưỡng" (đo với 5.000 task: Board 1,06 s, Việc của tôi 0,53 s).
-- 1) Tách phần tính giờ thành _wh(...) thuần (nhận sẵn khung giờ / ngày làm việc / ngày lễ): danh sách nhiều task đọc
--    các thông số đó 1 lần (_work_ctx) thay vì mỗi task 1 lần. Ngày ở giữa đếm thẳng, không duyệt từng ngày.
--    work_hours(from, to) giữ nguyên chữ ký và kết quả (đã so 3.000 cặp thời điểm ngẫu nhiên với bản cũ: khớp hết).
-- 2) board_tasks: tính nút chuyển cho cả bảng một lần (vai trò, quyền tự duyệt đọc 1 lần) thay vì gọi task_actions từng thẻ.
-- 3) board_tasks / my_work / task_search dùng _wh + CTE materialized để tuổi task chỉ tính 1 lần mỗi dòng.

-- Ngữ cảnh tính giờ: khung giờ làm việc, thứ làm việc (ISO 1..7), ngày lễ.
create or replace function public._work_ctx(out ws time[], out we time[], out days int[], out hol date[])
language sql
stable
set search_path = ''
as $$
  select (select array_agg(w_start order by w_start) from public.work_windows()),
         (select array_agg(w_end order by w_start) from public.work_windows()),
         public.work_days(),
         coalesce((select array_agg(h.date order by h.date) from public.holidays h), '{}')
$$;

create or replace function public._wh(p_from timestamptz, p_to timestamptz, ws time[], we time[], days int[], p_hol date[])
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  a        timestamp := p_from at time zone 'Asia/Ho_Chi_Minh';
  b        timestamp := p_to at time zone 'Asia/Ho_Chi_Minh';
  hol      date[];
  total    interval := interval '0';
  day_len  interval := interval '0';
  d        date;
  i        int;
  st       timestamp;
  en       timestamp;
  d1       date;
  d2       date;
  n_weeks  int;
  n_work   int;
begin
  if p_from is null or p_to is null or b <= a then
    return 0;
  end if;
  if b - a > interval '4000 days' then
    raise exception 'Khoảng thời gian quá dài (> 4000 ngày)';
  end if;
  for i in 1 .. coalesce(cardinality(ws), 0) loop
    day_len := day_len + (we[i] - ws[i]);
  end loop;
  hol := array(select x from unnest(p_hol) x where x between a::date and b::date);

  -- Ngày đầu và ngày cuối (có thể là cùng 1 ngày): cộng phần giao với từng khung giờ.
  foreach d in array case when a::date = b::date then array[a::date] else array[a::date, b::date] end loop
    if extract(isodow from d)::int = any (days) and not (d = any (hol)) then
      for i in 1 .. coalesce(cardinality(ws), 0) loop
        st := greatest(a, d + ws[i]);
        en := least(b, d + we[i]);
        if en > st then
          total := total + (en - st);
        end if;
      end loop;
    end if;
  end loop;

  -- Các ngày trọn vẹn ở giữa: số tuần trọn × số ngày làm việc/tuần + phần lẻ (< 7 ngày) − ngày lễ rơi vào ngày làm việc.
  d1 := a::date + 1;
  d2 := b::date - 1;
  if d2 >= d1 then
    n_weeks := (d2 - d1 + 1) / 7;
    n_work := n_weeks * (select count(distinct x) from unnest(days) x where x between 1 and 7);
    d := d1 + n_weeks * 7;
    while d <= d2 loop
      if extract(isodow from d)::int = any (days) then
        n_work := n_work + 1;
      end if;
      d := d + 1;
    end loop;
    n_work := n_work - (select count(*) from unnest(hol) h where h between d1 and d2 and extract(isodow from h)::int = any (days));
    total := total + day_len * n_work;
  end if;
  return round(extract(epoch from total) / 3600.0, 2);
end
$$;

create or replace function public.work_hours(p_from timestamptz, p_to timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  select public._wh(p_from, p_to, c.ws, c.we, c.days, c.hol) from public._work_ctx() c
$$;

-- ---------- Board Kanban: task đang mở + hoàn thành trong BOARD_DONE_DAYS ngày (board) ----------
-- q: {unit, assignee, mine, text}
create or replace function public.board_tasks(q jsonb default '{}')
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me    uuid := auth.uid();
  v_role  public.app_role := public.my_role();
  v_self  boolean;
  v_now   timestamptz := now();
  v_since timestamptz := now() - make_interval(days => public._cfg_num('BOARD_DONE_DAYS', 14)::int);
  v_unit  text := nullif(q ->> 'unit', '');
  v_asg   text := nullif(q ->> 'assignee', '');
  v_mine  boolean := coalesce((q ->> 'mine')::boolean, false);
  v_text  text := public.f_unaccent(trim(coalesce(q ->> 'text', '')));
  v_dev   numeric;
  v_ba    numeric;
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
  v_items jsonb;
begin
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();
  select coalesce(can_self_approve, false) into v_self from public.profiles where id = v_me;
  with b as (
    select t.*
      from public.tasks t
     where not t.is_deleted
       and (t.status <> 'DONE' or coalesce(t.confirmed_at, t.updated_at) >= v_since)
       and (v_unit is null or v_unit = any (t.unit_codes))
       and (v_asg is null or t.assignee::text = v_asg or (v_asg = 'none' and t.assignee is null))
       and (not v_mine or v_me in (t.reporter, t.assignee, t.tester))
       and (v_text = '' or public.f_unaccent(t.id || ' ' || t.title || ' ' || t.rpt_code) like '%' || v_text || '%')
     order by t.updated_at desc
     limit 1500
  ), a as materialized (
    select b.*, case when b.status in ('DRAFT', 'DONE') then 0
                     else public._wh(public._entered_at(b.id, b.status, b.created_at), v_now, v_ws, v_we, v_days, v_hol) end as age,
           coalesce((select jsonb_agg(jsonb_build_object(
                       'to', r.to_status, 'label', r.button_label, 'require_comment', r.require_comment,
                       'fields', public._transition_fields(r.from_status, r.to_status),
                       'danger', r.to_status in ('NEED_INFO', 'TEST_FAIL')) order by r.id)
                       from public.transitions r
                      where r.from_status = b.status and v_role = any (r.allowed_roles)
                        and public._cond_ok(b::public.tasks, r.conditions, v_me, v_role, coalesce(v_self, false))), '[]'::jsonb) as actions
      from b
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'title', a.title, 'type', a.type, 'unit_codes', a.unit_codes, 'priority', a.priority,
           'status', a.status, 'reporter', a.reporter, 'assignee', a.assignee, 'tester', a.tester, 'due_date', a.due_date,
           'version', a.version, 'updated_at', a.updated_at, 'return_count', a.return_count, 'reopen_count', a.reopen_count,
           'age_hours', a.age, 'alert', public._alert(a.status, a.age, v_dev, v_ba),
           'is_test', coalesce(a.legacy_ref = 'LOADTEST', false),
           'actions', a.actions)
           order by a.updated_at desc), '[]'::jsonb)
    into v_items
    from a;
  return jsonb_build_object('items', v_items, 'hours_per_day', public.hours_per_day(),
                            'done_days', public._cfg_num('BOARD_DONE_DAYS', 14));
end;
$$;


-- ---------- Việc của tôi: số đếm + task đang chờ mình + hoạt động gần đây (1 lần gọi) ----------
create or replace function public.my_work()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me    uuid := auth.uid();
  v_lead  boolean := public.is_lead();
  v_now   timestamptz := now();
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_dev   numeric;
  v_ba    numeric;
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
  v_out   jsonb;
begin
  perform public._require_active();
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();
  with mine as (   -- task liên quan tới mình (Team Lead: mọi task đang mở mình xem được)
    select t.*
      from public.tasks t
     where not t.is_deleted and t.status <> 'DONE'
       and (v_lead or v_me in (t.reporter, t.assignee, t.tester))
  ), aged as materialized (
    select m.*,
           case when m.status in ('TODO', 'TEST_FAIL', 'READY_TEST')
                then public._wh(public._entered_at(m.id, m.status, m.created_at), v_now, v_ws, v_we, v_days, v_hol) end as age,
           public._waiting(m::public.tasks) as w
      from mine m
  ), flagged as (
    select aged.*, public._alert(aged.status, coalesce(aged.age, 0), v_dev, v_ba) as alert,
           (aged.w ->> 'who' = 'LEAD' and v_lead) or (aged.w ->> 'who' = v_me::text) as for_me
      from aged
  )
  select jsonb_build_object(
    'counts', jsonb_build_object(
      'my_approval', count(*) filter (where v_lead and status = 'PENDING_APPROVAL'),
      'my_confirm',  count(*) filter (where v_lead and status = 'TEST_OK'),
      'returned',    count(*) filter (where (status = 'NEED_INFO' and reporter = v_me) or (status = 'TEST_FAIL' and assignee = v_me)),
      'overdue',     count(*) filter (where due_date < v_today and status <> 'DRAFT'),
      'threshold',   count(*) filter (where alert is not null),
      'waiting',     count(*) filter (where for_me)),
    'waiting', coalesce((
      select jsonb_agg(x.j order by x.o1, x.o2, x.o3, x.o4) from (
        select jsonb_build_object(
                 'id', f.id, 'title', f.title, 'status', f.status, 'priority', f.priority, 'unit_codes', f.unit_codes,
                 'assignee', f.assignee, 'reporter', f.reporter, 'due_date', f.due_date, 'what', f.w ->> 'what',
                 'alert', f.alert, 'age_hours', f.age, 'version', f.version,
                 'comments', (select count(*) from public.comments c where c.task_id = f.id and not c.is_deleted)) as j,
               case when f.due_date < v_today then 0 when f.alert is not null then 1 else 2 end as o1,
               case f.priority when 'URGENT' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 else 3 end as o2,
               coalesce(f.due_date, date '9999-12-31') as o3,
               f.updated_at as o4
          from flagged f where f.for_me
         order by o1, o2, o3, o4 limit 50) x), '[]'::jsonb)
  ) into v_out
  from flagged;

  return v_out || jsonb_build_object('activity', coalesce((
    select jsonb_agg(jsonb_build_object('task_id', s.task_id, 'title', s.title, 'from', s.from_status, 'to', s.to_status,
                                        'by', s.by, 'at', s.at) order by s.at desc, s.id desc)
      from (select l.id, l.task_id, t.title, l.from_status, l.to_status, l.by, l.at
              from public.status_log l join public.tasks t on t.id = l.task_id   -- RLS: chỉ task mình xem được
             where not t.is_deleted and l.from_status is not null
             order by l.at desc, l.id desc limit 20) s), '[]'::jsonb));
end;
$$;

-- ---------- Danh sách (Tuần 3) + lọc nhanh "Vượt ngưỡng" + nhãn cảnh báo ngưỡng mỗi dòng ----------
-- q: {quick, status[], unit[], type[], module[], priority[], assignee[], reporter[], approval_mode, from, to,
--     text, sort, page, page_size}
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
  v_size   int := least(100, greatest(5, coalesce(nullif(q ->> 'page_size', '')::int, 50)));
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


-- ---------- Quyền gọi hàm ----------
revoke all on function public._work_ctx() from public, anon;
revoke all on function public._wh(timestamptz, timestamptz, time[], time[], int[], date[]) from public, anon;
grant execute on function public._work_ctx() to authenticated;
grant execute on function public._wh(timestamptz, timestamptz, time[], time[], int[], date[]) to authenticated;
