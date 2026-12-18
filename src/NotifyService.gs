/**
 * NotifyService.gs – nhắc việc tự động (mục 4.4, 4.5 kế hoạch):
 *  - Mỗi giờ (trong giờ hành chính): tìm task vượt ngưỡng DEV chưa nhận / BA chưa test. Mỗi lần vượt ngưỡng
 *    chỉ nhắc một lần (lưu vào NotifyQueue), gửi email ngay nếu NOTIFY_THRESHOLD_EMAIL = Y.
 *  - Mỗi sáng (DIGEST_HOUR, ngày làm việc): email tổng hợp cho từng người: việc đang chờ mình, task quá hạn,
 *    task vượt ngưỡng. Không có việc thì không gửi.
 *  - Tuần 6: thông báo tức thời theo sự kiện (dispatch) qua Telegram và/hoặc email tức thời; nhắc sắp đến hạn / quá hạn.
 */
const NotifyService = (function () {
  const HOURLY = 'triggerHourly';
  const DAILY = 'triggerDigest';
  const BACKUP = 'triggerBackup';
  const OFFSET = 7 * 3600 * 1000;

  function people_() {
    return Repo.all(SHEETS.USERS).filter(function (u) { return u.status === USER_STATUS.ACTIVE; });
  }

  function wantsEmail_(u) { return String(u.notify_email || 'Y').toUpperCase() !== 'N'; }

  /** Giờ hiện tại có nằm trong giờ làm việc không (ngày làm việc, không phải ngày nghỉ, trong khung giờ). */
  function isWorkingTime(now, wt) {
    wt = wt || WorkTime.settings();
    return WorkTime.hours(new Date(now.getTime() - 60000), now, wt) > 0;
  }

  function isWorkingDay(now, wt) {
    wt = wt || WorkTime.settings();
    const local = new Date(now.getTime() + OFFSET);
    const wd = local.getUTCDay() || 7;
    const key = local.toISOString().slice(0, 10);
    return wt.days.indexOf(wd) >= 0 && !wt.holidays[key];
  }

  function taskLink_(id) {
    const base = getWebAppUrl();
    return base ? base + (base.indexOf('?') >= 0 ? '&' : '?') + 'task=' + encodeURIComponent(id) : '';
  }

  function taskLine_(t, extra) {
    const link = taskLink_(t.id);
    const label = escapeHtml(t.id) + ' – ' + escapeHtml(t.title);
    return '<li>' + (link ? '<a href="' + escapeHtml(link) + '">' + label + '</a>' : label) +
      (extra ? ' <span style="color:#b91c1c">' + escapeHtml(extra) + '</span>' : '') + '</li>';
  }

  function statusName_(code) {
    const s = STATUS_SEED.filter(function (x) { return x[0] === code; })[0];
    return s ? s[1] : code;
  }

  /** Task đang mở (chưa xóa, chưa DONE). */
  function openTasks_() {
    return Repo.all(SHEETS.TASKS).filter(function (t) { return !isYes(t.is_deleted) && t.status !== 'DONE'; });
  }

  // ---------- Thông báo tức thời theo sự kiện (Telegram / email tức thời) ----------
  /** Người dùng có chọn nhận sự kiện này không (notify_events trống = tất cả; NONE = không gì). */
  function wantsEvent(u, code) {
    const ev = String(u.notify_events || '').trim().toUpperCase();
    if (!ev) return true;
    return ev.split(',').map(function (x) { return x.trim(); }).indexOf(code) >= 0;
  }

  function telegramChat_(u) {
    return isYes(u.notify_telegram) && String(u.telegram_chat_id || '') && TelegramService.configured() ? String(u.telegram_chat_id) : '';
  }

  function wantsInstantEmail_(u) { return isYes(u.notify_email_instant); }

  function eventLabel_(code) {
    const e = NOTIFY_EVENTS.filter(function (x) { return x[0] === code; })[0];
    return e ? e[1] : code;
  }

  function nameOf_(byEmail, e) { const u = byEmail[normEmail(e)]; return u ? String(u.name || e) : String(e || ''); }

  function qid_() { return 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }

  /**
   * Gửi các sự kiện. ev: { code, task: {id,title}, to: [email], by: email, head: 'dòng tiêu đề', body: 'chi tiết' }
   * Người gây ra sự kiện không nhận thông báo của chính mình. Lỗi gửi được ghi vào NotifyQueue, không ném ra ngoài.
   */
  function dispatch(events, opt) {
    opt = opt || {};
    if (!events || !events.length) return { telegram: 0, email: 0, failed: 0 };
    const now = new Date();
    const users = people_();
    const byEmail = {};
    users.forEach(function (u) { byEmail[normEmail(u.email)] = u; });
    const tgMsgs = [];
    const tgRows = [];
    const rows = [];
    let email = 0;
    let failed = 0;
    const esc = TelegramService.escape;
    events.forEach(function (ev) {
      const by = normEmail(ev.by);
      const to = (ev.to || []).map(normEmail).filter(function (e, i, a) { return e && a.indexOf(e) === i && e !== by && byEmail[e]; });
      to.forEach(function (e) {
        const u = byEmail[e];
        if (!wantsEvent(u, ev.code)) return;
        const link = ev.task ? taskLink_(ev.task.id) : '';
        const chat = telegramChat_(u);
        if (chat) {
          tgMsgs.push({ chatId: chat, html: (ev.task ? '<b>' + esc(ev.task.id) + '</b> ' + esc(ev.task.title) + '\n' : '') +
            '➜ ' + esc(ev.head) + (by ? ' <i>(' + esc(nameOf_(byEmail, by)) + ')</i>' : '') +
            (ev.body ? '\n' + esc(String(ev.body).slice(0, 600)) : '') + (link ? '\n<a href="' + esc(link) + '">Mở task</a>' : '') });
          const row = { id: qid_(), to_email: e, channel: 'TELEGRAM', event: ev.code, task_id: ev.task ? ev.task.id : '',
            payload: String(ev.head).slice(0, 200), created_at: now, sent_at: '', retry: 0, error: '' };
          tgRows.push(row); rows.push(row);
        }
        if (wantsInstantEmail_(u) && !opt.noEmail) {
          const row = { id: qid_(), to_email: e, channel: 'EMAIL', event: ev.code, task_id: ev.task ? ev.task.id : '',
            payload: String(ev.head).slice(0, 200), created_at: now, sent_at: '', retry: 0, error: '' };
          try {
            const subject = (ev.task ? '[' + ev.task.id + '] ' : '') + ev.head;
            sendMail_(e, subject, mailLayout_(eventLabel_(ev.code),
              (ev.task ? '<p><b>' + escapeHtml(ev.task.id) + ' – ' + escapeHtml(ev.task.title) + '</b></p>' : '') +
              '<p>' + escapeHtml(ev.head) + (by ? ' (' + escapeHtml(nameOf_(byEmail, by)) + ')' : '') + '</p>' +
              (ev.body ? '<p style="white-space:pre-wrap">' + escapeHtml(String(ev.body).slice(0, 2000)) + '</p>' : '') +
              (link ? '<p><a href="' + escapeHtml(link) + '">Mở task</a></p>' : '') +
              '<p style="color:#64748b;font-size:12px">Tắt email tức thời trong Cài đặt của tôi.</p>'),
              (ev.task ? ev.task.id + ' ' + ev.task.title + '\n' : '') + ev.head + (ev.body ? '\n' + ev.body : '') + (link ? '\n' + link : ''));
            row.sent_at = now; email++;
          } catch (err) {
            row.error = String(err.message || err).slice(0, 300); failed++;
          }
          rows.push(row);
        }
      });
    });
    const res = TelegramService.sendMany(tgMsgs);
    res.forEach(function (r, i) { if (r.ok) tgRows[i].sent_at = now; else { tgRows[i].error = r.error; failed++; } });
    if (rows.length) {
      const write = function () { Repo.insertMany(SHEETS.NOTIFY_QUEUE, rows); };
      if (opt.inLock) write(); else Repo.withLock(write);
    }
    return { telegram: res.filter(function (r) { return r.ok; }).length, email: email, failed: failed };
  }

  function leads_() {
    return people_().filter(function (u) { return u.role === ROLES.LEAD; }).map(function (u) { return normEmail(u.email); });
  }

  /** Sự kiện sinh ra khi chuyển trạng thái. items: [{ task (client summary), from, to, by, comment }] */
  function onTransitions(items) {
    const leads = leads_();
    const events = [];
    (items || []).forEach(function (x) {
      const t = x.task;
      const base = { task: { id: t.id, title: t.title }, by: x.by, body: x.comment || '' };
      const add = function (code, to, head) { events.push(Object.assign({ code: code, to: to, head: head }, base)); };
      switch (x.to) {
        case 'PENDING_APPROVAL': add('APPROVAL', leads, 'Yêu cầu chờ Team Lead duyệt'); break;
        case 'NEED_INFO': add('NEED_INFO', [t.reporter], 'Team Lead trả về, cần bổ sung thông tin'); break;
        case 'TODO': add('ASSIGNED', [t.assignee], 'Bạn được giao task' + (t.dueDate ? ', hạn ' + t.dueDate.split('-').reverse().join('/') : '')); break;
        case 'READY_TEST': add('READY_TEST', [t.tester || t.reporter], 'DEV đã upcode site chính, chờ bạn test'); break;
        case 'TEST_FAIL': add('TEST_FAIL', [t.assignee], x.from === 'TEST_OK' ? 'Team Lead không xác nhận, trả về DEV' : 'Kiểm tra chưa OK'); break;
        case 'TEST_OK': add('TEST_OK', leads, 'Kiểm tra OK, chờ Team Lead xác nhận'); break;
        case 'DONE': add('DONE', [t.reporter, t.assignee, t.tester], 'Task đã hoàn thành'); break;
        default: break;
      }
    });
    return dispatch(events);
  }

  /** Bình luận: báo người tạo, DEV, người test và người được nhắc tên (@tên hoặc @phần-trước-@ của email). */
  function onComment(t, by, body) {
    const text = foldText(body);
    const mentioned = people_().filter(function (u) {
      const local = normEmail(u.email).split('@')[0];
      const nm = foldText(u.name || '');
      if (!(text.indexOf('@' + local) >= 0 || (nm && text.indexOf('@' + nm) >= 0))) return false;
      // Không báo cho người không có quyền xem task (ví dụ DEV với yêu cầu chưa duyệt).
      return TaskService.canView({ email: normEmail(u.email), role: u.role, can_self_approve: u.can_self_approve }, t);
    }).map(function (u) { return normEmail(u.email); });
    return dispatch([{ code: 'COMMENT', task: { id: String(t.id), title: String(t.title || '') }, by: by,
      to: [t.reporter, t.assignee, t.tester].concat(mentioned), head: 'Bình luận mới', body: body }]);
  }

  // ---------- Nhắc vượt ngưỡng (mỗi giờ) ----------
  /**
   * @param {Object} opt { now, force (bỏ qua kiểm tra giờ làm việc) }
   * @return {Object} { checked, newAlerts, emails }
   */
  function thresholdCheck(opt) {
    opt = opt || {};
    const now = opt.now || new Date();
    const wt = WorkTime.settings();
    if (!opt.force && !isWorkingTime(now, wt)) return { skipped: 'Ngoài giờ làm việc', newAlerts: 0, emails: 0 };
    return Repo.withLock(function () {
      const tasks = openTasks_();
      const ages = WorkflowService.ageInfo(tasks, now, { wt: wt });
      const sent = {};
      Repo.all(SHEETS.NOTIFY_QUEUE).forEach(function (n) {
        if (n.event === 'THRESHOLD') sent[String(n.task_id) + '|' + String(n.payload).split('|')[0]] = true;
      });
      const users = people_();
      const leads = users.filter(function (u) { return u.role === ROLES.LEAD; }).map(function (u) { return normEmail(u.email); });
      const byEmail = {};
      users.forEach(function (u) { byEmail[normEmail(u.email)] = u; });
      const hpd = WorkTime.hoursPerDay(wt);

      const perPerson = {}; // email → [{task, text}]
      const queue = [];
      tasks.forEach(function (t) {
        const a = ages[String(t.id)];
        if (!a || !a.alert) return;
        const entered = a.enteredAt instanceof Date ? a.enteredAt.getTime() : new Date(a.enteredAt).getTime();
        const key = t.status + '@' + entered;
        if (sent[String(t.id) + '|' + key]) return;
        let to = a.kind === 'DEV' ? [t.assignee, t.reporter].concat(leads) : [t.tester || t.reporter].concat(leads);
        to = to.map(normEmail).filter(function (e, i, arr) { return e && arr.indexOf(e) === i && byEmail[e]; });
        const days = Math.round(a.ageHours / hpd * 10) / 10;
        const text = a.alert + ': ' + statusName_(t.status) + ' ' + String(days).replace('.', ',') + ' ngày làm việc';
        to.forEach(function (e) {
          queue.push({ id: 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), to_email: e, channel: 'EMAIL',
            event: 'THRESHOLD', task_id: String(t.id), payload: key + '|' + text, created_at: now, sent_at: '', retry: 0, error: '' });
          (perPerson[e] = perPerson[e] || []).push({ t: t, text: text });
        });
        if (!to.length) {
          queue.push({ id: 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), to_email: '', channel: 'NONE',
            event: 'THRESHOLD', task_id: String(t.id), payload: key + '|' + text, created_at: now, sent_at: '', retry: 0, error: 'Không có người nhận' });
        }
      });

      // Hạn hoàn thành (SLA): nhắc "sắp đến hạn" một lần và "quá hạn" một lần cho mỗi ngày hạn.
      const soonDays = getConfig('DUE_SOON_DAYS') === '' ? 1 : getConfigNumber('DUE_SOON_DAYS');
      tasks.forEach(function (t) {
        const due = toDay(t.due_date);
        if (!due) return;
        const left = WorkTime.workDaysUntil(now, due, wt);
        let key = '';
        let text = '';
        const dmy = due.split('-').reverse().join('/');
        if (left < 0) { key = 'OVERDUE@' + due; text = 'Quá hạn hoàn thành (hạn ' + dmy + ')'; }
        else if (left <= soonDays) { key = 'DUE_SOON@' + due; text = left === 0 ? 'Đến hạn hôm nay (' + dmy + ')' : 'Sắp đến hạn: còn ' + left + ' ngày làm việc (hạn ' + dmy + ')'; }
        if (!key || sent[String(t.id) + '|' + key]) return;
        const w = WorkflowService.waitingFor(t);
        let to = w ? (w.who === 'LEAD' ? leads.slice() : [w.who]) : [];
        if (left < 0) to = to.concat(leads);
        to = to.map(normEmail).filter(function (e, i, arr) { return e && arr.indexOf(e) === i && byEmail[e]; });
        to.forEach(function (e) {
          queue.push({ id: 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), to_email: e, channel: 'EMAIL',
            event: 'THRESHOLD', task_id: String(t.id), payload: key + '|' + text, created_at: now, sent_at: '', retry: 0, error: '' });
          (perPerson[e] = perPerson[e] || []).push({ t: t, text: text });
        });
      });

      let emails = 0;
      if (String(getConfig('NOTIFY_THRESHOLD_EMAIL') || 'Y').toUpperCase() !== 'N') {
        Object.keys(perPerson).forEach(function (e) {
          if (!wantsEmail_(byEmail[e]) || !wantsEvent(byEmail[e], 'ALERT')) return;
          const items = perPerson[e];
          const html = mailLayout_('Task cần chú ý',
            '<p>Chào ' + escapeHtml(byEmail[e].name || e) + ', các task sau đã nằm quá lâu ở một bước hoặc sắp/đã quá hạn:</p><ul>' +
            items.map(function (x) { return taskLine_(x.t, x.text); }).join('') + '</ul>' +
            '<p style="color:#64748b">Mỗi lần vượt ngưỡng hoặc mỗi mốc hạn hệ thống chỉ nhắc một lần; task còn tồn sẽ có trong email tổng hợp buổi sáng.</p>');
          const text = items.map(function (x) { return x.t.id + ' ' + x.t.title + ' – ' + x.text; }).join('\n');
          try {
            sendMail_(e, '[Nhắc việc] ' + items.length + ' task cần chú ý', html, text);
            emails++;
            queue.forEach(function (q) { if (q.to_email === e) q.sent_at = now; });
          } catch (err) {
            queue.forEach(function (q) { if (q.to_email === e) q.error = String(err.message || err).slice(0, 300); });
          }
        });
      }
      Repo.insertMany(SHEETS.NOTIFY_QUEUE, queue);

      // Telegram: 1 tin gom các task cho mỗi người (sự kiện ALERT).
      const tgEvents = Object.keys(perPerson).map(function (e) {
        const items = perPerson[e];
        return { code: 'ALERT', to: [e], by: '', head: items.length + ' task cần chú ý',
          body: items.map(function (x) { return x.t.id + ' ' + x.t.title + ' – ' + x.text; }).join('\n') };
      });
      const tg = dispatch(tgEvents, { inLock: true, noEmail: true });

      const alerts = queue.filter(function (q) { return q.channel !== 'NONE'; })
        .map(function (q) { return q.task_id; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).length;
      return { checked: tasks.length, newAlerts: alerts, emails: emails, telegram: tg.telegram };
    });
  }

  // ---------- Email tổng hợp buổi sáng ----------
  /** Nội dung tổng hợp cho một người; null nếu không có gì. */
  function digestFor(u, tasks, ages, hpd) {
    const me = normEmail(u.email);
    const isLead = u.role === ROLES.LEAD;
    const actor = { email: me, role: u.role, can_self_approve: u.can_self_approve };
    const visible = tasks.filter(function (t) { return TaskService.canView(actor, t); });
    const involved = function (t) {
      return isLead || [normEmail(t.reporter), normEmail(t.assignee), normEmail(t.tester)].indexOf(me) >= 0;
    };
    const waiting = visible.filter(function (t) {
      const w = WorkflowService.waitingFor(t);
      return w && (w.who === me || (w.who === 'LEAD' && isLead));
    });
    const overdue = visible.filter(function (t) { return involved(t) && TaskService._i.isOverdue(t); });
    const alerts = visible.filter(function (t) { const a = ages[String(t.id)]; return a && a.alert && involved(t); });
    if (!waiting.length && !overdue.length && !alerts.length) return null;

    const groups = {};
    waiting.forEach(function (t) { (groups[t.status] = groups[t.status] || []).push(t); });
    let html = '<p>Chào ' + escapeHtml(u.name || me) + ', đây là việc của bạn hôm nay:</p>';
    if (waiting.length) {
      html += '<h3 style="font-size:15px;margin:16px 0 6px">Đang chờ bạn xử lý (' + waiting.length + ')</h3>';
      Object.keys(groups).forEach(function (st) {
        const w = WorkflowService.waitingFor(groups[st][0]);
        html += '<p style="margin:8px 0 2px"><b>' + escapeHtml(statusName_(st)) + '</b> – ' + escapeHtml(w ? w.what : '') + '</p><ul>' +
          groups[st].slice(0, 30).map(function (t) {
            const a = ages[String(t.id)];
            const d = a ? Math.round(a.ageHours / hpd * 10) / 10 : 0;
            return taskLine_(t, d >= 1 ? '(' + String(d).replace('.', ',') + ' ngày)' : '');
          }).join('') + (groups[st].length > 30 ? '<li>… và ' + (groups[st].length - 30) + ' task khác</li>' : '') + '</ul>';
      });
    }
    if (alerts.length) {
      html += '<h3 style="font-size:15px;margin:16px 0 6px;color:#b91c1c">Vượt ngưỡng thời gian (' + alerts.length + ')</h3><ul>' +
        alerts.slice(0, 30).map(function (t) { return taskLine_(t, ages[String(t.id)].alert); }).join('') + '</ul>';
    }
    if (overdue.length) {
      html += '<h3 style="font-size:15px;margin:16px 0 6px;color:#b91c1c">Quá hạn hoàn thành (' + overdue.length + ')</h3><ul>' +
        overdue.slice(0, 30).map(function (t) { return taskLine_(t, 'hạn ' + toDay(t.due_date).split('-').reverse().join('/')); }).join('') + '</ul>';
    }
    const base = getWebAppUrl();
    if (base) html += '<p style="margin-top:16px"><a href="' + escapeHtml(base) + '" style="background:#2563eb;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Mở ứng dụng</a></p>';
    const subject = '[Việc hôm nay] ' + waiting.length + ' task chờ bạn' +
      (alerts.length ? ', ' + alerts.length + ' vượt ngưỡng' : '') + (overdue.length ? ', ' + overdue.length + ' quá hạn' : '');
    const text = waiting.concat(alerts, overdue).map(function (t) { return t.id + ' ' + t.title; })
      .filter(function (x, i, a) { return a.indexOf(x) === i; }).join('\n');
    return { subject: subject, html: mailLayout_('Email tổng hợp', html), text: text, counts: { waiting: waiting.length, alerts: alerts.length, overdue: overdue.length } };
  }

  /**
   * @param {Object} opt { now, force (gửi cả ngày nghỉ), only (email – chỉ gửi cho 1 người, để thử) }
   */
  function dailyDigest(opt) {
    opt = opt || {};
    const now = opt.now || new Date();
    const wt = WorkTime.settings();
    if (!opt.force && !isWorkingDay(now, wt)) return { skipped: 'Ngày nghỉ', sent: 0 };
    const tasks = openTasks_();
    const ages = WorkflowService.ageInfo(tasks, now, { wt: wt });
    const hpd = WorkTime.hoursPerDay(wt);
    let sent = 0;
    let empty = 0;
    const errors = [];
    const log = [];
    people_().forEach(function (u) {
      const email = normEmail(u.email);
      if (opt.only && email !== normEmail(opt.only)) return;
      if (!opt.only && !wantsEmail_(u)) return;
      const d = digestFor(u, tasks, ages, hpd);
      if (!d) { empty++; return; }
      try {
        sendMail_(email, d.subject, d.html, d.text);
        sent++;
        log.push({ id: 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), to_email: email, channel: 'EMAIL', event: 'DIGEST',
          task_id: '', payload: JSON.stringify(d.counts), created_at: now, sent_at: now, retry: 0, error: '' });
      } catch (e) {
        errors.push(email + ': ' + e.message);
      }
    });
    if (log.length) Repo.withLock(function () { Repo.insertMany(SHEETS.NOTIFY_QUEUE, log); });
    return { sent: sent, empty: empty, errors: errors };
  }

  // ---------- Trigger ----------
  function installTriggers() {
    removeTriggers();
    const hour = Math.min(23, Math.max(0, Math.floor(getConfigNumber('DIGEST_HOUR') || 8)));
    ScriptApp.newTrigger(HOURLY).timeBased().everyHours(1).create();
    ScriptApp.newTrigger(DAILY).timeBased().atHour(hour).everyDays(1).inTimezone(APP.TZ).create();
    const bh = getConfig('BACKUP_HOUR') === '' ? 23 : Math.min(23, Math.max(0, Math.floor(getConfigNumber('BACKUP_HOUR'))));
    ScriptApp.newTrigger(BACKUP).timeBased().atHour(bh).everyDays(1).inTimezone(APP.TZ).create();
    return hour;
  }

  function removeTriggers() {
    let n = 0;
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if ([HOURLY, DAILY, BACKUP].indexOf(t.getHandlerFunction()) >= 0) { ScriptApp.deleteTrigger(t); n++; }
    });
    return n;
  }

  function triggersActive() {
    try {
      return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === DAILY; });
    } catch (e) {
      return false;
    }
  }

  return {
    dispatch: dispatch, onTransitions: onTransitions, onComment: onComment, wantsEvent: wantsEvent,
    thresholdCheck: thresholdCheck, dailyDigest: dailyDigest, digestFor: digestFor, isWorkingTime: isWorkingTime,
    isWorkingDay: isWorkingDay, installTriggers: installTriggers, removeTriggers: removeTriggers, triggersActive: triggersActive,
  };
})();

/** Trigger mỗi giờ (tạo bằng menu "Bật nhắc việc & email 8h sáng"). */
function triggerHourly() {
  try { NotifyService.thresholdCheck(); } catch (e) { logError('triggerHourly', '', e); }
  try { OpsService.monitor(); } catch (e) { console.error('monitor', e); }
  try { TelegramService.poll(); } catch (e) { console.error('telegram poll', e); }
}

/** Trigger mỗi sáng. */
function triggerDigest() {
  try { NotifyService.dailyDigest(); } catch (e) { logError('triggerDigest', '', e); }
}
