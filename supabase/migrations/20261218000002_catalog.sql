-- 0002: bảng danh mục (Team Lead sửa trên trang Admin). Tên cột giữ như sheet cũ.

create table public.statuses (
  code        text primary key,
  name        text not null,
  short_name  text not null,
  category    text not null check (category in ('APPROVAL', 'TODO', 'IN_PROGRESS', 'TESTING', 'VERIFY', 'DONE')),
  sort_order  int  not null unique,
  color       text not null,
  wip_limit   int  check (wip_limit is null or wip_limit > 0)
);
comment on table public.statuses is '9 trạng thái workflow (STATUS_SEED cũ)';

create table public.transitions (
  id               serial primary key,
  from_status      text not null references public.statuses (code),
  to_status        text not null references public.statuses (code),
  button_label     text not null,
  allowed_roles    public.app_role[] not null,
  conditions       text[] not null default '{}'
                   check (conditions <@ array['REPORTER', 'ASSIGNEE', 'TESTER', 'SELF_APPROVE']),
  require_comment  boolean not null default false,
  unique (from_status, to_status)
);
comment on table public.transitions is '12 bước chuyển trạng thái (TRANSITION_SEED cũ). REPORTER = người tạo; ASSIGNEE = DEV được giao; TESTER = người test/người tạo (Lead luôn được); SELF_APPROVE = BA được bật quyền tự duyệt';

create table public.units (
  code        text primary key,
  full_name   text not null,
  short_name  text not null,
  aliases     text[] not null default '{}',
  area        text,
  owner_id    uuid,            -- khóa ngoại tới profiles thêm ở 0003
  active      boolean not null default true
);
comment on column public.units.aliases is 'Các cách viết thực tế trong file Excel cũ, dùng cho tìm kiếm và chuyển dữ liệu';

create table public.task_types (
  code        text primary key,
  name        text not null,
  sort_order  int  not null default 0,
  active      boolean not null default true
);

create table public.task_modules (
  name        text primary key,
  sort_order  int  not null default 0,
  active      boolean not null default true
);

create table public.priorities (
  code        public.task_priority primary key,
  name        text not null,
  sort_order  int  not null
);

create table public.templates (
  id             bigint generated always as identity primary key,
  name           text not null,
  type           text references public.task_types (code),
  module         text references public.task_modules (name) on update cascade,
  rpt_code       text,
  units_applied  text[] not null default '{}',
  note           text
);

create table public.holidays (
  date  date primary key,
  name  text not null
);

create table public.config (
  key         text primary key,
  value       text not null default '',
  note        text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
create trigger config_touch before update on public.config
  for each row execute function public.touch_updated_at();

create table public.sprints (
  id          bigint generated always as identity primary key,
  name        text not null,
  start_date  date,
  end_date    date,
  goal        text,
  state       text not null default 'PLANNED' check (state in ('PLANNED', 'ACTIVE', 'CLOSED'))
);
