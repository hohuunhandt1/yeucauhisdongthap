-- Tuần 2 (bổ sung): người được mời chưa bấm link trong thư mời vẫn xin được mã OTP.
-- Lý do: tài khoản tạo bằng thư mời chưa "xác nhận email"; khi xin mã, Supabase coi đó là đăng ký mới
-- và chặn (đã tắt đăng ký tự do) → không có thư nào được gửi.
-- Cách sửa: trang đăng nhập gọi hàm này rồi xin mã lại. Hàm chỉ đánh dấu email đã xác nhận khi
-- email có lời mời còn hạn và hồ sơ đang ở trạng thái Đã mời. Không trả gì, nên không lộ ai là thành viên.
-- Việc đánh dấu không cho ai đăng nhập: vẫn phải có mã gửi tới đúng hộp thư đó.

create or replace function public.confirm_invited(p_email text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (public.valid_invite(p_email)).id is null then
    return;
  end if;
  update auth.users u
     set email_confirmed_at = now()
   where lower(u.email) = lower(trim(p_email))
     and u.email_confirmed_at is null
     and exists (select 1 from public.profiles p where p.id = u.id and p.status = 'INVITED');
end;
$$;

revoke execute on function public.confirm_invited(text) from public;
grant execute on function public.confirm_invited(text) to anon, authenticated;
