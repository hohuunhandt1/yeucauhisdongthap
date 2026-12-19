-- 0012 (Tuần 3): tạo / sửa / xóa nháp / tìm kiếm / chi tiết task, bình luận, file đính kèm trên Google Drive.
-- Chuyển từ TaskService.gs (canView/canEdit/canDelete/canAttach, create/update/remove/list/get)
-- và WorkflowService.gs (addComment/removeComment).
-- Nguyên tắc: không ai ghi thẳng bảng task; hàm ghi là SECURITY DEFINER, tự kiểm tra quyền rồi ghi history.
-- Lỗi nghiệp vụ: errcode P0001, HINT = VALIDATION | FORBIDDEN | NOT_FOUND | CONFLICT, MESSAGE tiếng Việt.

-- ---------- Cấu hình, bảng phụ ----------
update public.config set value = '10' where key = 'MAX_UPLOAD_MB' and value = '5';

-- File đính kèm lưu trên Google Drive: thêm mã file Drive.
alter table public.attachments add column if not exists drive_file_id text;
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.attachments'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%storage_path%external_url%'
  loop
    execute format('alter table public.attachments drop constraint %I', c);
  end loop;
end $$;
alter table public.attachments add constraint attachments_location_chk
  check (drive_file_id is not null or storage_path is not null or external_url is not null);
create unique index if not exists attachments_drive_file_uq on public.attachments (drive_file_id) where drive_file_id is not null;

-- Kết nối Google Drive (1 dòng). Chỉ máy chủ (service_role trong Edge Function) đọc / ghi; không ai khác thấy token.
create table if not exists public.drive_auth (
  id                int primary key default 1 check (id = 1),
  account_email     text,
  refresh_token     text,
  access_token      text,
  access_expires_at timestamptz,
  folder_id         text,
  connected_by      uuid references public.profiles (id) on delete set null,
  connected_at      timestamptz,
  pending_state     text,          -- chống giả mạo khi Google gọi lại (OAuth state), hết hạn sau 10 phút
  pending_by        uuid,
  pending_return    text,
  pending_at        timestamptz
);
alter table public.drive_auth enable row level security;
revoke all on public.drive_auth from anon, authenticated;
grant all on public.drive_auth to service_role;

-- Bộ lọc đã lưu: chỉ Team Lead được chia sẻ cho cả nhóm (quyết định 3).
drop policy if exists filters_insert on public.filters;
drop policy if exists filters_update on public.filters;
create policy filters_insert on public.filters for insert to authenticated
  with check ((select public.is_active_user()) and owner = (select auth.uid()) and (not shared or (select public.is_lead())));
create policy filters_update on public.filters for update to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()) and (not shared or (select public.is_lead())));

-- ---------- Quyền theo task (giống TaskService.gs) ----------
-- Người p_uid có xem được task t không (cùng luật với policy tasks_read).
create or replace function public.task_visible_for(t public.tasks, p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select not t.is_deleted and case p.role
      when 'LEAD' then t.status <> 'DRAFT' or t.reporter = p.id
      when 'BA'   then t.status not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO') or t.reporter = p.id or t.tester = p.id
      when 'DEV'  then t.status not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO') or (t.type = 'BUG' and t.reporter = p.id)
      else false end
    from public.profiles p where p.id = p_uid and p.status = 'ACTIVE'), false)
$$;

-- Quyền của người đang đăng nhập trên task: {view, edit, delete, attach, comment}.
create or replace function public.task_perms(t public.tasks)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public.my_role();
  v_me   uuid := auth.uid();
  v_view boolean := public.task_visible_for(t, v_me);
  v_edit boolean := false;
begin
  if v_view and t.status <> 'DONE' then
    if v_role = 'LEAD' then v_edit := true;
    elsif t.reporter = v_me then
      v_edit := case v_role
        when 'BA'  then t.status in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO', 'TODO')
        when 'DEV' then t.status in ('DRAFT', 'NEED_INFO')
        else false end;
    end if;
  end if;
  return jsonb_build_object(
    'view',    v_view,
    'edit',    v_edit,
    'delete',  v_view and t.status = 'DRAFT' and (v_role = 'LEAD' or t.reporter = v_me),
    'attach',  v_view and t.status <> 'DONE',
    'comment', v_view);
