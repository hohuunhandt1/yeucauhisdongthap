/**
 * ArchiveService.gs – giữ các sheet làm việc gọn để app luôn nhanh:
 *  - archive(): chuyển task Hoàn thành quá ARCHIVE_MONTHS tháng (kèm StatusLog, History, Comments, Attachments)
 *    sang file Google Sheet lưu trữ riêng. Dữ liệu được chép sang file lưu trữ và kiểm tra đủ số dòng rồi mới xóa ở file chính.
 *  - cleanup(): xóa lịch sử gửi thông báo cũ (NotifyQueue), nhật ký lỗi cũ (Logs), phiên đăng nhập và lời mời đã hết hạn.
 * Cả hai có chế độ xem trước (apply = false) để Team Lead xem số lượng trước khi chạy thật.
 */
const ArchiveService = (function () {
  const DAY = 86400000;
  // Không dùng SHEETS ngay khi nạp file: Apps Script có thể nạp file này trước Config.gs.
  function related_() { return [SHEETS.STATUS_LOG, SHEETS.HISTORY, SHEETS.COMMENTS, SHEETS.ATTACHMENTS]; }

  function time_(v) { const d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? 0 : d.getTime(); }

  function candidates_(now, months) {
    const cutoff = now.getTime() - months * 30 * DAY;
    const tasks = Repo.all(SHEETS.TASKS);
    const pick = {};
    tasks.forEach(function (t) {
      const done = t.status === 'DONE' && time_(t.confirmed_at || t.updated_at) && time_(t.confirmed_at || t.updated_at) < cutoff;
      const deleted = isYes(t.is_deleted) && time_(t.updated_at) && time_(t.updated_at) < cutoff;
      if (done || deleted) pick[String(t.id)] = t;
    });
    // Không lưu trữ task cha khi còn task con ở lại file chính.
    tasks.forEach(function (t) {
      const parent = String(t.parent_id || '');
      if (parent && pick[parent] && !pick[String(t.id)]) delete pick[parent];
    });
    return { pick: pick, tasks: tasks };
  }

  function archiveBook_() {
    const id = String(getConfig('ARCHIVE_FILE_ID') || '');
    if (id) {
      try { return SpreadsheetApp.openById(id); } catch (e) { /* file bị xóa → tạo lại */ }
    }
    const book = SpreadsheetApp.create(Repo.spreadsheet().getName() + ' - Luu tru');
    setConfigValue('ARCHIVE_FILE_ID', book.getId());
    return book;
  }

  /** Sheet cùng tên trong file lưu trữ, cùng tiêu đề cột với file chính. */
  function archiveSheet_(book, name, header) {
    let sh = book.getSheetByName(name);
    if (!sh) {
      // File mới tạo có sẵn 1 trang trống ("Sheet1") → dùng luôn trang đó.
      const sheets = book.getSheets();
      const ours = [SHEETS.TASKS].concat(related_());
      sh = (sheets.length === 1 && sheets[0].getLastRow() === 0 && ours.indexOf(sheets[0].getName()) < 0)
        ? sheets[0].setName(name) : book.insertSheet(name);
    }
    const cur = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); }) : [];
    if (!cur.length || cur.every(function (x) { return !x; })) {
      sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
      sh.setFrozenRows(1);
      return { sh: sh, header: header };
    }
    // Thêm cột mới (nếu file chính có thêm cột từ phiên bản sau).
    const missing = header.filter(function (h) { return h && cur.indexOf(h) < 0; });
    if (missing.length) sh.getRange(1, cur.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
    return { sh: sh, header: cur.concat(missing) };
  }

  /**
   * @param {Object} opt { apply, months, now }
   * @return {Object} { months, cutoff, tasks, rows: {sheet: n}, sampleIds, archiveUrl }
   */
  function archive(opt) {
    opt = opt || {};
    const now = opt.now || new Date();
    const months = Number(opt.months) || getConfigNumber('ARCHIVE_MONTHS') || 12;
    const run = function () {
      const c = candidates_(now, months);
      const ids = Object.keys(c.pick);
      const rel = {};
      related_().forEach(function (name) {
        rel[name] = Repo.all(name).filter(function (r) { return !!c.pick[String(r.task_id)]; });
      });
      const out = {
        months: months, cutoff: new Date(now.getTime() - months * 30 * DAY), tasks: ids.length,
        rows: {}, sampleIds: ids.slice(0, 10), archiveUrl: '',
      };
      related_().forEach(function (name) { out.rows[name] = rel[name].length; });
      if (!opt.apply || !ids.length) return out;

      const book = archiveBook_();
      const moves = [[SHEETS.TASKS, c.tasks.filter(function (t) { return !!c.pick[String(t.id)]; })]]
        .concat(related_().map(function (name) { return [name, rel[name]]; }));
      // 1. Chép sang file lưu trữ và kiểm tra đủ dòng.
      moves.forEach(function (m) {
        if (!m[1].length) return;
        const a = archiveSheet_(book, m[0], Repo.headers(Repo.sheet(m[0])));
        const before = a.sh.getLastRow();
        Repo.writeRows(a.sh, m[1].map(function (r) { return a.header.map(function (k) { return Repo.toCell(r[k]); }); }));
        SpreadsheetApp.flush();
        if (a.sh.getLastRow() - before !== m[1].length) {
          throw appError('INTERNAL', 'Chép sang file lưu trữ chưa đủ dòng ở sheet ' + m[0] + ' – chưa xóa gì ở file chính.');
        }
      });
      // 2. Giữ số thứ tự lớn nhất để không cấp trùng mã task.
      const re = /-(\d+)$/;
      let maxNo = getConfigNumber('LAST_TASK_NO') || 0;
      c.tasks.forEach(function (t) { const m = re.exec(String(t.id)); if (m) maxNo = Math.max(maxNo, Number(m[1])); });
      setConfigValue('LAST_TASK_NO', String(maxNo));
      // 3. Xóa ở file chính.
      moves.forEach(function (m) { Repo.removeRows(m[0], m[1].map(function (r) { return r._row; })); });
      out.archiveUrl = book.getUrl ? book.getUrl() : '';
      out.applied = true;
      return out;
    };
    return opt.apply ? Repo.withLock(run) : run();
  }

  /**
   * Dọn nhật ký cũ. Giữ lại dòng THRESHOLD của task còn mở (để không nhắc lại cùng một lần vượt ngưỡng).
   * @return {Object} { notify, logs, sessions, invites }
   */
  function cleanup(opt) {
    opt = opt || {};
    const now = (opt.now || new Date()).getTime();
    const notifyDays = getConfigNumber('NOTIFY_KEEP_DAYS') || 60;
    const logDays = getConfigNumber('LOG_KEEP_DAYS') || 90;
    const run = function () {
      const open = {};
      Repo.all(SHEETS.TASKS).forEach(function (t) { if (t.status !== 'DONE' && !isYes(t.is_deleted)) open[String(t.id)] = true; });
      const pick = {
        [SHEETS.NOTIFY_QUEUE]: Repo.all(SHEETS.NOTIFY_QUEUE).filter(function (q) {
          return time_(q.created_at) < now - notifyDays * DAY && !(q.event === 'THRESHOLD' && open[String(q.task_id)]);
        }),
        [SHEETS.LOGS]: Repo.all(SHEETS.LOGS).filter(function (l) { return time_(l.at) < now - logDays * DAY; }),
        [SHEETS.SESSIONS]: Repo.all(SHEETS.SESSIONS).filter(function (s) { return time_(s.expires_at) < now - DAY; }),
        [SHEETS.INVITES]: Repo.all(SHEETS.INVITES).filter(function (i) { return time_(i.expires_at) < now - 30 * DAY; }),
      };
      const out = {
        notify: pick[SHEETS.NOTIFY_QUEUE].length, logs: pick[SHEETS.LOGS].length,
        sessions: pick[SHEETS.SESSIONS].length, invites: pick[SHEETS.INVITES].length,
      };
      if (opt.apply) {
        Object.keys(pick).forEach(function (name) { Repo.removeRows(name, pick[name].map(function (r) { return r._row; })); });
        out.applied = true;
      }
      return out;
    };
    return opt.apply ? Repo.withLock(run) : run();
  }

  return { archive: archive, cleanup: cleanup };
})();

