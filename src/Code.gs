/**
 * Code.gs – điểm vào Web App: doGet() trả giao diện, api() là cổng duy nhất cho mọi lệnh từ trình duyệt.
 */

function doGet(e) {
  const params = (e && e.parameter) || {};
  const invite = isHexToken(params.invite) ? String(params.invite) : '';
  // ?task=DTP-0001 (link trong email nhắc việc) → mở thẳng trang chi tiết sau khi đăng nhập.
  const task = /^[A-Za-z0-9]{1,10}-\d{1,6}$/.test(String(params.task || '')) ? String(params.task).toUpperCase() : '';
  const boot = { appName: APP.NAME, version: APP.VERSION, invite: invite, task: task };
  const t = HtmlService.createTemplateFromFile('Index');
  // JSON nhúng vào thẻ <script>: thay '<' để không thể đóng thẻ script.
  t.bootJson = JSON.stringify(boot).replace(/</g, '\\u003c');
  return t.evaluate()
    .setTitle(APP.NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Dùng trong Index.html: <?!= include('Styles') ?> */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Bảng định tuyến. pub = không cần đăng nhập.
 * fn(payload, user, token) trả về dữ liệu (được JSON hóa).
 */
const ROUTES = {
  'auth.requestOtp': { pub: true, fn: function (p) { return Auth.requestOtp(p.email); } },
  'auth.verifyOtp': { pub: true, fn: function (p) { return Auth.verifyOtp(p.email, p.code, p.ua); } },
  'invite.info': { pub: true, fn: function (p) { return UserService.inviteInfo(p.token); } },

  'auth.me': { fn: function (p, u) { return { user: UserService.publicUser(u), catalog: getCatalog_() }; } },
  'auth.logout': { fn: function (p, u, token) { return Auth.logout(token); } },
  'auth.logoutAll': { fn: function (p, u) { return Auth.logoutAll(u); } },
  'me.update': { fn: function (p, u) { return UserService.updateMe(u, p); } },

  'users.list': { fn: function (p, u) { return UserService.list(u); } },
  'users.invite': { fn: function (p, u) { return UserService.invite(u, p); } },
  'users.resendInvite': { fn: function (p, u) { return UserService.resendInvite(u, p.email); } },
  'users.revokeInvite': { fn: function (p, u) { return UserService.revokeInvite(u, p.email); } },
  'users.update': { fn: function (p, u) { return UserService.updateMember(u, p); } },
  'users.lock': { fn: function (p, u) { return UserService.lock(u, p.email); } },
  'users.unlock': { fn: function (p, u) { return UserService.unlock(u, p.email); } },

  'tasks.list': { fn: function (p, u) { return TaskService.list(u, p); } },
  'tasks.get': { fn: function (p, u) { return TaskService.get(u, p); } },
  'tasks.create': { fn: function (p, u) { return TaskService.create(u, p); } },
  'tasks.update': { fn: function (p, u) { return TaskService.update(u, p); } },
  'tasks.remove': { fn: function (p, u) { return TaskService.remove(u, p); } },
  'files.upload': { fn: function (p, u) { return TaskService.upload(u, p); } },
  'files.get': { fn: function (p, u) { return TaskService.download(u, p); } },
  'files.remove': { fn: function (p, u) { return TaskService.removeAttachment(u, p); } },

  'tasks.board': { fn: function (p, u) { return WorkflowService.board(u, p); } },
  'workflow.transition': { fn: function (p, u) { return WorkflowService.transition(u, p); } },
  'workflow.bulk': { fn: function (p, u) { return WorkflowService.bulk(u, p); } },
  'comments.add': { fn: function (p, u) { return WorkflowService.addComment(u, p); } },
  'comments.remove': { fn: function (p, u) { return WorkflowService.removeComment(u, p); } },

  'report.dashboard': { fn: function (p, u) { return ReportService.dashboard(u, p); } },
  'report.time': { fn: function (p, u) { return ReportService.timeReport(u, p); } },
  'admin.get': { fn: function (p, u) { return AdminService.get(u); } },
  'admin.save': { fn: function (p, u) { return AdminService.save(u, p); } },
  'admin.remove': { fn: function (p, u) { return AdminService.remove(u, p); } },
  'me.digestPreview': { fn: function (p, u) { return digestPreview_(u); } },
  'telegram.link': { fn: function (p, u) { return TelegramService.linkStart(u); } },
  'telegram.check': { fn: function (p, u) { return TelegramService.check(u); } },
  'telegram.test': { fn: function (p, u) { return TelegramService.test(u); } },
  'telegram.unlink': { fn: function (p, u) { return TelegramService.unlink(u); } },
  'admin.telegram': { fn: function (p, u) { return TelegramService.setToken(u, p.token); } },
  'export.tasks': { fn: function (p, u) { return ExportService.tasks(u, p); } },
  'export.month': { fn: function (p, u) { return ExportService.month(u, p); } },
  'feedback.add': { fn: function (p, u) { return FeedbackService.add(u, p); } },
  'feedback.list': { fn: function (p, u) { return FeedbackService.list(u, p); } },
  'feedback.update': { fn: function (p, u) { return FeedbackService.update(u, p); } },
};

/** Xem trước email tổng hợp của chính mình (trang Cài đặt). */
function digestPreview_(u) {
  const now = new Date();
  const tasks = Repo.all(SHEETS.TASKS).filter(function (t) { return !isYes(t.is_deleted) && t.status !== 'DONE'; });
  const d = NotifyService.digestFor(u, tasks, WorkflowService.ageInfo(tasks, now), WorkTime.hoursPerDay());
  return d ? { subject: d.subject, counts: d.counts } : null;
}

/**
 * Cổng API duy nhất – gọi từ trình duyệt bằng google.script.run.api(jsonString).
 * Nhận và trả về chuỗi JSON để tránh giới hạn kiểu dữ liệu (Date…) của google.script.run.
 */
function api(requestJson) {
  let action = '';
  let user = null;
  Repo.beginRequest();
  try {
    const req = JSON.parse(String(requestJson || '{}'));
    action = String(req.action || '');
    const route = Object.prototype.hasOwnProperty.call(ROUTES, action) ? ROUTES[action] : null;
    if (!route) throw appError('NOT_FOUND', 'Thao tác không tồn tại: ' + action);
    const payload = (req.payload && typeof req.payload === 'object') ? req.payload : {};
    if (!route.pub) user = Auth.requireUser(req.token);
    const data = route.fn(payload, user, req.token);
    return JSON.stringify({ ok: true, data: data === undefined ? null : data });
  } catch (err) {
    if (err instanceof AppError) {
      return JSON.stringify({ ok: false, error: { code: err.code, message: err.message } });
    }
    logError(action, user ? user.email : '', err);
    return JSON.stringify({ ok: false, error: { code: 'INTERNAL', message: 'Có lỗi hệ thống. Vui lòng thử lại; nếu lặp lại hãy báo Team Lead.' } });
  } finally {
    Repo.endRequest();
  }
}

/** Danh mục dùng chung cho giao diện. */
function getCatalog_() {
  return {
    roles: Object.keys(ROLE_LABELS).map(function (k) { return { code: k, label: ROLE_LABELS[k] }; }),
    statuses: Repo.all(SHEETS.STATUSES)
      .map(function (s) { return { code: s.code, name: s.name, category: s.category, order: Number(s.order) || 0, color: s.color }; })
      .sort(function (a, b) { return a.order - b.order; }),
    units: Repo.all(SHEETS.UNITS)
      .filter(function (u) { return !u.active || isYes(u.active); })
      .map(function (u) { return { code: String(u.code), name: String(u.full_name), short: String(u.short_name) }; }),
    types: TASK_TYPES.map(function (t) { return { code: t[0], name: t[1] }; }),
    modules: TASK_MODULES.slice(),
    priorities: PRIORITIES.map(function (p) { return { code: p[0], name: p[1] }; }),
    // Thành viên đang hoạt động – dùng cho ô chọn DEV / người tạo và hiển thị tên.
    people: Repo.all(SHEETS.USERS)
      .filter(function (u) { return u.status === USER_STATUS.ACTIVE; })
      .map(function (u) { return { email: normEmail(u.email), name: String(u.name || ''), role: String(u.role) }; }),
    maxUploadMb: getConfigNumber('MAX_UPLOAD_MB') || 5,
    // SLA: hạn gợi ý theo mức ưu tiên nếu duyệt hôm nay (hộp thoại Duyệt tự điền).
    sla: (function () {
      const map = parseSla(getConfig('SLA_DAYS')) || {};
      const wt = WorkTime.settings();
      const now = new Date();
      const out = {};
      PRIORITIES.forEach(function (p) {
        if (map[p[0]]) out[p[0]] = { days: map[p[0]], due: WorkTime.addWorkDays(now, map[p[0]], wt) };
      });
      return out;
    })(),
    notifyEvents: NOTIFY_EVENTS.map(function (e) { return { code: e[0], name: e[1], who: e[2] }; }),
    telegramBot: TelegramService.configured() ? TelegramService.botName() : '',
  };
}
