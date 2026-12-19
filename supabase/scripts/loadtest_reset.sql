-- Xóa sạch dữ liệu test tải (KHÔNG phải migration). Chạy trong SQL Editor trước go-live (Tuần 6), hoặc khi muốn sinh lại.
-- Xóa mọi task legacy_ref = 'LOADTEST', task thử quy trình (tiêu đề bắt đầu bằng [THỬ]) và mọi nháp đã xóa mềm (nhật ký, bình luận, lịch sử, bản ghi file đi theo;
-- file thật trên Google Drive giữ nguyên), 9 người *.loadtest@test.local,
-- rồi đặt lại bộ đếm mã task để task thật tiếp theo nối đúng số lớn nhất còn lại (không còn task nào thì về DTP-0001).

do $reset$
declare
  v_max int;
begin
  delete from public.notifications where task_id in (
    select id from public.tasks where legacy_ref = 'LOADTEST' or title like '[THỬ]%' or (is_deleted and status = 'DRAFT'));
  delete from public.tasks where legacy_ref = 'LOADTEST' or title like '[THỬ]%' or (is_deleted and status = 'DRAFT');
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
       (select count(*) from public.tasks where title like '[THỬ]%') as task_thu_con_lai,
       (select string_agg(id || ' ' || status, ', ') from public.tasks) as task_con_lai,
       (select count(*) from public.tasks) as tong_task_con_lai,
       (select count(*) from public.profiles where email like '%.loadtest@test.local') as nguoi_thu_con_lai,
       (select case when is_called then last_value + 1 else last_value end from public.task_no_seq) as so_task_tiep_theo;
