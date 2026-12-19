-- Test Tuần 5 – thông báo: sự kiện chuyển bước / bình luận → chuông (notifications) và hàng đợi gửi (notify_queue).
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST TUẦN 5 THÔNG BÁO: n/n ĐẠT" (hoặc liệt kê các ca sai).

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
-- Sự kiện sinh ở trigger hoãn (chạy cuối giao dịch): ép chạy ngay để kiểm tra, rồi hoãn lại cho bước sau.
create function pg_temp.flush() returns void language plpgsql as $$
begin
  execute 'set constraints all immediate';
  execute 'set constraints all deferred';
end $$;
create function pg_temp.age(p_id text, iv interval) returns void language sql as $$
  update public.status_log set at = at - iv where task_id = p_id;
  update public.history set at = at - iv where task_id = p_id;
  update public.comments set created_at = created_at - iv where task_id = p_id;
  update public.tasks set created_at = created_at - iv where id = p_id;
$$;
create function pg_temp.got(u uuid, task text, ev text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = u and task_id = task and event = ev
$$;

do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  u_lead uuid := 'd0000000-0000-0000-0000-000000000031';
  u_ba   uuid := 'd0000000-0000-0000-0000-000000000032';
  u_dev  uuid := 'd0000000-0000-0000-0000-000000000034';
  u_dev2 uuid := 'd0000000-0000-0000-0000-000000000035';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  a      text;
  r      text;
  j      jsonb;
  n      int;
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 'n5lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   'n5ba@test.local',   'authenticated', 'authenticated'),
    (u_dev,  'n5dev@test.local',  'authenticated', 'authenticated'),
    (u_dev2, 'n5dev2@test.local', 'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 'n5lead@test.local', 'Lead N5', 'LEAD', 'ACTIVE'),
    (u_ba,   'n5ba@test.local',   'BA N5',   'BA',   'ACTIVE'),
    (u_dev,  'n5dev@test.local',  'DEV N5',  'DEV',  'ACTIVE'),
    (u_dev2, 'n5dev2@test.local', 'DEV2 N5', 'DEV',  'ACTIVE');
  update public.profiles set notify_telegram = true, telegram_chat_id = '123' where id = u_dev;
  update public.profiles set notify_email_instant = true where id = u_ba;
  update public.profiles set notify_events = '{DONE}' where id = u_dev2;

  perform pg_temp.as_user(u_ba);
  a := (public.task_save(jsonb_build_object('title', '[N5] Thông báo', 'description', 'Mô tả', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();

  -- ===== 1. Gửi duyệt → Team Lead nhận, người gửi không nhận =====
  total := total + 1;
  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL');
  perform pg_temp.flush();
  if r = 'OK' and pg_temp.got(u_lead, a, 'APPROVAL') = 1 and (select count(*) from public.notifications where task_id = a and user_id = u_ba) = 0
  then passed := passed + 1; else fails := fails || format('Gửi duyệt (ra %s)', r); end if;

  -- ===== 2. Không duyệt → BA nhận kèm lý do; BA bật email tức thời → có hàng đợi EMAIL =====
  total := total + 1;
  r := pg_temp.tr(u_lead, a, 'NEED_INFO', '{"comment":"Thiếu ảnh chụp lỗi"}');
  perform pg_temp.flush();
  if r = 'OK' and (select body from public.notifications where user_id = u_ba and task_id = a and event = 'NEED_INFO') = 'Thiếu ảnh chụp lỗi'
     and exists (select 1 from public.notify_queue where to_user = u_ba and task_id = a and channel = 'EMAIL' and event = 'NEED_INFO'
                   and payload ->> 'body' = 'Thiếu ảnh chụp lỗi' and payload ->> 'actor' = 'Lead N5' and sent_at is null)
  then passed := passed + 1; else fails := fails || format('Không duyệt (ra %s)', r); end if;

  -- ===== 3. Duyệt giao DEV → DEV nhận (kèm hạn); DEV đã kết nối Telegram, tắt email tức thời (mặc định) =====
  total := total + 1;
  perform pg_temp.age(a, interval '1 hour');
  perform pg_temp.as_user(u_ba);
  perform public.comment_add(a, 'Đã bổ sung ảnh');
  perform pg_temp.as_admin();
  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL') || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_dev, 'due_date', '2027-01-15'));
  perform pg_temp.flush();
  if r = 'OKOK' and (select text from public.notifications where user_id = u_dev and task_id = a and event = 'ASSIGNED') = 'Bạn được giao task, hạn 15/01/2027'
     and exists (select 1 from public.notify_queue where to_user = u_dev and task_id = a and channel = 'TELEGRAM' and event = 'ASSIGNED')
     and not exists (select 1 from public.notify_queue where to_user = u_dev and channel = 'EMAIL')
  then passed := passed + 1; else fails := fails || format('Giao việc (ra %s)', r); end if;

  -- ===== 4. Bình luận: người liên quan nhận; người được nhắc tên nhận nếu xem được task và không tắt sự kiện =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  perform public.comment_add(a, 'Nhờ @DEV xem gấp', array[u_dev]);
  perform pg_temp.as_admin();
  update public.profiles set notify_events = null where id = u_dev2;
  perform pg_temp.as_user(u_ba);
  perform public.comment_add(a, 'Nhờ @DEV2 hỗ trợ', array[u_dev2]);
  perform pg_temp.as_admin();
  if pg_temp.got(u_dev, a, 'COMMENT') = 2   -- 1 lần nhắc tên (Lead), 1 lần bình luận mới (BA)
     and (select count(*) from public.notifications where user_id = u_dev and task_id = a and text = 'Nhắc tên bạn trong bình luận') = 1
     and pg_temp.got(u_dev2, a, 'COMMENT') = 1 and pg_temp.got(u_ba, a, 'COMMENT') = 1 and pg_temp.got(u_lead, a, 'COMMENT') = 0
  then passed := passed + 1; else fails := fails || format('Bình luận (DEV %s, DEV2 %s, BA %s)', pg_temp.got(u_dev, a, 'COMMENT'), pg_temp.got(u_dev2, a, 'COMMENT'), pg_temp.got(u_ba, a, 'COMMENT')); end if;

  -- ===== 5. Tắt sự kiện: chỉ nhận sự kiện đã chọn =====
  total := total + 1;
  update public.profiles set notify_events = '{DONE}' where id = u_dev;
  r := pg_temp.tr(u_dev, a, 'IN_PROGRESS') || pg_temp.tr(u_dev, a, 'READY_TEST', '{"rpt_code":"RPT_N5","menu_path":"A > B"}')
    || pg_temp.tr(u_ba, a, 'TEST_FAIL', '{"comment":"Còn lệch cột"}');
  perform pg_temp.flush();
  n := pg_temp.got(u_dev, a, 'TEST_FAIL');
  update public.profiles set notify_events = null where id = u_dev;
  r := r || pg_temp.tr(u_dev, a, 'IN_PROGRESS') || pg_temp.tr(u_dev, a, 'READY_TEST', '{"rpt_code":"RPT_N5","menu_path":"A > B"}')
    || pg_temp.tr(u_ba, a, 'TEST_OK') || pg_temp.tr(u_lead, a, 'TEST_FAIL', '{"comment":"Thiếu chữ ký"}');
  perform pg_temp.flush();
  if r = repeat('OK', 7) and n = 0 and pg_temp.got(u_ba, a, 'READY_TEST') = 2 and pg_temp.got(u_lead, a, 'TEST_OK') = 1
     and (select text from public.notifications where user_id = u_dev and task_id = a and event = 'TEST_FAIL') = 'Team Lead không xác nhận, trả về DEV'
  then passed := passed + 1; else fails := fails || format('Tắt sự kiện / trả về (ra %s, %s)', r, n); end if;

  -- ===== 6. Chuông: chỉ thấy của mình, đánh dấu đã đọc =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  j := public.my_notifications(10);
  n := public.notifications_read(null);
  r := (public.my_notifications(10) ->> 'unread');
  perform pg_temp.as_admin();
  if (j ->> 'unread')::int >= 4 and (j -> 'items' -> 0 ->> 'title') = '[N5] Thông báo' and n >= 4 and r = '0'
     and not exists (select 1 from jsonb_array_elements(j -> 'items') x where x ->> 'event' = 'ASSIGNED')
  then passed := passed + 1; else fails := fails || format('Chuông (ra %s, %s, %s)', j ->> 'unread', n, r); end if;

  raise exception 'KẾT QUẢ TEST TUẦN 5 THÔNG BÁO: %/% ĐẠT%', passed, total,
    case when cardinality(fails) > 0 then ' – SAI: ' || array_to_string(fails, ' | ') else '' end;
end
$test$;
