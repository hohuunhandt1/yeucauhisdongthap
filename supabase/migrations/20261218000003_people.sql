-- 0003: người dùng, lời mời, thông báo trong app.
-- Mật khẩu và liên kết Google nằm trong auth.users / auth.identities của Supabase, không lưu ở đây.

create table public.profiles (
  id                    uuid primary key references auth.users (id) on delete cascade,
  email                 text not null unique,
  name                  text not null default '',
  avatar_url            text,
  role                  public.app_role not null default 'BA',
  status                public.user_status not null default 'INVITED',
  can_self_approve      boolean not null default false,
  invited_by            uuid references public.profiles (id),
  invited_at            timestamptz,
  joined_at             timestamptz,
  last_login_at         timestamptz,
  notify_email          boolean not null default true,
  notify_telegram       boolean not null default false,
  telegram_chat_id      text,
  notify_events         text[],          -- null = nhận tất cả; '{NONE}' = không nhận gì
  digest_hour           int not null default 8 check (digest_hour between 0 and 23),
  notify_email_instant  boolean not null default true,
  theme                 text not null default 'system' check (theme in ('light', 'dark', 'system')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

alter table public.units
  add constraint units_owner_fk foreign key (owner_id) references public.profiles (id) on delete set null;
alter table public.config
  add constraint config_updated_by_fk foreign key (updated_by) references public.profiles (id) on delete set null;

create table public.invites (
  id          bigint generated always as identity primary key,
  email       text not null,
  name        text not null default '',
  role        public.app_role not null,
  invited_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  revoked     boolean not null default false
);

create table public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  task_id     text,                       -- khóa ngoại thêm ở 0004
  event       text not null,
  text        text not null,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
