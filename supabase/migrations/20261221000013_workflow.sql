-- 0013: Tuần 4 – chuyển trạng thái (12 bước, chép từ WorkflowService.gs), xác nhận hàng loạt, Board, Việc của tôi,
-- cảnh báo ngưỡng, Realtime. Áp qua SQL Editor như các tuần trước.

-- ---------- Bình luận: thêm loại NOTE = ghi chú khi chuyển bước (không xóa được như bình luận thường) ----------
alter table public.comments drop constraint if exists comments_kind_check;
alter table public.comments add constraint comments_kind_check
  check (kind in ('COMMENT', 'RETURN', 'SYSTEM', 'LEGACY', 'NOTE'));

-- ---------- Giờ làm việc: cùng kết quả, đọc khung giờ 1 lần thay vì mỗi ngày (Board tính cho hàng trăm task) ----------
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
  ws    time[];
  we    time[];
  hol   date[];
  total interval := interval '0';
  d     date;
  i     int;
  st    timestamp;
  en    timestamp;
begin
  if p_from is null or p_to is null or b <= a then
    return 0;
  end if;
  if b - a > interval '4000 days' then
    raise exception 'Khoảng thời gian quá dài (> 4000 ngày)';
  end if;
  select array_agg(w_start order by w_start), array_agg(w_end order by w_start) into ws, we from public.work_windows();
  hol := array(select h.date from public.holidays h where h.date between a::date and b::date);
  d := a::date;
  while d <= b::date loop
    if extract(isodow from d)::int = any (days) and not (d = any (hol)) then
      for i in 1 .. coalesce(cardinality(ws), 0) loop
        st := greatest(a, d + ws[i]);
        en := least(b, d + we[i]);
        if en > st then
          total := total + (en - st);
        end if;
      end loop;
    end if;
    d := d + 1;
  end loop;
  return round(extract(epoch from total) / 3600.0, 2);
end
$$;

-- ---------- Tiện ích ----------
create or replace function public._cfg_num(p_key text, p_default numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case when value ~ '^\s*\d+(\.\d+)?\s*$' then trim(value)::numeric end
                     from public.config where key = p_key), p_default)
$$;

-- Lúc task vào trạng thái hiện tại: dòng status_log cuối nếu dẫn tới trạng thái đó, không thì lúc tạo (enteredAt_).
create or replace function public._entered_at(p_task text, p_status text, p_created timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case when s.to_status = p_status then s.at end
                     from public.status_log s where s.task_id = p_task
                     order by s.at desc, s.id desc limit 1), p_created)
$$;