end;
$$;

-- Quyền theo mã task (Edge Function drive-files gọi bằng JWT của người dùng). Không thấy → NOT_FOUND.
create or replace function public.task_perms_of(p_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare t public.tasks;
begin
  select * into t from public.tasks where id = upper(trim(p_id));
  if t.id is null or not public.task_visible_for(t, auth.uid()) then
    raise exception 'Không tìm thấy task % hoặc bạn không có quyền xem.', coalesce(p_id, '') using errcode = 'P0001', hint = 'NOT_FOUND';
  end if;
  return public.task_perms(t);
end;
$$;

-- ---------- Tiện ích nội bộ ----------
create or replace function public._require_active()
returns public.app_role
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v public.app_role := public.my_role();
begin
  if v is null then
    raise exception 'Tài khoản chưa kích hoạt hoặc đã bị khóa.' using errcode = 'P0001', hint = 'FORBIDDEN';
  end if;
  return v;
end;
$$;

create or replace function public._fail(p_hint text, p_msg text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  raise exception '%', p_msg using errcode = 'P0001', hint = p_hint;
end;
$$;

create or replace function public._text_array(j jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(
    select distinct on (lower(x)) x
      from (select trim(e) as x, ord from jsonb_array_elements_text(case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end)
                                     with ordinality as a(e, ord)) s
     where x <> ''
     order by lower(x), ord), '{}')
$$;

-- ---------- Tạo / sửa task ----------
-- p: {id?, version?, title, description, expectation, type, module, unit_codes[], priority, menu_path, rpt_code,
--     due_date, labels[], assignee, template_id}. Chỉ trường có trong p mới được đổi.
create or replace function public.task_save(p jsonb)
returns public.tasks
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role  public.app_role := public._require_active();
  v_me    uuid := auth.uid();
  v_old   public.tasks;
  v_new   public.tasks;
  v_now   timestamptz := now();
  v_is_new boolean := nullif(trim(coalesce(p ->> 'id', '')), '') is null;
  v_txt   text;
  v_arr   text[];
  v_bad   text;
  v_uuid  uuid;
  v_n     int := 0;
begin
  if jsonb_typeof(p) is distinct from 'object' then
    perform public._fail('VALIDATION', 'Dữ liệu gửi lên không hợp lệ.');
  end if;

  if v_is_new then
    v_new.id := null;
    v_new.title := '';
    v_new.description := '';
    v_new.expectation := '';
    v_new.type := 'OTHER';
    v_new.module := null;
    v_new.unit_codes := '{}';
    v_new.priority := 'MEDIUM';
    v_new.menu_path := '';
    v_new.rpt_code := '';
    v_new.due_date := null;
    v_new.labels := '{}';
    v_new.assignee := null;
    v_new.template_id := null;
    if not p ? 'title' then perform public._fail('VALIDATION', 'Vui lòng nhập tiêu đề.'); end if;
  else
    select * into v_old from public.tasks where id = upper(trim(p ->> 'id')) for update;
    if v_old.id is null or not public.task_visible_for(v_old, v_me) then
      perform public._fail('NOT_FOUND', format('Không tìm thấy task %s hoặc bạn không có quyền xem.', p ->> 'id'));
    end if;
    if not (public.task_perms(v_old) ->> 'edit')::boolean then
      perform public._fail('FORBIDDEN', 'Bạn không được sửa task này ở trạng thái hiện tại.');
    end if;
    if p ? 'version' and (p ->> 'version')::int is distinct from v_old.version then
      perform public._fail('CONFLICT', 'Task vừa được người khác cập nhật. Hãy tải lại rồi sửa tiếp.');
    end if;
    v_new := v_old;
  end if;

  -- ----- Kiểm tra và chuẩn hóa từng trường (cleanFields_) -----
  if p ? 'title' then
    v_txt := regexp_replace(trim(coalesce(p ->> 'title', '')), '\s+', ' ', 'g');
    if v_txt = '' then perform public._fail('VALIDATION', 'Vui lòng nhập tiêu đề.'); end if;
    if length(v_txt) > 300 then perform public._fail('VALIDATION', 'Tiêu đề quá dài (tối đa 300 ký tự).'); end if;
    v_new.title := v_txt;
  end if;
  if p ? 'description' then
    v_txt := trim(coalesce(p ->> 'description', ''));
    if length(v_txt) > 20000 then perform public._fail('VALIDATION', 'Tình huống phát sinh quá dài (tối đa 20.000 ký tự).'); end if;
    v_new.description := v_txt;
  end if;
  if p ? 'expectation' then
    v_txt := trim(coalesce(p ->> 'expectation', ''));
    if length(v_txt) > 20000 then perform public._fail('VALIDATION', 'Mong muốn quá dài (tối đa 20.000 ký tự).'); end if;
    v_new.expectation := v_txt;
  end if;
  if p ? 'type' then
    v_txt := upper(trim(coalesce(p ->> 'type', '')));
    if not exists (select 1 from public.task_types where code = v_txt) then
      perform public._fail('VALIDATION', 'Loại yêu cầu không hợp lệ.');
    end if;
    v_new.type := v_txt;
  end if;
  if v_role = 'DEV' and (v_is_new or p ? 'type') then v_new.type := 'BUG'; end if;  -- DEV chỉ tạo Bug nội bộ
  if p ? 'module' then
    v_txt := nullif(trim(coalesce(p ->> 'module', '')), '');
    if v_txt is not null and not exists (select 1 from public.task_modules where name = v_txt) then
      perform public._fail('VALIDATION', 'Phân hệ không hợp lệ.');
    end if;
    v_new.module := v_txt;
  end if;
  if p ? 'unit_codes' then
    v_arr := public._text_array(p -> 'unit_codes');
    select string_agg(c, ', ') into v_bad from unnest(v_arr) c where not exists (select 1 from public.units u where u.code = c);
    if v_bad is not null then perform public._fail('VALIDATION', 'Đơn vị không hợp lệ: ' || v_bad); end if;
    v_new.unit_codes := v_arr;
  end if;
  if p ? 'priority' then
    v_txt := upper(trim(coalesce(p ->> 'priority', '')));
    if v_txt not in ('URGENT', 'HIGH', 'MEDIUM', 'LOW') then perform public._fail('VALIDATION', 'Mức ưu tiên không hợp lệ.'); end if;
    v_new.priority := v_txt::public.task_priority;
  end if;
  if p ? 'menu_path' then
    v_txt := trim(coalesce(p ->> 'menu_path', ''));
    if length(v_txt) > 500 then perform public._fail('VALIDATION', 'Đường dẫn chức năng quá dài (tối đa 500 ký tự).'); end if;
    v_new.menu_path := v_txt;
  end if;
  if p ? 'rpt_code' then
    v_txt := trim(coalesce(p ->> 'rpt_code', ''));
    if length(v_txt) > 300 then perform public._fail('VALIDATION', 'Tên report / RPT quá dài (tối đa 300 ký tự).'); end if;
    v_new.rpt_code := v_txt;
  end if;
  if p ? 'labels' then
    v_arr := public._text_array(p -> 'labels');
    if cardinality(v_arr) > 20 or exists (select 1 from unnest(v_arr) x where length(x) > 50) then
      perform public._fail('VALIDATION', 'Nhãn quá nhiều hoặc quá dài (tối đa 20 nhãn, mỗi nhãn 50 ký tự).');
    end if;
    v_new.labels := v_arr;
  end if;
  if p ? 'due_date' then
    v_txt := nullif(trim(coalesce(p ->> 'due_date', '')), '');
    begin
      v_new.due_date := v_txt::date;
    exception when others then
      perform public._fail('VALIDATION', 'Ngày hạn không hợp lệ.');
    end;
  end if;
  if p ? 'template_id' then
    v_txt := nullif(trim(coalesce(p ->> 'template_id', '')), '');
    if v_txt is not null and (v_txt !~ '^\d+$' or not exists (select 1 from public.templates where id = v_txt::bigint)) then
      perform public._fail('VALIDATION', 'Mẫu phiếu không hợp lệ.');
    end if;
    v_new.template_id := v_txt::bigint;
  end if;
  if p ? 'assignee' then
    v_txt := nullif(trim(coalesce(p ->> 'assignee', '')), '');
    if v_txt is not null then
      if v_role = 'DEV' then perform public._fail('FORBIDDEN', 'DEV không được chọn người thực hiện.'); end if;
      begin
        v_uuid := v_txt::uuid;
      exception when others then
        perform public._fail('VALIDATION', 'Người thực hiện phải là DEV đang hoạt động.');
      end;
      if not exists (select 1 from public.profiles where id = v_uuid and role = 'DEV' and status = 'ACTIVE') then
        perform public._fail('VALIDATION', 'Người thực hiện phải là DEV đang hoạt động.');
      end if;
    else
      v_uuid := null;
    end if;
    -- Sau khi duyệt: chỉ Team Lead (hoặc BA ở task mình tự duyệt) được đổi DEV, và không được bỏ trống.
    if not v_is_new and v_uuid is distinct from v_old.assignee
       and v_old.status not in ('DRAFT', 'PENDING_APPROVAL', 'NEED_INFO') then
      if v_role <> 'LEAD' and not (v_old.approval_mode = 'SELF' and v_old.reporter = v_me) then
        perform public._fail('FORBIDDEN', 'Sau khi đã duyệt, chỉ Team Lead được đổi DEV thực hiện.');
      end if;
      if v_uuid is null then perform public._fail('VALIDATION', 'Task đã duyệt phải có DEV thực hiện.'); end if;
    end if;
    v_new.assignee := v_uuid;
  end if;

  -- ----- Tạo mới -----
  if v_is_new then
    insert into public.tasks (title, description, expectation, type, module, unit_codes, priority, status, reporter, tester,
                              menu_path, rpt_code, due_date, labels, assignee, template_id, created_at, updated_at, updated_by)
    values (v_new.title, v_new.description, v_new.expectation, v_new.type, v_new.module, v_new.unit_codes, v_new.priority,
            'DRAFT', v_me, v_me, v_new.menu_path, v_new.rpt_code, v_new.due_date, v_new.labels, v_new.assignee,
            v_new.template_id, v_now, v_now, v_me)
    returning * into v_new;
    insert into public.history (task_id, field, old_value, new_value, by, at)
      values (v_new.id, '_created', '', left(v_new.title, 1000), v_me, v_now);
    insert into public.status_log (task_id, from_status, to_status, by, at, actor_role)
      values (v_new.id, null, 'DRAFT', v_me, v_now, v_role);
    return v_new;
  end if;

  -- ----- Sửa: ghi history cho từng trường thực sự đổi (applyFields_) -----
  insert into public.history (task_id, field, old_value, new_value, by, at)
  select v_old.id, f, left(coalesce(o, ''), 1000), left(coalesce(n, ''), 1000), v_me, v_now
    from (values
      ('title', v_old.title::text, v_new.title::text, v_old.title is distinct from v_new.title),
      ('description', v_old.description::text, v_new.description::text, v_old.description is distinct from v_new.description),
      ('expectation', v_old.expectation::text, v_new.expectation::text, v_old.expectation is distinct from v_new.expectation),
      ('type', v_old.type::text, v_new.type::text, v_old.type is distinct from v_new.type),
      ('module', v_old.module::text, v_new.module::text, v_old.module is distinct from v_new.module),
      ('unit_codes', array_to_string(v_old.unit_codes, ', '), array_to_string(v_new.unit_codes, ', '), v_old.unit_codes is distinct from v_new.unit_codes),
      ('priority', v_old.priority::text, v_new.priority::text, v_old.priority is distinct from v_new.priority),
      ('menu_path', v_old.menu_path::text, v_new.menu_path::text, v_old.menu_path is distinct from v_new.menu_path),
      ('rpt_code', v_old.rpt_code::text, v_new.rpt_code::text, v_old.rpt_code is distinct from v_new.rpt_code),
      ('due_date', v_old.due_date::text, v_new.due_date::text, v_old.due_date is distinct from v_new.due_date),
      ('labels', array_to_string(v_old.labels, ', '), array_to_string(v_new.labels, ', '), v_old.labels is distinct from v_new.labels),
      ('assignee', v_old.assignee::text, v_new.assignee::text, v_old.assignee is distinct from v_new.assignee),
      ('template_id', v_old.template_id::text, v_new.template_id::text, v_old.template_id is distinct from v_new.template_id)
    ) as d(f, o, n, changed)
   where changed;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    return v_old;   -- không đổi gì: giữ nguyên version
  end if;

  update public.tasks set
    title = v_new.title, description = v_new.description, expectation = v_new.expectation, type = v_new.type,
    module = v_new.module, unit_codes = v_new.unit_codes, priority = v_new.priority, menu_path = v_new.menu_path,
    rpt_code = v_new.rpt_code, due_date = v_new.due_date, labels = v_new.labels, assignee = v_new.assignee,
    template_id = v_new.template_id, updated_at = v_now, updated_by = v_me, version = v_old.version + 1
  where id = v_old.id
  returning * into v_new;
  return v_new;
end;
$$;

-- ---------- Xóa nháp (xóa mềm) ----------
create or replace function public.task_delete_draft(p_id text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  t public.tasks;
begin
  perform public._require_active();
  select * into t from public.tasks where id = upper(trim(p_id)) for update;
  if t.id is null or not public.task_visible_for(t, v_me) then
    perform public._fail('NOT_FOUND', format('Không tìm thấy task %s hoặc bạn không có quyền xem.', p_id));
  end if;
  if not (public.task_perms(t) ->> 'delete')::boolean then
    perform public._fail('FORBIDDEN', 'Chỉ xóa được task Nháp do bạn tạo.');
  end if;
  update public.tasks set is_deleted = true, updated_at = now(), updated_by = v_me, version = version + 1 where id = t.id;
  insert into public.history (task_id, field, old_value, new_value, by) values (t.id, '_deleted', left(t.title, 1000), '', v_me);
end;
$$;

-- ---------- Danh sách: lọc + tìm kiếm + sắp xếp + phân trang (chạy dưới RLS của người gọi) ----------
-- q: {quick, status[], unit[], type[], module[], priority[], assignee[], reporter[], approval_mode, from, to,
--     text, sort, page, page_size}
create or replace function public.task_search(q jsonb default '{}')
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_lead   boolean := public.is_lead();
  v_today  date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_quick  text := nullif(q ->> 'quick', '');
  v_status text[] := public._text_array(q -> 'status');
  v_unit   text[] := public._text_array(q -> 'unit');
  v_type   text[] := public._text_array(q -> 'type');
  v_module text[] := public._text_array(q -> 'module');
  v_prio   text[] := public._text_array(q -> 'priority');
  v_asg    text[] := public._text_array(q -> 'assignee');
  v_rep    text[] := public._text_array(q -> 'reporter');
  v_mode   text := nullif(q ->> 'approval_mode', '');
  v_from   date;
  v_to     date;
  v_text   text := public.f_unaccent(trim(coalesce(q ->> 'text', '')));
  v_tsq    tsquery;
  v_idq    text;
  v_like   text;
  v_sort   text := coalesce(nullif(q ->> 'sort', ''), 'updated_desc');
  v_size   int := least(100, greatest(5, coalesce(nullif(q ->> 'page_size', '')::int, 50)));
  v_page   int := greatest(1, coalesce(nullif(q ->> 'page', '')::int, 1));
  v_words  text;
  v_total  bigint;
  v_items  jsonb;
begin
  if v_quick is not null and v_quick not in ('open', 'mine', 'assigned', 'myApproval', 'myConfirm', 'selfApproved',
      'needInfo', 'myTest', 'newForMe', 'myFix', 'overdue', 'returned2') then
    perform public._fail('VALIDATION', 'Bộ lọc nhanh không hợp lệ.');
  end if;
  if v_sort not in ('updated_desc', 'created_desc', 'created_asc', 'due_asc', 'priority') then v_sort := 'updated_desc'; end if;
  begin
    v_from := nullif(q ->> 'from', '')::date;
    v_to   := nullif(q ->> 'to', '')::date;
  exception when others then
    perform public._fail('VALIDATION', 'Khoảng ngày không hợp lệ.');
  end;

  -- Tìm kiếm: gõ dạng mã (DTP-123 / dtp123) → tìm theo mã; còn lại: mọi từ khớp đầu từ (không dấu),
  -- hoặc cả cụm nằm giữa tiêu đề.
  if v_text <> '' then
    if v_text ~ '^[a-z]+[- ]?\d+$' then
      v_idq := upper(regexp_replace(v_text, '^([a-z]+)[- ]?0*(\d+)$', '\1')) || '-'
               || lpad(regexp_replace(v_text, '^([a-z]+)[- ]?0*(\d+)$', '\2'), 4, '0');
    end if;
    select string_agg(w || ':*', ' & ') into v_words
      from regexp_split_to_table(v_text, '[^a-z0-9]+') w where w <> '';
    if v_words is not null then v_tsq := to_tsquery('simple', v_words); end if;
    v_like := '%' || replace(replace(v_text, '%', ''), '_', '') || '%';
  end if;

  with f as (
    select t.*
      from public.tasks t
     where not t.is_deleted
       and (cardinality(v_status) = 0 or t.status = any (v_status))
       and (cardinality(v_unit)   = 0 or t.unit_codes && v_unit)
       and (cardinality(v_type)   = 0 or t.type = any (v_type))
       and (cardinality(v_module) = 0 or t.module = any (v_module))
       and (cardinality(v_prio)   = 0 or t.priority::text = any (v_prio))
       and (cardinality(v_asg)    = 0 or t.assignee::text = any (v_asg) or ('none' = any (v_asg) and t.assignee is null))
       and (cardinality(v_rep)    = 0 or t.reporter::text = any (v_rep))
       and (v_mode is null or t.approval_mode = v_mode)
       and (v_from is null or (t.created_at at time zone 'Asia/Ho_Chi_Minh')::date >= v_from)
       and (v_to   is null or (t.created_at at time zone 'Asia/Ho_Chi_Minh')::date <= v_to)
       and (v_text = '' or t.id = v_idq or t.search @@ v_tsq or public.f_unaccent(t.title) like v_like)
       and case v_quick
             when 'open'         then t.status <> 'DONE'
             when 'mine'         then t.reporter = v_me
             when 'assigned'     then t.assignee = v_me
             when 'myApproval'   then v_lead and t.status = 'PENDING_APPROVAL'
             when 'myConfirm'    then v_lead and t.status = 'TEST_OK'
             when 'selfApproved' then t.approval_mode = 'SELF' and t.status <> 'DONE'
             when 'needInfo'     then t.reporter = v_me and t.status = 'NEED_INFO'
             when 'myTest'       then t.tester = v_me and t.status = 'READY_TEST'
             when 'newForMe'     then t.assignee = v_me and t.status = 'TODO'
             when 'myFix'        then t.assignee = v_me and t.status = 'TEST_FAIL'
             when 'overdue'      then t.status <> 'DONE' and t.due_date < v_today
             when 'returned2'    then t.return_count + t.reopen_count > 2
             else true end
  ), keyed as (
    select f.*,
           case when v_sort = 'due_asc' then coalesce(f.due_date, date '9999-12-31') end as s1,
           case when v_sort = 'priority' then case f.priority when 'URGENT' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 else 3 end end as s2,
           case v_sort when 'created_asc' then extract(epoch from f.created_at)
                       when 'created_desc' then -extract(epoch from f.created_at) end as s3,
           count(*) over () as n_total
      from f
  ), c as (
    select * from keyed
     order by s1, s2, s3, updated_at desc, created_at desc, id desc
     offset (v_page - 1) * v_size limit v_size
  )
  select max(c.n_total),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'title', c.title, 'type', c.type, 'module', c.module, 'unit_codes', c.unit_codes,
           'priority', c.priority, 'status', c.status, 'reporter', c.reporter, 'assignee', c.assignee, 'tester', c.tester,
           'approval_mode', c.approval_mode, 'due_date', c.due_date, 'created_at', c.created_at, 'updated_at', c.updated_at,
           'return_count', c.return_count, 'reopen_count', c.reopen_count, 'labels', c.labels, 'rpt_code', c.rpt_code,
           'menu_path', c.menu_path, 'version', c.version, 'is_test', coalesce(c.legacy_ref = 'LOADTEST', false),
           'approved_at', c.approved_at, 'dev_done_at', c.dev_done_at)
           order by c.s1, c.s2, c.s3, c.updated_at desc, c.created_at desc, c.id desc), '[]')
    into v_total, v_items
    from c;

  -- Trang vượt quá số trang (ví dụ vừa đổi bộ lọc): vẫn trả tổng đúng.
  if v_total is null and v_page > 1 then
    return public.task_search(q || jsonb_build_object('page', 1));
  end if;

  return jsonb_build_object('total', coalesce(v_total, 0), 'page', v_page, 'page_size', v_size, 'items', v_items);
