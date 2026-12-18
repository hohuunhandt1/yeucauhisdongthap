/**
 * Setup.gs – tạo/cập nhật cấu trúc Google Sheet và dữ liệu danh mục mặc định.
 * Chạy được nhiều lần (idempotent): chỉ thêm cái còn thiếu, không xóa dữ liệu.
 */

/** Menu trong Google Sheet. */
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('Quản lý task')
    .addItem('Cài đặt / cập nhật cấu trúc', 'menuSetup')
    .addItem('Cấp quyền (Drive, email, lịch chạy tự động)', 'menuAuthorizeDrive')
    .addItem('Xem link Web App', 'menuShowWebAppUrl')
    .addSeparator()
    .addItem('Bật nhắc việc, email buổi sáng & sao lưu tự động', 'menuEnableReminders')
    .addItem('Tắt các lịch chạy tự động', 'menuDisableReminders')
    .addItem('Sao lưu ngay', 'menuBackupNow')
    .addItem('Gửi thử email tổng hợp cho tôi', 'menuTestDigest')
    .addItem('Kiểm tra ngưỡng DEV/BA ngay', 'menuCheckThresholds')
    .addSeparator()
    .addSubMenu(ui.createMenu('Chuyển dữ liệu Excel cũ')
      .addItem('1. Tạo sheet rà soát (RaSoat_Migration)', 'menuMigrationReview')
      .addItem('2. Chuyển các dòng đã chọn (Y)', 'menuMigrationRun')
      .addSeparator()
      .addItem('3. Xóa task đã chuyển (để chuyển lại)', 'menuMigrationUndo'))
    .addItem('Lưu trữ task cũ & dọn nhật ký', 'menuArchive')
    .addSeparator()
    .addSubMenu(ui.createMenu('Thử tải (chỉ chạy trên bản sao "THU TAI")')
      .addItem('1. Sinh dữ liệu giả lập', 'menuLoadGenerate')
      .addItem('2. Đo tốc độ (chưa tối ưu / đã tối ưu)', 'menuLoadMeasure'))
    .addToUi();
}

/** Sửa tay trên sheet Tasks → bỏ bản lưu tạm để app hiện ngay dữ liệu mới. */
function onEdit(e) {
  try {
    if (e && e.range && e.range.getSheet().getName() === SHEETS.TASKS) Repo.snapInvalidate(SHEETS.TASKS);
  } catch (err) { /* bỏ qua */ }
}

