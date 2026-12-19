-- Test Tuần 5 – quản trị, góp ý, ghi lỗi (migration 0018). Tự hoàn tác.
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST TUẦN 5 QUẢN TRỊ: n/n ĐẠT" (hoặc liệt kê các ca sai).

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
-- Chạy câu lệnh với vai trò người dùng u, trả 'OK' hoặc mã lỗi (hint).
create function pg_temp.as_try(u uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform pg_temp.as_user(u);
  r := pg_temp.try(q);
  perform pg_temp.as_admin();
  return r;
end $$;

do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  u_lead uuid := 'd0000000-0000-0000-0000-000000000041';
  u_ba   uuid := 'd0000000-0000-0000-0000-000000000042';
  u_dev  uuid := 'd0000000-0000-0000-0000-000000000043';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  v_cfg  text := (select value from public.config where key = 'WORK_HOURS');
  a      text;
  r      text;
  j      jsonb;
  n      int;
  i      int;
  fb     bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 'q5lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   'q5ba@test.local',   'authenticated', 'authenticated'),
    (u_dev,  'q5dev@test.local',  'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 'q5lead@test.local', 'Lead Q5', 'LEAD', 'ACTIVE'),
    (u_ba,   'q5ba@test.local',   'BA Q5',   'BA',   'ACTIVE'),
    (u_dev,  'q5dev@test.local',  'DEV Q5',  'DEV',  'ACTIVE');

  -- ===== 1. Đơn vị: chỉ Team Lead; mã sai / trùng bị chặn; bí danh làm sạch =====
  total := total + 1;
  r := pg_temp.as_try(u_ba, $q$select public.admin_save_unit('{"code":"ZZ_Q5","full_name":"Đơn vị thử Q5","is_new":true}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_unit('{"code":"zz q5","full_name":"Đơn vị thử Q5","is_new":true}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_unit('{"code":"zz_q5","full_name":"Đơn vị  thử Q5","short_name":"ĐV Q5","aliases":["DV Q5"," dv q5 ","","ĐV Q5"],"is_new":true}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_unit('{"code":"ZZ_Q5","full_name":"Khác","is_new":true}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_unit('{"code":"ZZ_Q6","full_name":"Khác","short_name":"ĐV Q5","is_new":true}')$q$);
  if r = 'FORBIDDEN/VALIDATION/OK/CONFLICT/CONFLICT'
     and (select full_name = 'Đơn vị thử Q5' and aliases = '{"DV Q5"}' and active from public.units where code = 'ZZ_Q5')
  then passed := passed + 1; else fails := fails || format('Đơn vị (ra %s)', r); end if;

  -- ===== 2. Đơn vị đã có task: không xóa được, ngừng dùng được; chưa dùng thì xóa được =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  a := (public.task_save(jsonb_build_object('title', '[Q5] Đơn vị', 'description', 'Mô tả', 'type', v_type, 'unit_codes', jsonb_build_array('ZZ_Q5')))).id;
  perform pg_temp.as_admin();
  r := pg_temp.as_try(u_lead, $q$select public.admin_delete_unit('ZZ_Q5')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_unit('{"code":"ZZ_Q5","full_name":"Đơn vị thử Q5","active":false}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_unit('{"code":"ZZ_Q7","full_name":"Đơn vị Q7","is_new":true}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_delete_unit('ZZ_Q7')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$insert into public.units (code, full_name, short_name) values ('ZZ_Q8', 'x', 'x')$q$);
  if r = 'CONFLICT/OK/OK/OK/42501' and not (select active from public.units where code = 'ZZ_Q5')
     and not exists (select 1 from public.units where code in ('ZZ_Q7', 'ZZ_Q8'))
  then passed := passed + 1; else fails := fails || format('Xóa / ngừng dùng đơn vị (ra %s)', r); end if;

  -- ===== 3. Ngày lễ: thêm nhiều ngày, ngày sai bị chặn, xóa; BA không sửa được =====
  total := total + 1;
  r := pg_temp.as_try(u_lead, $q$select public.admin_save_holidays('[{"date":"2099-04-30","name":"Thử 30/4"},{"date":"2099-05-01","name":""}]')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_holidays('[{"date":"2099-13-01","name":"x"}]')$q$)
    || '/' || pg_temp.as_try(u_ba, $q$select public.admin_delete_holiday('2099-04-30')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_delete_holiday('2099-04-30')$q$);
  if r = 'OK/VALIDATION/FORBIDDEN/OK' and not exists (select 1 from public.holidays where date = '2099-04-30')
     and (select name from public.holidays where date = '2099-05-01') = 'Ngày nghỉ'
  then passed := passed + 1; else fails := fails || format('Ngày lễ (ra %s)', r); end if;

  -- ===== 4. Cấu hình: kiểm tra từng mục, chuẩn hóa, ghi nhật ký =====
  total := total + 1;
  r := pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"WORK_HOURS":"13:30-17:00,07:30-11:30"}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"WORK_HOURS":"7:30-25:00"}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"SLA_DAYS":"URGENT:1,HIGH:3,MEDIUM:5"}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"TASK_PREFIX":"ABC"}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"THRESHOLD_DEV_PICKUP_DAYS":"0"}')$q$)
    || '/' || pg_temp.as_try(u_ba, $q$select public.admin_save_config('{"DIGEST_HOUR":"9"}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"WORK_HOURS":" 07:00-11:00 , 13:00-17:00 ","WORK_DAYS":"6,1,2,3,4,5,1","sla_days":"x"}')$q$)
    || '/' || pg_temp.as_try(u_lead, $q$select public.admin_save_config('{"WORK_HOURS":" 07:00-11:00 , 13:00-17:00 ","WORK_DAYS":"6,1,2,3,4,5,1","SLA_DAYS":"urgent:1, high:2,MEDIUM:4,LOW:8","DIGEST_HOUR":"07"}')$q$);
  if r = 'VALIDATION/VALIDATION/VALIDATION/VALIDATION/VALIDATION/FORBIDDEN/VALIDATION/OK'
     and (select value from public.config where key = 'WORK_HOURS') = '07:00-11:00,13:00-17:00'
     and (select value from public.config where key = 'WORK_DAYS') = '1,2,3,4,5,6'
     and (select value from public.config where key = 'SLA_DAYS') = 'URGENT:1,HIGH:2,MEDIUM:4,LOW:8'
     and (select value from public.config where key = 'DIGEST_HOUR') = '7'
     and public.hours_per_day() = 8
     and exists (select 1 from public.app_logs where action = 'ADMIN_CONFIG' and user_id = u_lead and message like '%WORK_DAYS=1,2,3,4,5,6%')
  then passed := passed + 1; else fails := fails || format('Cấu hình (ra %s)', r); end if;

  -- ===== 5. Góp ý: gửi, Team Lead nhận chuông; người khác không đọc được; trả lời → người gửi nhận chuông =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  fb := public.feedback_add(jsonb_build_object('kind', 'BUG', 'body', 'Nút lưu không chạy', 'page', '/tasks', 'task_id', a));
  perform pg_temp.as_admin();
  r := pg_temp.as_try(u_ba, $q$select public.feedback_add('{"kind":"OTHER","body":"abcdef"}')$q$)
    || '/' || pg_temp.as_try(u_ba, format('select public.feedback_reply(%s, %L, %L)', fb, 'DONE', 'x'))
    || '/' || pg_temp.as_try(u_lead, format('select public.feedback_reply(%s, %L, %L)', fb, 'DONE', 'Đã sửa ở bản mới'))
    || '/' || pg_temp.as_try(u_ba, $q$insert into public.feedback (user_id, kind, body) values (auth.uid(), 'IDEA', 'xyz')$q$);
  perform pg_temp.as_user(u_dev);
  n := (select count(*) from public.feedback where id = fb);
  perform pg_temp.as_user(u_ba);
  j := public.my_notifications(5);
  perform pg_temp.as_admin();
  if r = 'VALIDATION/FORBIDDEN/OK/42501' and n = 0
     and (select task_id = a and status = 'DONE' and reply = 'Đã sửa ở bản mới' and role = 'BA' from public.feedback where id = fb)
     and exists (select 1 from public.notifications where user_id = u_lead and event = 'FEEDBACK' and text = 'Báo lỗi mới #' || fb)
     and (j -> 'items' -> 0 ->> 'text') = format('Team Lead đã trả lời góp ý #%s', fb) and (j -> 'items' -> 0 ->> 'task_id') is null
  then passed := passed + 1; else fails := fails || format('Góp ý (ra %s, DEV thấy %s)', r, n); end if;

  -- ===== 6. Ghi lỗi web giới hạn 30 / giờ; hạn mức chỉ Team Lead xem =====
  total := total + 1;
  n := 0;
  perform pg_temp.as_user(u_dev);
  for i in 1..32 loop
    if public.log_client_error('TaskList', 'TypeError: x is undefined', 'at foo') then n := n + 1; end if;
  end loop;
  perform pg_temp.as_admin();
  r := pg_temp.as_try(u_ba, 'select public.admin_usage()');
  perform pg_temp.as_user(u_lead);
  j := public.admin_usage();
  perform pg_temp.as_admin();
  if n = 30 and r = 'FORBIDDEN' and (j ->> 'errors_24h')::int >= 30 and (j ->> 'db_bytes')::bigint > 0
     and exists (select 1 from jsonb_array_elements(j -> 'logs') x where x ->> 'action' = 'WEB:TaskList')
  then passed := passed + 1; else fails := fails || format('Ghi lỗi / hạn mức (ghi %s, ra %s)', n, r); end if;

  raise exception 'KẾT QUẢ TEST TUẦN 5 QUẢN TRỊ: %/% ĐẠT%', passed, total,
    case when cardinality(fails) > 0 then ' – SAI: ' || array_to_string(fails, ' | ') else '' end;
end
$test$;