end;
$$;

-- ---------- Chi tiết task: 1 lần gọi ----------
create or replace function public.task_detail(p_id text)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  t       public.tasks;
  v_perms jsonb;
  v_me    uuid := auth.uid();
  v_lead  boolean := public.is_lead();
begin
  select * into t from public.tasks where id = upper(trim(p_id));   -- RLS lọc sẵn
  if t.id is null then
    perform public._fail('NOT_FOUND', format('Không tìm thấy task %s hoặc bạn không có quyền xem.', p_id));
  end if;
  v_perms := public.task_perms(t);
  return jsonb_build_object(
    'task', to_jsonb(t) - 'search' - 'alerted',
    'perms', v_perms,
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'mime', a.mime, 'size_bytes', a.size_bytes,
                                          'by', a.by, 'at', a.at, 'external_url', a.external_url,
                                          'has_file', a.drive_file_id is not null,
                                          'can_remove', (v_perms ->> 'attach')::boolean and (v_lead or a.by = v_me))
                       order by a.at)
        from public.attachments a where a.task_id = t.id and not a.is_deleted), '[]'),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'author', c.author, 'created_at', c.created_at, 'body', c.body,
                                          'kind', c.kind, 'mentions', c.mentions,
                                          'can_remove', c.kind = 'COMMENT' and (v_lead or c.author = v_me))
                       order by c.created_at)
        from public.comments c where c.task_id = t.id and not c.is_deleted), '[]'),
    'history', coalesce((
      select jsonb_agg(h order by h.at desc, h.id desc) from (
        select id, field, old_value, new_value, by, at from public.history
         where task_id = t.id order by at desc, id desc limit 200) h), '[]'),
    'status_log', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'from', s.from_status, 'to', s.to_status, 'by', s.by, 'at', s.at,
                                          'hours', s.duration_in_from_hours, 'note', s.note) order by s.at, s.id)
        from public.status_log s where s.task_id = t.id), '[]'),
    'parent', (select jsonb_build_object('id', x.id, 'title', x.title, 'status', x.status)
                 from public.tasks x where x.id = t.parent_id),
    'children', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'status', x.status) order by x.created_at)
                            from public.tasks x where x.parent_id = t.id and not x.is_deleted), '[]'));
