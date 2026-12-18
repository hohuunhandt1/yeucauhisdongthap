-- Test Tuần 2: hook chặn người lạ, kích hoạt lời mời, hàm cho Team Lead.
-- Chạy trong SQL Editor. Giống Tuần 1: kết thúc bằng `raise exception` để tự hoàn tác,
-- kết quả hiện ở ô thông báo: "KẾT QUẢ TEST TUẦN 2: n/n ĐẠT" (hoặc liệt kê các ca sai).

do $test$
declare
  total  int := 0;
  passed int := 0;
  fails  text[] := '{}';
  j      jsonb;
  p      public.profiles;
  n      bigint;
  b      boolean;
  msg    text;
  u_lead uuid := 'b0000000-0000-0000-0000-000000000001';
  u_ba   uuid := 'b0000000-0000-0000-0000-000000000002';
  u_inv  uuid := 'b0000000-0000-0000-0000-000000000003';
  u_old  uuid := 'b0000000-0000-0000-0000-000000000004';
  u_lock uuid := 'b0000000-0000-0000-0000-000000000005';
begin
  insert into auth.users (id, email, aud, role) values
    (u_lead, 't2lead@test.local', 'authenticated', 'authenticated'),
    (u_ba,   't2ba@test.local',   'authenticated', 'authenticated'),
    (u_inv,  't2inv@test.local',  'authenticated', 'authenticated'),
    (u_old,  't2old@test.local',  'authenticated', 'authenticated'),
    (u_lock, 't2lock@test.local', 'authenticated', 'authenticated');
  insert into public.profiles (id, email, name, role, status) values
    (u_lead, 't2lead@test.local', 'Lead T2',  'LEAD', 'ACTIVE'),
    (u_ba,   't2ba@test.local',   'BA T2',    'BA',   'ACTIVE'),
    (u_inv,  't2inv@test.local',  'Mới mời',  'DEV',  'INVITED'),
    (u_old,  't2old@test.local',  'Mời cũ',   'DEV',  'INVITED'),
    (u_lock, 't2lock@test.local', 'Bị khóa',  'BA',   'LOCKED');
  insert into public.invites (email, name, role, expires_at, used_at, revoked) values
    ('t2inv@test.local',    'Mới mời', 'DEV', now() + interval '7 days', null, false),
    ('T2New@Test.Local',    'Sắp tạo', 'BA',  now() + interval '7 days', null, false),
    ('t2old@test.local',    'Mời cũ',  'DEV', now() - interval '1 day',  null, false),
    ('t2revoked@test.local','Thu hồi', 'BA',  now() + interval '7 days', null, true),
    ('t2used@test.local',   'Đã dùng', 'BA',  now() + interval '7 days', now(), false);

  -- ===== 1. Hook chặn người lạ =====
  total := total + 1;
  if public.before_user_created('{"user":{"email":"t2new@test.local"}}') = '{}'::jsonb
     and public.before_user_created('{"user":{"email":"  T2NEW@test.local "}}') = '{}'::jsonb
  then passed := passed + 1; else fails := fails || 'Hook cho email có lời mời (không phân biệt hoa thường)'; end if;

  total := total + 1;
  j := public.before_user_created('{"user":{"email":"nguoila@gmail.com"}}');
  if (j -> 'error' ->> 'http_code')::int = 403 and j -> 'error' ->> 'message' like '%chưa được mời%'
  then passed := passed + 1; else fails := fails || format('Hook chặn Gmail lạ (ra %s)', j); end if;

  total := total + 1;
  if public.before_user_created('{"user":{"email":"t2old@test.local"}}') ? 'error'
     and public.before_user_created('{"user":{"email":"t2revoked@test.local"}}') ? 'error'
     and public.before_user_created('{"user":{"email":"t2used@test.local"}}') ? 'error'
     and public.before_user_created('{"user":{}}') ? 'error'
  then passed := passed + 1; else fails := fails || 'Hook chặn lời mời hết hạn / thu hồi / đã dùng / thiếu email'; end if;

  -- ===== 2. Kích hoạt =====
  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_inv, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  p := public.activate_me('  Nguyễn Văn Mới  ');
  execute 'reset role';
  if p.status = 'ACTIVE' and p.name = 'Nguyễn Văn Mới' and p.joined_at is not null
     and (select used_at is not null from public.invites where email = 't2inv@test.local')
  then passed := passed + 1; else fails := fails || format('Kích hoạt lời mời còn hạn (ra %s / %s)', p.status, p.name); end if;

  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_inv, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  p := public.activate_me(null);
  execute 'reset role';
  if p.status = 'ACTIVE' and p.name = 'Nguyễn Văn Mới' then passed := passed + 1;
  else fails := fails || 'Kích hoạt lần 2 không đổi gì'; end if;

  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_old, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    p := public.activate_me(null);
    execute 'reset role';
    fails := fails || 'Lời mời hết hạn lẽ ra không kích hoạt được';
  exception when others then
    get stacked diagnostics msg = pg_exception_hint;
    execute 'reset role';
    if msg = 'INVITE_EXPIRED' and (select status from public.profiles where id = u_old) = 'INVITED'
    then passed := passed + 1; else fails := fails || format('Lời mời hết hạn báo sai mã (%s)', msg); end if;
  end;

  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_lock, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    p := public.activate_me(null);
    execute 'reset role';
    fails := fails || 'Tài khoản bị khóa lẽ ra không kích hoạt được';
  exception when others then
    get stacked diagnostics msg = pg_exception_hint;
    execute 'reset role';
    if msg = 'NOT_ALLOWED' then passed := passed + 1; else fails := fails || format('Khóa báo sai mã (%s)', msg); end if;
  end;

  -- ===== 3. Hàm cho Team Lead =====
  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_lead, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.members_list() m where m.email like 't2%@test.local';
  select m.invite_expired into b from public.members_list() m where m.email = 't2old@test.local';
  execute 'reset role';
  if n = 5 and b then passed := passed + 1; else fails := fails || format('Team Lead xem danh sách (%s người, hết hạn=%s)', n, b); end if;

  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_ba, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    select count(*) into n from public.members_list();
    execute 'reset role';
    fails := fails || 'BA lẽ ra không gọi được members_list';
  exception when insufficient_privilege then
    execute 'reset role';
    passed := passed + 1;
  end;

  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_lead, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  p := public.lead_update_member(u_ba, 'BA T2 mới', 'DEV', true);
  execute 'reset role';
  if p.role = 'DEV' and p.name = 'BA T2 mới' and p.can_self_approve then passed := passed + 1;
  else fails := fails || 'Team Lead đổi vai trò / tên / quyền tự duyệt'; end if;

  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_lead, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    p := public.lead_update_member(u_lead, 'Lead T2', 'BA', true);
    execute 'reset role';
    fails := fails || 'Team Lead tự hạ vai trò mình lẽ ra bị chặn';
  exception when others then
    get stacked diagnostics msg = pg_exception_hint;
    execute 'reset role';
    if msg = 'FORBIDDEN' then passed := passed + 1; else fails := fails || format('Tự đổi vai trò báo sai mã (%s)', msg); end if;
  end;

  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_inv, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    p := public.lead_update_member(u_inv, 'tự nâng', 'LEAD', true);   -- DEV vừa kích hoạt
    execute 'reset role';
    fails := fails || 'DEV lẽ ra không gọi được lead_update_member';
  exception when insufficient_privilege then
    execute 'reset role';
    passed := passed + 1;
  end;

  -- ===== 4. Hàm của bản thân =====
  total := total + 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_ba, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.touch_last_login();
  select (has_password = false and providers = '{}') into b from public.my_auth_info();
  execute 'reset role';
  if b and (select last_login_at is not null from public.profiles where id = u_ba)
  then passed := passed + 1; else fails := fails || 'touch_last_login / my_auth_info'; end if;

  -- ===== 5. Quyền gọi hàm =====
  total := total + 1;
  begin
    execute 'set local role anon';
    p := public.activate_me(null);
    execute 'reset role';
    fails := fails || 'anon lẽ ra không gọi được activate_me';
  exception when insufficient_privilege then
    execute 'reset role';
    passed := passed + 1;
  end;

  total := total + 1;
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u_ba, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    j := public.before_user_created('{"user":{"email":"x@test.local"}}');
    execute 'reset role';
    fails := fails || 'Người dùng lẽ ra không gọi được hàm hook';
  exception when insufficient_privilege then
    execute 'reset role';
    passed := passed + 1;
  end;

  total := total + 1;
  if has_function_privilege('supabase_auth_admin', 'public.before_user_created(jsonb)', 'execute')
  then passed := passed + 1; else fails := fails || 'supabase_auth_admin phải gọi được hàm hook'; end if;

  raise exception using
    message = format('KẾT QUẢ TEST TUẦN 2: %s/%s ĐẠT%s', passed, total,
                     case when cardinality(fails) = 0 then '' else ' — SAI: ' || array_to_string(fails, ' | ') end),
    hint = 'Đây là cách báo kết quả (raise để tự hoàn tác dữ liệu test), không phải lỗi CSDL.';
end
$test$;
