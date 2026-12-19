-- Tuần 5 – Quản trị (AdminService), góp ý (FeedbackService), ghi lỗi phía web (OpsService.logClientError).
-- Mọi hàm ghi chỉ Team Lead (trừ góp ý và ghi lỗi); kiểm tra dữ liệu như AdminService.cleanConfig_.
-- Thay đổi quản trị ghi vào app_logs (level INFO, action ADMIN_*) để biết ai sửa gì.

create or replace function public._require_lead()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public._require_active() <> 'LEAD' then
    perform public._fail('FORBIDDEN', 'Chỉ Team Lead được thay đổi mục quản trị.');
  end if;
  return auth.uid();
end;
$$;

create or replace function public._admin_log(p_action text, p_msg text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.app_logs (level, action, user_id, message) values ('INFO', p_action, auth.uid(), left(p_msg, 2000))
$$;

-- ---------- Đơn vị ----------
-- p: {code, full_name, short_name, aliases[], area, active, is_new}
create or replace function public.admin_save_unit(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code  text := upper(trim(coalesce(p ->> 'code', '')));
  v_full  text := trim(regexp_replace(coalesce(p ->> 'full_name', ''), '\s+', ' ', 'g'));
  v_short text := trim(regexp_replace(coalesce(p ->> 'short_name', ''), '\s+', ' ', 'g'));
  v_alias text[];
  v_new   boolean := coalesce((p ->> 'is_new')::boolean, false);
  u       public.units;
begin
  perform public._require_lead();
  if v_code !~ '^[A-Z0-9_]{2,20}$' then
    perform public._fail('VALIDATION', 'Mã đơn vị 2–20 ký tự, chỉ gồm chữ in hoa không dấu, số và dấu gạch dưới.');
  end if;
  if v_full = '' or length(v_full) > 200 then perform public._fail('VALIDATION', 'Hãy nhập tên đầy đủ (tối đa 200 ký tự).'); end if;
  if v_short = '' then v_short := v_full; end if;
  if length(v_short) > 60 then perform public._fail('VALIDATION', 'Tên ngắn tối đa 60 ký tự.'); end if;
  -- Bỏ trống, bỏ trùng (không phân biệt hoa thường) và bỏ trùng với tên; giữ thứ tự nhập.
  select coalesce(array_agg(a order by o), '{}') into v_alias
    from (select distinct on (lower(a)) a, o
            from (select trim(regexp_replace(x, '\s+', ' ', 'g')) a, o
                    from unnest(public._text_array(p -> 'aliases')) with ordinality as t(x, o)) s
           where a <> '' and lower(a) not in (lower(v_full), lower(v_short))
           order by lower(a), o) d;
  if exists (select 1 from public.units where code <> v_code
               and (lower(short_name) = lower(v_short) or lower(full_name) = lower(v_full))) then
    perform public._fail('CONFLICT', 'Đã có đơn vị khác cùng tên.');
  end if;

  if v_new then
    if exists (select 1 from public.units where code = v_code) then
      perform public._fail('CONFLICT', format('Mã %s đã có.', v_code));
    end if;
    insert into public.units (code, full_name, short_name, aliases, area, active)
    values (v_code, v_full, v_short, v_alias, nullif(trim(coalesce(p ->> 'area', '')), ''), coalesce((p ->> 'active')::boolean, true))
    returning * into u;
    perform public._admin_log('ADMIN_UNIT', format('Thêm đơn vị %s – %s', v_code, v_full));
  else
    update public.units set full_name = v_full, short_name = v_short, aliases = v_alias,
           area = nullif(trim(coalesce(p ->> 'area', '')), ''), active = coalesce((p ->> 'active')::boolean, active)
     where code = v_code
    returning * into u;
    if u.code is null then perform public._fail('NOT_FOUND', 'Không tìm thấy đơn vị.'); end if;
    perform public._admin_log('ADMIN_UNIT', format('Sửa đơn vị %s – %s%s', v_code, v_full, case when u.active then '' else ' (ngừng dùng)' end));
  end if;
  return to_jsonb(u);
end;
$$;

-- Xóa hẳn: chỉ khi chưa task / mẫu nào dùng; đã dùng thì "ngừng dùng".
create or replace function public.admin_delete_unit(p_code text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public._require_lead();
  if exists (select 1 from public.tasks where p_code = any (unit_codes))
     or exists (select 1 from public.templates where p_code = any (units_applied)) then
    perform public._fail('CONFLICT', 'Đơn vị đã có task: không xóa được, hãy chọn "Ngừng dùng".');
  end if;
  delete from public.units where code = p_code;
  if not found then perform public._fail('NOT_FOUND', 'Không tìm thấy đơn vị.'); end if;
  perform public._admin_log('ADMIN_UNIT', format('Xóa đơn vị %s', p_code));
end;
$$;

-- ---------- Ngày lễ ----------
-- p: [{date: 'yyyy-mm-dd', name}] – thêm mới hoặc đổi tên nếu ngày đã có. Trả số ngày đã lưu.
create or replace function public.admin_save_holidays(p jsonb)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  it jsonb;
  d  date;
  nm text;
  n  int := 0;
begin
  perform public._require_lead();
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then perform public._fail('VALIDATION', 'Chưa có ngày nào.'); end if;
  if jsonb_array_length(p) > 100 then perform public._fail('VALIDATION', 'Tối đa 100 ngày mỗi lần.'); end if;
  for it in select * from jsonb_array_elements(p) loop
    begin
      d := (it ->> 'date')::date;
    exception when others then
      perform public._fail('VALIDATION', format('Ngày không hợp lệ: %s', coalesce(it ->> 'date', '(trống)')));
    end;
    if d < date '2020-01-01' or d > date '2100-12-31' then perform public._fail('VALIDATION', format('Ngày %s nằm ngoài khoảng cho phép.', to_char(d, 'DD/MM/YYYY'))); end if;
    nm := left(trim(coalesce(it ->> 'name', '')), 100);
    if nm = '' then nm := 'Ngày nghỉ'; end if;
    insert into public.holidays (date, name) values (d, nm) on conflict (date) do update set name = excluded.name;
    n := n + 1;
  end loop;
  perform public._admin_log('ADMIN_HOLIDAY', format('Lưu %s ngày lễ: %s', n, (select string_agg(x ->> 'date', ', ') from jsonb_array_elements(p) x)));
  return n;
end;
$$;

create or replace function public.admin_delete_holiday(p_date date)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public._require_lead();
  delete from public.holidays where date = p_date;
  if not found then perform public._fail('NOT_FOUND', 'Không tìm thấy ngày lễ.'); end if;
  perform public._admin_log('ADMIN_HOLIDAY', format('Xóa ngày lễ %s', p_date));
end;
$$;

-- ---------- Mẫu phiếu / RPT code ----------
-- p: {id?, name, type, module, rpt_code, units_applied[], note}
create or replace function public.admin_save_template(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id    bigint := nullif(p ->> 'id', '')::bigint;
  v_name  text := trim(regexp_replace(coalesce(p ->> 'name', ''), '\s+', ' ', 'g'));
  v_type  text := nullif(p ->> 'type', '');
  v_mod   text := nullif(p ->> 'module', '');
  v_units text[] := public._text_array(p -> 'units_applied');
  t       public.templates;
begin
  perform public._require_lead();
  if v_name = '' or length(v_name) > 200 then perform public._fail('VALIDATION', 'Hãy nhập tên mẫu (tối đa 200 ký tự).'); end if;
  if v_type is not null and not exists (select 1 from public.task_types where code = v_type) then perform public._fail('VALIDATION', 'Loại không hợp lệ.'); end if;
  if v_mod is not null and not exists (select 1 from public.task_modules where name = v_mod) then perform public._fail('VALIDATION', 'Phân hệ không hợp lệ.'); end if;
  if exists (select 1 from unnest(v_units) x where not exists (select 1 from public.units where code = x)) then
    perform public._fail('VALIDATION', 'Có đơn vị không hợp lệ.');
  end if;
  if v_id is null then
    insert into public.templates (name, type, module, rpt_code, units_applied, note)
    values (v_name, v_type, v_mod, nullif(left(trim(coalesce(p ->> 'rpt_code', '')), 100), ''), v_units, nullif(left(trim(coalesce(p ->> 'note', '')), 1000), ''))
    returning * into t;
  else
    update public.templates set name = v_name, type = v_type, module = v_mod,
           rpt_code = nullif(left(trim(coalesce(p ->> 'rpt_code', '')), 100), ''), units_applied = v_units,
           note = nullif(left(trim(coalesce(p ->> 'note', '')), 1000), '')
     where id = v_id
    returning * into t;
    if t.id is null then perform public._fail('NOT_FOUND', 'Không tìm thấy mẫu.'); end if;
  end if;
  perform public._admin_log('ADMIN_TEMPLATE', format('%s mẫu #%s – %s', case when v_id is null then 'Thêm' else 'Sửa' end, t.id, v_name));
  return to_jsonb(t);
end;
$$;

create or replace function public.admin_delete_template(p_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_name text;
begin
  perform public._require_lead();
  delete from public.templates where id = p_id returning name into v_name;
  if v_name is null then perform public._fail('NOT_FOUND', 'Không tìm thấy mẫu.'); end if;
  perform public._admin_log('ADMIN_TEMPLATE', format('Xóa mẫu #%s – %s', p_id, v_name));
end;
$$;

-- ---------- Cấu hình chung ----------
-- p: {KEY: 'value', …}. Chỉ các khóa được phép sửa trên web; kiểm tra từng khóa. Trả cấu hình sau khi lưu.
create or replace function public.admin_save_config(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k      text;
  v      text;
  part   text;
  a      time;
  b      time;
  prev   time;
  lvl    text;
  ints   constant text[] := array['THRESHOLD_DEV_PICKUP_DAYS', 'THRESHOLD_BA_TEST_DAYS', 'DUE_SOON_DAYS', 'DIGEST_HOUR',
                                  'BOARD_DONE_DAYS', 'INVITE_DAYS', 'NOTIFY_KEEP_DAYS', 'LOG_KEEP_DAYS', 'BACKUP_KEEP'];
  allowed constant text[] := ints || array['WORK_HOURS', 'WORK_DAYS', 'SLA_DAYS', 'NOTIFY_THRESHOLD_EMAIL'];
  changed text[] := '{}';
begin
  perform public._require_lead();
  if jsonb_typeof(p) <> 'object' then perform public._fail('VALIDATION', 'Dữ liệu cấu hình không hợp lệ.'); end if;
  for k, v in select key, trim(value) from jsonb_each_text(p) loop
    if not (k = any (allowed)) then perform public._fail('VALIDATION', format('Không sửa được mục %s trên web.', k)); end if;
    if k = 'WORK_HOURS' then
      v := regexp_replace(v, '\s+', '', 'g');
      prev := null;
      if v = '' then perform public._fail('VALIDATION', 'Giờ hành chính không được trống.'); end if;
      foreach part in array string_to_array(v, ',') loop
        if part !~ '^([01]?\d|2[0-3]):[0-5]\d-([01]?\d|2[0-3]):[0-5]\d$' then
          perform public._fail('VALIDATION', 'Giờ hành chính dạng 07:30-11:30,13:30-17:00.');
        end if;
        a := split_part(part, '-', 1)::time;
        b := split_part(part, '-', 2)::time;
        if a >= b or (prev is not null and a < prev) then
          perform public._fail('VALIDATION', 'Mỗi khung giờ phải bắt đầu trước khi kết thúc và không chồng lên khung trước.');
        end if;
        prev := b;
      end loop;
    elsif k = 'WORK_DAYS' then
      v := regexp_replace(v, '\s+', '', 'g');
      if v !~ '^[1-7](,[1-7])*$' then perform public._fail('VALIDATION', 'Ngày làm việc dạng 1,2,3,4,5 (1 = Thứ 2 … 7 = Chủ nhật).'); end if;
      v := (select string_agg(x, ',' order by x) from (select distinct x from unnest(string_to_array(v, ',')) x) s);
    elsif k = 'SLA_DAYS' then
      v := upper(regexp_replace(v, '\s+', '', 'g'));
      foreach lvl in array array['URGENT', 'HIGH', 'MEDIUM', 'LOW'] loop
        if v !~ ('(^|,)' || lvl || ':[1-9]\d{0,2}(,|$)') then
          perform public._fail('VALIDATION', 'Hạn theo ưu tiên cần đủ 4 mức, dạng URGENT:1,HIGH:3,MEDIUM:5,LOW:10 (số ngày dương).');
        end if;
      end loop;
      if v !~ '^[A-Z]+:\d+(,[A-Z]+:\d+)*$' then perform public._fail('VALIDATION', 'Hạn theo ưu tiên dạng URGENT:1,HIGH:3,MEDIUM:5,LOW:10.'); end if;
    elsif k = 'NOTIFY_THRESHOLD_EMAIL' then
      v := upper(v);
      if v not in ('Y', 'N') then perform public._fail('VALIDATION', 'Gửi email khi vượt ngưỡng: Y hoặc N.'); end if;
    elsif k = any (ints) then
      if v !~ '^\d{1,3}$' then perform public._fail('VALIDATION', format('%s phải là số nguyên không âm.', k)); end if;
      if k = 'DIGEST_HOUR' and v::int > 23 then perform public._fail('VALIDATION', 'Giờ gửi email tổng hợp từ 0 đến 23.'); end if;
      if k in ('THRESHOLD_DEV_PICKUP_DAYS', 'THRESHOLD_BA_TEST_DAYS', 'BOARD_DONE_DAYS', 'INVITE_DAYS', 'NOTIFY_KEEP_DAYS', 'LOG_KEEP_DAYS', 'BACKUP_KEEP')
         and v::int < 1 then
        perform public._fail('VALIDATION', format('%s phải lớn hơn 0.', k));
      end if;
      v := v::int::text;
    end if;
    update public.config set value = v, updated_at = now(), updated_by = auth.uid() where key = k and value is distinct from v;
    if found then changed := changed || (k || '=' || v); end if;
  end loop;
  if cardinality(changed) > 0 then perform public._admin_log('ADMIN_CONFIG', 'Sửa cấu hình: ' || array_to_string(changed, '; ')); end if;
  return (select jsonb_object_agg(key, value) from public.config);
end;
$$;

-- ---------- Hạn mức và lỗi ----------
create or replace function public.admin_usage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh';
begin
  perform public._require_lead();
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'db_limit_bytes', 500 * 1024 * 1024,
    'tasks', (select count(*) from public.tasks where not is_deleted),
    'tasks_legacy', (select count(*) from public.tasks where not is_deleted and legacy_ref is not null),
    'attachments', (select count(*) from public.attachments),
    'attachment_bytes', (select coalesce(sum(size_bytes), 0) from public.attachments),
    'users_active', (select count(*) from public.profiles where status = 'ACTIVE'),
    'email_today', (select count(*) from public.notify_queue where channel = 'EMAIL' and sent_at >= v_today),
    'email_day_limit', 500,
    'telegram_today', (select count(*) from public.notify_queue where channel = 'TELEGRAM' and sent_at >= v_today),
    'queue_pending', (select count(*) from public.notify_queue where sent_at is null and retry < 3),
    'queue_failed', (select count(*) from public.notify_queue where sent_at is null and retry >= 3),
    'errors_24h', (select count(*) from public.app_logs where level = 'ERROR' and at > now() - interval '24 hours'),
    'feedback_new', (select count(*) from public.feedback where status = 'NEW'),
    'logs', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'level', l.level, 'action', l.action,
                                                          'user', l.user_id, 'message', l.message) order by l.at desc)
                        from (select * from public.app_logs order by at desc limit 50) l), '[]'),
    'failed', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'at', q.created_at, 'channel', q.channel, 'event', q.event,
                                                            'task_id', q.task_id, 'to', q.to_email, 'error', q.error) order by q.created_at desc)
                          from (select * from public.notify_queue where sent_at is null and retry >= 3 order by created_at desc limit 20) q), '[]')
  );
