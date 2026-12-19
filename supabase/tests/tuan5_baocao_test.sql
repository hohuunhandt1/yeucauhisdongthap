-- Test Tuần 5 – báo cáo: Dashboard, báo cáo thời gian DEV / BA / Team Lead, xuất Excel danh sách.
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST TUẦN 5 BÁO CÁO: n/n ĐẠT" (hoặc liệt kê các ca sai).

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
end $$;
create function pg_temp.try(q text) returns text language plpgsql as $$
declare h text; s text; m text;
begin
  execute q;
  return 'OK';
exception when others then
  get stacked diagnostics h = pg_exception_hint, s = returned_sqlstate, m = message_text;
  if s = 'P0001' then return h; end if;
  if s = '42501' then return s; end if;
  return s || ':' || m;
end $$;
-- Chuyển trạng thái bằng người u, trả 'OK' hoặc mã lỗi.
create function pg_temp.tr(u uuid, id text, st text, p jsonb default '{}', ver int default null) returns text language plpgsql as $$
declare r text;
begin
  perform pg_temp.as_user(u);
  r := pg_temp.try(format('select public.task_transition(%L, %L, %s, %L::jsonb)', id, st, coalesce(ver::text, 'null'), p));
  perform pg_temp.as_admin();
  return r;
end $$;
do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  u_lead uuid := 'd0000000-0000-0000-0000-000000000021';
  u_ba   uuid := 'd0000000-0000-0000-0000-000000000022';
  u_dev  uuid := 'd0000000-0000-0000-0000-000000000024';
  u_dev2 uuid := 'd0000000-0000-0000-0000-000000000025';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  a      text;   -- đi hết vòng đời, 1 lần chưa OK
  b      text;   -- BA tự duyệt, đang chờ DEV
  c      text;   -- Team Lead trả về
  r      text;
  j      jsonb;
  d      jsonb;
  x      jsonb;
  rpt    jsonb := '{"rpt_code":"RPT_R5","menu_path":"A > B"}';
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 'r5lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   'r5ba@test.local',   'authenticated', 'authenticated'),
    (u_dev,  'r5dev@test.local',  'authenticated', 'authenticated'),
    (u_dev2, 'r5dev2@test.local', 'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status, can_self_approve) values
    (u_lead, 'r5lead@test.local', 'Lead R5', 'LEAD', 'ACTIVE', false),
    (u_ba,   'r5ba@test.local',   'BA R5',   'BA',   'ACTIVE', true),
    (u_dev,  'r5dev@test.local',  'DEV R5',  'DEV',  'ACTIVE', false),
    (u_dev2, 'r5dev2@test.local', 'DEV2 R5', 'DEV',  'ACTIVE', false);

  perform pg_temp.as_user(u_ba);
  a := (public.task_save(jsonb_build_object('title', '[R5] A', 'description', 'Mô tả A', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  b := (public.task_save(jsonb_build_object('title', '[R5] B', 'description', 'Mô tả B', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  c := (public.task_save(jsonb_build_object('title', '[R5] C', 'description', 'Mô tả C', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();

  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL') || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_dev))
    || pg_temp.tr(u_dev, a, 'IN_PROGRESS') || pg_temp.tr(u_dev, a, 'READY_TEST', rpt)
    || pg_temp.tr(u_ba, a, 'TEST_FAIL', '{"comment":"Còn lệch cột"}') || pg_temp.tr(u_dev, a, 'IN_PROGRESS')
    || pg_temp.tr(u_dev, a, 'READY_TEST', rpt) || pg_temp.tr(u_ba, a, 'TEST_OK') || pg_temp.tr(u_lead, a, 'DONE')
    || pg_temp.tr(u_ba, b, 'TODO', jsonb_build_object('assignee', u_dev))
    || pg_temp.tr(u_ba, c, 'PENDING_APPROVAL') || pg_temp.tr(u_lead, c, 'NEED_INFO', '{"comment":"Thiếu ảnh"}');
  if r <> repeat('OK', 12) then raise exception 'Chuẩn bị dữ liệu lỗi: %', r; end if;

  -- Đặt số giờ từng chặng cố định (mọi bước chạy cùng thời điểm nên giờ thật = 0).
  update public.status_log set duration_in_from_hours = 8 where task_id = a and from_status = 'PENDING_APPROVAL';
  update public.status_log set duration_in_from_hours = 2 where task_id = c and from_status = 'PENDING_APPROVAL';
  update public.status_log set duration_in_from_hours = 2 where task_id = a and from_status = 'TODO';
  update public.status_log set duration_in_from_hours = 10 where id = (select min(id) from public.status_log where task_id = a and from_status = 'IN_PROGRESS');
  update public.status_log set duration_in_from_hours = 4  where id = (select max(id) from public.status_log where task_id = a and from_status = 'IN_PROGRESS');
  update public.status_log set duration_in_from_hours = 1 where task_id = a and from_status = 'TEST_FAIL';
  update public.status_log set duration_in_from_hours = 3 where id = (select min(id) from public.status_log where task_id = a and from_status = 'READY_TEST');
  update public.status_log set duration_in_from_hours = 6 where id = (select max(id) from public.status_log where task_id = a and from_status = 'READY_TEST');
  update public.status_log set duration_in_from_hours = 0.5 where task_id = a and from_status = 'TEST_OK';

  -- ===== 1. Báo cáo thời gian – DEV =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  j := public.report_time('{}');
  perform pg_temp.as_admin();
  select el into d from jsonb_array_elements(j -> 'dev') el where el ->> 'user' = u_dev::text;
  if (d ->> 'received')::int = 2 and (d ->> 'done')::int = 1 and (d ->> 'open_now')::int = 1
     and (d -> 'pickup' ->> 'avg')::numeric = 2 and (d -> 'implement' ->> 'n')::int = 1 and (d -> 'implement' ->> 'avg')::numeric = 10
     and (d -> 'fix' ->> 'n')::int = 1 and (d -> 'fix' ->> 'avg')::numeric = 5
     and (d ->> 'tested')::int = 1 and (d ->> 'first_pass_rate')::numeric = 0 and (d ->> 'avg_rounds')::numeric = 1
     and d -> 'holding' ->> 'id' = b
  then passed := passed + 1; else fails := fails || format('Báo cáo DEV (ra %s)', d); end if;

  -- ===== 2. Báo cáo thời gian – BA và Team Lead =====
  total := total + 1;
  select el into x from jsonb_array_elements(j -> 'ba') el where el ->> 'user' = u_ba::text;
  if (x ->> 'created')::int = 3 and (x ->> 'self')::int = 1 and (x ->> 'to_lead')::int = 2 and (x ->> 'returned')::int = 1
     and (x ->> 'return_rate')::numeric = 50 and (x -> 'test' ->> 'n')::int = 2 and (x -> 'test' ->> 'median')::numeric = 4.5
     and (x -> 'test' ->> 'max')::numeric = 6
     -- Team Lead: tính trên mọi task (kể cả task có sẵn trong CSDL) nên chỉ kiểm tra có đủ các chặng vừa tạo
     and (j -> 'lead' -> 'approve' ->> 'n')::int >= 2 and (j -> 'lead' -> 'approve' ->> 'max')::numeric >= 8
     and (j -> 'lead' -> 'confirm' ->> 'n')::int >= 1
     and j -> 'months' ? to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM')
  then passed := passed + 1; else fails := fails || format('Báo cáo BA / Lead (ra %s / %s)', x, j -> 'lead'); end if;

  -- ===== 3. DEV chỉ thấy dòng của mình =====
  total := total + 1;
  perform pg_temp.as_user(u_dev2);
  j := public.report_time('{}');
  perform pg_temp.as_admin();
  if jsonb_array_length(j -> 'ba') = 0 and j -> 'lead' = 'null'::jsonb
     and not exists (select 1 from jsonb_array_elements(j -> 'dev') el where el ->> 'user' <> u_dev2::text)
  then passed := passed + 1; else fails := fails || 'DEV thấy số liệu người khác'; end if;

  -- ===== 4. Lọc theo tháng không có dữ liệu =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  j := public.report_time('{"month":"2000-01"}');
  perform pg_temp.as_admin();
  select el into d from jsonb_array_elements(j -> 'dev') el where el ->> 'user' = u_dev::text;
  if (d ->> 'received')::int = 0 and (d ->> 'open_now')::int = 1 and (d -> 'implement' ->> 'n')::int = 0
  then passed := passed + 1; else fails := fails || format('Lọc tháng (ra %s)', d); end if;

  -- ===== 5. Dashboard: theo DEV / BA, DEV khác không thấy =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  j := public.report_dashboard('{}');
  perform pg_temp.as_user(u_dev2);
  x := public.report_dashboard('{}');
  perform pg_temp.as_admin();
  select el into d from jsonb_array_elements(j -> 'by_dev') el where el ->> 'user' = u_dev::text;
  if (d ->> 'open')::int = 1 and (d ->> 'todo')::int = 1 and (d ->> 'done_month')::int = 1
     and exists (select 1 from jsonb_array_elements(j -> 'by_ba') el where el ->> 'user' = u_ba::text and (el ->> 'approval')::int = 1)
     and jsonb_array_length(j -> 'by_status') = 9 and (j -> 'totals' ->> 'done_month')::int >= 1
     and jsonb_array_length(x -> 'by_dev') = 0 and jsonb_array_length(x -> 'by_ba') = 0
  then passed := passed + 1; else fails := fails || format('Dashboard (ra %s)', d); end if;

  -- ===== 6. Xuất Excel: không phân trang, có thêm nội dung và giờ =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  j := public.task_search('{"quick":"mine","export":true}');
  x := public.task_search('{"quick":"mine"}');
  perform pg_temp.as_admin();
  if (j ->> 'total')::int = 3 and (j ->> 'page_size')::int = 20000 and (j -> 'items' -> 0) ? 'dev_hours'
     and (j -> 'items' -> 0) ? 'description' and not (x -> 'items' -> 0) ? 'dev_hours'
  then passed := passed + 1; else fails := fails || format('Xuất Excel (ra %s)', j ->> 'page_size'); end if;

  raise exception 'KẾT QUẢ TEST TUẦN 5 BÁO CÁO: %/% ĐẠT%', passed, total,
    case when cardinality(fails) > 0 then ' – SAI: ' || array_to_string(fails, ' | ') else '' end;
end
$test$;
