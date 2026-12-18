/**
 * week5-tests.js – kiểm thử tuần 5: Góp ý / Báo lỗi, giám sát lỗi hệ thống, sao lưu tự động.
 * Chạy sau week4-tests.js (dùng lại thành viên ở đó).
 */
(function () {
  'use strict';
  const results = window.__testResults || (window.__testResults = []);
  function check(name, cond, detail) { results.push({ name: '[Tuần 5] ' + name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
  function call(action, payload, token) {
    return JSON.parse(api(JSON.stringify({ action, payload: payload || {}, token: token || '' })));
  }
  function lastMailTo(email) {
    for (let i = __outbox.length - 1; i >= 0; i--) if (__outbox[i].to === email) return __outbox[i];
    return null;
  }
  function login(email) {
    call('auth.requestOtp', { email });
    const m = /(\d{6})/.exec(lastMailTo(email).body);
    const r = call('auth.verifyOtp', { email, code: m[1], ua: 'test' });
    if (!r.ok) throw new Error('Đăng nhập lỗi ' + email + ': ' + JSON.stringify(r));
    return r.data.token;
  }
  const errCode = (r) => (r.error && r.error.code) || 'OK';

  try {
    __mailQuota = 100;
    __clock.offset += 2 * 3600 * 1000;
    const out = setup();
    check('Chạy lại Cài đặt: tạo sheet Feedback và thêm cấu hình sao lưu', !!Repo.spreadsheet().getSheetByName('Feedback') &&
      getConfig('BACKUP_HOUR') === '23' && getConfig('BACKUP_KEEP') === '30', out.join(' | '));
    const lead = login('owner@gmail.com');
    const ba = login('ba2@gmail.com');
    const dev = login('dev2@gmail.com');

    // ---------- 1. Góp ý / Báo lỗi ----------
    check('Thiếu loại góp ý → lỗi', errCode(call('feedback.add', { kind: '', body: 'Nội dung đủ dài' }, dev)) === 'VALIDATION');
    check('Nội dung quá ngắn → lỗi', errCode(call('feedback.add', { kind: 'BUG', body: ' ab ' }, dev)) === 'VALIDATION');
    const f1 = call('feedback.add', { kind: 'BUG', body: 'Bấm Đã xong & upcode bị lỗi', page: 'Chi tiết task', taskId: 'dtp-0003', clientInfo: 'Chrome 120 · Windows' }, dev);
    check('DEV gửi báo lỗi: mã G0001, gắn task, trạng thái Mới', f1.ok && f1.data.id === 'G0001' && f1.data.taskId === 'DTP-0003' && f1.data.status === 'NEW' &&
      f1.data.kindLabel === 'Báo lỗi', JSON.stringify(f1));
    const f2 = call('feedback.add', { kind: 'IDEA', body: 'Nên có nút xuất Excel', taskId: 'abc' }, ba);
    check('BA gửi góp ý; mã task sai bị bỏ qua', f2.ok && f2.data.id === 'G0002' && f2.data.taskId === '');
    check('Lưu thông tin trình duyệt + phiên bản app', /Chrome 120 · Windows \| v0\.\d+\.\d+/.test(Repo.findOne(SHEETS.FEEDBACK, (r) => r.id === 'G0001').client_info));
    check('Ô nội dung bắt đầu bằng = được lưu dạng chữ', call('feedback.add', { kind: 'QUESTION', body: '=HYPERLINK("x") hỏi' }, ba).ok &&
      String(Repo.findOne(SHEETS.FEEDBACK, (r) => r.id === 'G0003').body).indexOf('#FORMULA') < 0);

    const lDev = call('feedback.list', {}, dev).data;
    check('DEV chỉ thấy góp ý của mình, không thấy thông tin trình duyệt', lDev.total === 1 && lDev.items[0].id === 'G0001' && lDev.items[0].clientInfo === '' && !lDev.canManage);
    const lLead = call('feedback.list', { status: 'OPEN' }, lead).data;
    check('Team Lead thấy tất cả (mới nhất trước), có đếm theo trạng thái', lLead.total === 3 && lLead.canManage && lLead.items[0].id === 'G0003' &&
      lLead.counts.NEW === 3 && lLead.items.some((x) => x.clientInfo), JSON.stringify(lLead.counts));
    check('BA không xử lý được góp ý', errCode(call('feedback.update', { id: 'G0001', status: 'DONE' }, ba)) === 'FORBIDDEN');
    check('Trạng thái sai → lỗi', errCode(call('feedback.update', { id: 'G0001', status: 'XYZ' }, lead)) === 'VALIDATION');
    const before = __outbox.length;
    const up = call('feedback.update', { id: 'G0001', status: 'DONE', reply: 'Đã sửa ở bản 0.5.1' }, lead);
    const mail = lastMailTo('dev2@gmail.com');
    check('Team Lead trả lời → lưu, gửi email cho người góp ý', up.ok && up.data.status === 'DONE' && up.data.reply === 'Đã sửa ở bản 0.5.1' && up.data.emailed &&
      __outbox.length === before + 1 && /G0001/.test(mail.subject) && /Đã sửa ở bản 0\.5\.1/.test(mail.body), JSON.stringify(up));
    const up2 = call('feedback.update', { id: 'G0001', status: 'DONE', reply: 'Đã sửa ở bản 0.5.1' }, lead);
    check('Lưu lại không đổi trả lời → không gửi email lần nữa', up2.ok && !up2.data.emailed && __outbox.length === before + 1);
    check('Lọc "chưa xử lý xong" bỏ góp ý đã xử lý', call('feedback.list', { status: 'OPEN' }, lead).data.items.every((x) => x.id !== 'G0001') &&
      call('feedback.list', { status: 'DONE' }, lead).data.items.length === 1);
    check('Người góp ý thấy câu trả lời', call('feedback.list', {}, dev).data.items[0].reply === 'Đã sửa ở bản 0.5.1');
    check('Chưa đăng nhập không gửi được', errCode(call('feedback.add', { kind: 'BUG', body: 'abcdef' }, '')) === 'AUTH');
    let limited = false;
    for (let i = 0; i < 31 && !limited; i++) limited = errCode(call('feedback.add', { kind: 'IDEA', body: 'Góp ý số ' + i }, ba)) === 'VALIDATION';
    check('Giới hạn 30 góp ý/người/ngày', limited);

    // ---------- 2. Giám sát lỗi ----------
    logError('tasks.update', 'ba2@gmail.com', new Error('Lỗi thử A'));
    logError('tasks.update', 'dev2@gmail.com', new Error('Lỗi thử A'));
    logError('files.upload', '', new Error('Lỗi thử B'));
    const nb = __outbox.length;
    const m1 = OpsService.monitor({ now: new Date(Date.now() + 1000) });
    const mm = lastMailTo('owner@gmail.com');
    check('Mỗi giờ gom lỗi + góp ý mới gửi 1 email cho Team Lead', m1.errors >= 3 && m1.feedback >= 3 && m1.emails === 1 && __outbox.length === nb + 1 &&
      /\[Giám sát\]/.test(mm.subject) && /2x tasks\.update: Lỗi thử A/.test(mm.body) && /G0002/.test(mm.body), JSON.stringify(m1) + ' ' + (mm && mm.body));
    const m2 = OpsService.monitor({ now: new Date(Date.now() + 2000) });
    check('Không có gì mới → không gửi email', m2.errors === 0 && m2.feedback === 0 && m2.emails === 0 && __outbox.length === nb + 1);
    check('Lỗi khi gửi email giám sát không làm hỏng trigger', (() => {
      logError('x', '', new Error('Lỗi thử C'));
      const q = __mailQuota; __mailQuota = 0;
      try { return OpsService.monitor({ now: new Date(Date.now() + 3000) }).emails === 0; } finally { __mailQuota = q; }
    })());

    // ---------- 3. Sao lưu ----------
    const b1 = OpsService.backup({ now: new Date('2026-12-18T16:00:00Z') });
    const folderId = getConfig('BACKUP_FOLDER_ID');
    check('Sao lưu lần đầu: tạo thư mục, lưu ID vào Config, tên có ngày giờ', !!folderId && b1.name === 'QuanLyTask_DTP - sao luu 2026-12-18 2300' &&
      b1.count === 1 && b1.trashed === 0 && /folders\//.test(b1.folderUrl), JSON.stringify(b1));
    call('admin.save', { table: 'config', row: { key: 'BACKUP_KEEP', value: '2' } }, lead);
    OpsService.backup({ now: new Date('2026-12-19T16:00:00Z') });
    const b3 = OpsService.backup({ now: new Date('2026-12-20T16:00:00Z') });
    const files = Object.values(__drive.files).filter((f) => f.folder === folderId);
    check('Giữ đúng số bản, bản cũ nhất vào Thùng rác', b3.count === 2 && b3.trashed === 1 && files.length === 3 &&
      files.filter((f) => f.trashed).map((f) => f.name).join() === 'QuanLyTask_DTP - sao luu 2026-12-18 2300', JSON.stringify(b3));
    check('Thư mục sao lưu bị xóa → tự tạo lại', (() => { delete __drive.folders[folderId]; const r = OpsService.backup(); return r.count === 1 && getConfig('BACKUP_FOLDER_ID') !== folderId; })());
    check('Cấu hình sao lưu sai → lỗi', errCode(call('admin.save', { table: 'config', row: { key: 'BACKUP_KEEP', value: '0' } }, lead)) === 'VALIDATION' &&
      errCode(call('admin.save', { table: 'config', row: { key: 'BACKUP_HOUR', value: '24' } }, lead)) === 'VALIDATION');
    NotifyService.installTriggers();
    check('Đổi giờ sao lưu → cài lại trigger', call('admin.save', { table: 'config', row: { key: 'BACKUP_HOUR', value: '22' } }, lead).ok &&
      __triggers.some((t) => t.getHandlerFunction() === 'triggerBackup' && t.spec.atHour === 22) && __triggers.length === 3);
    NotifyService.removeTriggers();
    check('Trang Admin có cấu hình sao lưu', call('admin.get', {}, lead).data.config.some((c) => c.key === 'BACKUP_KEEP' && c.value === '2'));
    check('Có hàm trigger sao lưu', typeof triggerBackup === 'function');
  } catch (e) {
    results.push({ name: '[Tuần 5] NGOẠI LỆ KHÔNG MONG MUỐN', ok: false, detail: (e && e.stack) || String(e) });
  }
})();
