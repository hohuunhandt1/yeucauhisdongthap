/**
 * FeedbackService.gs – Góp ý / Báo lỗi ngay trong app (dùng khi UAT và sau go-live).
 * Mọi thành viên gửi được; Team Lead xem tất cả, đổi trạng thái và trả lời. Người gửi thấy góp ý của mình.
 */
const FeedbackService = (function () {
  const MAX_PER_DAY = 30;

  function label_(list, code) {
    const f = list.filter(function (x) { return x[0] === code; })[0];
    return f ? f[1] : code;
  }

  function str_(v, max) {
    return String(v === null || v === undefined ? '' : v).trim().slice(0, max);
  }

  function toPublic_(r, actor) {
    return {
      id: String(r.id), createdAt: r.created_at ? new Date(r.created_at).toISOString() : '', email: normEmail(r.email),
      role: String(r.role || ''), kind: String(r.kind), kindLabel: label_(FEEDBACK_KINDS, String(r.kind)),
      page: String(r.page || ''), taskId: String(r.task_id || ''), body: String(r.body || ''),
      clientInfo: actor.role === ROLES.LEAD ? String(r.client_info || '') : '',
      status: String(r.status || 'NEW'), statusLabel: label_(FEEDBACK_STATUS, String(r.status || 'NEW')),
      reply: String(r.reply || ''), repliedBy: normEmail(r.replied_by),
      repliedAt: r.replied_at ? new Date(r.replied_at).toISOString() : '',
    };
  }

  /** p = { kind, body, page, taskId, clientInfo } */
  function add(actor, p) {
    p = p || {};
    const kind = String(p.kind || '').toUpperCase();
    if (!FEEDBACK_KINDS.some(function (k) { return k[0] === kind; })) throw appError('VALIDATION', 'Vui lòng chọn loại góp ý.');
    const body = str_(p.body, 3000);
    if (body.length < 5) throw appError('VALIDATION', 'Vui lòng mô tả rõ hơn (ít nhất 5 ký tự).');
    const taskId = /^[A-Za-z0-9]{1,10}-\d{1,6}$/.test(String(p.taskId || '')) ? String(p.taskId).toUpperCase() : '';
    const me = normEmail(actor.email);
    return Repo.withLock(function () {
      const all = Repo.all(SHEETS.FEEDBACK);
      const today = toDay(new Date());
      if (all.filter(function (r) { return normEmail(r.email) === me && toDay(r.created_at) === today; }).length >= MAX_PER_DAY) {
        throw appError('VALIDATION', 'Bạn đã gửi ' + MAX_PER_DAY + ' góp ý hôm nay. Vui lòng gộp nội dung hoặc gửi lại vào ngày mai.');
      }
      let max = 0;
      all.forEach(function (r) { const m = /^G(\d+)$/.exec(String(r.id)); if (m) max = Math.max(max, Number(m[1])); });
      const row = { id: 'G' + ('000' + (max + 1)).slice(-4), created_at: new Date(), email: me, role: actor.role, kind: kind,
        page: str_(p.page, 60), task_id: taskId, body: body, client_info: str_(p.clientInfo, 300) + ' | v' + APP.VERSION,
        status: 'NEW', reply: '', replied_by: '', replied_at: '' };
      Repo.insert(SHEETS.FEEDBACK, row);
      return toPublic_(row, actor);
    });
  }

  /** Team Lead: tất cả (lọc theo trạng thái); người khác: của mình. */
  function list(actor, p) {
    p = p || {};
    const me = normEmail(actor.email);
    const isLead = actor.role === ROLES.LEAD;
    const status = String(p.status || '');
    const rows = Repo.all(SHEETS.FEEDBACK)
      .filter(function (r) { return isLead || normEmail(r.email) === me; })
      .map(function (r) { return toPublic_(r, actor); });
    const counts = {};
    rows.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });
    const items = rows.filter(function (r) {
      if (!status) return true;
      if (status === 'OPEN') return r.status === 'NEW' || r.status === 'DOING';
      return r.status === status;
    }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
    return {
      items: items, counts: counts, total: rows.length, canManage: isLead,
      kinds: FEEDBACK_KINDS.map(function (k) { return { code: k[0], name: k[1] }; }),
      statuses: FEEDBACK_STATUS.map(function (k) { return { code: k[0], name: k[1] }; }),
    };
  }

  /** Team Lead đổi trạng thái / trả lời. Có trả lời mới thì email cho người gửi (nếu họ bật nhận email). */
  function update(actor, p) {
    if (!actor || actor.role !== ROLES.LEAD) throw appError('FORBIDDEN', 'Chỉ Team Lead xử lý góp ý.');
    p = p || {};
    const status = String(p.status || '');
    if (!FEEDBACK_STATUS.some(function (s) { return s[0] === status; })) throw appError('VALIDATION', 'Trạng thái không hợp lệ.');
    const reply = str_(p.reply, 2000);
    let notify = null;
    const out = Repo.withLock(function () {
      const ex = Repo.findOne(SHEETS.FEEDBACK, function (r) { return String(r.id) === String(p.id || ''); });
      if (!ex) throw appError('NOT_FOUND', 'Không tìm thấy góp ý ' + p.id + '.');
      const patch = { status: status };
      if (reply !== String(ex.reply || '')) {
        patch.reply = reply; patch.replied_by = normEmail(actor.email); patch.replied_at = new Date();
        if (reply && normEmail(ex.email) !== normEmail(actor.email)) notify = ex;
      }
      return toPublic_(Repo.update(SHEETS.FEEDBACK, ex._row, patch), actor);
    });
    if (notify) {
      const u = UserService.findByEmail(normEmail(notify.email));
      if (u && String(u.notify_email || 'Y').toUpperCase() !== 'N') {
        const subject = '[Góp ý ' + out.id + '] Team Lead đã trả lời';
        const url = getWebAppUrl();
        try {
          sendMail_(out.email, subject, mailLayout_(subject,
            '<p><b>Bạn gửi:</b><br>' + escapeHtml(out.body).replace(/\n/g, '<br>') + '</p>' +
            '<p><b>Trả lời (' + escapeHtml(out.statusLabel) + '):</b><br>' + escapeHtml(out.reply).replace(/\n/g, '<br>') + '</p>' +
            (url ? '<p><a href="' + escapeHtml(url) + '">Mở app</a></p>' : '')),
            'Bạn gửi: ' + out.body + '\n\nTrả lời (' + out.statusLabel + '): ' + out.reply);
          out.emailed = true;
        } catch (e) {
          out.warning = 'Đã lưu, nhưng chưa gửi được email: ' + e.message;
        }
      }
    }
    return out;
  }

  return { add: add, list: list, update: update };
})();
