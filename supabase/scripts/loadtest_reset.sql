-- Xóa sạch dữ liệu test tải (KHÔNG phải migration). Chạy trong SQL Editor trước go-live (Tuần 6), hoặc khi muốn sinh lại.
-- Xóa mọi task legacy_ref = 'LOADTEST' (nhật ký, bình luận, lịch sử, file đi theo), 9 người *.loadtest@test.local,
-- rồi đặt lại bộ đếm mã task để task thật tiếp theo nối đúng số lớn nhất còn lại (không còn task nào thì về DTP-0001).

do $reset$
declare
  v_max int;
begin
  delete from public.notifications where task_id in (select id from public.tasks where legacy_ref = 'LOADTEST');
  delete from public.tasks where legacy_ref = 'LOADTEST';
  delete from auth.users where email like '%.loadtest@test.local';   -- hồ sơ (profiles) xóa theo

  select max((regexp_match(id, '(\d+)$'))[1]::int) into v_max from public.tasks;
  if v_max is null then
    perform setval('public.task_no_seq', 1, false);
  else
    perform setval('public.task_no_seq', v_max, true);
  end if;
end
$reset$;

select (select count(*) from public.tasks where legacy_ref = 'LOADTEST') as task_test_con_lai,
       (select count(*) from public.profiles where email like '%.loadtest@test.local') as nguoi_thu_con_lai,
       (select case when is_called then last_value + 1 else last_value end from public.task_no_seq) as so_task_tiep_theo;
