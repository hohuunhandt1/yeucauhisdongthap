-- Dữ liệu test tải (KHÔNG phải migration). Chạy trong SQL Editor trước go-live; xóa bằng loadtest_reset.sql.
-- Sinh 9 người thử (3 BA, 6 DEV, email *.loadtest@test.local, bị khóa sẵn, không đăng nhập được) và 5.000 task
-- theo tỷ lệ của LoadTest.gs: trải 36 tháng, task cũ phần lớn đã Hoàn thành, đủ 9 trạng thái, có nhật ký trạng thái,
-- bình luận, lịch sử, giờ DEV / BA test tính bằng work_hours(). Mọi task gắn legacy_ref = 'LOADTEST'.
-- Đổi số lượng ở dòng n_target. Chạy lại khi đã có dữ liệu test sẽ báo lỗi, không tạo trùng.

do $seed$
declare
  n_target int := 5000;
  u_lead   uuid := (select id from public.profiles where role = 'LEAD' and status = 'ACTIVE' order by created_at limit 1);
  bas      uuid[] := array['d0000000-0000-0000-0000-0000000000b1', 'd0000000-0000-0000-0000-0000000000b2',
                           'd0000000-0000-0000-0000-0000000000b3']::uuid[];
  devs     uuid[] := array['d0000000-0000-0000-0000-0000000000d1', 'd0000000-0000-0000-0000-0000000000d2',
                           'd0000000-0000-0000-0000-0000000000d3', 'd0000000-0000-0000-0000-0000000000d4',
                           'd0000000-0000-0000-0000-0000000000d5', 'd0000000-0000-0000-0000-0000000000d6']::uuid[];
  words    text[] := array['Phiếu in', 'Báo cáo', 'Bảng kê', 'Phiếu chỉ định', 'Tờ điều trị', 'Phiếu lĩnh thuốc',
                           'Phiếu thu', 'Giấy ra viện', 'Báo cáo BHYT', 'Sổ khám bệnh'];
  issues   text[] := array['lệch cột', 'thiếu mã thẻ BHYT', 'sai tổng tiền', 'thiếu chữ ký', 'sai font',
                           'thiếu chẩn đoán phụ', 'lệch số lượng tồn', 'sai ngày ra viện', 'cập nhật theo QĐ mới',
                           'thêm cột ghi chú'];
  units    text[] := array(select code from public.units where active order by code);
  shorts   text[] := array(select short_name from public.units where active order by code);
  types    text[] := array(select code from public.task_types where active order by sort_order);
  mods     text[] := array(select name from public.task_modules where active order by sort_order);
  ladder   text[] := array['DRAFT', 'PENDING_APPROVAL', 'TODO', 'IN_PROGRESS', 'READY_TEST', 'TEST_OK', 'DONE'];
  i        int;