end;
$$;

-- ---------- Bình luận ----------
create or replace function public.comment_add(p_task_id text, p_body text, p_mentions uuid[] default '{}')
returns public.comments
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me   uuid := auth.uid();
  v_body text := trim(coalesce(p_body, ''));
  t      public.tasks;
  c      public.comments;
begin
  perform public._require_active();
  select * into t from public.tasks where id = upper(trim(p_task_id));
  if t.id is null or not public.task_visible_for(t, v_me) then
    perform public._fail('NOT_FOUND', format('Không tìm thấy task %s hoặc bạn không có quyền xem.', p_task_id));
  end if;
  if v_body = '' then perform public._fail('VALIDATION', 'Vui lòng nhập nội dung bình luận.'); end if;
  if length(v_body) > 5000 then perform public._fail('VALIDATION', 'Bình luận quá dài (tối đa 5.000 ký tự).'); end if;
  -- Chỉ giữ người được nhắc xem được task (quyết định 5), bỏ chính mình và trùng lặp.
  insert into public.comments (task_id, author, body, kind, mentions)
  values (t.id, v_me, v_body, 'COMMENT', coalesce((
    select array_agg(distinct m) from unnest(coalesce(p_mentions, '{}')) m
     where m <> v_me and public.task_visible_for(t, m)), '{}'))
  returning * into c;
  return c;
