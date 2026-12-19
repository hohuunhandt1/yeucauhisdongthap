-- Tuần 5 – việc chạy nền (thay trigger theo giờ của Apps Script: NotifyService.thresholdCheck / dailyDigest, OpsService.monitor):
--   * mỗi phút  : nếu hàng đợi có tin chưa gửi thì gọi Edge Function notify-dispatch (email SMTP Gmail, Telegram);
--   * mỗi giờ   : nhắc vượt ngưỡng / sắp đến hạn / quá hạn (chỉ trong giờ làm việc), xếp email tổng hợp theo digest_hour,
--                 giám sát lỗi + góp ý mới gửi Team Lead;
--   * 2h sáng   : dọn hàng đợi, log, thông báo đã đọc cũ.
-- Khóa nội bộ giữa pg_cron và Edge Function tự sinh, cất trong Supabase Vault (không ai phải nhập hay biết).
-- Telegram: mã liên kết dùng 1 lần (Edge Function telegram nhận webhook /start <mã>).

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.notify_queue add column if not exists locked_until timestamptz;
alter table public.notify_queue alter column task_id drop not null;

-- Mỗi mốc nhắc chỉ 1 lần: khóa "trạng thái@lúc vào bước", "DUE_SOON@ngày hạn", "OVERDUE@ngày hạn" (như bản cũ).
create table if not exists public.alert_sent (
  task_id  text not null references public.tasks (id) on delete cascade,
  key      text not null,
  at       timestamptz not null default now(),
  primary key (task_id, key)
);
alter table public.alert_sent enable row level security;

-- Lần chạy gần nhất của từng việc (Quản trị → Hạn mức & lỗi).
create table if not exists public.job_runs (
  job     text primary key,
  at      timestamptz not null default now(),
  result  jsonb not null default '{}'
);
alter table public.job_runs enable row level security;

create table if not exists public.telegram_links (
  code        text primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  expires_at  timestamptz not null
);
alter table public.telegram_links enable row level security;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'jobs_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'jobs_key',
                                'Khóa nội bộ pg_cron → Edge Function notify-dispatch (tự sinh)');
  end if;
end $$;

-- ---------- Tiện ích ----------
create or replace function public._in_work_time(p_at timestamptz default now())
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_work_day(l::date)
     and exists (select 1 from public.work_windows() w where l::time >= w.w_start and l::time < w.w_end)
    from (select p_at at time zone 'Asia/Ho_Chi_Minh' as l) x
$$;

create or replace function public._job_mark(p_job text, p_result jsonb)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.job_runs (job, at, result) values (p_job, now(), coalesce(p_result, '{}'))
  on conflict (job) do update set at = excluded.at, result = excluded.result
$$;

-- Bell + hàng đợi cho 1 tin nhắc (sự kiện ALERT). Email nhắc theo NOTIFY_THRESHOLD_EMAIL và notify_email
-- (không cần email tức thời, như bản cũ); Telegram nếu đã kết nối.
create or replace function public._alert_send(p_task text, p_to uuid[], p_text text, p_mail boolean)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  u public.profiles;
  n int := 0;
  v_payload jsonb;
begin
  select * into t from public.tasks where id = p_task;
  if t.id is null then return 0; end if;
  v_payload := jsonb_build_object('head', p_text, 'body', '', 'title', t.title, 'actor', null);
  for u in
    select p.* from public.profiles p
     where p.id = any (p_to) and p.status = 'ACTIVE'
       and (p.notify_events is null or 'ALERT' = any (p.notify_events))
       and public.task_visible_for(t, p.id)
  loop
    insert into public.notifications (user_id, task_id, event, text, body) values (u.id, t.id, 'ALERT', p_text, '');
    if p_mail and u.notify_email then
      insert into public.notify_queue (to_user, to_email, channel, event, task_id, payload)
      values (u.id, u.email, 'EMAIL', 'ALERT', t.id, v_payload);
    end if;
    if u.notify_telegram and u.telegram_chat_id is not null then
      insert into public.notify_queue (to_user, to_email, channel, event, task_id, payload)
      values (u.id, u.email, 'TELEGRAM', 'ALERT', t.id, v_payload);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------- Nhắc ngưỡng / hạn (thresholdCheck) ----------