begin
  if exists (select 1 from public.tasks where legacy_ref = 'LOADTEST') then
    raise exception 'Đã có dữ liệu LOADTEST. Chạy loadtest_reset.sql trước nếu muốn sinh lại.';
  end if;
  if u_lead is null then raise exception 'Chưa có Team Lead đang hoạt động.'; end if;
  perform setseed(0.2026);

  -- ----- 9 người thử: bị khóa, không mật khẩu -----
  for i in 1..3 loop
    insert into auth.users (id, email, aud, role, banned_until)
      values (bas[i], format('ba%s.loadtest@test.local', i), 'authenticated', 'authenticated', '2999-01-01')
      on conflict (id) do nothing;
    insert into public.profiles (id, email, name, role, status, joined_at)
      values (bas[i], format('ba%s.loadtest@test.local', i), format('BA thử tải %s', i), 'BA', 'LOCKED', now())
      on conflict (id) do nothing;
  end loop;
  for i in 1..6 loop
    insert into auth.users (id, email, aud, role, banned_until)
      values (devs[i], format('dev%s.loadtest@test.local', i), 'authenticated', 'authenticated', '2999-01-01')
      on conflict (id) do nothing;
    insert into public.profiles (id, email, name, role, status, joined_at)
      values (devs[i], format('dev%s.loadtest@test.local', i), format('DEV thử tải %s', i), 'DEV', 'LOCKED', now())
      on conflict (id) do nothing;
  end loop;

  -- ----- Task: trạng thái theo tuổi (task cũ hầu hết đã xong) -----
  insert into public.tasks (title, description, expectation, type, module, unit_codes, priority, status, reporter, tester,
                            assignee, approval_mode, approver, return_count, reopen_count, labels, created_at,
                            updated_at, legacy_ref)
  select format('%s %s - %s', words[1 + floor(random() * 10)::int], issues[1 + floor(random() * 10)::int], shorts[g.u1]),
         'Dữ liệu test tải: tình huống phát sinh tại đơn vị, cần chỉnh mẫu in / báo cáo.',
         'Dữ liệu test tải: mong muốn chỉnh đúng theo quy định.',
         types[1 + floor(random() * cardinality(types))::int],
         mods[1 + floor(random() * cardinality(mods))::int],
         case when random() < 0.25 then array[units[g.u1], units[1 + floor(random() * cardinality(units))::int]]
              else array[units[g.u1]] end,
         (case when g.p < 0.05 then 'URGENT' when g.p < 0.25 then 'HIGH' when g.p < 0.85 then 'MEDIUM' else 'LOW' end)::public.task_priority,
         g.st, g.rep, g.rep,
         case when g.st not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO') then devs[1 + floor(random() * 6)::int] end,
         case when g.st not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO') then (case when random() < 0.8 then 'LEAD' else 'SELF' end) end,
         null,
         case when random() < 0.12 then 1 else 0 end,
         case when g.st = 'DONE' and random() < 0.04 then 1 else 0 end,
         case when random() < 0.1 then array['khẩn theo Sở'] else '{}' end,
         g.created, g.created, 'LOADTEST'
    from (
      select s.n,
             1 + floor(random() * cardinality(units))::int as u1,
             random() as p,
             bas[1 + floor(random() * 3)::int] as rep,
             now() - (s.age_days || ' days')::interval - (floor(random() * 9) || ' hours')::interval as created,
             case when s.age_days > 45 then
                    case when random() < 0.96 then 'DONE'
                         else (array['TODO', 'IN_PROGRESS', 'READY_TEST', 'TEST_FAIL', 'TEST_OK'])[1 + floor(random() * 5)::int] end
                  else (array['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO', 'TODO', 'IN_PROGRESS', 'IN_PROGRESS', 'READY_TEST',
                              'TEST_FAIL', 'TEST_OK', 'DONE', 'DONE', 'DONE'])[1 + floor(random() * 12)::int] end as st
        from (select n, floor(power(random(), 1.3) * 1095)::int as age_days from generate_series(1, n_target) n) s
     ) g;

  -- ----- Mốc thời gian theo bậc trạng thái đã đi qua -----
  update public.tasks t set
    submitted_at = case when x.lv >= 2 then t.created_at + interval '2 hours' end,
    approved_at  = case when x.lv >= 3 then t.created_at + interval '1 day' end,
    approver     = case when x.lv >= 3 and t.approval_mode = 'LEAD' then u_lead
                        when x.lv >= 3 then t.reporter end,
    started_at   = case when x.lv >= 4 then t.created_at + interval '2 days' end,
    dev_done_at  = case when x.lv >= 5 then t.created_at + interval '2 days' + (x.dev_days || ' days')::interval end,
    test_ok_at   = case when x.lv >= 6 then t.created_at + interval '3 days' + (x.dev_days || ' days')::interval end,
    confirmed_at = case when x.lv >= 7 then t.created_at + interval '4 days' + (x.dev_days || ' days')::interval end,
    confirmed_by = case when x.lv >= 7 then u_lead end,
    due_date     = case when x.lv >= 3 then (t.created_at + interval '8 days')::date end
  from (
    select id,
           case status when 'NEED_INFO' then 2 when 'TEST_FAIL' then 5
                       else array_position(ladder, status) end as lv,
           1 + floor(random() * 6)::int as dev_days
      from public.tasks where legacy_ref = 'LOADTEST'
  ) x
  where t.id = x.id;

  -- Không để mốc nào nằm ở tương lai (task mới tạo gần đây)
  update public.tasks set
    submitted_at = least(submitted_at, now()), approved_at = least(approved_at, now()), started_at = least(started_at, now()),
    dev_done_at = least(dev_done_at, now()), test_ok_at = least(test_ok_at, now()), confirmed_at = least(confirmed_at, now())
  where legacy_ref = 'LOADTEST';

  update public.tasks set
    dev_hours     = coalesce(public.work_hours(started_at, dev_done_at), 0),
    ba_test_hours = coalesce(public.work_hours(dev_done_at, test_ok_at), 0),
    lead_wait_hours = coalesce(public.work_hours(submitted_at, approved_at), 0),
    total_hours   = coalesce(public.work_hours(submitted_at, coalesce(confirmed_at, now())), 0),
    updated_at    = greatest(created_at, submitted_at, approved_at, started_at, dev_done_at, test_ok_at, confirmed_at)
  where legacy_ref = 'LOADTEST';

  -- ----- Nhật ký trạng thái -----
  insert into public.status_log (task_id, from_status, to_status, by, at, actor_role, assignee_at_time)
  select t.id, v.f, v.s, case when v.s in ('TODO', 'DONE') and t.approval_mode = 'LEAD' then u_lead
                              when v.s in ('IN_PROGRESS', 'READY_TEST') then t.assignee else t.reporter end,
         v.at, case when v.s in ('IN_PROGRESS', 'READY_TEST') then 'DEV'::public.app_role else 'BA'::public.app_role end,
         t.assignee
    from public.tasks t
   cross join lateral (values
      (null::text,         'DRAFT',            t.created_at),
      ('DRAFT',            'PENDING_APPROVAL', t.submitted_at),
      ('PENDING_APPROVAL', 'NEED_INFO',        case when t.status = 'NEED_INFO' then t.submitted_at + interval '1 hour' end),
      ('PENDING_APPROVAL', 'TODO',             t.approved_at),
      ('TODO',             'IN_PROGRESS',      t.started_at),
      ('IN_PROGRESS',      'READY_TEST',       t.dev_done_at),
      ('READY_TEST',       'TEST_FAIL',        case when t.status = 'TEST_FAIL' then t.dev_done_at + interval '1 hour' end),
      ('READY_TEST',       'TEST_OK',          t.test_ok_at),
      ('TEST_OK',          'DONE',             t.confirmed_at)
   ) as v(f, s, at)
   where t.legacy_ref = 'LOADTEST' and v.at is not null;

  -- ----- Bình luận (0–3 mỗi task) và lịch sử tạo -----
  insert into public.comments (task_id, author, created_at, body)
  select t.id, case when k % 2 = 0 and t.assignee is not null then t.assignee else t.reporter end,
         t.created_at + (k || ' hours')::interval,
         (array['Đã kiểm tra lại trên máy đơn vị, vẫn còn lỗi.', 'Nhờ anh/chị xem giúp mẫu này.', 'Đã chỉnh, nhờ test lại.',
                'Đơn vị xác nhận đã in đúng.', 'Bổ sung thêm ảnh chụp màn hình.'])[1 + floor(random() * 5)::int]
    from public.tasks t
   cross join lateral generate_series(1, floor(random() * 4 + 0 * length(t.id))::int) k   -- tham chiếu t để random() chạy theo từng task
   where t.legacy_ref = 'LOADTEST';

  insert into public.history (task_id, field, old_value, new_value, by, at)
  select id, '_created', '', left(title, 1000), reporter, created_at from public.tasks where legacy_ref = 'LOADTEST';
end
$seed$;

select (select count(*) from public.tasks where legacy_ref = 'LOADTEST') as so_task,
       (select count(*) from public.status_log s join public.tasks t on t.id = s.task_id where t.legacy_ref = 'LOADTEST') as so_nhat_ky,
       (select count(*) from public.comments c join public.tasks t on t.id = c.task_id where t.legacy_ref = 'LOADTEST') as so_binh_luan,
       (select jsonb_object_agg(status, n) from (select status, count(*) n from public.tasks where legacy_ref = 'LOADTEST' group by status) x) as theo_trang_thai;
