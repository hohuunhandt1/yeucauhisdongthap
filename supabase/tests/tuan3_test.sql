-- Test Tuần 3: tạo / sửa / xóa nháp / tìm kiếm / chi tiết task, bình luận, file, bộ lọc.
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST TUẦN 3: n/n ĐẠT" (hoặc liệt kê các ca sai).

-- Đóng vai người dùng / quay về quản trị (SET LOCAL ROLE giữ đến hết giao dịch).
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  execute 'reset role';
end $$;
-- Chạy 1 câu lệnh, trả 'OK' hoặc mã lỗi nghiệp vụ (HINT) / SQLSTATE.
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

do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  u_lead uuid := 'c0000000-0000-0000-0000-000000000001';
  u_ba   uuid := 'c0000000-0000-0000-0000-000000000002';
  u_ba2  uuid := 'c0000000-0000-0000-0000-000000000003';
  u_dev  uuid := 'c0000000-0000-0000-0000-000000000004';
  u_dev2 uuid := 'c0000000-0000-0000-0000-000000000005';
  u_lock uuid := 'c0000000-0000-0000-0000-000000000006';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  v_mod  text := (select name from public.task_modules order by sort_order limit 1);
  t      public.tasks;
  t2     public.tasks;
  j      jsonb;
  r      text;
  n      bigint;
  id_draft text;
  id_todo  text;
  id_done  text;
  c_id     bigint;
  a_id     bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 't3lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   't3ba@test.local',   'authenticated', 'authenticated'),
    (u_ba2,  't3ba2@test.local',  'authenticated', 'authenticated'),
    (u_dev,  't3dev@test.local',  'authenticated', 'authenticated'),
    (u_dev2, 't3dev2@test.local', 'authenticated', 'authenticated'),
    (u_lock, 't3lock@test.local', 'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 't3lead@test.local', 'Lead T3', 'LEAD', 'ACTIVE'),
    (u_ba,   't3ba@test.local',   'BA T3',   'BA',   'ACTIVE'),
    (u_ba2,  't3ba2@test.local',  'BA2 T3',  'BA',   'ACTIVE'),
    (u_dev,  't3dev@test.local',  'DEV T3',  'DEV',  'ACTIVE'),
    (u_dev2, 't3dev2@test.local', 'DEV2 T3', 'DEV',  'ACTIVE'),
    (u_lock, 't3lock@test.local', 'Khóa T3', 'BA',   'LOCKED');

  -- ===== 1. Tạo task =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  t := public.task_save(jsonb_build_object('title', '  Phiếu   in lệch cột  ', 'type', v_type, 'module', v_mod,
         'unit_codes', jsonb_build_array(v_unit, v_unit), 'priority', 'HIGH', 'labels', jsonb_build_array('a', 'A', ' b ')));
  perform pg_temp.as_admin();
  id_draft := t.id;
  if t.id ~ '^[A-Z]+-\d{4,}$' and t.status = 'DRAFT' and t.reporter = u_ba and t.tester = u_ba and t.version = 1
     and t.title = 'Phiếu in lệch cột' and t.unit_codes = array[v_unit] and t.labels = array['a', 'b']
     and (select count(*) from public.history where task_id = t.id and field = '_created') = 1
     and (select count(*) from public.status_log where task_id = t.id and to_status = 'DRAFT') = 1
  then passed := passed + 1; else fails := fails || format('Tạo task (ra %s/%s/%s/%s)', t.id, t.status, t.title, t.labels); end if;

  -- ===== 2. Kiểm tra dữ liệu nhập =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  if pg_temp.try($q$select public.task_save('{"title":"   "}')$q$) = 'VALIDATION'
     and pg_temp.try($q$select public.task_save('{"description":"x"}')$q$) = 'VALIDATION'
     and pg_temp.try($q$select public.task_save('{"title":"a","unit_codes":["KHONG_CO"]}')$q$) = 'VALIDATION'
     and pg_temp.try($q$select public.task_save('{"title":"a","priority":"SIEU_GAP"}')$q$) = 'VALIDATION'
     and pg_temp.try(format($q$select public.task_save('{"title":"%s"}')$q$, repeat('x', 301))) = 'VALIDATION'
     and pg_temp.try(format($q$select public.task_save('{"title":"a","assignee":"%s"}')$q$, u_ba2)) = 'VALIDATION'
     and pg_temp.try($q$select public.task_save('{"title":"a","due_date":"khong-phai-ngay"}')$q$) = 'VALIDATION'
     and pg_temp.try($q$select public.task_save('{"title":"a","type":"KHONG_CO"}')$q$) = 'VALIDATION'
  then passed := passed + 1; else fails := fails || 'Kiểm tra dữ liệu nhập (tiêu đề, đơn vị, ưu tiên, người thực hiện, ngày, loại)'; end if;
  perform pg_temp.as_admin();

  -- ===== 3. DEV chỉ tạo Bug, không chọn người thực hiện =====
  total := total + 1;
  perform pg_temp.as_user(u_dev);
  t := public.task_save(jsonb_build_object('title', 'Bug nội bộ', 'type', v_type));
  r := pg_temp.try(format($q$select public.task_save('{"title":"x","assignee":"%s"}')$q$, u_dev2));
  perform pg_temp.as_admin();
  if t.type = 'BUG' and r = 'FORBIDDEN' then passed := passed + 1;
  else fails := fails || format('DEV tạo Bug / chọn người thực hiện (ra %s / %s)', t.type, r); end if;

  -- ===== 4. Sửa: ghi lịch sử từng trường, không đổi gì thì giữ version =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  t := public.task_save(jsonb_build_object('id', lower(id_draft), 'version', 1, 'title', 'Phiếu in lệch cột BHYT', 'priority', 'URGENT', 'module', v_mod));
  t2 := public.task_save(jsonb_build_object('id', id_draft, 'version', 2, 'title', 'Phiếu in lệch cột BHYT', 'priority', 'URGENT'));
  perform pg_temp.as_admin();
  if t.version = 2 and t2.version = 2 and t.priority = 'URGENT'
     and (select count(*) from public.history where task_id = id_draft and field in ('title', 'priority')) = 2
     and (select count(*) from public.history where task_id = id_draft and field = 'module') = 0
  then passed := passed + 1; else fails := fails || format('Sửa + lịch sử (version %s/%s)', t.version, t2.version); end if;

  -- ===== 5. Hai người sửa cùng lúc =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  r := pg_temp.try(format($q$select public.task_save('{"id":"%s","version":1,"title":"cũ"}')$q$, id_draft));
  perform pg_temp.as_admin();
  if r = 'CONFLICT' then passed := passed + 1; else fails := fails || format('Xung đột version (ra %s)', r); end if;

  -- ===== 6. Nháp của người khác: BA khác, DEV, Team Lead đều không thấy =====
  total := total + 1;
  perform pg_temp.as_user(u_ba2);
  r := pg_temp.try(format($q$select public.task_save('{"id":"%s","title":"x"}')$q$, id_draft))
       || '/' || pg_temp.try(format($q$select public.task_detail('%s')$q$, id_draft));
  perform pg_temp.as_user(u_lead);
  r := r || '/' || pg_temp.try(format($q$select public.task_detail('%s')$q$, id_draft));
  perform pg_temp.as_user(u_dev);
  r := r || '/' || pg_temp.try(format($q$select public.task_perms_of('%s')$q$, id_draft));
  perform pg_temp.as_admin();
  if r = 'NOT_FOUND/NOT_FOUND/NOT_FOUND/NOT_FOUND' then passed := passed + 1;
  else fails := fails || format('Nháp người khác phải ẩn (ra %s)', r); end if;

  -- Dựng sẵn 1 task Đã duyệt (TODO) và 1 task Hoàn thành do BA tạo.
  perform pg_temp.as_user(u_ba);
  id_todo := (public.task_save(jsonb_build_object('title', 'Báo cáo Sở cần thêm cột', 'type', v_type))).id;
  id_done := (public.task_save(jsonb_build_object('title', 'Task đã xong', 'type', v_type))).id;
  perform pg_temp.as_admin();
  update public.tasks set status = 'TODO', approval_mode = 'LEAD', assignee = u_dev, approved_at = now() where id = id_todo;
  update public.tasks set status = 'DONE', assignee = u_dev where id = id_done;

  -- Giờ tạo khác nhau để thử sắp xếp (trong 1 giao dịch now() không đổi).
  update public.tasks set created_at = now() - interval '3 days' where id = id_draft;
  update public.tasks set created_at = now() - interval '2 days' where id = id_todo;
  update public.tasks set created_at = now() - interval '1 days' where id = id_done;

  -- ===== 7. Quyền sửa theo trạng thái =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  r := pg_temp.try(format($q$select public.task_save('{"id":"%s","expectation":"Thêm cột ngày"}')$q$, id_todo));
  perform pg_temp.as_user(u_dev);
  r := r || '/' || pg_temp.try(format($q$select public.task_save('{"id":"%s","title":"DEV sửa"}')$q$, id_todo))
       || '/' || pg_temp.try(format($q$select public.task_detail('%s')$q$, id_todo));
  perform pg_temp.as_admin();
  update public.tasks set status = 'IN_PROGRESS' where id = id_todo;
  perform pg_temp.as_user(u_ba);
  r := r || '/' || pg_temp.try(format($q$select public.task_save('{"id":"%s","title":"BA sửa khi đang làm"}')$q$, id_todo));
  perform pg_temp.as_user(u_lead);
  r := r || '/' || pg_temp.try(format($q$select public.task_save('{"id":"%s","title":"Lead sửa khi đang làm"}')$q$, id_todo))
       || '/' || pg_temp.try(format($q$select public.task_save('{"id":"%s","title":"Lead sửa task xong"}')$q$, id_done));
  perform pg_temp.as_admin();
  if r = 'OK/FORBIDDEN/OK/FORBIDDEN/OK/FORBIDDEN' then passed := passed + 1;
  else fails := fails || format('Quyền sửa theo vai trò/trạng thái (ra %s)', r); end if;

  -- ===== 8. Đổi DEV sau khi duyệt =====
  total := total + 1;
  perform pg_temp.as_user(u_lead);
  r := pg_temp.try(format($q$select public.task_save('{"id":"%s","assignee":null}')$q$, id_todo))
       || '/' || pg_temp.try(format($q$select public.task_save('{"id":"%s","assignee":"%s"}')$q$, id_todo, u_dev2));
  perform pg_temp.as_admin();
  update public.tasks set status = 'TODO' where id = id_todo;
  perform pg_temp.as_user(u_ba);
  r := r || '/' || pg_temp.try(format($q$select public.task_save('{"id":"%s","assignee":"%s"}')$q$, id_todo, u_dev));
  perform pg_temp.as_admin();
  if r = 'VALIDATION/OK/FORBIDDEN' and (select assignee from public.tasks where id = id_todo) = u_dev2
  then passed := passed + 1; else fails := fails || format('Đổi DEV sau khi duyệt (ra %s)', r); end if;

  -- ===== 9. Xóa nháp =====
  total := total + 1;
  perform pg_temp.as_user(u_ba2);
  t := public.task_save('{"title":"Nháp để xóa"}');
  r := pg_temp.try(format($q$select public.task_delete_draft('%s')$q$, t.id));
  perform pg_temp.as_user(u_ba);
  r := r || '/' || pg_temp.try(format($q$select public.task_delete_draft('%s')$q$, id_todo));
  perform pg_temp.as_user(u_ba2);
  r := r || '/' || pg_temp.try(format($q$select public.task_detail('%s')$q$, t.id));
  perform pg_temp.as_admin();
  if r = 'OK/FORBIDDEN/NOT_FOUND' and (select is_deleted from public.tasks where id = t.id)
     and exists (select 1 from public.history where task_id = t.id and field = '_deleted')
  then passed := passed + 1; else fails := fails || format('Xóa nháp (ra %s)', r); end if;

  -- ===== 10. Danh sách: RLS, tìm không dấu, tìm theo mã, lọc nhanh =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  j := public.task_search(jsonb_build_object('reporter', jsonb_build_array(u_ba)));
  r := (j ->> 'total');
  j := public.task_search(jsonb_build_object('text', 'phieu in BHYT', 'reporter', jsonb_build_array(u_ba)));
  r := r || '/' || (j ->> 'total') || ':' || coalesce(j -> 'items' -> 0 ->> 'id' = id_draft, false)::text;
  j := public.task_search(jsonb_build_object('text', regexp_replace(lower(id_draft), '-0*', ' ')));
  r := r || '/' || coalesce(j -> 'items' -> 0 ->> 'id' = id_draft, false)::text;
  j := public.task_search(jsonb_build_object('quick', 'mine', 'status', jsonb_build_array('DRAFT')));
  r := r || '/' || (select count(*) from jsonb_array_elements(j -> 'items') x where x ->> 'id' in (id_draft, id_todo, id_done));
  perform pg_temp.as_user(u_dev);
  j := public.task_search(jsonb_build_object('reporter', jsonb_build_array(u_ba)));
  r := r || '/' || (j ->> 'total');
  j := public.task_search(jsonb_build_object('quick', 'newForMe'));
  r := r || '/' || (select count(*) from jsonb_array_elements(j -> 'items') x where x ->> 'id' = id_todo);
  perform pg_temp.as_admin();
  -- BA thấy 3 task mình tạo (nháp, TODO, DONE); DEV thấy 2 (TODO, DONE) nhưng TODO đã giao cho DEV2.
  if r = '3/1:true/true/1/2/0' then passed := passed + 1;
  else fails := fails || format('Danh sách / tìm kiếm (ra %s)', r); end if;

  total := total + 1;
  perform pg_temp.as_user(u_ba);
  j := public.task_search(jsonb_build_object('reporter', jsonb_build_array(u_ba), 'page_size', 5, 'page', 9, 'sort', 'created_asc'));
  perform pg_temp.as_admin();
  if (j ->> 'page')::int = 1 and (j ->> 'total')::int = 3 and j -> 'items' -> 0 ->> 'id' = id_draft
     and pg_temp.try($q$select public.task_search('{"quick":"khong_co"}')$q$) = 'VALIDATION'
  then passed := passed + 1; else fails := fails || format('Phân trang / sắp xếp (ra %s)', j); end if;

  -- ===== 11. Bình luận =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  c_id := (public.comment_add(id_draft, ' Nhờ xem giúp ', array[u_dev, u_ba2, u_ba])).id;
  r := (select coalesce(cardinality(mentions), 0)::text from public.comments where id = c_id);
  a_id := (public.comment_add(id_todo, '@DEV2 xem', array[u_dev2, u_dev2])).id;
  r := r || '/' || (select cardinality(mentions)::text from public.comments where id = a_id);
  r := r || '/' || pg_temp.try(format($q$select public.comment_add('%s', '   ')$q$, id_draft));
  perform pg_temp.as_user(u_dev2);
  r := r || '/' || pg_temp.try(format($q$select public.comment_delete(%s)$q$,
                     (select id from public.comments where task_id = id_todo and author = u_ba)));
  perform pg_temp.as_user(u_lead);
  r := r || '/' || pg_temp.try(format($q$select public.comment_delete(%s)$q$,
                     (select id from public.comments where task_id = id_todo and author = u_ba)));
  perform pg_temp.as_admin();
  -- Nhắc DEV/BA2 vào nháp: bị loại (họ không xem được); nhắc DEV2 vào task đã duyệt: giữ 1.
  if r = '0/1/VALIDATION/FORBIDDEN/OK' then passed := passed + 1;
  else fails := fails || format('Bình luận / nhắc tên / xóa (ra %s; c_id=%s, %s)', r, c_id,
                          (select jsonb_agg(to_jsonb(x) - 'body') from public.comments x where x.task_id in (id_draft, id_todo))); end if;

  -- ===== 12. Chi tiết: 1 lần gọi đủ dữ liệu =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  j := public.task_detail(id_draft);
  perform pg_temp.as_admin();
  if (j -> 'perms' ->> 'edit')::boolean and (j -> 'perms' ->> 'delete')::boolean
     and jsonb_array_length(j -> 'comments') = 1 and jsonb_array_length(j -> 'history') >= 3
     and jsonb_array_length(j -> 'status_log') = 1 and not (j -> 'task' ? 'search')
  then passed := passed + 1; else fails := fails || format('Chi tiết task (ra %s)', j -> 'perms'); end if;

  -- ===== 13. File đính kèm =====
  total := total + 1;
  a_id := (public.attachment_add(id_todo, 'drive-test-1', 'anh.webp', 'image/webp', 1000, u_ba)).id;
  perform pg_temp.as_user(u_ba);
  r := pg_temp.try(format($q$select public.attachment_add('%s', 'x', 'x', 'x', 1, '%s')$q$, id_todo, u_ba));
  perform pg_temp.as_user(u_dev2);
  r := r || '/' || pg_temp.try(format($q$select public.attachment_remove(%s)$q$, a_id));
  perform pg_temp.as_user(u_ba);
  r := r || '/' || pg_temp.try(format($q$select public.attachment_remove(%s)$q$, a_id));
  perform pg_temp.as_admin();
  if r = '42501/FORBIDDEN/OK' and (select is_deleted from public.attachments where id = a_id)
     and exists (select 1 from public.history where task_id = id_todo and field = '_detach')
  then passed := passed + 1; else fails := fails || format('File đính kèm (ra %s)', r); end if;

  -- ===== 14. Người bị khóa, token Drive, bộ lọc chia sẻ =====
  total := total + 1;
  perform pg_temp.as_user(u_lock);
  r := pg_temp.try($q$select public.task_save('{"title":"x"}')$q$);
  j := public.task_search('{}');
  r := r || '/' || (j ->> 'total');
  r := r || '/' || pg_temp.try($q$select * from public.drive_auth$q$);
  perform pg_temp.as_user(u_ba);
  r := r || '/' || pg_temp.try(format($q$insert into public.filters (owner, name, shared) values ('%s', 'chia sẻ', true)$q$, u_ba))
       || '/' || pg_temp.try(format($q$insert into public.filters (owner, name, shared) values ('%s', 'riêng', false)$q$, u_ba))
       || '/' || pg_temp.try($q$select * from public.drive_auth$q$);
  perform pg_temp.as_user(u_lead);
  r := r || '/' || pg_temp.try(format($q$insert into public.filters (owner, name, shared) values ('%s', 'chia sẻ', true)$q$, u_lead));
  perform pg_temp.as_admin();
  if r = 'FORBIDDEN/0/42501/42501/OK/42501/OK' then passed := passed + 1;
  else fails := fails || format('Khóa / token Drive / bộ lọc chia sẻ (ra %s)', r); end if;

  raise exception using
    message = format('KẾT QUẢ TEST TUẦN 3: %s/%s ĐẠT%s', passed, total,
                     case when cardinality(fails) = 0 then '' else ' — SAI: ' || array_to_string(fails, ' | ') end),
    hint = 'Đây là cách báo kết quả (raise để tự hoàn tác dữ liệu test), không phải lỗi CSDL.';
end
$test$;
