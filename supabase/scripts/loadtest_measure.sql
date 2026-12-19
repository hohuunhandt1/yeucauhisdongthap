-- Đo tốc độ các truy vấn chính dưới quyền Team Lead (RLS bật), mỗi truy vấn chạy 5 lần, lấy thời gian trung bình / lớn nhất.
-- Chạy trong SQL Editor sau loadtest_seed.sql. Không ghi gì vào CSDL (bảng tạm do_toc mất khi đóng phiên).
create function pg_temp.measure(q text, runs int default 5) returns table (ms_tb numeric, ms_max numeric) language plpgsql as $$
declare t0 timestamptz; d numeric; s numeric := 0; m numeric := 0;
begin
  execute q;  -- làm nóng
  for i in 1..runs loop
    t0 := clock_timestamp();
    execute q;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    s := s + d; m := greatest(m, d);
  end loop;
  return query select round(s / runs, 1), round(m, 1);
end $$;

select set_config('request.jwt.claims', json_build_object('sub',
         (select id from public.profiles where role = 'LEAD' and status = 'ACTIVE' order by created_at limit 1),
         'role', 'authenticated')::text, true);
set local role authenticated;

create temp table do_toc as select x.thao_tac, (pg_temp.measure(x.q)).* from (values
  ('Danh sách trang 1 (50 dòng, mới cập nhật)', $q$select public.task_search('{}')$q$),
  ('Lọc trạng thái + đơn vị',                  format($q$select public.task_search('{"status":["TODO","IN_PROGRESS"],"unit":["%s"]}')$q$, (select min(code) from public.units))),
  ('Lọc nhanh: đang mở, sắp theo hạn',         $q$select public.task_search('{"quick":"open","sort":"due_asc"}')$q$),
  ('Tìm 2 từ không dấu "phieu in"',            $q$select public.task_search('{"text":"phieu in"}')$q$),
  ('Tìm giữa từ "BHYT"',                       $q$select public.task_search('{"text":"bhyt"}')$q$),
  ('Tìm theo mã "DTP-1234"',                   $q$select public.task_search('{"text":"DTP-1234"}')$q$),
  ('Trang 50 (sâu)',                           $q$select public.task_search('{"page":50}')$q$),
  ('Chi tiết 1 task',                          $q$select public.task_detail((select id from public.tasks where legacy_ref = 'LOADTEST' order by id desc limit 1))$q$),
  -- Tuần 4
  ('Board (đang mở + hoàn thành 14 ngày)',     $q$select public.board_tasks('{}')$q$),
  ('Việc của tôi',                             $q$select public.my_work()$q$),
  ('Hàng chờ: chờ duyệt',                      $q$select public.task_search('{"quick":"myApproval"}')$q$),
  ('Hàng chờ: chờ xác nhận',                   $q$select public.task_search('{"quick":"myConfirm"}')$q$),
  ('Lọc nhanh: vượt ngưỡng',                   $q$select public.task_search('{"quick":"threshold"}')$q$),
  -- Tuần 5
  ('Dashboard tổng quan',                      $q$select public.report_dashboard('{}')$q$),
  ('Báo cáo thời gian xử lý (tháng này)',      $q$select public.report_time('{}')$q$),
  ('Xuất Excel danh sách (mọi task)',          $q$select public.task_search('{"export":true}')$q$),
  ('Chuông: 30 thông báo mới nhất',            $q$select public.my_notifications(30)$q$)
) as x(thao_tac, q);

-- Tuần 5 – việc chạy nền (quyền máy chủ). Nhắc ngưỡng chạy trong khối tự hoàn tác: không ghi thông báo thật.
reset role;
create function pg_temp.measure_rb(q text, runs int default 3) returns table (ms_tb numeric, ms_max numeric) language plpgsql as $$
declare t0 timestamptz; d numeric; s numeric := 0; m numeric := 0;
begin
  for i in 1..runs loop
    t0 := clock_timestamp();
    begin
      execute q;
      raise exception 'hoàn tác';
    exception when others then null;
    end;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    s := s + d; m := greatest(m, d);
  end loop;
  return query select round(s / runs, 1), round(m, 1);
end $$;
select * from do_toc union all select x.thao_tac, (pg_temp.measure_rb(x.q)).* from (values
  ('Email tổng hợp của 1 Team Lead',           format($q$select public._digest_for(%L)$q$, (select id from public.profiles where role = 'LEAD' and status = 'ACTIVE' order by created_at limit 1))),
  ('Nhắc ngưỡng / hạn mọi task (tự hoàn tác)', $q$select public.job_thresholds(true)$q$)
) as x(thao_tac, q);
