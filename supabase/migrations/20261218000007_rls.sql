-- 0007: phân quyền theo dòng (RLS) – thay canView/canEdit của bản cũ.
-- Nguyên tắc:
--   * Người chưa đăng nhập (anon) không thấy gì.
--   * Người không ở trạng thái ACTIVE (đã mời chưa kích hoạt, bị khóa, bị thu hồi) không thấy gì.
--   * Không ai INSERT/UPDATE/DELETE thẳng tasks, status_log, history, comments, attachments:
--     từ Tuần 3 mọi thay đổi đi qua hàm SQL SECURITY DEFINER (kiểm tra quyền + ghi nhật ký).

-- ---------- Hàm trợ giúp (SECURITY DEFINER để đọc profiles mà không vướng RLS) ----------
create or replace function public.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.status = 'ACTIVE'
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'ACTIVE')
$$;

create or replace function public.is_lead()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.my_role() = 'LEAD', false)
$$;

revoke execute on function public.my_role(), public.is_active_user(), public.is_lead() from public, anon;
grant execute on function public.my_role(), public.is_active_user(), public.is_lead() to authenticated;

-- ---------- Bật RLS cho mọi bảng ----------
alter table public.statuses       enable row level security;
alter table public.transitions    enable row level security;
alter table public.units          enable row level security;
alter table public.task_types     enable row level security;
alter table public.task_modules   enable row level security;
alter table public.priorities     enable row level security;
alter table public.templates      enable row level security;
alter table public.holidays       enable row level security;
alter table public.config         enable row level security;
alter table public.sprints        enable row level security;
alter table public.profiles       enable row level security;
alter table public.invites        enable row level security;
alter table public.notifications  enable row level security;
alter table public.tasks          enable row level security;
alter table public.status_log     enable row level security;
alter table public.comments       enable row level security;
alter table public.history        enable row level security;
alter table public.attachments    enable row level security;
alter table public.filters        enable row level security;
alter table public.feedback       enable row level security;
alter table public.notify_queue   enable row level security;
alter table public.app_logs       enable row level security;

-- ---------- Danh mục: mọi thành viên ACTIVE đọc; chỉ Team Lead sửa ----------
do $$
declare
  t text;
begin
  foreach t in array array['statuses', 'transitions', 'units', 'task_types', 'task_modules', 'priorities',
                           'templates', 'holidays', 'config', 'sprints']
  loop
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using ((select public.is_active_user()))', t);
    execute format('create policy %1$s_lead_insert on public.%1$I for insert to authenticated with check ((select public.is_lead()))', t);
    execute format('create policy %1$s_lead_update on public.%1$I for update to authenticated using ((select public.is_lead())) with check ((select public.is_lead()))', t);
    execute format('create policy %1$s_lead_delete on public.%1$I for delete to authenticated using ((select public.is_lead()))', t);
  end loop;
end
$$;

-- ---------- Người dùng ----------
-- Thành viên ACTIVE thấy danh sách thành viên (để hiện tên, chọn DEV/BA). Người chưa kích hoạt chỉ thấy chính mình.
create policy profiles_read on public.profiles for select to authenticated
  using ((select public.is_active_user()) or id = (select auth.uid()));
-- Tự sửa hồ sơ của mình, chỉ các cột cài đặt cá nhân (vai trò/trạng thái/quyền tự duyệt do Team Lead đổi qua hàm SQL).
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (name, avatar_url, notify_email, notify_telegram, notify_events, digest_hour, notify_email_instant, theme)
  on public.profiles to authenticated;

create policy invites_lead on public.invites for all to authenticated
  using ((select public.is_lead())) with check ((select public.is_lead()));

create policy notifications_own_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active_user()));
create policy notifications_own_mark on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------- Task: quyền xem theo vai trò (giống TaskService.canView) ----------
--   LEAD: mọi task, trừ Nháp của người khác.
--   BA:   task từ "Đã duyệt" trở đi, cộng task mình tạo hoặc mình là người test.
--   DEV:  task từ "Đã duyệt" trở đi, cộng Bug nội bộ mình tạo.
create policy tasks_read on public.tasks for select to authenticated
using (
  not is_deleted
  and case (select public.my_role())
    when 'LEAD' then status <> 'DRAFT' or reporter = (select auth.uid())
    when 'BA'   then status not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO')
                     or reporter = (select auth.uid()) or tester = (select auth.uid())
    when 'DEV'  then status not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO')
                     or (type = 'BUG' and reporter = (select auth.uid()))
    else false
  end
);
revoke insert, update, delete on public.tasks from anon, authenticated;

-- Bảng con: thấy khi thấy task cha (truy vấn con chạy dưới RLS của tasks).
create policy status_log_read on public.status_log for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id));
create policy comments_read on public.comments for select to authenticated
  using (not is_deleted and exists (select 1 from public.tasks t where t.id = task_id));
create policy history_read on public.history for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id));
create policy attachments_read on public.attachments for select to authenticated
  using (not is_deleted and exists (select 1 from public.tasks t where t.id = task_id));
revoke insert, update, delete on public.status_log, public.comments, public.history, public.attachments from anon, authenticated;

-- ---------- Bộ lọc đã lưu: của mình + bộ lọc dùng chung ----------
create policy filters_read on public.filters for select to authenticated
  using ((select public.is_active_user()) and (owner = (select auth.uid()) or shared));
create policy filters_insert on public.filters for insert to authenticated
  with check ((select public.is_active_user()) and owner = (select auth.uid()));
create policy filters_update on public.filters for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy filters_delete on public.filters for delete to authenticated
  using (owner = (select auth.uid()) or (select public.is_lead()));

-- ---------- Góp ý: gửi của mình, xem của mình; Team Lead xem và trả lời tất cả ----------
create policy feedback_insert on public.feedback for insert to authenticated
  with check ((select public.is_active_user()) and user_id = (select auth.uid()));
create policy feedback_read on public.feedback for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_lead()));
create policy feedback_lead_update on public.feedback for update to authenticated
  using ((select public.is_lead())) with check ((select public.is_lead()));

-- ---------- Hàng đợi thông báo, nhật ký lỗi: chỉ Team Lead xem; ghi bởi hàm / Edge Function ----------
create policy notify_queue_lead_read on public.notify_queue for select to authenticated using ((select public.is_lead()));
create policy app_logs_lead_read on public.app_logs for select to authenticated using ((select public.is_lead()));
revoke insert, update, delete on public.notify_queue, public.app_logs from anon, authenticated;

-- anon (chưa đăng nhập) không được gì trên mọi bảng app
revoke all on all tables in schema public from anon;
revoke usage, select on all sequences in schema public from anon;

-- Hàm giờ làm việc: chỉ người đã đăng nhập gọi
revoke execute on function public.work_hours(timestamptz, timestamptz), public.add_work_days(timestamptz, int),
  public.work_days_until(date, timestamptz), public.hours_per_day(), public.is_work_day(date), public.work_days(),
  public.work_windows(), public.next_task_id() from public, anon;
grant execute on function public.work_hours(timestamptz, timestamptz), public.add_work_days(timestamptz, int),
  public.work_days_until(date, timestamptz), public.hours_per_day(), public.is_work_day(date), public.work_days(),
  public.work_windows() to authenticated;
