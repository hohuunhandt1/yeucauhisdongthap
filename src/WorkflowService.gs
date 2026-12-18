/**
 * WorkflowService.gs – chuyển trạng thái task theo quy trình (mục 4.3), ghi StatusLog + giờ làm việc (mục 4.4),
 * bình luận, dữ liệu cho Board Kanban.
 * Chỉ truy cập TaskService/WorkTime bên trong hàm (không ở cấp file) vì thứ tự nạp file .gs không cố định.
 */
const WorkflowService = (function () {
  /** Thông tin bổ sung cho từng bước chuyển: trường phải nhập trong hộp thoại, loại bình luận… */
  const EXTRA = {
    'DRAFT>PENDING_APPROVAL': { submit: true },
    'NEED_INFO>PENDING_APPROVAL': { submit: true, resubmit: true },
    'DRAFT>TODO': { submit: true, fields: ['assignee', 'priority', 'dueDate'], approve: true },
    'PENDING_APPROVAL>TODO': { fields: ['assignee', 'priority', 'dueDate'], approve: true },
    'PENDING_APPROVAL>NEED_INFO': { kind: 'RETURN_REASON', danger: true },
    'IN_PROGRESS>READY_TEST': { fields: ['rptCode', 'menuPath'] },
    'READY_TEST>TEST_FAIL': { kind: 'TEST_FAIL', danger: true },
    'TEST_OK>TEST_FAIL': { kind: 'LEAD_RETURN', danger: true },
  };
  /** Thời gian ở trạng thái nào được tính cho bên nào (mục 4.4). */
  const BUCKET = {
    PENDING_APPROVAL: 'lead_wait_hours', TEST_OK: 'lead_wait_hours',
    TODO: 'dev_hours', IN_PROGRESS: 'dev_hours', TEST_FAIL: 'dev_hours',
    READY_TEST: 'ba_test_hours',
  };
  const COMMENT_KINDS = { COMMENT: 'Bình luận', NOTE: 'Ghi chú khi chuyển', RETURN_REASON: 'Lý do không duyệt',
    TEST_FAIL: 'Lỗi khi test', LEAD_RETURN: 'Team Lead trả về DEV', LEGACY: 'Ghi chú từ Excel' };
  const DONE_ON_BOARD_DAYS = 14;

  let rulesCache = null;
  function rules_() {
    if (!rulesCache) {
      rulesCache = TRANSITION_SEED.map(function (r) {
        const key = r[0] + '>' + r[1];
        return { key: key, from: r[0], to: r[1], label: r[2], roles: r[3].split(','),
          conds: r[4] ? r[4].split(';') : [], comment: r[5] === 'Y', extra: EXTRA[key] || {} };
      });
    }
    return rulesCache;
  }

  function me_(actor) { return normEmail(actor.email); }

  function allowed_(actor, t, r) {
    if (String(t.status).trim() !== r.from || r.roles.indexOf(String(actor.role).trim().toUpperCase()) < 0) return false;
    const me = me_(actor);
    for (let i = 0; i < r.conds.length; i++) {
      const c = r.conds[i];
      if (c === 'REPORTER' && normEmail(t.reporter) !== me) return false;
      if (c === 'ASSIGNEE' && normEmail(t.assignee) !== me) return false;
      if (c === 'SELF_APPROVE' && actor.role !== ROLES.LEAD && !isYes(actor.can_self_approve)) return false;
      if (c === 'TESTER' && actor.role !== ROLES.LEAD && normEmail(t.tester) !== me && normEmail(t.reporter) !== me) return false;
    }
    return TaskService.canView(actor, t);
  }

  /** Các nút chuyển trạng thái người dùng được bấm với task này. */
  function actionsFor(actor, t) {
    if (!t || isYes(t.is_deleted)) return [];
    return rules_().filter(function (r) { return allowed_(actor, t, r); }).map(function (r) {
      return { to: r.to, label: r.label, comment: r.comment ? 'required' : 'optional',
        fields: r.extra.fields || [], danger: !!r.extra.danger };
    });
  }

  function str_(v, max, label) {
    const s = String(v === null || v === undefined ? '' : v).trim();
    if (s.length > max) throw appError('VALIDATION', label + ' quá dài (tối đa ' + max + ' ký tự).');
    return s;
  }

  function time_(v) {
    const d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }

  /** Dòng StatusLog cuối cùng của task (trong danh sách logs đã đọc sẵn). */
  function lastLog_(logs, id) {
    let last = null;
    logs.forEach(function (l) { if (String(l.task_id) === id) last = l; });
    return last;
  }

  function lastLogMap_(logs) {
    const m = {};
    logs.forEach(function (l) { m[String(l.task_id)] = l; });
    return m;
  }

  function enteredAt_(t, last) {
    return last && String(last.to_status) === String(t.status) ? last.at : t.created_at;
  }

  function requireContent_(t, actor) {
    const miss = [];
    if (!String(t.title || '').trim()) miss.push('tiêu đề');
    if (!String(t.description || '').trim()) miss.push('mô tả');
    if (actor.role !== ROLES.DEV) {
      if (!String(t.type || '').trim()) miss.push('loại');
      if (!String(t.unit_codes || '').trim()) miss.push('đơn vị');
    }
    if (miss.length) throw appError('VALIDATION', 'Hãy bấm Sửa để bổ sung: ' + miss.join(', ') + '.');
  }

  /** Chuyển trạng thái một task (không tự lấy khóa – gọi bên trong Repo.withLock). */
  function doTransition_(actor, p, ctx) {
    const TS = TaskService._i;
    const t = TS.requireTask(actor, p.id);
    const id = String(t.id);
    const from = String(t.status);
    const to = String(p.to || '').trim().toUpperCase();
    const r = rules_().filter(function (x) { return x.from === from && x.to === to; })[0];
    if (!r) throw appError('VALIDATION', id + ': không chuyển được từ "' + from + '" sang "' + (to || '?') + '".');
    if (!allowed_(actor, t, r)) throw appError('FORBIDDEN', id + ': bạn không được bấm "' + r.label + '" ở task này.');
    if (p.version !== undefined && p.version !== null && p.version !== '' && TS.num(p.version) !== TS.num(t.version)) {
      throw appError('CONFLICT', id + ' vừa được người khác cập nhật. Hãy tải lại rồi thử lại.');
    }
    const ex = r.extra;
    const comment = str_(p.comment, 5000, 'Nội dung');
    if (r.comment && !comment) throw appError('VALIDATION', 'Vui lòng nhập lý do cho "' + r.label + '".');

    // Trường nhập trong hộp thoại (DEV, ưu tiên, hạn / RPT, đường dẫn)
    const input = {};
    (ex.fields || []).forEach(function (k) { if (p[k] !== undefined) input[k] = p[k]; });
    const f = TS.cleanFields(actor, input);
    const merged = Object.assign({}, t, f);

    if (ex.submit) requireContent_(merged, actor);
    if (ex.approve) {
      if (!normEmail(merged.assignee)) throw appError('VALIDATION', 'Vui lòng chọn DEV thực hiện.');
      if (!merged.priority) throw appError('VALIDATION', 'Vui lòng chọn mức ưu tiên.');
      if (!merged.due_date) {
        // SLA: để trống hạn thì tự tính theo mức ưu tiên (số ngày làm việc trong Config SLA_DAYS).
        const due = slaDue(merged.priority, ctx.now, ctx.wt);
        if (!due) throw appError('VALIDATION', 'Vui lòng chọn hạn hoàn thành.');
        f.due_date = parseDay(due);
        merged.due_date = f.due_date;
      }
    }
    if (r.key === 'IN_PROGRESS>READY_TEST') {
      if (!String(merged.rpt_code || '').trim() || !String(merged.menu_path || '').trim()) {
        throw appError('VALIDATION', 'Hãy ghi tên report / RPT code và đường dẫn chức năng trên site chính trước khi chuyển BA test.');
      }
    }
    if (r.key === 'TEST_OK>DONE') {
      const openChild = Repo.findOne(SHEETS.TASKS, function (c) {
        return String(c.parent_id) === id && !isYes(c.is_deleted) && c.status !== 'DONE';
      });
      if (openChild) throw appError('VALIDATION', 'Task con ' + openChild.id + ' chưa hoàn thành.');
    }

    const now = ctx.now;
    const last = lastLog_(Repo.findBy(SHEETS.STATUS_LOG, 'task_id', id), id);
    const enteredAt = enteredAt_(t, last);
    if (ex.resubmit && !comment) {
      // Gửi lại sau khi bị trả về: phải có chỉnh sửa hoặc bình luận bổ sung.
      const since = time_(enteredAt);
      const edited = Repo.findBy(SHEETS.HISTORY, 'task_id', id).some(function (h) {
        return time_(h.at) > since && h.field !== 'status';
      }) || Repo.findBy(SHEETS.COMMENTS, 'task_id', id).some(function (c) {
        return time_(c.created_at) > since && !isYes(c.is_deleted);
      });
      if (!edited) throw appError('VALIDATION', 'Hãy sửa yêu cầu hoặc ghi rõ phần đã bổ sung trước khi gửi duyệt lại.');
    }

    const dur = from === 'DRAFT' ? 0 : WorkTime.hours(enteredAt, now, ctx.wt);
    const patch = TS.applyFields(t, f, actor, now);
    patch.status = to;
    patch.updated_at = now;
    patch.updated_by = me_(actor);
    patch.version = TS.num(t.version) + 1;
    if (BUCKET[from]) patch[BUCKET[from]] = Math.round((TS.num(t[BUCKET[from]]) + dur) * 100) / 100;
    if (from !== 'DRAFT') patch.total_hours = Math.round((TS.num(t.total_hours) + dur) * 100) / 100;

    if (to === 'PENDING_APPROVAL') patch.submitted_at = now;
    if (to === 'TODO') {
      if (from === 'DRAFT') patch.submitted_at = now;
      patch.approved_at = now;
      patch.approver = me_(actor);
      patch.approval_mode = (from === 'DRAFT' && actor.role !== ROLES.LEAD) ? 'SELF' : 'LEAD';
    }
    if (to === 'NEED_INFO') {
      patch.return_reason = comment;
      patch.return_count = TS.num(t.return_count) + 1;
    }
    if (to === 'IN_PROGRESS' && !t.started_at) patch.started_at = now;
    if (to === 'READY_TEST') patch.dev_done_at = now;
    if (to === 'TEST_FAIL') patch.reopen_count = TS.num(t.reopen_count) + 1;
    if (to === 'TEST_OK') patch.test_ok_at = now;
    if (to === 'DONE') { patch.confirmed_at = now; patch.confirmed_by = me_(actor); }

    const saved = Repo.update(SHEETS.TASKS, t._row, patch);
    TS.addHistory(id, 'status', from, to, actor, now);
    const log = {
      id: 'S' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), task_id: id, from_status: from, to_status: to,
      by: me_(actor), at: now, actor_role: actor.role, assignee_at_time: normEmail(saved.assignee),
      duration_in_from_hours: dur, note: ex.kind === 'LEAD_RETURN' ? 'LEAD_RETURN' : '',
    };
    Repo.insert(SHEETS.STATUS_LOG, log);
    if (comment) insertComment_(id, actor, comment, ex.kind || 'NOTE', now);
    const summary = TS.toClientSummary(saved);
    ctx.events.push({ task: summary, from: from, to: to, by: me_(actor), comment: comment });
    return summary;
  }

  /** Hạn theo SLA (yyyy-MM-dd) cho mức ưu tiên; '' nếu không cấu hình. */
  function slaDue(priority, now, wt) {
    const map = parseSla(getConfig('SLA_DAYS')) || {};
    const n = map[String(priority || '').toUpperCase()];
    return n ? WorkTime.addWorkDays(now || new Date(), n, wt) : '';
  }

  function context_() {
    return { now: new Date(), wt: WorkTime.settings(), events: [] };
  }

  /** Gửi thông báo sau khi đã nhả khóa; lỗi gửi không làm hỏng thao tác của người dùng. */
  function notify_(fn) {
    try { fn(); } catch (e) { logError('notify', '', e); }
  }

  function transition(actor, p) {
    p = p || {};
    const ctx = context_();
    const out = Repo.withLock(function () { return doTransition_(actor, p, ctx); });
    notify_(function () { NotifyService.onTransitions(ctx.events); });
    return out;
  }

  /** Chuyển nhiều task cùng lúc (Team Lead xác nhận hàng loạt). Lỗi task nào báo riêng task đó. */
  function bulk(actor, p) {
    p = p || {};
    const items = Array.isArray(p.items) ? p.items.slice(0, 100) : [];
    if (!items.length) throw appError('VALIDATION', 'Chưa chọn task nào.');
    let ctx = null;
    const out = Repo.withLock(function () {
      ctx = context_();
      const ok = [];
      const failed = [];
      items.forEach(function (it) {
        try {
          ok.push(doTransition_(actor, { id: it && it.id, version: it && it.version, to: p.to, comment: p.comment }, ctx).id);
        } catch (e) {
          if (!(e instanceof AppError)) throw e;
          failed.push({ id: String((it && it.id) || ''), message: e.message });
        }
      });
      return { ok: ok, failed: failed };
    });
    notify_(function () { NotifyService.onTransitions(ctx.events); });
    return out;
  }

  // ---------- Bình luận ----------
  function insertComment_(taskId, actor, body, kind, now) {
    const c = { id: 'C' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), task_id: taskId, author: me_(actor),
      created_at: now, body: body, kind: kind, is_deleted: 'N' };
    Repo.insert(SHEETS.COMMENTS, c);
    return c;
  }

  function toClientComment_(c, actor) {
    return { id: String(c.id), author: normEmail(c.author), at: toClientValue(c.created_at), body: String(c.body || ''),
      kind: String(c.kind || 'COMMENT'), kindLabel: COMMENT_KINDS[c.kind] || '',
      canRemove: String(c.kind) === 'COMMENT' && (actor.role === ROLES.LEAD || normEmail(c.author) === me_(actor)) };
  }

  function addComment(actor, p) {
    p = p || {};
    const body = str_(p.body, 5000, 'Bình luận');
    if (!body) throw appError('VALIDATION', 'Vui lòng nhập nội dung bình luận.');
    let task = null;
    const out = Repo.withLock(function () {
      task = TaskService._i.requireTask(actor, p.taskId);
      return toClientComment_(insertComment_(String(task.id), actor, body, 'COMMENT', new Date()), actor);
    });
    notify_(function () { NotifyService.onComment(task, me_(actor), body); });
    return out;
  }

  function removeComment(actor, p) {
    return Repo.withLock(function () {
      const c = Repo.findOne(SHEETS.COMMENTS, function (x) { return x.id === String((p && p.id) || '') && !isYes(x.is_deleted); });
      if (!c) throw appError('NOT_FOUND', 'Không tìm thấy bình luận.');
      TaskService._i.requireTask(actor, c.task_id);
      if (!toClientComment_(c, actor).canRemove) throw appError('FORBIDDEN', 'Chỉ người viết hoặc Team Lead được xóa bình luận này.');
      Repo.update(SHEETS.COMMENTS, c._row, { is_deleted: 'Y' });
      return { id: String(c.id) };
    });
  }

  /** Ai đang phải xử lý task ở trạng thái hiện tại. who: email, hoặc 'LEAD' = Team Lead. */
  const WAITING = {
    DRAFT: ['reporter', 'gửi Team Lead duyệt hoặc tự duyệt'],
    PENDING_APPROVAL: ['LEAD', 'duyệt yêu cầu'],
    NEED_INFO: ['reporter', 'bổ sung thông tin rồi gửi duyệt lại'],
    TODO: ['assignee', 'bấm Thực hiện'],
    IN_PROGRESS: ['assignee', 'sửa, upcode site chính rồi bấm Đã xong & upcode'],
    READY_TEST: ['tester', 'test trên site chính rồi bấm Kiểm tra OK / chưa OK'],
    TEST_FAIL: ['assignee', 'bấm Nhận fix'],
    TEST_OK: ['LEAD', 'xác nhận hoàn thành'],
  };
  function waitingFor_(t) {
    const w = WAITING[String(t.status)];
    if (!w) return null;
    return { who: w[0] === 'LEAD' ? 'LEAD' : normEmail(t[w[0]]), what: w[1] };
  }

  /** Bổ sung cho trang chi tiết: nút chuyển, bình luận, dòng thời gian theo bước. */
  function decorate(o, t, actor) {
    const id = String(t.id);
    o.actions = actionsFor(actor, t);
    o.waitingFor = waitingFor_(t);
    o.comments = Repo.findBy(SHEETS.COMMENTS, 'task_id', id).filter(function (c) { return !isYes(c.is_deleted); })
      .map(function (c) { return toClientComment_(c, actor); });
    const logs = Repo.findBy(SHEETS.STATUS_LOG, 'task_id', id);
    const wt = WorkTime.settings();
    const last = logs.length ? logs[logs.length - 1] : null;
    o.timeline = logs.map(function (l) { // dòng from_status = MIGRATED: task chuyển từ Excel

      return { from: String(l.from_status), to: String(l.to_status), by: normEmail(l.by), at: toClientValue(l.at),
        hours: Number(l.duration_in_from_hours) || 0, note: String(l.note || '') };
    });
    o.inStatusHours = t.status === 'DONE' ? 0 : WorkTime.hours(enteredAt_(t, last), new Date(), wt);
    o.hoursPerDay = WorkTime.hoursPerDay(wt);
    return o;
  }

  /**
   * Thời gian (giờ làm việc) task đã nằm ở trạng thái hiện tại và cảnh báo ngưỡng (mục 4.4):
   * TODO/TEST_FAIL quá N ngày → "Quá hạn nhận"; READY_TEST quá N ngày → "Quá hạn test".
   * @return {Object} id → { ageHours, alert, kind ('DEV'|'BA'|''), enteredAt }
   */
  function ageInfo(rows, now, ctx) {
    ctx = ctx || {};
    const wt = ctx.wt || WorkTime.settings();
    const hpd = WorkTime.hoursPerDay(wt);
    const devLimit = (getConfigNumber('THRESHOLD_DEV_PICKUP_DAYS') || 3) * hpd;
    const baLimit = (getConfigNumber('THRESHOLD_BA_TEST_DAYS') || 1) * hpd;
    const lastMap = lastLogMap_(ctx.logs || Repo.all(SHEETS.STATUS_LOG));
    const out = {};
    rows.forEach(function (t) {
      const id = String(t.id);
      const entered = enteredAt_(t, lastMap[id]);
      const age = t.status === 'DONE' ? 0 : WorkTime.hours(entered, now, wt);
      let alert = '';
      let kind = '';
      if ((t.status === 'TODO' || t.status === 'TEST_FAIL') && age > devLimit) { alert = 'Quá hạn nhận'; kind = 'DEV'; }
      if (t.status === 'READY_TEST' && age > baLimit) { alert = 'Quá hạn test'; kind = 'BA'; }
      out[id] = { ageHours: age, alert: alert, kind: kind, enteredAt: entered };
    });
    return out;
  }

  /** Dữ liệu Board Kanban: task đang mở + task hoàn thành trong 14 ngày gần nhất. */
  function board(actor, q) {
    q = q || {};
    const TS = TaskService._i;
    const now = new Date();
    const wt = WorkTime.settings();
    const hpd = WorkTime.hoursPerDay(wt);
    const doneSince = now.getTime() - DONE_ON_BOARD_DAYS * 24 * 3600 * 1000;
    const me = me_(actor);
    const words = q.text ? foldText(q.text).split(/\s+/).filter(function (w) { return w; }) : [];

    let rows = Repo.all(SHEETS.TASKS).filter(function (t) {
      if (!TaskService.canView(actor, t)) return false;
      if (t.status === 'DONE' && time_(t.confirmed_at || t.updated_at) < doneSince) return false;
      if (q.unit && TS.splitCsv(t.unit_codes).indexOf(String(q.unit)) < 0) return false;
      if (q.assignee && normEmail(t.assignee) !== normEmail(q.assignee)) return false;
      if (q.mine && [normEmail(t.reporter), normEmail(t.assignee), normEmail(t.tester)].indexOf(me) < 0) return false;
      if (words.length) {
        const hay = foldText([t.id, t.title, t.rpt_code, t.labels].join(' '));
        if (!words.every(function (w) { return hay.indexOf(w) >= 0; })) return false;
      }
      return true;
    });
    if (rows.length > 1500) rows = rows.slice(-1500);
    const ages = ageInfo(rows, now, { wt: wt });
    return {
      hoursPerDay: hpd,
      items: rows.map(function (t) {
        const o = TS.toClientSummary(t);
        const a = ages[String(t.id)];
        o.actions = actionsFor(actor, t);
        o.ageHours = a.ageHours;
        o.alert = a.alert;
        return o;
      }),
    };
  }

  return {
    actionsFor: actionsFor, transition: transition, bulk: bulk, decorate: decorate, board: board,
    addComment: addComment, removeComment: removeComment, ageInfo: ageInfo, waitingFor: waitingFor_, slaDue: slaDue,
  };
})();