create or replace function public.job_thresholds(p_force boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now   timestamptz := now();
  v_hpd   numeric := public.hours_per_day();
  v_soon  int := public._cfg_num('DUE_SOON_DAYS', 1)::int;
  v_mail  boolean := upper(coalesce((select value from public.config where key = 'NOTIFY_THRESHOLD_EMAIL'), 'Y')) <> 'N';
  v_leads uuid[] := public._leads();
  v_dev   numeric;
  v_ba    numeric;
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
  r       record;
  v_age   numeric;
  v_alert text;
  v_key   text;
  v_text  text;
  v_left  int;
  v_to    uuid[];
  v_dmy   text;
  v_new   int := 0;
  v_sent  int := 0;
begin
  if not p_force and not public._in_work_time(v_now) then
    return jsonb_build_object('skipped', 'Ngoài giờ làm việc');
  end if;
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();

  for r in
    select t.id, t.status, t.assignee, t.reporter, t.tester, t.due_date, s.name as status_name,
           public._waiting(t) as w, e.ent
      from public.tasks t
      join public.statuses s on s.code = t.status
      cross join lateral (select public._entered_at(t.id, t.status, t.created_at) as ent) e
     where not t.is_deleted and t.status not in ('DONE', 'DRAFT')
  loop
    -- Vượt ngưỡng: DEV chưa nhận việc / BA chưa test.
    if r.status in ('TODO', 'TEST_FAIL', 'READY_TEST') then
      v_age := public._wh(r.ent, v_now, v_ws, v_we, v_days, v_hol);
      v_alert := public._alert(r.status, v_age, v_dev, v_ba);
      if v_alert is not null then
        v_key := r.status || '@' || floor(extract(epoch from r.ent))::bigint;
        insert into public.alert_sent (task_id, key) values (r.id, v_key) on conflict do nothing;
        if found then
          v_text := v_alert || ': ' || r.status_name || ' ' || replace(round(v_age / v_hpd, 1)::text, '.', ',') || ' ngày làm việc';
          v_to := case when r.status in ('TODO', 'TEST_FAIL') then array[r.assignee, r.reporter]
                       else array[coalesce(r.tester, r.reporter)] end || v_leads;
          v_new := v_new + 1;
          v_sent := v_sent + public._alert_send(r.id, v_to, v_text, v_mail);
        end if;
      end if;
    end if;

    -- Hạn hoàn thành: "sắp đến hạn" 1 lần và "quá hạn" 1 lần cho mỗi ngày hạn.
    if r.due_date is not null then
      v_left := public.work_days_until(r.due_date, v_now);
      v_dmy := to_char(r.due_date, 'DD/MM/YYYY');
      v_key := null;
      if v_left < 0 then
        v_key := 'OVERDUE@' || r.due_date;
        v_text := 'Quá hạn hoàn thành (hạn ' || v_dmy || ')';
      elsif v_left <= v_soon then
        v_key := 'DUE_SOON@' || r.due_date;
        v_text := case when v_left = 0 then 'Đến hạn hôm nay (' || v_dmy || ')'
                       else 'Sắp đến hạn: còn ' || v_left || ' ngày làm việc (hạn ' || v_dmy || ')' end;
      end if;
      if v_key is not null then
        insert into public.alert_sent (task_id, key) values (r.id, v_key) on conflict do nothing;
        if found then
          v_to := case when r.w ->> 'who' = 'LEAD' then v_leads
                       when r.w ->> 'who' is not null then array[(r.w ->> 'who')::uuid] else '{}' end;
          if v_left < 0 then v_to := v_to || v_leads; end if;
          v_new := v_new + 1;
          v_sent := v_sent + public._alert_send(r.id, v_to, v_text, v_mail);
        end if;
      end if;
    end if;
  end loop;
  return jsonb_build_object('alerts', v_new, 'recipients', v_sent);
end;
$$;

-- ---------- Email tổng hợp (dailyDigest / digestFor) ----------
-- Nội dung tổng hợp của 1 người: việc đang chờ mình, vượt ngưỡng, quá hạn (chỉ task mình xem được).
create or replace function public._digest_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  u       public.profiles;
  v_lead  boolean;
  v_now   timestamptz := now();
  v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  v_hpd   numeric := public.hours_per_day();
  v_dev   numeric;
  v_ba    numeric;
  v_ws    time[];
  v_we    time[];
  v_days  int[];
  v_hol   date[];
  v_out   jsonb;
begin
  select * into u from public.profiles where id = p_user;
  v_lead := u.role = 'LEAD';
  select dev_limit, ba_limit into v_dev, v_ba from public._alert_limits();
  select ws, we, days, hol into v_ws, v_we, v_days, v_hol from public._work_ctx();
  with vis as materialized (
    select t.*, s.name as status_name, s.sort_order, public._waiting(t) as w,
           case when t.status in ('TODO', 'TEST_FAIL', 'READY_TEST')
                then public._wh(public._entered_at(t.id, t.status, t.created_at), v_now, v_ws, v_we, v_days, v_hol) end as age,
           v_lead or p_user in (t.reporter, t.assignee, t.tester) as involved
      from public.tasks t join public.statuses s on s.code = t.status
     where not t.is_deleted and t.status <> 'DONE' and public.task_visible_for(t, p_user)
  ), f as (
    select vis.*, public._alert(vis.status, coalesce(vis.age, 0), v_dev, v_ba) as alert,
           (vis.w ->> 'who' = 'LEAD' and v_lead) or (vis.w ->> 'who' = p_user::text) as for_me
      from vis
  )
  select jsonb_build_object(
    'name', coalesce(nullif(u.name, ''), u.email),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'status', status, 'status_name', status_name,
                                                             'what', w ->> 'what', 'days', round(coalesce(age, 0) / v_hpd, 1))
                                          order by sort_order, coalesce(due_date, date '9999-12-31'), id)
                           from f where for_me), '[]'),
    'alerts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'note', alert) order by id)
                          from f where involved and alert is not null), '[]'),
    'overdue', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'note', 'hạn ' || to_char(due_date, 'DD/MM/YYYY'))
                                          order by due_date, id)
                           from f where involved and due_date < v_today and status <> 'DRAFT'), '[]')
  ) into v_out;
  return v_out;
