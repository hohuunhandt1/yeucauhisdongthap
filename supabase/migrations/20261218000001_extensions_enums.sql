-- 0001: tiện ích mở rộng và kiểu liệt kê dùng chung.

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create type public.app_role as enum ('LEAD', 'BA', 'DEV');
create type public.user_status as enum ('INVITED', 'ACTIVE', 'LOCKED', 'REVOKED');
create type public.task_priority as enum ('URGENT', 'HIGH', 'MEDIUM', 'LOW');

-- Bỏ dấu tiếng Việt (kể cả đ/Đ), dạng IMMUTABLE để dùng trong cột sinh tự động và index.
create or replace function public.f_unaccent(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(replace(replace(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, '')), 'đ', 'd'), 'Đ', 'd'))
$$;

-- Tự cập nhật cột updated_at khi sửa dòng.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
