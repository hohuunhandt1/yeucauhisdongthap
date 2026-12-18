-- 0010: đăng nhập và quản lý thành viên (Tuần 2).
--   before_user_created : Auth Hook "Before User Created", chỉ cho tạo user khi email có lời mời còn hạn
--   activate_me         : người được mời kích hoạt tài khoản (INVITED → ACTIVE)
--   touch_last_login    : ghi lần đăng nhập gần nhất
--   my_auth_info        : trang Bảo mật biết mình đã có mật khẩu chưa, đang liên kết những cách nào
--   members_list        : trang Thành viên (chỉ Team Lead), kèm cách đăng nhập và lời mời
--   lead_update_member  : Team Lead đổi tên, vai trò, quyền tự duyệt
-- Mời / khóa / mở khóa cần quyền quản trị Supabase Auth nên nằm ở Edge Function admin-members.

-- ---------- Lời mời còn hiệu lực ----------
create or replace function public.valid_invite(p_email text)
returns public.invites
language sql
stable
security definer
set search_path = ''
as $$
  select i.* from public.invites i
  where lower(i.email) = lower(trim(p_email))
    and i.used_at is null and not i.revoked and i.expires_at > now()
  order by i.created_at desc
  limit 1
$$;
revoke execute on function public.valid_invite(text) from public, anon, authenticated;

-- ---------- Auth Hook: Before User Created ----------
-- Supabase gọi hàm này trước khi tạo bất kỳ user nào (mời, OTP, Google).
-- Trả {} để cho phép; trả {"error": {...}} để từ chối kèm thông báo.
create or replace function public.before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if v_email <> '' and (public.valid_invite(v_email)).id is not null then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Email này chưa được mời vào hệ thống. Hãy liên hệ Team Lead.'));
end;
$$;
revoke execute on function public.before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.before_user_created(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;

-- ---------- Kích hoạt tài khoản ----------
create or replace function public.activate_me(p_name text default null)
returns public.profiles
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me  public.profiles;
  v_inv public.invites;
  v_name text := nullif(left(trim(coalesce(p_name, '')), 100), '');
begin
  select * into v_me from public.profiles where id = auth.uid();
  if v_me.id is null then
    raise exception 'Tài khoản chưa được mời vào hệ thống.' using errcode = 'P0001', hint = 'NOT_INVITED';
  end if;
  if v_me.status = 'ACTIVE' then
    return v_me;
  end if;
  if v_me.status <> 'INVITED' then
    raise exception 'Tài khoản đã bị khóa hoặc lời mời đã bị thu hồi.' using errcode = 'P0001', hint = 'NOT_ALLOWED';
  end if;

  v_inv := public.valid_invite(v_me.email);
  if v_inv.id is null then
    raise exception 'Lời mời đã hết hạn. Hãy nhờ Team Lead gửi lại lời mời.' using errcode = 'P0001', hint = 'INVITE_EXPIRED';
  end if;

  update public.invites set used_at = now() where id = v_inv.id;
  update public.profiles
     set status = 'ACTIVE', joined_at = now(), last_login_at = now(), name = coalesce(v_name, name)
   where id = v_me.id
  returning * into v_me;
  return v_me;
end;
$$;

-- ---------- Lần đăng nhập gần nhất ----------
create or replace function public.touch_last_login()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.profiles set last_login_at = now() where id = auth.uid() and status = 'ACTIVE'
$$;

-- ---------- Thông tin đăng nhập của chính mình (trang Bảo mật) ----------
create or replace function public.my_auth_info()
returns table (has_password boolean, providers text[], last_sign_in_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(u.encrypted_password, '') <> '',
         coalesce((select array_agg(distinct i.provider order by i.provider) from auth.identities i where i.user_id = u.id), '{}'),
         u.last_sign_in_at
  from auth.users u
  where u.id = auth.uid()
$$;

-- ---------- Danh sách thành viên cho Team Lead ----------
create or replace function public.members_list()
returns table (
  id uuid, email text, name text, avatar_url text, role public.app_role, status public.user_status,
  can_self_approve boolean, invited_at timestamptz, joined_at timestamptz, last_login_at timestamptz,
  has_password boolean, providers text[], invite_expires_at timestamptz, invite_expired boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_lead() then
    raise exception 'Chỉ Team Lead xem được danh sách này.' using errcode = '42501';
  end if;
  return query
  select p.id, p.email, p.name, p.avatar_url, p.role, p.status, p.can_self_approve,
         p.invited_at, p.joined_at, coalesce(u.last_sign_in_at, p.last_login_at),
         coalesce(u.encrypted_password, '') <> '',
         coalesce((select array_agg(distinct i.provider order by i.provider) from auth.identities i where i.user_id = p.id), '{}'),
         inv.expires_at,
         case when p.status = 'INVITED' then inv.id is null or inv.expires_at <= now() else false end
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join lateral (
    select i.id, i.expires_at from public.invites i
    where lower(i.email) = lower(p.email) and i.used_at is null and not i.revoked
    order by i.created_at desc limit 1
  ) inv on true
  order by case p.status when 'ACTIVE' then 0 when 'INVITED' then 1 when 'LOCKED' then 2 else 3 end, p.name;
end;
$$;

-- ---------- Team Lead sửa thành viên ----------
create or replace function public.lead_update_member(
  p_id uuid, p_name text, p_role public.app_role, p_can_self_approve boolean
)
returns public.profiles
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.profiles;
  v_name text := nullif(left(trim(coalesce(p_name, '')), 100), '');
begin
  if not public.is_lead() then
    raise exception 'Chỉ Team Lead sửa được thành viên.' using errcode = '42501';
  end if;
  select * into v_row from public.profiles where id = p_id;
  if v_row.id is null then
    raise exception 'Không tìm thấy thành viên.' using errcode = 'P0001', hint = 'NOT_FOUND';
  end if;
  if p_id = auth.uid() and p_role is distinct from v_row.role then
    raise exception 'Bạn không thể tự đổi vai trò của chính mình.' using errcode = 'P0001', hint = 'FORBIDDEN';
  end if;
  update public.profiles
     set name = coalesce(v_name, name), role = p_role, can_self_approve = coalesce(p_can_self_approve, can_self_approve)
   where id = p_id
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------- Quyền gọi hàm ----------
revoke execute on function public.activate_me(text), public.touch_last_login(), public.my_auth_info(),
  public.members_list(), public.lead_update_member(uuid, text, public.app_role, boolean)
  from public, anon;
grant execute on function public.activate_me(text), public.touch_last_login(), public.my_auth_info(),
  public.members_list(), public.lead_update_member(uuid, text, public.app_role, boolean)
  to authenticated;
