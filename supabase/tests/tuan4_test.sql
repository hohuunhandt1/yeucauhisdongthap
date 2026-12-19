-- Test Tuần 4: 12 bước chuyển trạng thái, cộng giờ, SLA, chuyển hàng loạt, Board, Việc của tôi, cảnh báo ngưỡng.
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST TUẦN 4: n/n ĐẠT" (hoặc liệt kê các ca sai).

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
-- Giả lập thời gian đã trôi qua: lùi mọi mốc của task (nhật ký, lịch sử, bình luận, lúc tạo) cùng một khoảng.
create function pg_temp.age(p_id text, iv interval) returns void language sql as $$
  update public.status_log set at = at - iv where task_id = p_id;
  update public.history set at = at - iv where task_id = p_id;
  update public.comments set created_at = created_at - iv where task_id = p_id;
  update public.tasks set created_at = created_at - iv where id = p_id;
$$;

do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  u_lead uuid := 'd0000000-0000-0000-0000-000000000001';
  u_ba   uuid := 'd0000000-0000-0000-0000-000000000002';
  u_ba2  uuid := 'd0000000-0000-0000-0000-000000000003';
  u_dev  uuid := 'd0000000-0000-0000-0000-000000000004';
  u_dev2 uuid := 'd0000000-0000-0000-0000-000000000005';
  u_lock uuid := 'd0000000-0000-0000-0000-000000000006';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  t      public.tasks;
  j      jsonb;
  r      text;
  v_hrs  numeric;
  a      text;   -- task chính đi hết vòng đời
  b      text;   -- task BA tự duyệt
  c      text;   -- task con của a
  d      text;   -- task cho chuyển hàng loạt
  e      text;
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 't4lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   't4ba@test.local',   'authenticated', 'authenticated'),
    (u_ba2,  't4ba2@test.local',  'authenticated', 'authenticated'),
    (u_dev,  't4dev@test.local',  'authenticated', 'authenticated'),
    (u_dev2, 't4dev2@test.local', 'authenticated', 'authenticated'),
    (u_lock, 't4lock@test.local', 'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 't4lead@test.local', 'Lead T4', 'LEAD', 'ACTIVE'),
    (u_ba,   't4ba@test.local',   'BA T4',   'BA',   'ACTIVE'),
    (u_ba2,  't4ba2@test.local',  'BA2 T4',  'BA',   'ACTIVE'),
    (u_dev,  't4dev@test.local',  'DEV T4',  'DEV',  'ACTIVE'),
    (u_dev2, 't4dev2@test.local', 'DEV2 T4', 'DEV',  'ACTIVE'),
    (u_lock, 't4lock@test.local', 'Khóa T4', 'BA',   'LOCKED');

  perform pg_temp.as_user(u_ba);
  a := (public.task_save(jsonb_build_object('title', '[T4] Phiếu in thiếu ICD', 'description', 'Mô tả', 'type', v_type))).id;
  b := (public.task_save(jsonb_build_object('title', '[T4] Tự duyệt', 'description', 'Mô tả', 'type', v_type,
         'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();

  -- ===== 1. Nút được bấm ở Nháp =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  j := public.task_actions((select x from public.tasks x where x.id = a));
  perform pg_temp.as_user(u_lead);
  r := jsonb_array_length(public.task_actions((select x from public.tasks x where x.id = a)))::text;   -- Lead không thấy nháp BA
  perform pg_temp.as_admin();
  if (select array_agg(el ->> 'to' order by el ->> 'to') from jsonb_array_elements(j) el) = array['PENDING_APPROVAL'] and r = '0'
  then passed := passed + 1; else fails := fails || format('Nút ở Nháp (ra %s / %s)', j, r); end if;

  -- ===== 2. Gửi duyệt: thiếu nội dung, sai người, đúng người =====
  total := total + 1;
  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL')                             -- thiếu đơn vị
       || '/' || pg_temp.tr(u_ba2, a, 'PENDING_APPROVAL')                  -- BA khác không thấy nháp
       || '/' || pg_temp.tr(u_ba, a, 'DONE');                              -- bước không có
  perform pg_temp.as_user(u_ba);
  perform public.task_save(jsonb_build_object('id', a, 'unit_codes', jsonb_build_array(v_unit)));
  perform pg_temp.as_admin();
  r := r || '/' || pg_temp.tr(u_ba, a, 'PENDING_APPROVAL');
  select * into t from public.tasks where id = a;
  if r = 'VALIDATION/NOT_FOUND/VALIDATION/OK' and t.status = 'PENDING_APPROVAL' and t.submitted_at is not null
     and exists (select 1 from public.status_log where task_id = a and from_status = 'DRAFT' and to_status = 'PENDING_APPROVAL' and duration_in_from_hours = 0)
     and exists (select 1 from public.history where task_id = a and field = 'status' and old_value = 'DRAFT' and new_value = 'PENDING_APPROVAL')
  then passed := passed + 1; else fails := fails || format('Gửi duyệt (ra %s, %s)', r, t.status); end if;

  -- ===== 3. Không duyệt: chỉ Team Lead, bắt buộc lý do =====
  total := total + 1;
  r := pg_temp.tr(u_ba, a, 'NEED_INFO', '{"comment":"x"}') || '/' || pg_temp.tr(u_dev, a, 'NEED_INFO', '{"comment":"x"}')
       || '/' || pg_temp.tr(u_lead, a, 'NEED_INFO') || '/' || pg_temp.tr(u_lead, a, 'NEED_INFO', '{"comment":"Thiếu ảnh chụp lỗi"}');
  select * into t from public.tasks where id = a;
  if r = 'FORBIDDEN/NOT_FOUND/VALIDATION/OK' and t.status = 'NEED_INFO' and t.return_count = 1
     and t.return_reason = 'Thiếu ảnh chụp lỗi'
     and exists (select 1 from public.comments where task_id = a and kind = 'RETURN' and body = 'Thiếu ảnh chụp lỗi')
  then passed := passed + 1; else fails := fails || format('Không duyệt (ra %s, %s)', r, t.status); end if;

  -- ===== 4. Gửi duyệt lại: phải sửa hoặc bình luận bổ sung =====
  total := total + 1;
  perform pg_temp.age(a, interval '1 hour');
  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL');
  perform pg_temp.as_user(u_ba);
  perform public.comment_add(a, 'Đã bổ sung ảnh');
  perform pg_temp.as_admin();
  r := r || '/' || pg_temp.tr(u_ba, a, 'PENDING_APPROVAL');
  if r = 'VALIDATION/OK' then passed := passed + 1; else fails := fails || format('Gửi duyệt lại (ra %s)', r); end if;

  -- ===== 5. Duyệt: bắt buộc DEV, hạn tự tính theo SLA, cộng giờ chờ Team Lead =====
  total := total + 1;
  perform pg_temp.age(a, interval '7 days');
  v_hrs := public.work_hours(now() - interval '7 days', now());
  r := pg_temp.tr(u_lead, a, 'TODO', '{"priority":"HIGH"}')
       || '/' || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_ba2))
       || '/' || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_dev, 'priority', 'HIGH'), 99)
       || '/' || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_dev, 'priority', 'HIGH'));
  select * into t from public.tasks where id = a;
  if r = 'VALIDATION/VALIDATION/CONFLICT/OK' and t.status = 'TODO' and t.assignee = u_dev and t.priority = 'HIGH'
     and t.due_date = public.add_work_days(now(), 3) and t.approval_mode = 'LEAD' and t.approver = u_lead
     and t.approved_at is not null and t.tester = u_ba and t.lead_wait_hours = v_hrs and v_hrs > 0 and t.total_hours >= v_hrs
  then passed := passed + 1; else fails := fails || format('Duyệt / SLA / giờ chờ Lead (ra %s, hạn %s, giờ %s vs %s)', r, t.due_date, t.lead_wait_hours, v_hrs); end if;

  -- ===== 6. Tự duyệt: chỉ người có quyền tự duyệt =====
  total := total + 1;
  r := pg_temp.tr(u_ba, b, 'TODO', jsonb_build_object('assignee', u_dev));
  update public.profiles set can_self_approve = true where id = u_ba;
  perform pg_temp.as_user(u_ba);
  j := public.task_actions((select x from public.tasks x where x.id = b));
  perform pg_temp.as_admin();
  r := r || '/' || pg_temp.tr(u_ba, b, 'TODO', jsonb_build_object('assignee', u_dev, 'due_date', '2030-01-31'));
  select * into t from public.tasks where id = b;
  if r = 'FORBIDDEN/OK' and jsonb_array_length(j) = 2 and t.status = 'TODO' and t.approval_mode = 'SELF'
     and t.approver = u_ba and t.due_date = date '2030-01-31' and t.submitted_at is not null
  then passed := passed + 1; else fails := fails || format('Tự duyệt (ra %s, %s, %s)', r, t.approval_mode, j); end if;

  -- ===== 7. DEV: chỉ DEV được giao bấm Thực hiện; Đã xong bắt buộc RPT + đường dẫn =====
  total := total + 1;
  r := pg_temp.tr(u_dev2, a, 'IN_PROGRESS') || '/' || pg_temp.tr(u_lead, a, 'IN_PROGRESS')
       || '/' || pg_temp.tr(u_dev, a, 'IN_PROGRESS')
       || '/' || pg_temp.tr(u_dev, a, 'READY_TEST', '{"rpt_code":"RPT_01"}')
       || '/' || pg_temp.tr(u_dev, a, 'READY_TEST', '{"rpt_code":"RPT_01","menu_path":"Nội trú > In phiếu"}');
  select * into t from public.tasks where id = a;
  if r = 'FORBIDDEN/FORBIDDEN/OK/VALIDATION/OK' and t.status = 'READY_TEST' and t.started_at is not null
     and t.dev_done_at is not null and t.rpt_code = 'RPT_01'
     and exists (select 1 from public.history where task_id = a and field = 'rpt_code' and new_value = 'RPT_01')
  then passed := passed + 1; else fails := fails || format('DEV thực hiện / đã xong (ra %s)', r); end if;

  -- ===== 8. BA test: chỉ người test / người tạo / Team Lead; chưa OK bắt buộc lý do; vòng sửa lỗi =====
  total := total + 1;
  perform pg_temp.age(a, interval '3 days');
  v_hrs := public.work_hours(now() - interval '3 days', now());
  r := pg_temp.tr(u_ba2, a, 'TEST_OK') || '/' || pg_temp.tr(u_ba, a, 'TEST_FAIL')
       || '/' || pg_temp.tr(u_ba, a, 'TEST_FAIL', '{"comment":"Vẫn lệch cột"}')
       || '/' || pg_temp.tr(u_dev, a, 'IN_PROGRESS')
       || '/' || pg_temp.tr(u_dev, a, 'READY_TEST')
       || '/' || pg_temp.tr(u_ba, a, 'TEST_OK');
  select * into t from public.tasks where id = a;
  if r = 'FORBIDDEN/VALIDATION/OK/OK/OK/OK' and t.status = 'TEST_OK' and t.reopen_count = 1 and t.test_ok_at is not null
     and t.ba_test_hours = v_hrs and v_hrs > 0
     and exists (select 1 from public.comments where task_id = a and kind = 'RETURN' and body = 'Vẫn lệch cột')
  then passed := passed + 1; else fails := fails || format('BA test / vòng sửa lỗi (ra %s, giờ BA %s vs %s)', r, t.ba_test_hours, v_hrs); end if;

  -- ===== 9. Team Lead trả về DEV; task con chưa xong chặn xác nhận =====
  total := total + 1;
  r := pg_temp.tr(u_lead, a, 'TEST_FAIL') || '/' || pg_temp.tr(u_lead, a, 'TEST_FAIL', '{"comment":"Thiếu chữ ký"}');
  perform pg_temp.tr(u_dev, a, 'IN_PROGRESS');
  perform pg_temp.tr(u_dev, a, 'READY_TEST');
  perform pg_temp.tr(u_lead, a, 'TEST_OK');                                -- Team Lead test thay được
  perform pg_temp.as_user(u_ba);
  c := (public.task_save(jsonb_build_object('title', '[T4] Task con', 'description', 'x', 'type', v_type))).id;
  perform pg_temp.as_admin();
  update public.tasks set parent_id = a where id = c;
  r := r || '/' || pg_temp.tr(u_ba, a, 'DONE') || '/' || pg_temp.tr(u_lead, a, 'DONE');
  update public.tasks set status = 'DONE' where id = c;
  r := r || '/' || pg_temp.tr(u_lead, a, 'DONE', '{"comment":"Đạt"}');
  select * into t from public.tasks where id = a;
  if r = 'VALIDATION/OK/FORBIDDEN/VALIDATION/OK' and t.status = 'DONE' and t.confirmed_by = u_lead and t.confirmed_at is not null
     and exists (select 1 from public.status_log where task_id = a and from_status = 'TEST_OK' and to_status = 'TEST_FAIL' and note = 'LEAD_RETURN')
     and exists (select 1 from public.comments where task_id = a and kind = 'NOTE' and body = 'Đạt')
     and (select count(*) from public.status_log where task_id = a) = 16
     and t.total_hours >= t.lead_wait_hours + t.dev_hours + t.ba_test_hours
  then passed := passed + 1; else fails := fails || format('Trả về DEV / task con / xác nhận (ra %s, %s log)', r, (select count(*) from public.status_log where task_id = a)); end if;

  -- ===== 10. Hoàn thành: không còn nút, không ghi chú được bằng NOTE xóa =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  j := public.task_actions((select x from public.tasks x where x.id = a));
  r := pg_temp.try(format('select public.comment_delete(%s)', (select id from public.comments where task_id = a and kind = 'NOTE')));
  perform pg_temp.as_admin();
  if jsonb_array_length(j) = 0 and r = 'FORBIDDEN' then passed := passed + 1;
  else fails := fails || format('Task hoàn thành / xóa ghi chú (ra %s, %s)', j, r); end if;

  -- ===== 11. Chuyển hàng loạt: task lỗi báo riêng =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  d := (public.task_save(jsonb_build_object('title', '[T4] Hàng loạt', 'description', 'x', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();
  perform pg_temp.tr(u_ba, b, 'IN_PROGRESS');   -- BA không phải DEV: không đổi
  perform pg_temp.tr(u_dev, b, 'IN_PROGRESS');
  perform pg_temp.tr(u_dev, b, 'READY_TEST', '{"rpt_code":"R","menu_path":"M"}');
  perform pg_temp.tr(u_ba, b, 'TEST_OK');
  perform pg_temp.tr(u_ba, d, 'TODO', jsonb_build_object('assignee', u_dev));
  perform pg_temp.tr(u_dev, d, 'IN_PROGRESS');
  perform pg_temp.tr(u_dev, d, 'READY_TEST', '{"rpt_code":"R","menu_path":"M"}');
  perform pg_temp.tr(u_ba, d, 'TEST_OK');
  perform pg_temp.as_user(u_lead);
  j := public.task_transition_bulk(jsonb_build_array(jsonb_build_object('id', b), jsonb_build_object('id', lower(d)),
         jsonb_build_object('id', a), jsonb_build_object('id', 'DTP-99999')), 'DONE');
  r := pg_temp.try($q$select public.task_transition_bulk('[]', 'DONE')$q$);
  perform pg_temp.as_admin();
  if jsonb_array_length(j -> 'ok') = 2 and jsonb_array_length(j -> 'failed') = 2 and r = 'VALIDATION'
     and (select count(*) from public.tasks where id in (b, d) and status = 'DONE') = 2
  then passed := passed + 1; else fails := fails || format('Chuyển hàng loạt (ra %s / %s)', j, r); end if;

  -- ===== 12. Người bị khóa không chuyển được; RLS: DEV không thấy task Chờ duyệt =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  e := (public.task_save(jsonb_build_object('title', '[T4] Chờ duyệt', 'description', 'x', 'type', v_type, 'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();
  perform pg_temp.tr(u_ba, e, 'PENDING_APPROVAL');
  update public.tasks set tester = u_lock where id = e;
  r := pg_temp.tr(u_lock, e, 'NEED_INFO', '{"comment":"x"}') || '/' || pg_temp.tr(u_dev, e, 'TODO', jsonb_build_object('assignee', u_dev));
  if r = 'FORBIDDEN/NOT_FOUND' then passed := passed + 1; else fails := fails || format('Khóa / RLS khi chuyển (ra %s)', r); end if;

  -- ===== 13. Cảnh báo ngưỡng: DEV chưa nhận việc quá 3 ngày, BA chưa test quá 1 ngày =====
  total := total + 1;
  perform pg_temp.tr(u_lead, e, 'TODO', jsonb_build_object('assignee', u_dev));
  perform pg_temp.age(e, interval '10 days');
  perform pg_temp.as_user(u_dev);
  j := public.board_tasks('{}');
  r := coalesce((select x ->> 'alert' from jsonb_array_elements(j -> 'items') x where x ->> 'id' = e), 'null');
  j := public.task_search(jsonb_build_object('quick', 'threshold', 'text', e));   -- CSDL có thể có sẵn task khác: lọc theo mã
  r := r || '/' || (j ->> 'total') || '/' || coalesce((j -> 'items' -> 0 ->> 'alert'), 'null');
  perform pg_temp.as_admin();
  if r = 'Quá hạn nhận/1/Quá hạn nhận' then passed := passed + 1; else fails := fails || format('Cảnh báo ngưỡng (ra %s)', r); end if;

  -- ===== 14. Board: không lộ nháp người khác, thẻ có nút; Việc của tôi =====
  total := total + 1;
  perform pg_temp.as_user(u_ba2);
  j := public.board_tasks('{}');
  r := (select count(*) from jsonb_array_elements(j -> 'items') x where x ->> 'id' in (c, e))::text;   -- c: nháp BA (nay DONE do admin); e: TODO
  perform pg_temp.as_user(u_dev);
  j := public.my_work();
  r := r || '/' || (j -> 'counts' ->> 'waiting') || '/' || (j -> 'waiting' -> 0 ->> 'id' = e)::text
       || '/' || (j -> 'waiting' -> 0 ->> 'what') || '/' || (jsonb_array_length(j -> 'activity') > 0)::text;
  perform pg_temp.as_user(u_lead);
  j := public.my_work();
  r := r || '/' || ((j -> 'counts' ->> 'my_approval')::int - (select count(*) from public.tasks where not is_deleted and status = 'PENDING_APPROVAL' and id not in (e)))
         || '/' || ((j -> 'counts' ->> 'my_confirm')::int - (select count(*) from public.tasks where not is_deleted and status = 'TEST_OK'));
  j := public.task_detail(e);
  r := r || '/' || (j -> 'waiting' ->> 'what') || '/' || jsonb_array_length(j -> 'actions');
  perform pg_temp.as_admin();
  if r = '2/1/true/bấm Thực hiện/true/0/0/bấm Thực hiện/0' then passed := passed + 1;
  else fails := fails || format('Board / Việc của tôi / chi tiết (ra %s)', r); end if;

  raise exception using
    message = format('KẾT QUẢ TEST TUẦN 4: %s/%s ĐẠT%s', passed, total,
                     case when cardinality(fails) = 0 then '' else ' — SAI: ' || array_to_string(fails, ' | ') end),
    hint = 'Đây là cách báo kết quả (raise để tự hoàn tác dữ liệu test), không phải lỗi CSDL.';
end
$test$;