end;
$$;

-- ---------- Góp ý ----------
-- Thông báo không gắn task (góp ý): task_id trống, mở trang /gop-y.
create or replace function public.feedback_add(p jsonb)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := public._require_active();
  v_kind text := upper(coalesce(p ->> 'kind', ''));
  v_body text := trim(coalesce(p ->> 'body', ''));
  v_task text := nullif(trim(coalesce(p ->> 'task_id', '')), '');
  v_id   bigint;
  me     public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if v_kind not in ('BUG', 'IDEA', 'QUESTION') then perform public._fail('VALIDATION', 'Hãy chọn Báo lỗi, Góp ý hoặc Hỏi cách dùng.'); end if;
  if length(v_body) < 5 then perform public._fail('VALIDATION', 'Hãy mô tả rõ hơn (ít nhất 5 ký tự).'); end if;
  if length(v_body) > 5000 then perform public._fail('VALIDATION', 'Nội dung tối đa 5.000 ký tự.'); end if;
  if (select count(*) from public.feedback where user_id = me.id and created_at > now() - interval '1 hour') >= 20 then
    perform public._fail('VALIDATION', 'Bạn đã gửi nhiều góp ý trong 1 giờ qua, hãy thử lại sau.');
  end if;
  if v_task is not null and not exists (select 1 from public.tasks t where t.id = v_task and public.task_visible_for(t, me.id)) then
    v_task := null;
  end if;
  insert into public.feedback (user_id, email, role, kind, page, task_id, body, client_info)
  values (me.id, me.email, v_role, v_kind, left(coalesce(p ->> 'page', ''), 300), v_task, v_body, left(coalesce(p ->> 'client_info', ''), 500))
  returning id into v_id;
  insert into public.notifications (user_id, task_id, event, text, actor, body)
  select l.id, null, 'FEEDBACK',
         case v_kind when 'BUG' then 'Báo lỗi mới' when 'IDEA' then 'Góp ý mới' else 'Câu hỏi mới' end || ' #' || v_id,
         me.id, left(v_body, 500)
    from public.profiles l where l.role = 'LEAD' and l.status = 'ACTIVE' and l.id <> me.id;
  return v_id;
