-- 0005: index (mục 4 kế hoạch tổng).

create index tasks_status_idx      on public.tasks (status) where not is_deleted;
create index tasks_assignee_idx    on public.tasks (assignee) where not is_deleted;
create index tasks_reporter_idx    on public.tasks (reporter) where not is_deleted;
create index tasks_tester_idx      on public.tasks (tester) where not is_deleted;
create index tasks_updated_idx     on public.tasks (updated_at desc);
create index tasks_due_idx         on public.tasks (due_date) where status <> 'DONE' and not is_deleted;
create index tasks_units_gin       on public.tasks using gin (unit_codes);
create index tasks_labels_gin      on public.tasks using gin (labels);
create index tasks_search_gin      on public.tasks using gin (search);
-- Tìm gần đúng theo tiêu đề không dấu (gõ thiếu chữ vẫn ra)
create index tasks_title_trgm      on public.tasks using gin (public.f_unaccent(title) extensions.gin_trgm_ops);
create index tasks_parent_idx      on public.tasks (parent_id) where parent_id is not null;

create index status_log_task_idx   on public.status_log (task_id, at);
create index status_log_at_idx     on public.status_log (at desc);
create index comments_task_idx     on public.comments (task_id, created_at);
create index history_task_idx      on public.history (task_id, at);
create index attachments_task_idx  on public.attachments (task_id);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;
create index notify_queue_pending_idx on public.notify_queue (created_at) where sent_at is null;
create index filters_owner_idx     on public.filters (owner);
create index feedback_status_idx   on public.feedback (status, created_at desc);
create index app_logs_at_idx       on public.app_logs (at desc);
create index invites_email_idx     on public.invites (lower(email));