-- Giới hạn cảnh báo (giờ làm việc): DEV chưa nhận việc / BA chưa test (ageInfo).
create or replace function public._alert_limits()
returns table (dev_limit numeric, ba_limit numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select public._cfg_num('THRESHOLD_DEV_PICKUP_DAYS', 3) * public.hours_per_day(),
         public._cfg_num('THRESHOLD_BA_TEST_DAYS', 1) * public.hours_per_day()
$$;

create or replace function public._alert(p_status text, p_age numeric, p_dev numeric, p_ba numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_status in ('TODO', 'TEST_FAIL') and p_age > p_dev then 'Quá hạn nhận'
    when p_status = 'READY_TEST' and p_age > p_ba then 'Quá hạn test'
  end
$$;

-- Ai đang phải xử lý task (WAITING): who = 'LEAD' hoặc uuid; what = việc cần làm.
create or replace function public._waiting(t public.tasks)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case t.status
    when 'DRAFT'            then jsonb_build_object('who', t.reporter, 'what', 'gửi Team Lead duyệt hoặc tự duyệt')
    when 'PENDING_APPROVAL' then jsonb_build_object('who', 'LEAD', 'what', 'duyệt yêu cầu')
    when 'NEED_INFO'        then jsonb_build_object('who', t.reporter, 'what', 'bổ sung thông tin rồi gửi duyệt lại')
    when 'TODO'             then jsonb_build_object('who', t.assignee, 'what', 'bấm Thực hiện')
    when 'IN_PROGRESS'      then jsonb_build_object('who', t.assignee, 'what', 'sửa, upcode site chính rồi bấm Đã xong & upcode')
    when 'READY_TEST'       then jsonb_build_object('who', t.tester, 'what', 'test trên site chính rồi bấm Kiểm tra OK / chưa OK')
    when 'TEST_FAIL'        then jsonb_build_object('who', t.assignee, 'what', 'bấm Nhận fix')
    when 'TEST_OK'          then jsonb_build_object('who', 'LEAD', 'what', 'xác nhận hoàn thành')
  end
$$;

-- Trường phải nhập trong hộp thoại của từng bước (EXTRA.fields).
create or replace function public._transition_fields(p_from text, p_to text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_to = 'TODO' then '["assignee", "priority", "due_date"]'::jsonb
    when p_from = 'IN_PROGRESS' and p_to = 'READY_TEST' then '["rpt_code", "menu_path"]'::jsonb
    else '[]'::jsonb end
$$;

-- Điều kiện của bảng transitions (allowed_): REPORTER / ASSIGNEE / SELF_APPROVE / TESTER.
create or replace function public._cond_ok(t public.tasks, p_conds text[], p_me uuid, p_role public.app_role, p_self boolean)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select ('REPORTER' <> all (p_conds) or coalesce(t.reporter = p_me, false))
     and ('ASSIGNEE' <> all (p_conds) or coalesce(t.assignee = p_me, false))
     and ('SELF_APPROVE' <> all (p_conds) or p_role = 'LEAD' or p_self)
     and ('TESTER' <> all (p_conds) or p_role = 'LEAD' or coalesce(t.tester = p_me, false) or coalesce(t.reporter = p_me, false))
$$;

-- ---------- Nút chuyển trạng thái người đang đăng nhập được bấm (actionsFor) ----------
create or replace function public.task_actions(t public.tasks)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me   uuid := auth.uid();
  v_role public.app_role := public.my_role();
  v_self boolean;
begin
  if v_role is null or t.id is null or t.is_deleted or not public.task_visible_for(t, v_me) then
    return '[]'::jsonb;
  end if;
  select coalesce(can_self_approve, false) into v_self from public.profiles where id = v_me;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'to', r.to_status, 'label', r.button_label, 'require_comment', r.require_comment,
             'fields', public._transition_fields(r.from_status, r.to_status),
             'danger', r.to_status in ('NEED_INFO', 'TEST_FAIL')) order by r.id)
      from public.transitions r
     where r.from_status = t.status
       and v_role = any (r.allowed_roles)
       and public._cond_ok(t, r.conditions, v_me, v_role, coalesce(v_self, false))), '[]'::jsonb);
end;
$$;

-- ---------- Chuyển trạng thái 1 task (doTransition_) ----------
-- p: {comment, assignee, priority, due_date, rpt_code, menu_path} – chỉ đọc trường của bước đó.
create or replace function public.task_transition(p_id text, p_to text, p_version int default null, p jsonb default '{}')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role    public.app_role := public._require_active();
  v_me      uuid := auth.uid();
  v_now     timestamptz := now();
  v_to      text := upper(trim(coalesce(p_to, '')));
  t         public.tasks;
  n         public.tasks;
  r         public.transitions;
  v_self    boolean;
  v_comment text := trim(coalesce(p ->> 'comment', ''));
  v_fields  jsonb;
  v_txt     text;
  v_uuid    uuid;
  v_entered timestamptz;
  v_dur     numeric := 0;
  v_miss    text[] := '{}';
  v_sla     text;
  v_days    int;
  v_child   text;
  v_label   text;
