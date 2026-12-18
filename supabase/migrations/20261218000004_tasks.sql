-- 0004: task và các bảng nghiệp vụ đi kèm. Tên cột giữ như sheet Tasks cũ (thêm `expectation`).

create sequence public.task_no_seq start 1;

-- Mã task DTP-0001…: tiền tố lấy từ config TASK_PREFIX (mặc định DTP), số tối thiểu 4 chữ số.
create or replace function public.next_task_id()
returns text
language sql
volatile
set search_path = ''
as $$
  select coalesce(nullif((select value from public.config where key = 'TASK_PREFIX'), ''), 'DTP')
         || '-' || lpad(nextval('public.task_no_seq')::text, 4, '0')
$$;

create table public.tasks (
  id               text primary key default public.next_task_id(),
  title            text not null check (length(trim(title)) > 0),
  description      text not null default '',   -- "Tình huống phát sinh"
  expectation      text not null default '',   -- "Mong muốn"
  type             text not null default 'OTHER' references public.task_types (code),
  module           text references public.task_modules (name) on update cascade,
  unit_codes       text[] not null default '{}',
  priority         public.task_priority not null default 'MEDIUM',
  status           text not null default 'DRAFT' references public.statuses (code),
  reporter         uuid not null references public.profiles (id),
  assignee         uuid references public.profiles (id),
  tester           uuid references public.profiles (id),
  approval_mode    text check (approval_mode in ('LEAD', 'SELF')),
  approver         uuid references public.profiles (id),
  return_reason    text not null default '',
  return_count     int not null default 0,
  reopen_count     int not null default 0,
  parent_id        text references public.tasks (id),
  template_id      bigint references public.templates (id) on delete set null,
  menu_path        text not null default '',
  rpt_code         text not null default '',
  due_date         date,
  sprint_id        bigint references public.sprints (id) on delete set null,
  labels           text[] not null default '{}',
  links            jsonb not null default '[]',
  created_at       timestamptz not null default now(),
  submitted_at     timestamptz,
  approved_at      timestamptz,
  started_at       timestamptz,
  dev_done_at      timestamptz,
  test_ok_at       timestamptz,
  confirmed_at     timestamptz,
  confirmed_by     uuid references public.profiles (id),
  dev_hours        numeric(10, 2) not null default 0,
  ba_test_hours    numeric(10, 2) not null default 0,
  lead_wait_hours  numeric(10, 2) not null default 0,
  total_hours      numeric(10, 2) not null default 0,
  alerted          text[] not null default '{}',  -- các cảnh báo đã nhắc (mỗi lần vượt ngưỡng chỉ nhắc 1 lần)
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.profiles (id),
  version          int not null default 1,
  is_deleted       boolean not null default false,
  legacy_ref       text,
  -- Tìm kiếm toàn văn không dấu: mã, tiêu đề, nội dung, RPT code, đường dẫn menu
  search           tsvector generated always as (
                     to_tsvector('simple', public.f_unaccent(
                       id || ' ' || title || ' ' || description || ' ' || expectation || ' ' || rpt_code || ' ' || menu_path))
                   ) stored
);
comment on table public.tasks is 'Không UPDATE thẳng: mọi thay đổi đi qua hàm SQL (Tuần 3–4) để kiểm tra quyền và ghi history/status_log';

alter table public.notifications
  add constraint notifications_task_fk foreign key (task_id) references public.tasks (id) on delete cascade;

create table public.status_log (
  id                      bigint generated always as identity primary key,
  task_id                 text not null references public.tasks (id) on delete cascade,
  from_status             text references public.statuses (code),
  to_status               text not null references public.statuses (code),
  by                      uuid references public.profiles (id),
  at                      timestamptz not null default now(),
  actor_role              public.app_role,
  assignee_at_time        uuid references public.profiles (id),
  duration_in_from_hours  numeric(10, 2) not null default 0,
  note                    text not null default ''
);

create table public.comments (
  id          bigint generated always as identity primary key,
  task_id     text not null references public.tasks (id) on delete cascade,
  author      uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  body        text not null,
  kind        text not null default 'COMMENT' check (kind in ('COMMENT', 'RETURN', 'SYSTEM', 'LEGACY')),
  mentions    uuid[] not null default '{}',
  is_deleted  boolean not null default false
);

create table public.history (
  id         bigint generated always as identity primary key,
  task_id    text not null references public.tasks (id) on delete cascade,
  field      text not null,
  old_value  text,
  new_value  text,
  by         uuid references public.profiles (id),
  at         timestamptz not null default now()
);

create table public.attachments (
  id            bigint generated always as identity primary key,
  task_id       text not null references public.tasks (id) on delete cascade,
  storage_path  text,          -- task_id/uuid-tênfile trong bucket riêng tư "attachments"
  external_url  text,          -- link ngoài (file cũ trên Drive)
  name          text not null,
  mime          text,
  size_bytes    bigint,
  by            uuid references public.profiles (id),
  at            timestamptz not null default now(),
  is_deleted    boolean not null default false,
  check (storage_path is not null or external_url is not null)
);

create table public.filters (
  id          bigint generated always as identity primary key,
  owner       uuid not null references public.profiles (id) on delete cascade,
  name        text not null,
  json_query  jsonb not null default '{}',
  shared      boolean not null default false
);

create table public.feedback (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  user_id      uuid references public.profiles (id) on delete set null,
  email        text,
  role         public.app_role,
  kind         text not null check (kind in ('BUG', 'IDEA', 'QUESTION')),
  page         text,
  task_id      text references public.tasks (id) on delete set null,
  body         text not null,
  client_info  text,
  status       text not null default 'NEW' check (status in ('NEW', 'DOING', 'DONE', 'WONTFIX')),
  reply        text,
  replied_by   uuid references public.profiles (id),
  replied_at   timestamptz
);

create table public.notify_queue (
  id          bigint generated always as identity primary key,
  to_user     uuid references public.profiles (id) on delete cascade,
  to_email    text,
  channel     text not null check (channel in ('EMAIL', 'TELEGRAM', 'INAPP')),
  event       text not null,
  task_id     text references public.tasks (id) on delete cascade,
  payload     jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  retry       int not null default 0,
  error       text
);

create table public.app_logs (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  level    text not null default 'ERROR' check (level in ('INFO', 'WARN', 'ERROR')),
  action   text,
  user_id  uuid,
  message  text,
  stack    text
);
