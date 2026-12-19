-- Tuần 5 – thông báo (NotifyService.onTransitions / onComment):
-- mỗi bước chuyển và mỗi bình luận sinh sự kiện ngay trong CSDL (không phụ thuộc web):
--   * notifications: chuông trong app (Realtime), luôn ghi;
--   * notify_queue: hàng đợi gửi email tức thời / Telegram theo cài đặt từng người (Edge Function notify-dispatch gửi đi).
-- Người gây ra sự kiện không nhận; người đã tắt sự kiện đó (notify_events) không nhận; chỉ báo người đang hoạt động.

alter table public.notifications add column if not exists actor uuid references public.profiles (id) on delete set null;
alter table public.notifications add column if not exists body text not null default '';
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;
create index if not exists notify_queue_pending_idx on public.notify_queue (created_at) where sent_at is null;

-- Mặc định cho người mới: chuông mọi sự kiện, email tổng hợp 8h bật, email tức thời TẮT (quyết định 3, kế hoạch Tuần 5).
alter table public.profiles alter column notify_email_instant set default false;

-- Nhãn sự kiện (giống NOTIFY_EVENTS cũ) – dùng cho tiêu đề email / Telegram.
create or replace function public._event_label(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p
    when 'APPROVAL'   then 'Có yêu cầu chờ duyệt'
    when 'NEED_INFO'  then 'Yêu cầu bị trả về cần bổ sung'
    when 'ASSIGNED'   then 'Được giao task'
    when 'READY_TEST' then 'DEV đã upcode, chờ test'
    when 'TEST_FAIL'  then 'Kiểm tra chưa OK / Team Lead trả về'
    when 'TEST_OK'    then 'Kiểm tra OK, chờ xác nhận'
    when 'DONE'       then 'Task đã hoàn thành'
    when 'COMMENT'    then 'Bình luận mới'
    when 'ALERT'      then 'Vượt ngưỡng, sắp đến hạn, quá hạn'
    else p end
$$;

-- Gửi 1 sự kiện cho danh sách người nhận (lọc người gây ra, người không hoạt động, người tắt sự kiện,
-- người không xem được task). Trả số người nhận.
create or replace function public._notify(p_task text, p_event text, p_to uuid[], p_actor uuid, p_head text, p_body text default '')
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t   public.tasks;
  u   public.profiles;
  n   int := 0;
  v_payload jsonb;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null then return 0; end if;
  v_payload := jsonb_build_object('head', p_head, 'body', left(coalesce(p_body, ''), 2000), 'title', t.title,
                                  'actor', (select coalesce(nullif(name, ''), email) from public.profiles where id = p_actor));
  for u in
    select p.* from public.profiles p
     where p.id = any (p_to) and p.id is distinct from p_actor and p.status = 'ACTIVE'
       and (p.notify_events is null or p_event = any (p.notify_events))
       and public.task_visible_for(t, p.id)
  loop
    insert into public.notifications (user_id, task_id, event, text, actor, body)
    values (u.id, t.id, p_event, p_head, p_actor, left(coalesce(p_body, ''), 500));
    if u.notify_email and u.notify_email_instant then
      insert into public.notify_queue (to_user, to_email, channel, event, task_id, payload)
      values (u.id, u.email, 'EMAIL', p_event, t.id, v_payload);
    end if;
    if u.notify_telegram and u.telegram_chat_id is not null then
      insert into public.notify_queue (to_user, to_email, channel, event, task_id, payload)
      values (u.id, u.email, 'TELEGRAM', p_event, t.id, v_payload);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Team Lead đang hoạt động.
create or replace function public._leads()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(id), '{}') from public.profiles where role = 'LEAD' and status = 'ACTIVE'
$$;

-- Bước chuyển → sự kiện (onTransitions). Chạy cuối giao dịch (trigger hoãn) để đọc được ghi chú / lý do của bước.
create or replace function public._on_status_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t      public.tasks;
  v_body text;
