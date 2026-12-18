-- 0009: cấp quyền bảng rõ ràng cho vai trò authenticated / service_role.
-- Project Supabase mới không tự cấp quyền cho bảng tạo bằng SQL, nên phải GRANT tường minh.
-- Quyền bảng chỉ là "cửa ngoài"; từng dòng vẫn do RLS (0007) quyết định.
-- Bảng tạo ở migration sau: nhớ thêm GRANT tương ứng.

grant usage on schema public to authenticated, service_role;

-- Đọc: mọi bảng app (RLS lọc dòng)
grant select on all tables in schema public to authenticated;

-- Danh mục: Team Lead ghi (RLS chỉ cho LEAD)
grant insert, update, delete on public.statuses, public.transitions, public.units, public.task_types,
  public.task_modules, public.priorities, public.templates, public.holidays, public.config, public.sprints,
  public.invites, public.filters
  to authenticated;
grant insert, update on public.feedback to authenticated;

-- Cột tự tăng (identity) cho các bảng authenticated được INSERT
grant usage, select on all sequences in schema public to authenticated;
revoke usage, select on sequence public.task_no_seq from authenticated;

-- Edge Functions dùng service_role (bỏ qua RLS)
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