begin
  if jsonb_typeof(coalesce(p, '{}'::jsonb)) is distinct from 'object' then
    perform public._fail('VALIDATION', 'Dữ liệu gửi lên không hợp lệ.');
  end if;
  p := coalesce(p, '{}'::jsonb);
  select * into t from public.tasks where id = upper(trim(coalesce(p_id, ''))) for update;
  if t.id is null or t.is_deleted or not public.task_visible_for(t, v_me) then
    perform public._fail('NOT_FOUND', format('Không tìm thấy task %s hoặc bạn không có quyền xem.', coalesce(p_id, '')));
  end if;
  select * into r from public.transitions where from_status = t.status and to_status = v_to;
  if r.id is null then
    select coalesce((select short_name from public.statuses where code = v_to), v_to) into v_label;
    perform public._fail('VALIDATION', format('%s: không chuyển được từ "%s" sang "%s".', t.id,
      (select short_name from public.statuses where code = t.status), coalesce(nullif(v_label, ''), '?')));
  end if;
  select coalesce(can_self_approve, false) into v_self from public.profiles where id = v_me;
  if not (v_role = any (r.allowed_roles)) or not public._cond_ok(t, r.conditions, v_me, v_role, coalesce(v_self, false)) then
    perform public._fail('FORBIDDEN', format('%s: bạn không được bấm "%s" ở task này.', t.id, r.button_label));
  end if;
  if p_version is not null and p_version is distinct from t.version then
    perform public._fail('CONFLICT', format('%s vừa được người khác cập nhật. Hãy tải lại rồi thử lại.', t.id));
  end if;
  if length(v_comment) > 5000 then perform public._fail('VALIDATION', 'Nội dung quá dài (tối đa 5.000 ký tự).'); end if;
  if r.require_comment and v_comment = '' then
    perform public._fail('VALIDATION', format('Vui lòng nhập lý do cho "%s".', r.button_label));
  end if;

  -- ----- Trường nhập trong hộp thoại -----
  n := t;
  v_fields := public._transition_fields(r.from_status, r.to_status);
  if v_fields ? 'assignee' and p ? 'assignee' then
    v_txt := nullif(trim(coalesce(p ->> 'assignee', '')), '');
    if v_txt is null then
      v_uuid := null;
    else
      begin
        v_uuid := v_txt::uuid;
      exception when others then
        perform public._fail('VALIDATION', 'DEV thực hiện phải là DEV đang hoạt động.');
      end;
      if not exists (select 1 from public.profiles where id = v_uuid and role = 'DEV' and status = 'ACTIVE') then
        perform public._fail('VALIDATION', 'DEV thực hiện phải là DEV đang hoạt động.');
      end if;
    end if;
    n.assignee := v_uuid;
  end if;
  if v_fields ? 'priority' and p ? 'priority' then
    v_txt := upper(trim(coalesce(p ->> 'priority', '')));
    if v_txt not in ('URGENT', 'HIGH', 'MEDIUM', 'LOW') then perform public._fail('VALIDATION', 'Mức ưu tiên không hợp lệ.'); end if;
    n.priority := v_txt::public.task_priority;
  end if;
  if v_fields ? 'due_date' and p ? 'due_date' then
    v_txt := nullif(trim(coalesce(p ->> 'due_date', '')), '');
    begin
      n.due_date := v_txt::date;
    exception when others then
      perform public._fail('VALIDATION', 'Ngày hạn không hợp lệ.');
    end;
  end if;
  if v_fields ? 'rpt_code' and p ? 'rpt_code' then
    v_txt := trim(coalesce(p ->> 'rpt_code', ''));
    if length(v_txt) > 300 then perform public._fail('VALIDATION', 'Tên report / RPT quá dài (tối đa 300 ký tự).'); end if;
    n.rpt_code := v_txt;
  end if;
  if v_fields ? 'menu_path' and p ? 'menu_path' then
    v_txt := trim(coalesce(p ->> 'menu_path', ''));
    if length(v_txt) > 500 then perform public._fail('VALIDATION', 'Đường dẫn chức năng quá dài (tối đa 500 ký tự).'); end if;
    n.menu_path := v_txt;
  end if;

  -- ----- Điều kiện từng bước -----
  if v_to = 'PENDING_APPROVAL' or (t.status = 'DRAFT' and v_to = 'TODO') then   -- gửi duyệt / tự duyệt: đủ nội dung
    if trim(n.title) = '' then v_miss := v_miss || 'tiêu đề'::text; end if;
    if trim(n.description) = '' then v_miss := v_miss || 'tình huống phát sinh'::text; end if;
    if v_role <> 'DEV' then
      if coalesce(trim(n.type), '') = '' then v_miss := v_miss || 'loại'::text; end if;
      if cardinality(n.unit_codes) = 0 then v_miss := v_miss || 'đơn vị'::text; end if;
    end if;
    if cardinality(v_miss) > 0 then
      perform public._fail('VALIDATION', 'Hãy bấm Sửa để bổ sung: ' || array_to_string(v_miss, ', ') || '.');
    end if;
  end if;

  v_entered := public._entered_at(t.id, t.status, t.created_at);
  if t.status = 'NEED_INFO' and v_to = 'PENDING_APPROVAL' and v_comment = '' then
    -- Gửi lại sau khi bị trả về: phải có chỉnh sửa hoặc bình luận bổ sung.
    if not exists (select 1 from public.history h where h.task_id = t.id and h.at > v_entered and h.field <> 'status')
       and not exists (select 1 from public.comments c where c.task_id = t.id and c.created_at > v_entered and not c.is_deleted) then
      perform public._fail('VALIDATION', 'Hãy sửa yêu cầu hoặc ghi rõ phần đã bổ sung trước khi gửi duyệt lại.');
    end if;
  end if;

  if v_to = 'TODO' then   -- duyệt / tự duyệt
    if n.assignee is null then perform public._fail('VALIDATION', 'Vui lòng chọn DEV thực hiện.'); end if;
    if n.due_date is null then
      -- SLA: để trống hạn thì tự tính theo mức ưu tiên (số ngày làm việc trong config SLA_DAYS).
      v_sla := (select value from public.config where key = 'SLA_DAYS');
      select nullif(regexp_replace(split_part(x, ':', 2), '\D', '', 'g'), '')::int into v_days
        from unnest(string_to_array(coalesce(v_sla, ''), ',')) x
       where upper(trim(split_part(x, ':', 1))) = n.priority::text
       limit 1;
      if v_days is null then perform public._fail('VALIDATION', 'Vui lòng chọn hạn hoàn thành.'); end if;
      n.due_date := public.add_work_days(v_now, v_days);
    end if;
  end if;
  if t.status = 'IN_PROGRESS' and v_to = 'READY_TEST' and (trim(n.rpt_code) = '' or trim(n.menu_path) = '') then
    perform public._fail('VALIDATION', 'Hãy ghi tên report / RPT code và đường dẫn chức năng trên site chính trước khi chuyển BA test.');
  end if;
  if v_to = 'DONE' then
    select x.id into v_child from public.tasks x where x.parent_id = t.id and not x.is_deleted and x.status <> 'DONE' limit 1;
    if v_child is not null then perform public._fail('VALIDATION', format('Task con %s chưa hoàn thành.', v_child)); end if;
  end if;

  -- ----- Cộng giờ làm việc ở trạng thái cũ vào đúng bên -----
  if t.status <> 'DRAFT' then
    v_dur := public.work_hours(v_entered, v_now);
    n.total_hours := round(t.total_hours + v_dur, 2);
    case t.status
      when 'PENDING_APPROVAL', 'TEST_OK' then n.lead_wait_hours := round(t.lead_wait_hours + v_dur, 2);
      when 'TODO', 'IN_PROGRESS', 'TEST_FAIL' then n.dev_hours := round(t.dev_hours + v_dur, 2);
      when 'READY_TEST' then n.ba_test_hours := round(t.ba_test_hours + v_dur, 2);
      else null;
    end case;
  end if;

  -- ----- Mốc thời gian theo bước -----
  if v_to = 'PENDING_APPROVAL' then n.submitted_at := v_now; end if;
  if v_to = 'TODO' then
    if t.status = 'DRAFT' then n.submitted_at := v_now; end if;
    n.approved_at := v_now;
    n.approver := v_me;
    n.approval_mode := case when t.status = 'DRAFT' and v_role <> 'LEAD' then 'SELF' else 'LEAD' end;
    if n.tester is null then n.tester := n.reporter; end if;
  end if;
  if v_to = 'NEED_INFO' then
    n.return_reason := v_comment;
    n.return_count := t.return_count + 1;
  end if;
  if v_to = 'IN_PROGRESS' and t.started_at is null then n.started_at := v_now; end if;
  if v_to = 'READY_TEST' then n.dev_done_at := v_now; end if;
  if v_to = 'TEST_FAIL' then n.reopen_count := t.reopen_count + 1; end if;
  if v_to = 'TEST_OK' then n.test_ok_at := v_now; end if;
  if v_to = 'DONE' then
    n.confirmed_at := v_now;
    n.confirmed_by := v_me;
  end if;

  update public.tasks set
    status = v_to, assignee = n.assignee, tester = n.tester, priority = n.priority, due_date = n.due_date,
    rpt_code = n.rpt_code, menu_path = n.menu_path, approval_mode = n.approval_mode, approver = n.approver,
    return_reason = n.return_reason, return_count = n.return_count, reopen_count = n.reopen_count,
    submitted_at = n.submitted_at, approved_at = n.approved_at, started_at = n.started_at, dev_done_at = n.dev_done_at,
    test_ok_at = n.test_ok_at, confirmed_at = n.confirmed_at, confirmed_by = n.confirmed_by,
    dev_hours = n.dev_hours, ba_test_hours = n.ba_test_hours, lead_wait_hours = n.lead_wait_hours, total_hours = n.total_hours,
    updated_at = v_now, updated_by = v_me, version = t.version + 1
  where id = t.id
  returning * into n;

  insert into public.history (task_id, field, old_value, new_value, by, at)
  select t.id, f, coalesce(o, ''), coalesce(nv, ''), v_me, v_now
    from (values
      ('status', t.status::text, n.status::text, true),
      ('assignee', t.assignee::text, n.assignee::text, t.assignee is distinct from n.assignee),
      ('priority', t.priority::text, n.priority::text, t.priority is distinct from n.priority),
      ('due_date', t.due_date::text, n.due_date::text, t.due_date is distinct from n.due_date),
      ('rpt_code', t.rpt_code, n.rpt_code, t.rpt_code is distinct from n.rpt_code),
      ('menu_path', t.menu_path, n.menu_path, t.menu_path is distinct from n.menu_path)
    ) as d(f, o, nv, changed)
   where changed;

  insert into public.status_log (task_id, from_status, to_status, by, at, actor_role, assignee_at_time, duration_in_from_hours, note)
  values (t.id, t.status, v_to, v_me, v_now, v_role, n.assignee, v_dur,
          case when t.status = 'TEST_OK' and v_to = 'TEST_FAIL' then 'LEAD_RETURN' else '' end);

  if v_comment <> '' then
    insert into public.comments (task_id, author, body, kind, created_at)
    values (t.id, v_me, v_comment, case when r.require_comment then 'RETURN' else 'NOTE' end, v_now);
  end if;

  return to_jsonb(n) - 'search' - 'alerted';