end;
$$;

-- Xếp email tổng hợp vào hàng đợi cho người có digest_hour = giờ hiện tại (chỉ ngày làm việc); không có gì thì không gửi.
create or replace function public.job_digest(p_hour int default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_local timestamp := now() at time zone 'Asia/Ho_Chi_Minh';
  v_hour  int := coalesce(p_hour, extract(hour from v_local)::int);
  v_start timestamptz := date_trunc('day', v_local) at time zone 'Asia/Ho_Chi_Minh';
  u       public.profiles;
  d       jsonb;
  v_sent  int := 0;
  v_empty int := 0;
begin
  if not public.is_work_day(v_local::date) then return jsonb_build_object('skipped', 'Ngày nghỉ'); end if;
  for u in
    select p.* from public.profiles p
     where p.status = 'ACTIVE' and p.notify_email and p.digest_hour = v_hour
       and not exists (select 1 from public.notify_queue q
                        where q.to_user = p.id and q.event = 'DIGEST' and q.created_at >= v_start)
  loop
    d := public._digest_for(u.id);
    if jsonb_array_length(d -> 'waiting') + jsonb_array_length(d -> 'alerts') + jsonb_array_length(d -> 'overdue') = 0 then
      v_empty := v_empty + 1;
      continue;
    end if;
    insert into public.notify_queue (to_user, to_email, channel, event, payload) values (u.id, u.email, 'EMAIL', 'DIGEST', d);
    v_sent := v_sent + 1;
  end loop;
  return jsonb_build_object('hour', v_hour, 'queued', v_sent, 'empty', v_empty);
end;
$$;

-- Nút "Gửi thử cho tôi" (Cài đặt → Thông báo): xếp email tổng hợp của chính mình, gửi cả khi trống. Tối đa 5 lần / giờ.
create or replace function public.digest_test()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me public.profiles;
  d  jsonb;
begin
  perform public._require_active();
  select * into me from public.profiles where id = auth.uid();
  if (select count(*) from public.notify_queue where to_user = me.id and event = 'DIGEST'
         and created_at > now() - interval '1 hour') >= 5 then
    perform public._fail('VALIDATION', 'Bạn đã gửi thử 5 lần trong 1 giờ qua, hãy thử lại sau.');
  end if;
  d := public._digest_for(me.id) || jsonb_build_object('test', true);
  insert into public.notify_queue (to_user, to_email, channel, event, payload) values (me.id, me.email, 'EMAIL', 'DIGEST', d);
  return jsonb_build_object('email', me.email, 'waiting', jsonb_array_length(d -> 'waiting'),
                            'alerts', jsonb_array_length(d -> 'alerts'), 'overdue', jsonb_array_length(d -> 'overdue'));
end;
$$;

-- ---------- Giám sát (OpsService.monitor): lỗi và góp ý mới từ lần trước → email Team Lead ----------
create or replace function public.job_monitor()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_last   timestamptz := coalesce((select at from public.job_runs where job = 'monitor'), now() - interval '1 hour');
  v_err    int;
  v_fb     int;
  v_failed int;
  v_body   jsonb;
  u        public.profiles;
begin
  select count(*) into v_err from public.app_logs where level = 'ERROR' and at > v_last;
  select count(*) into v_fb from public.feedback where created_at > v_last;
  select count(*) into v_failed from public.notify_queue where sent_at is null and retry >= 3 and created_at > v_last;
  if v_err + v_fb + v_failed > 0 then
    v_body := jsonb_build_object(
      'errors', v_err, 'feedback', v_fb, 'failed', v_failed,
      'error_items', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'action', action, 'message', left(message, 300)) order by at desc)
                                 from (select * from public.app_logs where level = 'ERROR' and at > v_last order by at desc limit 10) l), '[]'),
      'feedback_items', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'email', email, 'body', left(body, 300)) order by created_at desc)
                                    from (select * from public.feedback where created_at > v_last order by created_at desc limit 10) f), '[]'));
    for u in select p.* from public.profiles p where p.status = 'ACTIVE' and p.role = 'LEAD' loop
      insert into public.notify_queue (to_user, to_email, channel, event, payload) values (u.id, u.email, 'EMAIL', 'MONITOR', v_body);
    end loop;
  end if;
  return jsonb_build_object('errors', v_err, 'feedback', v_fb, 'failed', v_failed);