end;
$$;

-- Team Lead đổi trạng thái / trả lời; người gửi nhận thông báo khi có câu trả lời mới.
create or replace function public.feedback_reply(p_id bigint, p_status text, p_reply text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me    uuid := public._require_lead();
  f     public.feedback;
  v_rep text := nullif(trim(coalesce(p_reply, '')), '');
begin
  select * into f from public.feedback where id = p_id for update;
  if f.id is null then perform public._fail('NOT_FOUND', 'Không tìm thấy góp ý.'); end if;
  if p_status not in ('NEW', 'DOING', 'DONE', 'WONTFIX') then perform public._fail('VALIDATION', 'Trạng thái không hợp lệ.'); end if;
  if length(coalesce(v_rep, '')) > 5000 then perform public._fail('VALIDATION', 'Câu trả lời tối đa 5.000 ký tự.'); end if;
  update public.feedback set status = p_status,
         reply = coalesce(v_rep, reply),
         replied_by = case when v_rep is not null then me else replied_by end,
         replied_at = case when v_rep is not null then now() else replied_at end
   where id = p_id
  returning * into f;
  if f.user_id is not null and f.user_id <> me and (v_rep is not null) then
    insert into public.notifications (user_id, task_id, event, text, actor, body)
    values (f.user_id, null, 'FEEDBACK', format('Team Lead đã trả lời góp ý #%s', f.id), me, left(v_rep, 500));
  end if;
  return to_jsonb(f);
end;
$$;

-- ---------- Ghi lỗi phía web ----------
-- Mỗi người tối đa 30 lỗi / giờ (tránh vòng lặp lỗi ghi tràn bảng). Trả true nếu đã ghi.
create or replace function public.log_client_error(p_action text, p_message text, p_stack text default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public._require_active();
  if (select count(*) from public.app_logs where user_id = auth.uid() and action like 'WEB:%' and at > now() - interval '1 hour') >= 30 then
    return false;
  end if;
  insert into public.app_logs (level, action, user_id, message, stack)
  values ('ERROR', 'WEB:' || left(coalesce(nullif(trim(p_action), ''), 'unknown'), 80), auth.uid(),
          left(coalesce(p_message, ''), 2000), left(p_stack, 4000));
  return true;
end;
$$;

revoke all on function public._require_lead(), public._admin_log(text, text) from public, anon, authenticated;
revoke all on function public.admin_save_unit(jsonb), public.admin_delete_unit(text), public.admin_save_holidays(jsonb),
  public.admin_delete_holiday(date), public.admin_save_template(jsonb), public.admin_delete_template(bigint),
  public.admin_save_config(jsonb), public.admin_usage(), public.feedback_add(jsonb), public.feedback_reply(bigint, text, text),
  public.log_client_error(text, text, text) from public, anon;
grant execute on function public.admin_save_unit(jsonb), public.admin_delete_unit(text), public.admin_save_holidays(jsonb),
  public.admin_delete_holiday(date), public.admin_save_template(jsonb), public.admin_delete_template(bigint),
  public.admin_save_config(jsonb), public.admin_usage(), public.feedback_add(jsonb), public.feedback_reply(bigint, text, text),
  public.log_client_error(text, text, text) to authenticated;

-- Sửa trực tiếp các bảng danh mục / góp ý chỉ qua hàm ở trên (có kiểm tra + ghi nhật ký).
revoke insert, update, delete on public.units, public.holidays, public.templates, public.config from authenticated;
revoke insert, update, delete on public.feedback from authenticated;