end;
$$;

-- ---------- Chuyển nhiều task (Hàng chờ Team Lead): mỗi task riêng, task lỗi báo riêng (bulk) ----------
-- p_items: [{id, version}], tối đa 100.
create or replace function public.task_transition_bulk(p_items jsonb, p_to text, p jsonb default '{}')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  it     jsonb;
  ok     jsonb := '[]'::jsonb;
  failed jsonb := '[]'::jsonb;
begin
  perform public._require_active();
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    perform public._fail('VALIDATION', 'Chưa chọn task nào.');
  end if;
  if jsonb_array_length(p_items) > 100 then
    perform public._fail('VALIDATION', 'Mỗi lần chỉ chuyển tối đa 100 task.');
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    begin
      perform public.task_transition(it ->> 'id', p_to, nullif(it ->> 'version', '')::int, coalesce(p, '{}'::jsonb));
      ok := ok || to_jsonb(upper(trim(it ->> 'id')));
    exception when sqlstate 'P0001' then
      failed := failed || jsonb_build_object('id', upper(trim(coalesce(it ->> 'id', ''))), 'message', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('ok', ok, 'failed', failed);
end;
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
  v_now   timestamptz := now();
  v_since timestamptz := now() - make_interval(days => public._cfg_num('BOARD_DONE_DAYS', 14)::int);
  v_unit  text := nullif(q ->> 'unit', '');
  v_asg   text := nullif(q ->> 'assignee', '');
  v_mine  boolean := coalesce((q ->> 'mine')::boolean, false);
  v_text  text := public.f_unaccent(trim(coalesce(q ->> 'text', '')));
  v_dev   numeric;
  v_ba    numeric;
  v_items jsonb;
begin
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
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
  ), a as (
    select b.*, case when b.status in ('DRAFT', 'DONE') then 0
                     else public.work_hours(public._entered_at(b.id, b.status, b.created_at), v_now) end as age,
           public.task_actions(b::public.tasks) as actions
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
  v_out   jsonb;
begin
  perform public._require_active();
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  with mine as (   -- task liên quan tới mình (Team Lead: mọi task đang mở mình xem được)
    select t.*
      from public.tasks t
     where not t.is_deleted and t.status <> 'DONE'
       and (v_lead or v_me in (t.reporter, t.assignee, t.tester))
  ), aged as (
    select m.*,
           case when m.status in ('TODO', 'TEST_FAIL', 'READY_TEST')
                then public.work_hours(public._entered_at(m.id, m.status, m.created_at), v_now) end as age,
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
begin
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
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
                                      and public._alert(t.status, public.work_hours(public._entered_at(t.id, t.status, t.created_at), now()), v_dev, v_ba) is not null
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
                      public.work_hours(public._entered_at(c.id, c.status, c.created_at), now()), v_dev, v_ba) end)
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