end;
$$;

create or replace function public.comment_delete(p_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public._require_active();
  v_me   uuid := auth.uid();
  c      public.comments;
  t      public.tasks;
begin
  select * into c from public.comments where id = p_id and not is_deleted;
  select * into t from public.tasks where id = c.task_id;
  if c.id is null or not public.task_visible_for(t, v_me) then
    perform public._fail('NOT_FOUND', 'Không tìm thấy bình luận.');
  end if;
  if c.kind <> 'COMMENT' then
    perform public._fail('FORBIDDEN', 'Không xóa được lý do trả về hoặc ghi chú hệ thống.');
  end if;
  if v_role <> 'LEAD' and c.author is distinct from v_me then
    perform public._fail('FORBIDDEN', 'Chỉ người viết hoặc Team Lead được xóa bình luận này.');
  end if;
  update public.comments set is_deleted = true where id = c.id;
end;
$$;

-- ---------- File đính kèm ----------
-- Ghi bản ghi file sau khi Edge Function drive-files đã kiểm tra file trên Drive. Chỉ service_role gọi.
create or replace function public.attachment_add(
  p_task_id text, p_drive_file_id text, p_name text, p_mime text, p_size bigint, p_by uuid
)
returns public.attachments
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  a public.attachments;
begin
  insert into public.attachments (task_id, drive_file_id, name, mime, size_bytes, by)
  values (upper(trim(p_task_id)), p_drive_file_id, left(coalesce(nullif(trim(p_name), ''), 'file'), 255), p_mime, p_size, p_by)
  returning * into a;
  insert into public.history (task_id, field, old_value, new_value, by) values (a.task_id, '_attach', '', a.name, p_by);
  return a;
end;
$$;

-- Xóa file = xóa mềm (file vẫn trên Drive, khôi phục được). Người tải lên hoặc Team Lead, khi task chưa Hoàn thành.
create or replace function public.attachment_remove(p_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public._require_active();
  v_me   uuid := auth.uid();
  a      public.attachments;
  v_by   uuid;
  t      public.tasks;
begin
  select * into a from public.attachments where id = p_id and not is_deleted;
  select x.by into v_by from public.attachments x where x.id = a.id;   -- (a.by không đọc được trong PL/pgSQL: BY là từ khóa)
  select * into t from public.tasks where id = a.task_id;
  if a.id is null or not public.task_visible_for(t, v_me) then
    perform public._fail('NOT_FOUND', 'Không tìm thấy file.');
  end if;
  if not (public.task_perms(t) ->> 'attach')::boolean or (v_role <> 'LEAD' and v_by is distinct from v_me) then
    perform public._fail('FORBIDDEN', 'Chỉ người tải lên hoặc Team Lead được xóa file này.');
  end if;
  update public.attachments set is_deleted = true where id = a.id;
  insert into public.history (task_id, field, old_value, new_value, by) values (a.task_id, '_detach', a.name, '', v_me);
end;
$$;

-- Tình trạng kết nối Drive cho trang Cài đặt (không lộ token).
create or replace function public.drive_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_active_user() then coalesce((
    select jsonb_build_object('connected', d.refresh_token is not null, 'account_email', d.account_email,
                              'connected_at', d.connected_at, 'folder_id', case when public.is_lead() then d.folder_id end)
      from public.drive_auth d where d.id = 1), jsonb_build_object('connected', false)) end
$$;

-- ---------- Quyền gọi hàm ----------
revoke execute on function
  public.task_visible_for(public.tasks, uuid), public.task_perms(public.tasks), public.task_perms_of(text),
  public._require_active(), public._fail(text, text), public._text_array(jsonb),
  public.task_save(jsonb), public.task_delete_draft(text), public.task_search(jsonb), public.task_detail(text),
  public.comment_add(text, text, uuid[]), public.comment_delete(bigint),
  public.attachment_add(text, text, text, text, bigint, uuid), public.attachment_remove(bigint), public.drive_status()
  from public, anon;
grant execute on function
  public.task_visible_for(public.tasks, uuid), public.task_perms(public.tasks), public.task_perms_of(text),
  public._require_active(), public._fail(text, text), public._text_array(jsonb),
  public.task_save(jsonb), public.task_delete_draft(text), public.task_search(jsonb), public.task_detail(text),
  public.comment_add(text, text, uuid[]), public.comment_delete(bigint),
  public.attachment_remove(bigint), public.drive_status()
  to authenticated;
grant execute on function public.attachment_add(text, text, text, text, bigint, uuid) to service_role;
