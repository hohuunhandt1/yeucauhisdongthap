-- Test Tuần 5 – việc chạy nền: nhắc ngưỡng / hạn, email tổng hợp, giám sát, hàng đợi gửi, Telegram, dọn dẹp.
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả: "KẾT QUẢ TEST TUẦN 5 VIỆC NỀN: n/n ĐẠT".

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
  u_lead uuid := 'd0000000-0000-0000-0000-000000000041';
  u_ba   uuid := 'd0000000-0000-0000-0000-000000000042';
  u_dev  uuid := 'd0000000-0000-0000-0000-000000000044';
  u_dev2 uuid := 'd0000000-0000-0000-0000-000000000045';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  a      text;
  b      text;
  r      text;
  j      jsonb;
  n      int;
  v_id   bigint;
  v_id2  bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 'j5lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   'j5ba@test.local',   'authenticated', 'authenticated'),
    (u_dev,  'j5dev@test.local',  'authenticated', 'authenticated'),
    (u_dev2, 'j5dev2@test.local', 'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status, digest_hour) values
    (u_lead, 'j5lead@test.local', 'Lead J5', 'LEAD', 'ACTIVE', 3),
    (u_ba,   'j5ba@test.local',   'BA J5',   'BA',   'ACTIVE', 3),
    (u_dev,  'j5dev@test.local',  'DEV J5',  'DEV',  'ACTIVE', 3),
    (u_dev2, 'j5dev2@test.local', 'DEV2 J5', 'DEV',  'ACTIVE', 3);
  -- Mọi ngày đều là ngày làm việc trong test (hôm nay có thể là cuối tuần / ngày lễ).
  update public.config set value = '1,2,3,4,5,6,7' where key = 'WORK_DAYS';
  delete from public.holidays where date = (now() at time zone 'Asia/Ho_Chi_Minh')::date;

  perform pg_temp.as_user(u_ba);
  a := (public.task_save(jsonb_build_object('title', '[J5] Vượt ngưỡng', 'description', 'Mô tả', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  b := (public.task_save(jsonb_build_object('title', '[J5] Quá hạn', 'description', 'Mô tả', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();
  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL') || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_dev, 'due_date', '2027-06-01'))
    || pg_temp.tr(u_ba, b, 'PENDING_APPROVAL') || pg_temp.tr(u_lead, b, 'TODO', jsonb_build_object('assignee', u_dev, 'due_date', '2027-06-01'));
  perform pg_temp.flush();
  perform pg_temp.age(a, interval '15 days');
  update public.tasks set due_date = (now() at time zone 'Asia/Ho_Chi_Minh')::date - 20 where id = b;

  -- ===== 1. Vượt ngưỡng DEV nhận việc → DEV, người tạo, Team Lead nhận 1 lần; chạy lại không nhắc lại =====
  total := total + 1;
  j := public.job_thresholds(true);
  n := pg_temp.got(u_dev, a, 'ALERT') + pg_temp.got(u_ba, a, 'ALERT') + pg_temp.got(u_lead, a, 'ALERT');
  perform public.job_thresholds(true);
  if r = repeat('OK', 4) and n = 3
     and pg_temp.got(u_dev, a, 'ALERT') + pg_temp.got(u_ba, a, 'ALERT') + pg_temp.got(u_lead, a, 'ALERT') = 3
     and (select text from public.notifications where user_id = u_dev and task_id = a and event = 'ALERT') like 'Quá hạn nhận: %ngày làm việc'
     and exists (select 1 from public.alert_sent where task_id = a and key like 'TODO@%')
     and exists (select 1 from public.notify_queue where to_user = u_dev and task_id = a and event = 'ALERT' and channel = 'EMAIL')
  then passed := passed + 1; else fails := fails || format('Ngưỡng (ra %s, %s, %s)', r, n, j); end if;

  -- ===== 2. Quá hạn → người đang phải xử lý (DEV) + Team Lead; người tạo không nhận =====
  total := total + 1;
  if (select text from public.notifications where user_id = u_dev and task_id = b and event = 'ALERT') like 'Quá hạn hoàn thành (hạn %'
     and pg_temp.got(u_lead, b, 'ALERT') = 1 and pg_temp.got(u_ba, b, 'ALERT') = 0
     and exists (select 1 from public.alert_sent where task_id = b and key like 'OVERDUE@%')
  then passed := passed + 1; else fails := fails || format('Quá hạn (DEV %s, Lead %s, BA %s)', pg_temp.got(u_dev, b, 'ALERT'), pg_temp.got(u_lead, b, 'ALERT'), pg_temp.got(u_ba, b, 'ALERT')); end if;

  -- ===== 3. Email tổng hợp theo giờ: DEV có việc chờ + vượt ngưỡng + quá hạn; người không có gì thì không gửi; không gửi trùng =====
  total := total + 1;
  j := public.job_digest(3);
  perform public.job_digest(3);
  select payload into j from public.notify_queue where to_user = u_dev and event = 'DIGEST';
  if (select count(*) from public.notify_queue where to_user = u_dev and event = 'DIGEST') = 1
     and j -> 'waiting' @> jsonb_build_array(jsonb_build_object('id', a)) and j -> 'waiting' @> jsonb_build_array(jsonb_build_object('id', b))
     and j -> 'alerts' @> jsonb_build_array(jsonb_build_object('id', a)) and j -> 'overdue' @> jsonb_build_array(jsonb_build_object('id', b))
     and exists (select 1 from public.notify_queue where to_user = u_lead and event = 'DIGEST')
     and not exists (select 1 from public.notify_queue where to_user = u_dev2 and event = 'DIGEST')
  then passed := passed + 1; else fails := fails || format('Tổng hợp (%s)', j); end if;

  -- ===== 4. Gửi thử cho tôi: gửi cả khi trống, tối đa 5 lần / giờ =====
  total := total + 1;
  perform pg_temp.as_user(u_dev2);
  r := pg_temp.try('select public.digest_test()') || pg_temp.try('select public.digest_test()') || pg_temp.try('select public.digest_test()')
    || pg_temp.try('select public.digest_test()') || pg_temp.try('select public.digest_test()') || '|' || pg_temp.try('select public.digest_test()');
  perform pg_temp.as_admin();
  if r = repeat('OK', 5) || '|VALIDATION'
     and (select count(*) from public.notify_queue where to_user = u_dev2 and event = 'DIGEST' and payload ->> 'test' = 'true') = 5
  then passed := passed + 1; else fails := fails || format('Gửi thử (ra %s)', r); end if;

  -- ===== 5. Giám sát: lỗi mới từ lần trước → email Team Lead =====
  total := total + 1;
  insert into public.job_runs (job, at) values ('monitor', now() - interval '1 hour')
  on conflict (job) do update set at = excluded.at;
  insert into public.app_logs (level, action, message) values ('ERROR', 'WEB:test', '[J5] lỗi thử');
  j := public.job_monitor();
  if (j ->> 'errors')::int >= 1
     and exists (select 1 from public.notify_queue where to_user = u_lead and event = 'MONITOR'
                   and payload -> 'error_items' @> '[{"message":"[J5] lỗi thử"}]')
  then passed := passed + 1; else fails := fails || format('Giám sát (%s)', j); end if;

  -- ===== 6. Hàng đợi: lấy tin khóa 5 phút, lần lấy sau không trùng; ghi đã gửi / lỗi thử lại =====
  total := total + 1;
  select id into v_id from public.notify_queue where to_user = u_dev and event = 'DIGEST';
  select id into v_id2 from public.notify_queue where to_user = u_ba and event = 'DIGEST';
  j := public.job_claim(200);
  n := (select count(*) from jsonb_array_elements(public.job_claim(200) -> 'items') x where (x ->> 'id')::bigint in (v_id, v_id2));
  perform public.job_done(array[v_id], jsonb_build_array(jsonb_build_object('id', v_id2, 'error', 'SMTP lỗi thử')));
  if (select count(*) from jsonb_array_elements(j -> 'items') x
       where (x ->> 'id')::bigint = v_id and x ->> 'to_email' = 'j5dev@test.local' and x ->> 'name' = 'DEV J5' and x ->> 'event' = 'DIGEST') = 1
     and n = 0
     and (select sent_at is not null and locked_until is null from public.notify_queue where id = v_id)
     and (select retry = 1 and error = 'SMTP lỗi thử' and sent_at is null and locked_until is null from public.notify_queue where id = v_id2)
     and exists (select 1 from public.job_runs where job = 'dispatch')
  then passed := passed + 1; else fails := fails || format('Hàng đợi (lấy lại %s)', n); end if;

  -- ===== 7. Telegram: mã dùng 1 lần ghép chat_id; hủy kết nối =====
  total := total + 1;
  perform public.telegram_set_bot('thu_j5_bot');
  perform pg_temp.as_user(u_dev);
  j := public.telegram_link_code();
  perform pg_temp.as_admin();
  r := coalesce(public.telegram_bind(j ->> 'code', '999'), 'null') || '|' || coalesce(public.telegram_bind(j ->> 'code', '999'), 'null');
  n := (select count(*) from public.profiles where id = u_dev and telegram_chat_id = '999' and notify_telegram);
  perform pg_temp.as_user(u_dev);
  perform public.telegram_unlink();
  perform pg_temp.as_admin();
  if r = 'DEV J5|null' and n = 1 and j ->> 'url' like 'https://t.me/thu_j5_bot?start=%'
     and (select telegram_chat_id is null and not notify_telegram from public.profiles where id = u_dev)
  then passed := passed + 1; else fails := fails || format('Telegram (ra %s, %s)', r, n); end if;

  -- ===== 8. Quyền: người dùng không gọi được hàm của máy chủ; khóa nội bộ đúng / sai =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  r := pg_temp.try('select public.job_claim(10)') || pg_temp.try('select public.jobs_key_ok(''x'')')
    || pg_temp.try('select public.job_hourly()') || pg_temp.try('select public.telegram_bind(''a'', ''b'')');
  perform pg_temp.as_admin();
  if r = repeat('42501', 4) and not public.jobs_key_ok('sai-khoa-0123456789-0123456789-0123')
     and public.jobs_key_ok((select decrypted_secret from vault.decrypted_secrets where name = 'jobs_key'))
  then passed := passed + 1; else fails := fails || format('Quyền (ra %s)', r); end if;

  -- ===== 9. Dọn dẹp: tin đã gửi quá NOTIFY_KEEP_DAYS bị xóa, tin mới giữ nguyên =====
  total := total + 1;
  insert into public.notify_queue (to_user, channel, event, created_at, sent_at)
  values (u_dev, 'EMAIL', 'TEST', now() - interval '400 days', now() - interval '400 days') returning id into v_id2;
  perform public.job_cleanup();
  if not exists (select 1 from public.notify_queue where id = v_id2) and exists (select 1 from public.notify_queue where id = v_id)
  then passed := passed + 1; else fails := fails || 'Dọn dẹp'; end if;

  raise exception 'KẾT QUẢ TEST TUẦN 5 VIỆC NỀN: %/% ĐẠT%', passed, total,
    case when cardinality(fails) > 0 then ' – SAI: ' || array_to_string(fails, ' | ') else '' end;
end
$test$;