-- ---------- Chi tiết task (Tuần 3) + nút chuyển, đang chờ ai, giờ ở trạng thái hiện tại, cảnh báo ----------
create or replace function public.task_detail(p_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  t       public.tasks;
  v_perms jsonb;
  v_me    uuid := auth.uid();
  v_lead  boolean := public.is_lead();
  v_age   numeric;
  v_dev   numeric;
  v_ba    numeric;
begin
  select * into t from public.tasks where id = upper(trim(p_id));   -- RLS lọc sẵn
  if t.id is null then
    perform public._fail('NOT_FOUND', format('Không tìm thấy task %s hoặc bạn không có quyền xem.', p_id));
  end if;
  v_perms := public.task_perms(t);
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  v_age := case when t.status in ('DRAFT', 'DONE') then 0
                else public.work_hours(public._entered_at(t.id, t.status, t.created_at), now()) end;
  return jsonb_build_object(
    'task', to_jsonb(t) - 'search' - 'alerted',
    'perms', v_perms,
    'actions', public.task_actions(t),
    'waiting', public._waiting(t),
    'age_hours', v_age,
    'alert', public._alert(t.status, v_age, v_dev, v_ba),
    'hours_per_day', public.hours_per_day(),
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'mime', a.mime, 'size_bytes', a.size_bytes,
                                          'by', a.by, 'at', a.at, 'external_url', a.external_url,
                                          'has_file', a.drive_file_id is not null,
                                          'can_remove', (v_perms ->> 'attach')::boolean and (v_lead or a.by = v_me))
                       order by a.at)
        from public.attachments a where a.task_id = t.id and not a.is_deleted), '[]'),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'author', c.author, 'created_at', c.created_at, 'body', c.body,
                                          'kind', c.kind, 'mentions', c.mentions,
                                          'can_remove', c.kind = 'COMMENT' and (v_lead or c.author = v_me))
                       order by c.created_at)
        from public.comments c where c.task_id = t.id and not c.is_deleted), '[]'),
    'history', coalesce((
      select jsonb_agg(h order by h.at desc, h.id desc) from (
        select id, field, old_value, new_value, by, at from public.history
         where task_id = t.id order by at desc, id desc limit 200) h), '[]'),
    'status_log', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'from', s.from_status, 'to', s.to_status, 'by', s.by, 'at', s.at,
                                          'hours', s.duration_in_from_hours, 'note', s.note) order by s.at, s.id)
        from public.status_log s where s.task_id = t.id), '[]'),
    'parent', (select jsonb_build_object('id', x.id, 'title', x.title, 'status', x.status)
                 from public.tasks x where x.id = t.parent_id),
    'children', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'status', x.status) order by x.created_at)
                            from public.tasks x where x.parent_id = t.id and not x.is_deleted), '[]'));
