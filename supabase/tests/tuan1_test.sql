-- Test Tuần 1: hàm giờ làm việc + phân quyền RLS + danh mục.
-- Chạy trong SQL Editor của Supabase. Toàn bộ dữ liệu test được tạo trong một khối DO và KẾT THÚC BẰNG
-- `raise exception` để Postgres tự hoàn tác mọi thứ: kết quả hiện ở ô thông báo lỗi, dạng
--   "KẾT QUẢ TEST TUẦN 1: 33/33 ĐẠT"   (hoặc liệt kê các ca sai).
-- Không để lại dữ liệu nào trong CSDL.

do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  n      bigint;
  v      numeric;
  d      date;
  t      text;
  u_lead uuid := 'a0000000-0000-0000-0000-000000000001';
  u_ba1  uuid := 'a0000000-0000-0000-0000-000000000002';
  u_ba2  uuid := 'a0000000-0000-0000-0000-000000000003';
  u_dev1 uuid := 'a0000000-0000-0000-0000-000000000004';
  u_dev2 uuid := 'a0000000-0000-0000-0000-000000000005';
  u_lock uuid := 'a0000000-0000-0000-0000-000000000006';
  u_inv  uuid := 'a0000000-0000-0000-0000-000000000007';
begin
  -- ===== 1. Giờ làm việc (cùng bộ ca của tests/workflow-tests.js, week4, week6 bản Apps Script) =====
  delete from public.holidays where date in ('2026-12-15', '2026-12-21');
  update public.config set value = '07:30-11:30,13:30-17:00' where key = 'WORK_HOURS';
  update public.config set value = '1,2,3,4,5' where key = 'WORK_DAYS';

  total := total + 1; v := public.work_hours('2026-12-14 08:00+07', '2026-12-14 10:00+07');
  if v = 2 then passed := passed + 1; else fails := fails || format('08:00→10:00 thứ 2 = 2 giờ (ra %s)', v); end if;

  total := total + 1; v := public.work_hours('2026-12-14 11:00+07', '2026-12-14 14:00+07');
  if v = 1 then passed := passed + 1; else fails := fails || format('Bỏ nghỉ trưa 11:00→14:00 = 1 (ra %s)', v); end if;

  total := total + 1; v := public.work_hours('2026-12-18 16:00+07', '2026-12-21 08:30+07');
  if v = 2 then passed := passed + 1; else fails := fails || format('Bỏ cuối tuần 16:00 T6 → 08:30 T2 = 2 (ra %s)', v); end if;

  total := total + 1; v := public.work_hours('2026-12-14 00:00+07', '2026-12-15 00:00+07');
  if v = 7.5 and public.hours_per_day() = 7.5 then passed := passed + 1; else fails := fails || format('Một ngày = 7,5 giờ (ra %s)', v); end if;

  total := total + 1; v := public.work_hours('2026-12-15 09:00+07', '2026-12-14 09:00+07');
  if v = 0 then passed := passed + 1; else fails := fails || 'Kết thúc trước bắt đầu → 0'; end if;

  total := total + 1; v := public.work_hours('2026-12-14 01:00+00', '2026-12-14 03:00+00');  -- 08:00→10:00 giờ VN
  if v = 2 then passed := passed + 1; else fails := fails || format('Đầu vào giờ UTC quy đúng về giờ VN (ra %s)', v); end if;

  insert into public.holidays (date, name) values ('2026-12-15', 'Test nghỉ');
  total := total + 1; v := public.work_hours('2026-12-14 00:00+07', '2026-12-16 00:00+07');
  if v = 7.5 then passed := passed + 1; else fails := fails || format('Bỏ ngày lễ (ra %s)', v); end if;
  delete from public.holidays where date = '2026-12-15';

  total := total + 1; d := public.add_work_days('2026-12-18 10:00+07', 1);
  if d = '2026-12-21' then passed := passed + 1; else fails := fails || format('T6 + 1 ngày = T2 21/12 (ra %s)', d); end if;

  total := total + 1; d := public.add_work_days('2026-12-18 10:00+07', 5);
  if d = '2026-12-25' then passed := passed + 1; else fails := fails || format('T6 + 5 ngày = T6 25/12 (ra %s)', d); end if;

  insert into public.holidays (date, name) values ('2026-12-21', 'Nghỉ bù');
  total := total + 1; d := public.add_work_days('2026-12-18 10:00+07', 1);
  if d = '2026-12-22' then passed := passed + 1; else fails := fails || format('Cộng ngày bỏ ngày nghỉ = 22/12 (ra %s)', d); end if;
  total := total + 1; v := public.work_hours('2026-12-21 00:00+07', '2026-12-22 00:00+07');
  if v = 0 then passed := passed + 1; else fails := fails || 'Ngày nghỉ bù = 0 giờ'; end if;
  delete from public.holidays where date = '2026-12-21';

  total := total + 1;
  if public.work_days_until('2026-12-21', '2026-12-18 10:00+07') = 1
     and public.work_days_until('2026-12-18', '2026-12-18 10:00+07') = 0
     and public.work_days_until('2026-12-17', '2026-12-18 10:00+07') = -1
     and public.work_days_until('2026-12-18', '2026-12-19 10:00+07') = -1   -- hạn thứ 6, hôm nay thứ 7
     and public.work_days_until('2026-12-14', '2026-12-18 10:00+07') = -4
  then passed := passed + 1; else fails := fails || 'Số ngày làm việc tới hạn / quá hạn'; end if;

  update public.config set value = '08:00-12:00' where key = 'WORK_HOURS';
  total := total + 1;
  if public.hours_per_day() = 4 and public.work_hours('2026-12-14 07:00+07', '2026-12-14 13:00+07') = 4
  then passed := passed + 1; else fails := fails || 'Đổi khung giờ làm việc có hiệu lực ngay'; end if;
  update public.config set value = 'sai định dạng' where key = 'WORK_HOURS';
  total := total + 1;
  if public.hours_per_day() = 7.5 then passed := passed + 1; else fails := fails || 'Khung giờ sai → dùng mặc định 7,5'; end if;
  update public.config set value = '07:30-11:30,13:30-17:00' where key = 'WORK_HOURS';

  update public.config set value = '1,2,3,4,5,6' where key = 'WORK_DAYS';
  total := total + 1; v := public.work_hours('2026-12-19 00:00+07', '2026-12-20 00:00+07');
  if v = 7.5 then passed := passed + 1; else fails := fails || 'Thêm thứ 7 vào ngày làm việc'; end if;
  update public.config set value = '1,2,3,4,5' where key = 'WORK_DAYS';

  -- ===== 2. Danh mục =====
  total := total + 1;
  if (select count(*) from public.statuses) = 9 and (select count(*) from public.transitions) = 12
     and (select count(*) from public.units) = 25 and (select count(*) from public.task_types) = 7
     and (select count(*) from public.task_modules) = 11 and (select count(*) from public.priorities) = 4
  then passed := passed + 1; else fails := fails || 'Đủ 9 trạng thái, 12 bước chuyển, 25 đơn vị, 7 loại, 11 phân hệ, 4 ưu tiên'; end if;

  total := total + 1;
  if public.f_unaccent('Trung tâm Y tế Đồng Tháp') = 'trung tam y te dong thap'
  then passed := passed + 1; else fails := fails || format('Bỏ dấu tiếng Việt (ra %s)', public.f_unaccent('Trung tâm Y tế Đồng Tháp')); end if;

  total := total + 1;
  if (select count(*) from public.profiles where role = 'LEAD' and status = 'ACTIVE' and lower(email) = 'hohuunhandt@gmail.com') = 1
  then passed := passed + 1; else fails := fails || 'Team Lead hohuunhandt@gmail.com đã có hồ sơ LEAD/ACTIVE'; end if;

  -- ===== 3. Phân quyền RLS =====
  insert into auth.users (id, email, aud, role) values
    (u_lead, 'lead@test.local', 'authenticated', 'authenticated'),
    (u_ba1,  'ba1@test.local',  'authenticated', 'authenticated'),
    (u_ba2,  'ba2@test.local',  'authenticated', 'authenticated'),
    (u_dev1, 'dev1@test.local', 'authenticated', 'authenticated'),
    (u_dev2, 'dev2@test.local', 'authenticated', 'authenticated'),
    (u_lock, 'lock@test.local', 'authenticated', 'authenticated'),
    (u_inv,  'inv@test.local',  'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 'lead@test.local', 'Lead test', 'LEAD', 'ACTIVE'),
    (u_ba1,  'ba1@test.local',  'BA 1',      'BA',   'ACTIVE'),
    (u_ba2,  'ba2@test.local',  'BA 2',      'BA',   'ACTIVE'),
    (u_dev1, 'dev1@test.local', 'DEV 1',     'DEV',  'ACTIVE'),
    (u_dev2, 'dev2@test.local', 'DEV 2',     'DEV',  'ACTIVE'),
    (u_lock, 'lock@test.local', 'Bị khóa',   'BA',   'LOCKED'),
    (u_inv,  'inv@test.local',  'Chưa kích hoạt', 'BA', 'INVITED');
  insert into public.tasks (id, title, type, status, reporter, assignee, tester, is_deleted) values
    ('TST-01', 'Nháp của BA1',            'PRINT', 'DRAFT',            u_ba1,  null,   null,  false),
    ('TST-02', 'Nháp của Lead',           'PRINT', 'DRAFT',            u_lead, null,   null,  false),
    ('TST-03', 'BA1 chờ duyệt',           'PRINT', 'PENDING_APPROVAL', u_ba1,  null,   null,  false),
    ('TST-04', 'BA2 chờ duyệt',           'PRINT', 'PENDING_APPROVAL', u_ba2,  null,   null,  false),
    ('TST-05', 'Đã duyệt giao DEV1',      'PRINT', 'TODO',             u_ba2,  u_dev1, u_ba2, false),
    ('TST-06', 'Hoàn thành',              'PRINT', 'DONE',             u_ba2,  u_dev2, u_ba2, false),
    ('TST-07', 'Bug nội bộ nháp của DEV1','BUG',   'DRAFT',            u_dev1, null,   null,  false),
    ('TST-08', 'Bug DEV2 chờ duyệt',      'BUG',   'PENDING_APPROVAL', u_dev2, null,   null,  false),
    ('TST-09', 'BA2 tạo, BA1 test',       'PRINT', 'PENDING_APPROVAL', u_ba2,  null,   u_ba1, false),
    ('TST-10', 'Đã xóa',                  'PRINT', 'DONE',             u_ba2,  u_dev1, u_ba2, true);
  insert into public.comments (task_id, author, body) values ('TST-03', u_ba1, 'bình luận trên task chờ duyệt');

  -- Ai thấy task nào: [người, số task mong đợi, mô tả]
  for t, n in select * from (values
      (u_lead::text, 7), (u_ba1::text, 5), (u_ba2::text, 4), (u_dev1::text, 3), (u_dev2::text, 3),
      (u_lock::text, 0), (u_inv::text, 0)) x(uid, expected)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', t, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into v from public.tasks where id like 'TST-%';
    execute 'reset role';
    total := total + 1;
    if v = n then passed := passed + 1;
    else fails := fails || format('RLS: %s thấy %s task (mong đợi %s)',
           (select name from public.profiles where id = t::uuid), v, n); end if;
  end loop;

  -- Bình luận theo task cha: BA1 thấy (task của mình), DEV1 không thấy (task chưa duyệt)
  perform set_config('request.jwt.claims', json_build_object('sub', u_ba1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.comments where task_id = 'TST-03';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_dev1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select n * 10 + count(*) into n from public.comments where task_id = 'TST-03';
  execute 'reset role';
  total := total + 1;
  if n = 10 then passed := passed + 1; else fails := fails || format('RLS bình luận theo task cha (mã %s)', n); end if;

  -- Danh mục: thành viên ACTIVE đọc được, người bị khóa không
  perform set_config('request.jwt.claims', json_build_object('sub', u_dev2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.statuses;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_lock, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select n * 100 + count(*) into n from public.statuses;
  select n * 100 + count(*) into n from public.profiles;   -- người bị khóa chỉ thấy hồ sơ của mình
  execute 'reset role';
  total := total + 1;
  if n = 90001 then passed := passed + 1; else fails := fails || format('RLS danh mục / hồ sơ cho người bị khóa (mã %s)', n); end if;

  -- Không ai sửa thẳng bảng tasks, kể cả Team Lead
  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_lead, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update public.tasks set title = 'sửa lén' where id = 'TST-05';
    execute 'reset role';
    fails := fails || 'Team Lead UPDATE thẳng tasks lẽ ra phải bị chặn';
  exception when insufficient_privilege then
    execute 'reset role';
    passed := passed + 1;
  end;

  -- Tự sửa tên mình được; tự nâng vai trò không được
  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_ba1, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    update public.profiles set name = 'BA 1 đổi tên' where id = u_ba1;
    begin
      update public.profiles set role = 'LEAD' where id = u_ba1;
      execute 'reset role';
      fails := fails || 'BA tự đổi vai trò thành LEAD lẽ ra phải bị chặn';
    exception when insufficient_privilege then
      execute 'reset role';
      if (select name from public.profiles where id = u_ba1) = 'BA 1 đổi tên' then passed := passed + 1;
      else fails := fails || 'BA tự đổi tên của mình'; end if;
    end;
  end;

  -- BA chỉ sửa được hồ sơ của chính mình
  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_ba1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.profiles set name = 'sửa người khác' where id = u_ba2;
  execute 'reset role';
  if (select name from public.profiles where id = u_ba2) = 'BA 2' then passed := passed + 1;
  else fails := fails || 'BA sửa được hồ sơ người khác'; end if;

  -- Chỉ Team Lead sửa danh mục. Từ Tuần 5 (0018) không ai ghi thẳng vào bảng danh mục (bị từ chối 42501);
  -- Team Lead sửa qua hàm admin_* (có kiểm tra + nhật ký), người khác gọi hàm bị FORBIDDEN.
  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_dev1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    update public.units set short_name = 'đổi lén' where code = 'BVDKT';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_save_holidays('[{"date":"2030-01-02","name":"DEV thêm lén"}]'::jsonb);
  exception when others then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_lead, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.admin_save_holidays('[{"date":"2030-01-01","name":"Lead thêm được"}]'::jsonb);
  execute 'reset role';
  if (select short_name from public.units where code = 'BVDKT') = 'BVĐK Tỉnh'
     and exists (select 1 from public.holidays where date = '2030-01-01')
     and not exists (select 1 from public.holidays where date = '2030-01-02')
  then passed := passed + 1; else fails := fails || 'Chỉ Team Lead sửa được danh mục'; end if;

  -- Người chưa đăng nhập (anon) không đọc được bảng nào
  total := total + 1;
  begin
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute 'set local role anon';
    select count(*) into n from public.tasks;
    execute 'reset role';
    fails := fails || 'anon đọc được bảng tasks';
  exception when insufficient_privilege then
    execute 'reset role';
    passed := passed + 1;
  end;

  -- Tìm kiếm toàn văn không dấu
  total := total + 1;
  if exists (select 1 from public.tasks where id = 'TST-05' and search @@ plainto_tsquery('simple', public.f_unaccent('giao dev1')))
     and exists (select 1 from public.tasks where id = 'TST-05' and search @@ plainto_tsquery('simple', public.f_unaccent('Đã DUYỆT')))
  then passed := passed + 1; else fails := fails || 'Tìm kiếm toàn văn không dấu'; end if;

  raise exception using
    message = format('KẾT QUẢ TEST TUẦN 1: %s/%s ĐẠT%s', passed, total,
                     case when cardinality(fails) = 0 then '' else ' — SAI: ' || array_to_string(fails, ' | ') end),
    hint = 'Đây là cách báo kết quả (raise để tự hoàn tác dữ liệu test), không phải lỗi CSDL.';
end
$test$;