end;
$$;

-- ---------- Dọn dẹp 2h sáng ----------
create or replace function public.job_cleanup()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_q int;
  v_l int;
  v_n int;
begin
  delete from public.notify_queue
   where created_at < now() - make_interval(days => public._cfg_num('NOTIFY_KEEP_DAYS', 60)::int)
     and (sent_at is not null or retry >= 3);
  get diagnostics v_q = row_count;
  delete from public.app_logs where at < now() - make_interval(days => public._cfg_num('LOG_KEEP_DAYS', 90)::int);
  get diagnostics v_l = row_count;
  delete from public.notifications where read_at is not null and created_at < now() - interval '90 days';
  get diagnostics v_n = row_count;
  delete from public.telegram_links where expires_at < now();
  perform public._job_mark('cleanup', jsonb_build_object('queue', v_q, 'logs', v_l, 'notifications', v_n));
  return jsonb_build_object('queue', v_q, 'logs', v_l, 'notifications', v_n);
end;
$$;

-- ---------- Gọi Edge Function gửi tin (chỉ khi có tin chờ) ----------
create or replace function public._jobs_kick()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.notify_queue
              where sent_at is null and retry < 3 and channel in ('EMAIL', 'TELEGRAM')
                and (locked_until is null or locked_until < now())) then
    perform net.http_post(
      url := 'https://jfxvzzegmbqavrrrkmgq.supabase.co/functions/v1/notify-dispatch',
      body := '{"job":"dispatch"}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json',
                                    'x-jobs-key', (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_key')),
      timeout_milliseconds := 55000);
  end if;
end;
$$;

-- Việc mỗi giờ: mỗi phần chạy riêng, phần lỗi ghi app_logs và không chặn phần khác.
create or replace function public.job_hourly()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_out jsonb := '{}';
  v     jsonb;
begin
  begin
    v := public.job_thresholds();
    v_out := v_out || jsonb_build_object('thresholds', v);
  exception when others then
    insert into public.app_logs (level, action, message) values ('ERROR', 'JOB:thresholds', sqlerrm);
  end;
  begin
    v := public.job_digest();
    v_out := v_out || jsonb_build_object('digest', v);
  exception when others then
    insert into public.app_logs (level, action, message) values ('ERROR', 'JOB:digest', sqlerrm);
  end;
  begin
    v := public.job_monitor();
    v_out := v_out || jsonb_build_object('monitor', v);
    perform public._job_mark('monitor', v);
  exception when others then
    insert into public.app_logs (level, action, message) values ('ERROR', 'JOB:monitor', sqlerrm);
  end;
  perform public._job_mark('hourly', v_out);
  perform public._jobs_kick();
  return v_out;
end;
$$;

-- ---------- Dành cho Edge Function (khóa quản trị) ----------
create or replace function public.jobs_key_ok(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_key) >= 32 and p_key = (select decrypted_secret from vault.decrypted_secrets where name = 'jobs_key'), false)
$$;