begin
  if new.from_status is null then return null; end if;
  select * into t from public.tasks where id = new.task_id;
  if t.legacy_ref is not null then return null; end if;   -- dữ liệu chuyển từ Excel / thử tải: không báo
  select c.body into v_body from public.comments c
   where c.task_id = new.task_id and c.author = new."by" and c.kind in ('RETURN', 'NOTE') and c.created_at = new.at and not c.is_deleted
   order by c.id desc limit 1;
  case new.to_status
    when 'PENDING_APPROVAL' then
      perform public._notify(t.id, 'APPROVAL', public._leads(), new."by", 'Yêu cầu chờ Team Lead duyệt', v_body);
    when 'NEED_INFO' then
      perform public._notify(t.id, 'NEED_INFO', array[t.reporter], new."by", 'Team Lead trả về, cần bổ sung thông tin', v_body);
    when 'TODO' then
      perform public._notify(t.id, 'ASSIGNED', array[t.assignee], new."by",
        'Bạn được giao task' || coalesce(', hạn ' || to_char(t.due_date, 'DD/MM/YYYY'), ''), v_body);
    when 'READY_TEST' then
      perform public._notify(t.id, 'READY_TEST', array[coalesce(t.tester, t.reporter)], new."by", 'DEV đã upcode site chính, chờ bạn test', v_body);
    when 'TEST_FAIL' then
      perform public._notify(t.id, 'TEST_FAIL', array[t.assignee], new."by",
        case when new.from_status = 'TEST_OK' then 'Team Lead không xác nhận, trả về DEV' else 'Kiểm tra chưa OK' end, v_body);
    when 'TEST_OK' then
      perform public._notify(t.id, 'TEST_OK', public._leads(), new."by", 'Kiểm tra OK, chờ Team Lead xác nhận', v_body);
    when 'DONE' then
      perform public._notify(t.id, 'DONE', array[t.reporter, t.assignee, coalesce(t.tester, t.reporter)], new."by", 'Task đã hoàn thành', v_body);
    else null;
  end case;
  return null;
end;
$$;

drop trigger if exists status_log_notify on public.status_log;
create constraint trigger status_log_notify
  after insert on public.status_log
  deferrable initially deferred
  for each row execute function public._on_status_log();

-- Bình luận (onComment): báo người tạo, DEV, BA test và người được nhắc tên (@) – chỉ người xem được task.
create or replace function public._on_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
begin
  if new.kind <> 'COMMENT' then return null; end if;
  select * into t from public.tasks where id = new.task_id;
  if t.legacy_ref is not null then return null; end if;
  if cardinality(new.mentions) > 0 then
    perform public._notify(t.id, 'COMMENT', new.mentions, new.author, 'Nhắc tên bạn trong bình luận', new.body);
  end if;
  perform public._notify(t.id, 'COMMENT',
    array(select x from unnest(array[t.reporter, t.assignee, coalesce(t.tester, t.reporter)]) x
           where x is not null and not (x = any (new.mentions))),
    new.author, 'Bình luận mới', new.body);
  return null;
end;
$$;

drop trigger if exists comments_notify on public.comments;
create trigger comments_notify
  after insert on public.comments
  for each row execute function public._on_comment();

-- Chuông: 30 thông báo gần nhất của mình + số chưa đọc (RLS: chỉ của mình; tiêu đề task theo quyền xem).
create or replace function public.my_notifications(p_limit int default 30)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'unread', (select count(*) from public.notifications where user_id = auth.uid() and read_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'task_id', n.task_id, 'title', t.title, 'event', n.event, 'text', n.text,
                                          'body', n.body, 'actor', n.actor, 'created_at', n.created_at, 'read', n.read_at is not null)
                       order by n.created_at desc, n.id desc)
        from (select * from public.notifications where user_id = auth.uid()
               order by created_at desc, id desc limit least(greatest(coalesce(p_limit, 30), 1), 100)) n
        left join public.tasks t on t.id = n.task_id), '[]'))
$$;

-- Đánh dấu đã đọc: 1 thông báo, hoặc tất cả (p_id null).
create or replace function public.notifications_read(p_id bigint default null)
returns int
language sql
volatile
security invoker
set search_path = ''
as $$
  with u as (
    update public.notifications set read_at = now()
     where user_id = auth.uid() and read_at is null and (p_id is null or id = p_id)
    returning 1)
  select count(*)::int from u
$$;

revoke all on function public._event_label(text), public._notify(text, text, uuid[], uuid, text, text), public._leads(),
  public._on_status_log(), public._on_comment() from public, anon, authenticated;
revoke all on function public.my_notifications(int), public.notifications_read(bigint) from public, anon;
grant execute on function public.my_notifications(int), public.notifications_read(bigint) to authenticated;

-- Chuông cập nhật tức thì.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
