-- Đính kèm ảnh / file (không bắt buộc) khi chuyển bước Kiểm tra OK / Kiểm tra chưa OK / Team Lead trả về DEV.
-- File vẫn tải lên Google Drive như mọi file của task (hàm drive-files), sau đó gắn vào bình luận của bước đó
-- để DEV thấy ngay ảnh lỗi cạnh lý do.

alter table public.attachments add column if not exists comment_id bigint references public.comments (id) on delete set null;
create index if not exists attachments_comment_idx on public.attachments (comment_id) where comment_id is not null;

-- Gắn các file vừa tải lên vào bình luận mới nhất của chính người đó trên task (bình luận do bước chuyển vừa tạo).
-- Chỉ gắn file của chính mình, chưa gắn, tải trong 30 phút gần đây; bình luận phải tạo trong 10 phút gần đây.
create or replace function public.attachment_link(p_task text, p_ids bigint[])
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public._require_active();
  v_me   uuid := auth.uid();
  v_c    bigint;
  v_n    int;
begin
  select c.id into v_c from public.comments c
   where c.task_id = p_task and c.author = v_me and not c.is_deleted and c.created_at > now() - interval '10 minutes'
   order by c.created_at desc, c.id desc limit 1;
  if v_c is null then
    perform public._fail('NOT_FOUND', 'Không tìm thấy ghi chú của bước vừa chuyển để gắn file.');
  end if;
  update public.attachments a set comment_id = v_c
   where a.id = any (p_ids) and a.task_id = p_task and a.by = v_me and a.comment_id is null
     and not a.is_deleted and a.at > now() - interval '30 minutes';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.attachment_link(text, bigint[]) from public, anon;
grant execute on function public.attachment_link(text, bigint[]) to authenticated;

-- task_detail: thêm comment_id cho từng file (để hiện file dưới bình luận / lý do trả về).
do $patch$
declare
  d   text := pg_get_functiondef('public.task_detail(text)'::regprocedure);
  old text := $o$'has_file', a.drive_file_id is not null,$o$;
begin
  if d like '%''comment_id'', a.comment_id%' then return; end if;
  if (length(d) - length(replace(d, old, ''))) / length(old) <> 1 then
    raise exception 'task_detail: không tìm thấy đúng 1 chỗ cần sửa';
  end if;
  execute replace(d, old, old || $n$ 'comment_id', a.comment_id,$n$);
end
$patch$;