-- Lấy tối đa p_limit tin chưa gửi, khóa 5 phút (for update skip locked: 2 lần chạy chồng nhau không gửi trùng).
-- Email tạm dừng khi hôm nay đã gửi 400 (Gmail giới hạn ~500 người nhận / ngày); chuông và Telegram vẫn chạy.
create or replace function public.job_claim(p_limit int default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_start timestamptz := date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh';
  v_mail  boolean := (select count(*) from public.notify_queue where channel = 'EMAIL' and sent_at >= v_start) < 400;
  v_out   jsonb;
begin
  with c as (
    select q.id from public.notify_queue q
     where q.sent_at is null and q.retry < 3 and q.channel in ('EMAIL', 'TELEGRAM')
       and (q.locked_until is null or q.locked_until < now())
       and (q.channel <> 'EMAIL' or v_mail)
     order by q.id
     limit greatest(1, least(p_limit, 200))
     for update skip locked
  ), u as (
    update public.notify_queue q set locked_until = now() + interval '5 minutes'
      from c where q.id = c.id
    returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', u.id, 'channel', u.channel, 'event', u.event, 'label', public._event_label(u.event),
           'task_id', u.task_id, 'payload', u.payload, 'to_user', u.to_user,
           'to_email', coalesce(p.email, u.to_email), 'name', coalesce(nullif(p.name, ''), p.email, u.to_email),
           'chat_id', p.telegram_chat_id) order by u.id), '[]')
    into v_out
    from u left join public.profiles p on p.id = u.to_user;
  return jsonb_build_object('items', v_out, 'email_paused', not v_mail);
end;
$$;

-- Ghi kết quả gửi: p_sent = id đã gửi; p_failed = [{id, error}] (thử lại tối đa 3 lần).
create or replace function public.job_done(p_sent bigint[], p_failed jsonb default '[]')
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  update public.notify_queue set sent_at = now(), error = null, locked_until = null
   where id = any (coalesce(p_sent, '{}'));
  update public.notify_queue q set retry = q.retry + 1, error = left(f.error, 500), locked_until = null
    from jsonb_to_recordset(coalesce(p_failed, '[]')) as f(id bigint, error text)
   where q.id = f.id;
  perform public._job_mark('dispatch', jsonb_build_object('sent', coalesce(array_length(p_sent, 1), 0),
                                                          'failed', jsonb_array_length(coalesce(p_failed, '[]'))));
