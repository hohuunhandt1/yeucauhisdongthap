/**
 * OpsService.gs – vận hành (mục 8 kế hoạch):
 *  - Sao lưu: mỗi ngày copy file Google Sheet vào thư mục Drive riêng, giữ BACKUP_KEEP bản gần nhất.
 *  - Giám sát: mỗi giờ gom lỗi hệ thống (sheet Logs) và góp ý mới (sheet Feedback) gửi 1 email cho Team Lead.
 */
const OpsService = (function () {
  const BACKUP_TAG = ' - sao luu ';
  const PROP_LAST = 'MONITOR_LAST_MS';

  function backupFolder_() {
    const id = String(getConfig('BACKUP_FOLDER_ID') || '').trim();
    if (id) {
      try { return DriveApp.getFolderById(id); } catch (e) { /* thư mục bị xóa: tạo lại */ }
    }
    const f = DriveApp.createFolder('QuanLyTask_DTP - Sao luu');
    const cfg = Repo.findOne(SHEETS.CONFIG, function (r) { return r.key === 'BACKUP_FOLDER_ID'; });
    if (cfg) Repo.update(SHEETS.CONFIG, cfg._row, { value: f.getId() });
    else Repo.insert(SHEETS.CONFIG, { key: 'BACKUP_FOLDER_ID', value: f.getId(), note: 'Thư mục Drive chứa bản sao lưu' });
    CacheService.getScriptCache().remove('config_map');
    return f;
  }

  /** Sao lưu ngay. Giữ khóa trong lúc copy để bản sao không bị ghi dở. */
  function backup(opt) {
    opt = opt || {};
    const now = opt.now || new Date();
    return Repo.withLock(function () {
      const ss = Repo.spreadsheet();
      const folder = backupFolder_();
      const name = ss.getName() + BACKUP_TAG + Utilities.formatDate(now, APP.TZ, 'yyyy-MM-dd HHmm');
      DriveApp.getFileById(ss.getId()).makeCopy(name, folder);
      const keep = getConfigNumber('BACKUP_KEEP') || 30;
      const files = [];
      const it = folder.getFiles();
      while (it.hasNext()) {
        const f = it.next();
        if (f.getName().indexOf(BACKUP_TAG) >= 0 && !f.isTrashed()) files.push(f);
      }
      files.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
      const old = files.slice(keep);
      old.forEach(function (f) { f.setTrashed(true); });
      return { name: name, folder: folder.getName(), folderUrl: folder.getUrl(), count: files.length - old.length, trashed: old.length };
    });
  }

  function ms_(v) {
    const d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }

  function rowsSince_(sheet, col, from, to) {
    try {
      return Repo.all(sheet).filter(function (r) { const t = ms_(r[col]); return t > from && t <= to; });
    } catch (e) {
      return []; // sheet chưa tạo (chưa chạy lại Cài đặt)
    }
  }

  /**
   * Gom lỗi và góp ý mới kể từ lần kiểm tra trước, gửi 1 email cho các Team Lead.
   * Lần đầu chạy chỉ xét 1 giờ gần nhất.
   */
  function monitor(opt) {
    opt = opt || {};
    const now = opt.now || new Date();
    const props = PropertiesService.getScriptProperties();
    const last = Number(props.getProperty(PROP_LAST)) || (now.getTime() - 3600000);
    const errors = rowsSince_(SHEETS.LOGS, 'at', last, now.getTime()).filter(function (r) { return String(r.level) === 'ERROR'; });
    const fb = rowsSince_(SHEETS.FEEDBACK, 'created_at', last, now.getTime());
    props.setProperty(PROP_LAST, String(now.getTime()));
    const res = { errors: errors.length, feedback: fb.length, emails: 0 };
    if (!errors.length && !fb.length) return res;

    const groups = {};
    errors.forEach(function (r) {
      const k = String(r.action || '(không rõ)') + ' | ' + String(r.message || '').slice(0, 200);
      groups[k] = groups[k] || { action: String(r.action || '(không rõ)'), message: String(r.message || '').slice(0, 200), n: 0, users: {} };
      groups[k].n++;
      if (r.user) groups[k].users[normEmail(r.user)] = true;
    });
    const glist = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.n - a.n; });
    const kind = {};
    FEEDBACK_KINDS.forEach(function (k) { kind[k[0]] = k[1]; });
    const url = getWebAppUrl();

    const parts = [];
    const text = [];
    if (glist.length) {
      parts.push('<h3 style="font-size:15px;margin:12px 0 6px">Lỗi hệ thống: ' + errors.length + ' lần</h3><table style="border-collapse:collapse;font-size:13px;width:100%">' +
        glist.slice(0, 15).map(function (g) {
          return '<tr><td style="border-top:1px solid #e2e8f0;padding:4px 6px;white-space:nowrap"><b>' + g.n + '×</b></td>' +
            '<td style="border-top:1px solid #e2e8f0;padding:4px 6px"><code>' + escapeHtml(g.action) + '</code><br>' + escapeHtml(g.message) +
            (Object.keys(g.users).length ? '<br><span style="color:#64748b">' + escapeHtml(Object.keys(g.users).join(', ')) + '</span>' : '') + '</td></tr>';
        }).join('') + '</table><p style="color:#64748b;font-size:12px">Chi tiết (kèm stack) trong sheet Logs.</p>');
      text.push('LỖI HỆ THỐNG: ' + errors.length);
      glist.slice(0, 15).forEach(function (g) { text.push('- ' + g.n + 'x ' + g.action + ': ' + g.message); });
    }
    if (fb.length) {
      parts.push('<h3 style="font-size:15px;margin:12px 0 6px">Góp ý / báo lỗi mới: ' + fb.length + '</h3><ul style="padding-left:18px;margin:0">' +
        fb.slice(0, 20).map(function (r) {
          return '<li><b>' + escapeHtml(r.id) + '</b> · ' + escapeHtml(kind[r.kind] || r.kind) + ' · ' + escapeHtml(r.email) +
            (r.task_id ? ' · ' + escapeHtml(r.task_id) : '') + '<br>' + escapeHtml(String(r.body || '').slice(0, 300)) + '</li>';
        }).join('') + '</ul>' + (url ? '<p><a href="' + escapeHtml(url) + '">Mở app → Góp ý / Báo lỗi</a></p>' : ''));
      text.push('GÓP Ý MỚI: ' + fb.length);
      fb.slice(0, 20).forEach(function (r) { text.push('- ' + r.id + ' ' + (kind[r.kind] || r.kind) + ' ' + r.email + ': ' + String(r.body || '').slice(0, 200)); });
    }
    const subject = '[Giám sát] ' + [errors.length ? errors.length + ' lỗi hệ thống' : '', fb.length ? fb.length + ' góp ý mới' : '']
      .filter(function (x) { return x; }).join(', ');
    const leads = Repo.all(SHEETS.USERS).filter(function (u) { return u.role === ROLES.LEAD && u.status === USER_STATUS.ACTIVE; });
    leads.forEach(function (u) {
      try {
        sendMail_(normEmail(u.email), subject, mailLayout_(subject, parts.join('')), text.join('\n'));
        res.emails++;
      } catch (e) {
        console.error('monitor mail', e); // không ghi Logs để tránh vòng lặp báo lỗi
      }
    });
    return res;
  }

  return { backup: backup, monitor: monitor };
})();

/** Trigger sao lưu mỗi đêm. */
function triggerBackup() {
  try { OpsService.backup(); } catch (e) { logError('triggerBackup', '', e); }
}