/** Menu: Lưu trữ task cũ & dọn nhật ký (xem trước → xác nhận → chạy). */
function menuArchive() {
  requireAllScopes_();
  const ui = SpreadsheetApp.getUi();
  try {
    const a = ArchiveService.archive({});
    const c = ArchiveService.cleanup({});
    const fmt = function (d) { return Utilities.formatDate(d, APP.TZ, 'dd/MM/yyyy'); };
    const msg = 'LƯU TRỮ task Hoàn thành trước ' + fmt(a.cutoff) + ' (ARCHIVE_MONTHS = ' + a.months + '):\n' +
      '• ' + a.tasks + ' task' + (a.sampleIds.length ? ' (ví dụ ' + a.sampleIds.slice(0, 5).join(', ') + '…)' : '') + '\n' +
      '• kèm ' + a.rows[SHEETS.STATUS_LOG] + ' dòng StatusLog, ' + a.rows[SHEETS.HISTORY] + ' History, ' +
      a.rows[SHEETS.COMMENTS] + ' bình luận, ' + a.rows[SHEETS.ATTACHMENTS] + ' file đính kèm (file trên Drive giữ nguyên).\n\n' +
      'DỌN NHẬT KÝ: ' + c.notify + ' dòng NotifyQueue, ' + c.logs + ' dòng Logs, ' + c.sessions + ' phiên đăng nhập hết hạn, ' +
      c.invites + ' lời mời hết hạn.\n\n' +
      'Task đã lưu trữ không còn hiện trong app và báo cáo; dữ liệu vẫn nằm trong file "… - Luu tru" trên Drive. ' +
      'Nên xuất báo cáo tháng cần giữ trước khi chạy.\n\nChạy ngay?';
    if (!a.tasks && !c.notify && !c.logs && !c.sessions && !c.invites) { ui.alert('Không có gì cần lưu trữ hoặc dọn.'); return; }
    if (ui.alert('Lưu trữ task cũ & dọn nhật ký', msg, ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    const ra = ArchiveService.archive({ apply: true });
    const rc = ArchiveService.cleanup({ apply: true });
    ui.alert('Đã xong', 'Đã lưu trữ ' + ra.tasks + ' task' + (ra.archiveUrl ? ' sang:\n' + ra.archiveUrl : '') + '\n' +
      'Đã dọn ' + (rc.notify + rc.logs + rc.sessions + rc.invites) + ' dòng nhật ký.', ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Lỗi', String(e.message || e), ui.ButtonSet.OK);
  }
}