end;
$$;

-- ---------- Telegram ----------
-- Web: lấy mã liên kết dùng 1 lần (15 phút) và tên bot để mở t.me/<bot>?start=<mã>.
create or replace function public.telegram_link_code()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code text := encode(extensions.gen_random_bytes(12), 'hex');
  v_bot  text := coalesce((select value from public.config where key = 'TELEGRAM_BOT_NAME'), '');
begin
  perform public._require_active();
  if v_bot = '' then perform public._fail('VALIDATION', 'Team Lead chưa thiết lập bot Telegram.'); end if;
  delete from public.telegram_links where user_id = auth.uid() or expires_at < now();
  insert into public.telegram_links (code, user_id, expires_at) values (v_code, auth.uid(), now() + interval '15 minutes');
  return jsonb_build_object('code', v_code, 'bot', v_bot, 'url', 'https://t.me/' || v_bot || '?start=' || v_code);
end;
$$;

create or replace function public.telegram_unlink()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.profiles set telegram_chat_id = null, notify_telegram = false where id = auth.uid()
$$;

-- Edge Function (webhook): ghép chat_id vào hồ sơ theo mã; trả tên người dùng hoặc null nếu mã sai / hết hạn.
create or replace function public.telegram_bind(p_code text, p_chat text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_name text;
begin
  delete from public.telegram_links where code = p_code and expires_at > now() returning user_id into v_user;
  if v_user is null then return null; end if;
  update public.profiles set telegram_chat_id = null, notify_telegram = false where telegram_chat_id = p_chat and id <> v_user;
  update public.profiles set telegram_chat_id = p_chat, notify_telegram = true where id = v_user
  returning coalesce(nullif(name, ''), email) into v_name;
  return v_name;
end;
$$;

create or replace function public.telegram_unbind_chat(p_chat text)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n int;
begin
  update public.profiles set telegram_chat_id = null, notify_telegram = false where telegram_chat_id = p_chat;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.telegram_set_bot(p_name text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.config (key, value, note) values ('TELEGRAM_BOT_NAME', coalesce(p_name, ''), 'Tên bot Telegram')
  on conflict (key) do update set value = excluded.value
$$;

-- ---------- Quyền ----------
revoke all on function public._in_work_time(timestamptz), public._job_mark(text, jsonb),
  public._alert_send(text, uuid[], text, boolean), public.job_thresholds(boolean), public._digest_for(uuid),
  public.job_digest(int), public.digest_test(), public.job_monitor(), public.job_cleanup(), public._jobs_kick(),
  public.job_hourly(), public.jobs_key_ok(text), public.job_claim(int), public.job_done(bigint[], jsonb),
  public.telegram_link_code(), public.telegram_unlink(), public.telegram_bind(text, text),
  public.telegram_unbind_chat(text), public.telegram_set_bot(text)
  from public, anon, authenticated;
grant execute on function public.digest_test(), public.telegram_link_code(), public.telegram_unlink() to authenticated;
grant execute on function public.jobs_key_ok(text), public.job_claim(int), public.job_done(bigint[], jsonb),
  public.telegram_bind(text, text), public.telegram_unbind_chat(text), public.telegram_set_bot(text),
  public.job_thresholds(boolean), public.job_digest(int), public.job_hourly() to service_role;

-- ---------- Lịch chạy (giờ UTC; Việt Nam = UTC+7) ----------
select cron.schedule('notify-dispatch', '* * * * *', 'select public._jobs_kick()');
select cron.schedule('jobs-hourly', '0 * * * *', 'select public.job_hourly()');
select cron.schedule('jobs-cleanup', '0 19 * * *', 'select public.job_cleanup()');
