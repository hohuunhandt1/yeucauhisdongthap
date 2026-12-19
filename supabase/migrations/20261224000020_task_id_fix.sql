-- Sửa mã task từ số 10.000 trở đi: lpad(n, 4, '0') CẮT chuỗi dài hơn 4 ký tự, nên số 10000 thành "DTP-1000"
-- (trùng task cũ, lỗi khóa chính). Nay: dưới 10.000 vẫn đệm đủ 4 chữ số (DTP-0042), từ 10.000 giữ nguyên số (DTP-10000).
-- Phát hiện khi nạp 20.000 task thử tải (Tuần 5).
create or replace function public.next_task_id()
returns text
language sql
volatile
set search_path = ''
as $$
  select coalesce(nullif((select value from public.config where key = 'TASK_PREFIX'), ''), 'DTP')
         || '-' || (select case when length(n) < 4 then lpad(n, 4, '0') else n end
                      from (select nextval('public.task_no_seq')::text as n) s)
$$;