function alert_(title, lines) {
  SpreadsheetApp.getUi().alert(title, [].concat(lines).join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
}

/**
 * Google cấp quyền theo từng ô tích: nếu còn quyền nào chưa được cấp thì dừng
 * và hiện lại màn hình cấp quyền (thay vì chạy tiếp rồi báo lỗi thiếu quyền).
 */
function requireAllScopes_() {
  if (typeof ScriptApp.requireAllScopes === 'function') ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
}

/** Chạy hàm của menu; lỗi nghiệp vụ hiện thành hộp thoại dễ hiểu. */
function runMenu_(title, fn) {
  requireAllScopes_();
  try {
    alert_(title, fn());
  } catch (e) {
    if (e instanceof AppError) alert_('Không thực hiện được', e.message);
    else { logError(title, '', e); alert_('Có lỗi', String(e.message || e)); }
  }
}

function menuEnableReminders() {
  runMenu_('Đã bật nhắc việc', function () {
    const hour = NotifyService.installTriggers();
    return ['• Mỗi giờ (trong giờ hành chính): kiểm tra task DEV chưa nhận quá ' + (getConfigNumber('THRESHOLD_DEV_PICKUP_DAYS') || 3) +
      ' ngày, BA chưa test quá ' + (getConfigNumber('THRESHOLD_BA_TEST_DAYS') || 1) + ' ngày làm việc.',
      '• Mỗi sáng khoảng ' + hour + 'h (ngày làm việc): gửi email tổng hợp việc cần làm cho từng thành viên.',
      '• Mỗi giờ: nếu có lỗi hệ thống hoặc góp ý mới thì gửi 1 email cho Team Lead.',
      '• Mỗi đêm khoảng ' + (getConfig('BACKUP_HOUR') || 23) + 'h: sao lưu file dữ liệu, giữ ' + (getConfigNumber('BACKUP_KEEP') || 30) + ' bản gần nhất.',
      'Email gửi từ tài khoản Gmail của bạn (hạn mức khoảng 100 người nhận/ngày).'];
  });
}

function menuBackupNow() {
  runMenu_('Đã sao lưu', function () {
    const r = OpsService.backup();
    return ['Bản sao: ' + r.name, 'Thư mục trên Drive: "' + r.folder + '" (' + r.count + ' bản' + (r.trashed ? ', đã chuyển ' + r.trashed + ' bản cũ vào Thùng rác' : '') + ').',
      'Khôi phục: mở bản sao, kiểm tra dữ liệu rồi copy các sheet cần thiết về file chính (hoặc báo người hỗ trợ kỹ thuật).'];
  });
}

function menuDisableReminders() {
  runMenu_('Đã tắt nhắc việc', function () { return 'Đã xóa ' + NotifyService.removeTriggers() + ' lịch chạy tự động.'; });
}

function menuTestDigest() {
  runMenu_('Gửi thử email tổng hợp', function () {
    const me = Session.getEffectiveUser().getEmail();
    const r = NotifyService.dailyDigest({ force: true, only: me });
    if (r.errors.length) return 'Lỗi: ' + r.errors.join('; ');
    return r.sent ? 'Đã gửi email tổng hợp tới ' + me + '. Kiểm tra hộp thư (kể cả Spam).' : 'Bạn chưa có việc nào cần xử lý nên không có email.';
  });
}

function menuCheckThresholds() {
  runMenu_('Kiểm tra ngưỡng', function () {
    const r = NotifyService.thresholdCheck({ force: true });
    return ['Số task đang mở đã kiểm tra: ' + r.checked, 'Task mới vượt ngưỡng (chưa nhắc lần nào): ' + r.newAlerts,
      'Email nhắc đã gửi: ' + r.emails];
  });
}

function menuMigrationReview() {
  runMenu_('Tạo sheet rà soát', function () { return Migration.buildReview(); });
}

function menuMigrationRun() {
  requireAllScopes_();
  const ui = SpreadsheetApp.getUi();
  const ok = ui.alert('Chuyển dữ liệu', 'Tạo task trong app cho các dòng "Chuyển? (Y/N)" = Y chưa có kết quả trong sheet RaSoat_Migration?',
    ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  runMenu_('Kết quả chuyển dữ liệu', function () { return Migration.migrateSelected(); });
}

function menuMigrationUndo() {
  requireAllScopes_();
  const ui = SpreadsheetApp.getUi();
  let pre;
  try {
    pre = Migration.undoMigration({ apply: false });
  } catch (e) {
    alert_(e instanceof AppError ? 'Không thực hiện được' : 'Có lỗi', String(e.message || e));
    return;
  }
  if (!pre.total) { alert_('Xóa task đã chuyển', 'Chưa có task nào chuyển từ Excel.'); return; }
  const keptMsg = pre.kept.length
    ? '\n\nGIỮ LẠI ' + pre.kept.length + ' task đã có người thao tác sau khi chuyển: ' + pre.kept.slice(0, 30).join(', ') + (pre.kept.length > 30 ? '…' : '') +
      '\n(Khi chuyển lại, các dòng này vẫn được bỏ qua.)'
    : '';
  if (!pre.removable) { alert_('Xóa task đã chuyển', 'Không có task nào xóa được.' + keptMsg); return; }
  const ok = ui.alert('Xóa task đã chuyển',
    'Sẽ XÓA HẲN ' + pre.removable + ' / ' + pre.total + ' task chuyển từ Excel (kèm bình luận, lịch sử, link đính kèm của chúng). Không hoàn tác được.' +
    keptMsg + '\n\nTiếp tục?', ui.ButtonSet.OK_CANCEL);
  if (ok !== ui.Button.OK) return;
  runMenu_('Đã xóa task đã chuyển', function () {
    const r = Migration.undoMigration({ apply: true });
    const lines = ['Đã xóa: ' + r.removed + ' task.'];
    if (r.kept.length) lines.push('Giữ lại: ' + r.kept.length + ' task đã có thao tác.');
    lines.push(r.sourceError ? 'Không mở được file cũ để xóa cột "Kết quả": ' + r.sourceError + ' – hãy tự xóa các ô Kết quả trước khi chạy lại bước 2.'
      : 'Đã xóa ' + r.sourceCleared + ' ô "Kết quả" trong sheet RaSoat_Migration.');
    lines.push('Tiếp theo: sửa sheet rà soát / MapNguoi nếu cần, rồi chạy lại bước 1 (tùy chọn) và bước 2.');
    return lines;
  });
}

/** Dùng Drive một lần để Google hỏi quyền, đồng thời tạo sẵn thư mục chứa file đính kèm. */
function menuAuthorizeDrive() {
  requireAllScopes_();
  const folder = Repo.withLock(function () { return TaskService.ensureFolder(); });
  SpreadsheetApp.getUi().alert('Đã cấp đủ quyền',
    'Thư mục chứa file đính kèm: "' + folder.getName() + '" trên Drive của bạn.\n' +
    'Bây giờ thành viên đã dán/tải ảnh vào task được.',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

function menuSetup() {
  requireAllScopes_();
  const result = setup();
  SpreadsheetApp.getUi().alert('Cài đặt xong', result.join('\n'), SpreadsheetApp.getUi().ButtonSet.OK);
}

function menuShowWebAppUrl() {
  if (!Repo.spreadsheet().getSheetByName(SHEETS.CONFIG)) {
    SpreadsheetApp.getUi().alert('Chưa cài đặt',
      'Sheet này chưa được cài đặt. Hãy chạy menu Quản lý task → Cài đặt / cập nhật cấu trúc trước.',
      SpreadsheetApp.getUi().ButtonSet.OK);
    return;
  }
  const url = getWebAppUrl();
  SpreadsheetApp.getUi().alert('Link Web App',
    url ? url : 'Chưa có. Vào Deploy → New deployment → Web app (xem HUONG_DAN_TRIEN_KHAI.md).',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

/**
 * Tạo các sheet theo SCHEMA, bổ sung cột thiếu, nạp danh mục mặc định,
 * và đăng ký chủ sở hữu script làm Team Lead đầu tiên.
 * @return {string[]} các dòng mô tả kết quả
 */
function setup() {
  return Repo.withLock(function () {
    const log = [];
    const ss = Repo.spreadsheet();
    getSecretSalt();
    // Múi giờ của file Sheet phải là giờ Việt Nam để ngày giờ hiển thị đúng.
    if (ss.getSpreadsheetTimeZone() !== APP.TZ) {
      ss.setSpreadsheetTimeZone(APP.TZ);
      log.push('Đặt múi giờ Sheet: ' + APP.TZ);
    }

    Object.keys(SCHEMA).forEach(function (name) {
      const cols = SCHEMA[name];
      let sh = ss.getSheetByName(name);
      if (!sh) {
        sh = ss.insertSheet(name);
        log.push('Tạo sheet ' + name);
      }
      const existing = Repo.headers(sh).filter(function (h) { return h; });
      if (!existing.length) {
        sh.getRange(1, 1, 1, cols.length).setValues([cols]);
        log.push('  Ghi tiêu đề cột cho ' + name);
      } else {
        const missing = cols.filter(function (c) { return existing.indexOf(c) < 0; });
        if (missing.length) {
          sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]);
          log.push('  Bổ sung cột cho ' + name + ': ' + missing.join(', '));
        }
      }
      const width = Math.max(cols.length, Repo.headers(sh).length);
      sh.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
      sh.setFrozenRows(1);
    });

    // Config: thêm khóa còn thiếu
    const configKeys = Repo.all(SHEETS.CONFIG).map(function (r) { return String(r.key); });
    CONFIG_DEFAULTS.forEach(function (r) {
      if (configKeys.indexOf(r[0]) < 0) {
        Repo.insert(SHEETS.CONFIG, { key: r[0], value: r[1], note: r[2] });
        log.push('Thêm cấu hình ' + r[0]);
      }
    });

    // Statuses
    const statusCodes = Repo.all(SHEETS.STATUSES).map(function (r) { return String(r.code); });
    STATUS_SEED.forEach(function (s) {
      if (statusCodes.indexOf(s[0]) < 0) {
        Repo.insert(SHEETS.STATUSES, { code: s[0], name: s[1], category: s[2], order: s[3], color: s[4], wip_limit: s[5] });
        log.push('Thêm trạng thái ' + s[0]);
      }
    });

    // Transitions (sheet tra cứu – luôn đồng bộ theo TRANSITION_SEED trong mã)
    const transRows = Repo.all(SHEETS.TRANSITIONS);
    const transKeys = transRows.map(function (r) { return r.from + '>' + r.to; });
    TRANSITION_SEED.forEach(function (t) {
      const i = transKeys.indexOf(t[0] + '>' + t[1]);
      if (i >= 0) {
        const r = transRows[i];
        if (String(r.allowed_roles) !== t[3] || String(r.condition) !== t[4] || String(r.button_label) !== t[2]) {
          Repo.update(SHEETS.TRANSITIONS, r._row, { button_label: t[2], allowed_roles: t[3], condition: t[4], require_comment: t[5] });
          log.push('Cập nhật bước chuyển ' + t[0] + ' → ' + t[1]);
        }
      } else {
        Repo.insert(SHEETS.TRANSITIONS, {
          from: t[0], to: t[1], button_label: t[2], allowed_roles: t[3], condition: t[4], require_comment: t[5],
        });
        log.push('Thêm bước chuyển ' + t[0] + ' → ' + t[1]);
      }
    });

    // Units
    const unitCodes = Repo.all(SHEETS.UNITS).map(function (r) { return String(r.code); });
    let addedUnits = 0;
    UNIT_SEED.forEach(function (u) {
      if (unitCodes.indexOf(u[0]) < 0) {
        Repo.insert(SHEETS.UNITS, { code: u[0], full_name: u[1], short_name: u[2], aliases: u[3], area: '', owner_email: '', active: 'Y' });
        addedUnits++;
      }
    });
    if (addedUnits) log.push('Thêm ' + addedUnits + ' đơn vị');

    // Team Lead đầu tiên = chủ sở hữu script
    const owner = normEmail(Session.getEffectiveUser().getEmail());
    if (owner) {
      const existing = Repo.findOne(SHEETS.USERS, function (u) { return normEmail(u.email) === owner; });
      if (!existing) {
        Repo.insert(SHEETS.USERS, {
          email: owner, name: 'Team Lead', role: ROLES.LEAD, status: USER_STATUS.ACTIVE,
          can_self_approve: 'Y', invited_by: owner, invited_at: new Date(), joined_at: new Date(),
          notify_email: 'Y', notify_telegram: 'N', notify_events: '', digest_time: '',
        });
        log.push('Đăng ký Team Lead: ' + owner);
      }
    } else {
      log.push('CẢNH BÁO: không lấy được email chủ sở hữu, hãy thêm Team Lead thủ công vào sheet Users.');
    }

    CacheService.getScriptCache().remove('config_map');
    if (!log.length) log.push('Cấu trúc đã đầy đủ, không có gì thay đổi.');
    log.forEach(function (l) { Logger.log(l); });
    return log;
  });
}
