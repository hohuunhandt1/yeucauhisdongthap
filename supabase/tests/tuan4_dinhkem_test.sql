-- Test đính kèm ảnh / file khi Kiểm tra OK / chưa OK (migration 0015).
-- Chạy trong SQL Editor. Kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST ĐÍNH KÈM KHI TEST: n/n ĐẠT" (hoặc liệt kê các ca sai).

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
  u_lead uuid := 'd0000000-0000-0000-0000-000000000011';
  u_ba   uuid := 'd0000000-0000-0000-0000-000000000012';
  u_dev  uuid := 'd0000000-0000-0000-0000-000000000014';
  v_unit text := (select code from public.units order by code limit 1);
  v_type text := (select code from public.task_types where code <> 'BUG' order by sort_order limit 1);
  a      text;
  r      text;
  n      int;
  j      jsonb;
  f1     bigint;
  f2     bigint;
  f3     bigint;
  c_ret  bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 'f5lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   'f5ba@test.local',   'authenticated', 'authenticated'),
    (u_dev,  'f5dev@test.local',  'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 'f5lead@test.local', 'Lead F', 'LEAD', 'ACTIVE'),
    (u_ba,   'f5ba@test.local',   'BA F',   'BA',   'ACTIVE'),
    (u_dev,  'f5dev@test.local',  'DEV F',  'DEV',  'ACTIVE');

  perform pg_temp.as_user(u_ba);
  a := (public.task_save(jsonb_build_object('title', '[F] Đính kèm khi test', 'description', 'Mô tả', 'type', v_type,
         'unit_codes', jsonb_build_array(v_unit)))).id;
  perform pg_temp.as_admin();
  r := pg_temp.tr(u_ba, a, 'PENDING_APPROVAL') || pg_temp.tr(u_lead, a, 'TODO', jsonb_build_object('assignee', u_dev))
    || pg_temp.tr(u_dev, a, 'IN_PROGRESS') || pg_temp.tr(u_dev, a, 'READY_TEST', '{"rpt_code":"RPT_F","menu_path":"A > B"}');
  if r <> 'OKOKOKOK' then raise exception 'Chuẩn bị task lỗi: %', r; end if;

  -- File BA tải lên trong lúc test (giả lập kết quả hàm drive-files), 1 file của DEV.
  insert into public.attachments (task_id, drive_file_id, name, mime, size_bytes, by) values (a, 'f-1', 'loi1.png', 'image/png', 100, u_ba) returning id into f1;
  insert into public.attachments (task_id, drive_file_id, name, mime, size_bytes, by) values (a, 'f-2', 'loi2.pdf', 'application/pdf', 100, u_ba) returning id into f2;
  insert into public.attachments (task_id, drive_file_id, name, mime, size_bytes, by) values (a, 'f-3', 'dev.png', 'image/png', 100, u_dev) returning id into f3;

  -- ===== 1. Kiểm tra chưa OK rồi gắn file vào lý do =====
  total := total + 1;
  r := pg_temp.tr(u_ba, a, 'TEST_FAIL', '{"comment":"Phiếu in lệch cột, xem ảnh"}');
  select id into c_ret from public.comments where task_id = a and kind = 'RETURN' order by id desc limit 1;
  perform pg_temp.as_user(u_ba);
  n := public.attachment_link(a, array[f1, f2, f3]);   -- f3 của DEV: không được gắn
  perform pg_temp.as_admin();
  if r = 'OK' and n = 2
     and (select comment_id from public.attachments where id = f1) = c_ret
     and (select comment_id from public.attachments where id = f2) = c_ret
     and (select comment_id from public.attachments where id = f3) is null
  then passed := passed + 1; else fails := fails || format('Gắn file vào lý do chưa OK (ra %s, %s)', r, n); end if;

  -- ===== 2. task_detail trả comment_id cho DEV xem =====
  total := total + 1;
  perform pg_temp.as_user(u_dev);
  j := public.task_detail(a);
  perform pg_temp.as_admin();
  if (select count(*) from jsonb_array_elements(j -> 'attachments') x where (x ->> 'comment_id')::bigint = c_ret) = 2
  then passed := passed + 1; else fails := fails || 'task_detail thiếu comment_id'; end if;

  -- ===== 3. Gắn lại / người không có bình luận gần đây bị từ chối =====
  total := total + 1;
  perform pg_temp.as_user(u_ba);
  n := public.attachment_link(a, array[f1]);           -- đã gắn rồi: 0
  perform pg_temp.as_admin();
  perform pg_temp.as_user(u_lead);
  r := pg_temp.try(format('select public.attachment_link(%L, array[%s]::bigint[])', a, f3));   -- Lead chưa có ghi chú trên task
  perform pg_temp.as_admin();
  if n = 0 and r = 'NOT_FOUND' then passed := passed + 1; else fails := fails || format('Chặn gắn sai (ra %s, %s)', n, r); end if;

  -- ===== 4. Kiểm tra OK kèm ghi chú + file =====
  total := total + 1;
  r := pg_temp.tr(u_dev, a, 'IN_PROGRESS') || pg_temp.tr(u_dev, a, 'READY_TEST', '{"rpt_code":"RPT_F","menu_path":"A > B"}')
    || pg_temp.tr(u_ba, a, 'TEST_OK', '{"comment":"Ảnh / file kết quả test đính kèm."}');
  insert into public.attachments (task_id, drive_file_id, name, mime, size_bytes, by) values (a, 'f-4', 'ok.png', 'image/png', 100, u_ba) returning id into f1;
  perform pg_temp.as_user(u_ba);
  n := public.attachment_link(a, array[f1]);
  perform pg_temp.as_admin();
  if r = 'OKOKOK' and n = 1 and (select c.kind from public.attachments x join public.comments c on c.id = x.comment_id where x.id = f1) = 'NOTE'
  then passed := passed + 1; else fails := fails || format('Kiểm tra OK kèm file (ra %s, %s)', r, n); end if;

  raise exception 'KẾT QUẢ TEST ĐÍNH KÈM KHI TEST: %/% ĐẠT%', passed, total,
    case when cardinality(fails) > 0 then ' – SAI: ' || array_to_string(fails, ' | ') else '' end;
end
$test$;