end;
$$;


-- ---------- Realtime: web nghe thay đổi bảng tasks (Realtime tự áp RLS tasks_read) ----------
do $rt$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
end
$rt$;

-- ---------- Quyền gọi hàm ----------
revoke execute on function
  public._cfg_num(text, numeric), public._entered_at(text, text, timestamptz), public._alert_limits(),
  public._alert(text, numeric, numeric, numeric), public._waiting(public.tasks), public._transition_fields(text, text),
  public._cond_ok(public.tasks, text[], uuid, public.app_role, boolean), public.task_actions(public.tasks),
  public.task_transition(text, text, int, jsonb), public.task_transition_bulk(jsonb, text, jsonb),
  public.board_tasks(jsonb), public.my_work()
  from public, anon;
grant execute on function
  public._cfg_num(text, numeric), public._entered_at(text, text, timestamptz), public._alert_limits(),
  public._alert(text, numeric, numeric, numeric), public._waiting(public.tasks), public._transition_fields(text, text),
  public._cond_ok(public.tasks, text[], uuid, public.app_role, boolean), public.task_actions(public.tasks),
  public.task_transition(text, text, int, jsonb), public.task_transition_bulk(jsonb, text, jsonb),
  public.board_tasks(jsonb), public.my_work()
  to authenticated;
