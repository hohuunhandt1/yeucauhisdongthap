/**
 * task-tests.js – kiểm thử tuần 2: tạo/sửa/xem/tìm task, phân quyền xem, file đính kèm.
 * Chạy sau server-tests.js (dùng chung dữ liệu giả lập), kết quả nối vào window.__testResults.
 */
(function () {
  'use strict';
  const results = window.__testResults || (window.__testResults = []);
  function check(name, cond, detail) { results.push({ name: '[Tuần 2] ' + name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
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
  const setStatus = (id, status) => {
    const t = Repo.findOne(SHEETS.TASKS, (x) => x.id === id);
    Repo.update(SHEETS.TASKS, t._row, { status });
  };

  try {
    // Bỏ qua giới hạn xin OTP của phần kiểm thử tuần 1 (cache hết hạn sau 2 giờ).
    __clock.offset += 2 * 3600 * 1000;
    const lead = login('owner@gmail.com');
    ['ba2@gmail.com:BA Hai:BA', 'ba3@gmail.com:BA Ba:BA', 'dev2@gmail.com:Dev Hai:DEV'].forEach((s) => {
      const [email, name, role] = s.split(':');
      call('users.invite', { name, email, role }, lead);
    });
    const ba = login('ba2@gmail.com');
    const ba3 = login('ba3@gmail.com');
    const dev = login('dev2@gmail.com');

    const me = call('auth.me', {}, ba);
    check('Danh mục có loại, phân hệ, ưu tiên, thành viên', me.data.catalog.types.length === 7 && me.data.catalog.priorities.length === 4 &&
      me.data.catalog.modules.length > 5 && me.data.catalog.people.some((p) => p.email === 'dev2@gmail.com' && p.role === 'DEV'));
    check('Setup đặt múi giờ Sheet = Asia/Ho_Chi_Minh', SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() === 'Asia/Ho_Chi_Minh');

    // 1. Tạo task
    const c1 = call('tasks.create', {
      title: '  Sửa   phiếu in Bảng kê 6556 ', description: 'Tình huống: ...', type: 'LIST', module: 'Tài chính - Viện phí',
      unitCodes: ['BVDKT', 'BVSD', 'BVDKT'], menuPath: 'Báo cáo → Bảng kê', rptCode: 'BK6556.jrxml',
    }, ba);
    check('BA tạo task nháp, mã tự sinh DTP-0001', c1.ok && c1.data.id === 'DTP-0001' && c1.data.status === 'DRAFT', JSON.stringify(c1));
    check('Chuẩn hóa: gộp khoảng trắng tiêu đề, bỏ đơn vị trùng, ưu tiên mặc định Trung bình',
      c1.ok && c1.data.title === 'Sửa phiếu in Bảng kê 6556' && c1.data.unitCodes.join() === 'BVDKT,BVSD' && c1.data.priority === 'MEDIUM');
    check('Người tạo = BA, người test mặc định = BA', c1.data.reporter === 'ba2@gmail.com' && c1.data.tester === 'ba2@gmail.com');
    check('Thiếu tiêu đề → lỗi', errCode(call('tasks.create', { title: '  ' }, ba)) === 'VALIDATION');
    check('Đơn vị không tồn tại → lỗi', errCode(call('tasks.create', { title: 'x', unitCodes: ['XYZ'] }, ba)) === 'VALIDATION');
    check('Loại không hợp lệ → lỗi', errCode(call('tasks.create', { title: 'x', type: 'ABC' }, ba)) === 'VALIDATION');
    check('Hạn không hợp lệ (30/02) → lỗi', errCode(call('tasks.create', { title: 'x', dueDate: '2026-02-30' }, ba)) === 'VALIDATION');
    const c2 = call('tasks.create', { title: '1/2', description: '=SUM(A1:A3)', rptCode: '0123', dueDate: '2026-12-31', priority: 'HIGH' }, ba);
    check('Task thứ hai: DTP-0002', c2.data && c2.data.id === 'DTP-0002');
    const raw2 = Repo.findOne(SHEETS.TASKS, (t) => t.id === 'DTP-0002');
    check('Chuỗi "1/2", "0123", "=SUM" được lưu nguyên văn bản', raw2.title === '1/2' && raw2.rpt_code === '0123' &&
      raw2.description === '=SUM(A1:A3)', JSON.stringify([raw2.title, raw2.rpt_code, raw2.description]));
    check('Hạn lưu và đọc lại đúng ngày', c2.data.dueDate === '2026-12-31', c2.data.dueDate);
    check('Lịch sử ghi nhận tạo task', call('tasks.get', { id: 'DTP-0001' }, ba).data.history.some((h) => h.field === '_created'));

    // 2. Ai được xem nháp
    check('Team Lead không thấy Nháp của BA', errCode(call('tasks.get', { id: 'DTP-0001' }, lead)) === 'NOT_FOUND');
    check('DEV không thấy Nháp', errCode(call('tasks.get', { id: 'DTP-0001' }, dev)) === 'NOT_FOUND');
    check('BA khác không thấy Nháp', errCode(call('tasks.get', { id: 'DTP-0001' }, ba3)) === 'NOT_FOUND');
    check('Danh sách của Lead không có Nháp của BA', call('tasks.list', {}, lead).data.total === 0);
    check('Nháp có quyền sửa/xóa cho người tạo', (() => { const p = call('tasks.get', { id: 'DTP-0001' }, ba).data.perms; return p.edit && p.delete && p.attach; })());
    check('Không tìm thấy mã lạ', errCode(call('tasks.get', { id: 'DTP-9999' }, ba)) === 'NOT_FOUND');

    // 3. Sửa task
    const u1 = call('tasks.update', { id: 'dtp-0001', version: 1, title: 'Sửa phiếu in Bảng kê 6556 (bản 2)', priority: 'URGENT' }, ba);
    check('BA sửa task của mình → version tăng', u1.ok && u1.data.version === 2 && u1.data.priority === 'URGENT', JSON.stringify(u1));
    check('Sửa với version cũ → báo xung đột', errCode(call('tasks.update', { id: 'DTP-0001', version: 1, title: 'x' }, ba)) === 'CONFLICT');
    const hist = call('tasks.get', { id: 'DTP-0001' }, ba).data.history;
    check('History ghi từng trường thay đổi', hist.some((h) => h.field === 'title' && h.newValue.indexOf('bản 2') > 0) && hist.some((h) => h.field === 'priority' && h.oldValue === 'MEDIUM'));
    const same = call('tasks.update', { id: 'DTP-0001', version: 2, priority: 'URGENT' }, ba);
    check('Lưu không đổi gì → không tăng version', same.data.version === 2);
    check('BA giao DEV hợp lệ', call('tasks.update', { id: 'DTP-0001', assignee: 'dev2@gmail.com' }, ba).data.assignee === 'dev2@gmail.com');
    check('Giao cho người không phải DEV → lỗi', errCode(call('tasks.update', { id: 'DTP-0001', assignee: 'ba3@gmail.com' }, ba)) === 'VALIDATION');
    check('BA khác không sửa được (không thấy)', errCode(call('tasks.update', { id: 'DTP-0001', title: 'x' }, ba3)) === 'NOT_FOUND');

    // 4. DEV tạo Bug
    const d1 = call('tasks.create', { title: 'Lỗi in phiếu XN', type: 'REPORT', assignee: '' }, dev);
    check('DEV tạo task → luôn là Bug', d1.ok && d1.data.type === 'BUG', JSON.stringify(d1));
    check('DEV không được chọn người thực hiện', errCode(call('tasks.update', { id: d1.data.id, assignee: 'dev2@gmail.com' }, dev)) === 'FORBIDDEN');

    // 5. Sau khi duyệt (giả lập trạng thái – workflow làm ở tuần 3)
    setStatus('DTP-0001', 'TODO');
    check('Task TODO: Team Lead thấy', call('tasks.get', { id: 'DTP-0001' }, lead).ok);
    check('Task TODO: DEV thấy', call('tasks.get', { id: 'DTP-0001' }, dev).ok);
    check('Task TODO: BA khác thấy nhưng không sửa được', (() => { const r = call('tasks.get', { id: 'DTP-0001' }, ba3); return r.ok && !r.data.perms.edit; })());
    const v = call('tasks.get', { id: 'DTP-0001' }, ba).data.version;
    check('TODO: BA tạo vẫn sửa được nội dung', call('tasks.update', { id: 'DTP-0001', version: v, labels: 'gấp' }, ba).ok);
    check('TODO: BA không được đổi DEV sau khi duyệt', errCode(call('tasks.update', { id: 'DTP-0001', assignee: '' }, ba)) === 'FORBIDDEN');
    check('TODO: không xóa được (chỉ xóa Nháp)', errCode(call('tasks.remove', { id: 'DTP-0001' }, ba)) === 'FORBIDDEN');
    setStatus('DTP-0001', 'IN_PROGRESS');
    check('DEV đã nhận: BA không sửa được nữa', errCode(call('tasks.update', { id: 'DTP-0001', title: 'y' }, ba)) === 'FORBIDDEN');
    check('DEV đã nhận: Team Lead vẫn sửa được', call('tasks.update', { id: 'DTP-0001', menuPath: 'Báo cáo → Bảng kê → 6556' }, lead).ok);
    check('DEV không sửa nội dung task được giao', errCode(call('tasks.update', { id: 'DTP-0001', title: 'z' }, dev)) === 'FORBIDDEN');
    setStatus('DTP-0001', 'DONE');
    check('Task DONE: Team Lead cũng không sửa', errCode(call('tasks.update', { id: 'DTP-0001', title: 'z' }, lead)) === 'FORBIDDEN');
    setStatus('DTP-0001', 'IN_PROGRESS');

    // 6. Xóa nháp
    const c3 = call('tasks.create', { title: 'Nháp sẽ xóa' }, ba).data.id;
    check('BA khác không xóa được nháp của người khác', errCode(call('tasks.remove', { id: c3 }, ba3)) === 'NOT_FOUND');
    check('Người tạo xóa nháp', call('tasks.remove', { id: c3 }, ba).ok);
    check('Nháp đã xóa không còn xem được', errCode(call('tasks.get', { id: c3 }, ba)) === 'NOT_FOUND');
    check('Mã task không bị dùng lại sau khi xóa', call('tasks.create', { title: 'Sau xóa' }, ba).data.id === 'DTP-0005');

    // 7. Danh sách, tìm kiếm, lọc
    for (let i = 0; i < 7; i++) call('tasks.create', { title: 'Báo cáo số ' + i, unitCodes: ['TTYT_LV'], type: 'REPORT' }, ba);
    const all = call('tasks.list', {}, ba).data;
    // Task của BA: 0001, 0002, 0005, 0006–0012 (0003 là Bug của DEV, 0004 đã xóa).
    check('BA thấy mọi task của mình', all.total === 10, all.total);
    check('Tìm không dấu "phieu in" ra task có "Phiếu in"', call('tasks.list', { text: 'phieu in 6556' }, ba).data.items.map((t) => t.id).join() === 'DTP-0001');
    check('Tìm theo mã task', call('tasks.list', { text: 'dtp-0002' }, ba).data.total === 1);
    check('Lọc theo đơn vị', call('tasks.list', { unit: 'TTYT_LV' }, ba).data.total === 7);
    check('Lọc theo nhiều trạng thái', call('tasks.list', { status: ['DRAFT', 'IN_PROGRESS'] }, ba).data.total === 10);
    check('Lọc theo loại', call('tasks.list', { type: 'REPORT' }, ba).data.total === 7);
    const pg = call('tasks.list', { pageSize: 6, page: 2 }, ba).data;
    check('Phân trang: 10 task, 6/trang → trang 2 có 4 task', pg.pages === 2 && pg.items.length === 4 && pg.page === 2, JSON.stringify(pg));
    check('Trang vượt quá → về trang cuối', call('tasks.list', { pageSize: 6, page: 99 }, ba).data.page === 2);
    const byPrio = call('tasks.list', { sort: 'priority' }, ba).data.items;
    check('Sắp xếp theo ưu tiên: Khẩn cấp đứng đầu', byPrio[0].id === 'DTP-0001');
    check('Danh sách không trả mô tả (gọn dữ liệu)', all.items.every((t) => t.description === undefined));
    check('Bộ lọc nhanh "Tôi tạo"', call('tasks.list', { quick: 'mine' }, ba).data.total === 10);
    check('Bộ lọc nhanh "Giao cho tôi" (DEV)', call('tasks.list', { quick: 'assigned' }, dev).data.items.map((t) => t.id).join() === 'DTP-0001');
    check('DEV chỉ thấy task từ TODO trở đi + Bug mình tạo', call('tasks.list', {}, dev).data.total === 2);
    check('Bộ lọc nhanh không hợp lệ → lỗi', errCode(call('tasks.list', { quick: 'hack' }, ba)) === 'VALIDATION');
    const od = call('tasks.create', { title: 'Quá hạn', dueDate: '2020-01-01' }, ba).data;
    check('Task quá hạn được đánh dấu và lọc được', od.overdue === true && call('tasks.list', { quick: 'overdue' }, ba).data.items.some((t) => t.id === od.id));

    // 8. File đính kèm
    const png = btoa('\x89PNG\r\n\x1a\nfake-image-data');
    const up = call('files.upload', { taskId: 'DTP-0002', name: 'anh/chup:man hinh.png', mime: 'image/png', data: png }, ba);
    check('Tải ảnh lên task', up.ok && up.data.name === 'anh_chup_man hinh.png', JSON.stringify(up));
    const folderId = getConfig('DRIVE_FOLDER_ID');
    check('Tự tạo thư mục Drive và lưu vào Config', !!folderId && __drive.folders[folderId]);
    call('files.upload', { taskId: 'DTP-0002', name: 'b.pdf', mime: 'application/pdf', data: btoa('%PDF-1.4') }, ba);
    check('Lần sau dùng lại thư mục cũ', Object.keys(__drive.folders).length === 1 && getConfig('DRIVE_FOLDER_ID') === folderId);
    const det = call('tasks.get', { id: 'DTP-0002' }, ba).data;
    check('Chi tiết task liệt kê 2 file + lịch sử thêm file', det.attachments.length === 2 && det.history.filter((h) => h.field === '_attach').length === 2);
    const dl = call('files.get', { id: up.data.id }, ba);
    check('Xem file: trả đúng nội dung', dl.ok && dl.data.data === png && dl.data.mime === 'image/png');
    check('Người không xem được task thì không tải được file', errCode(call('files.get', { id: up.data.id }, ba3)) === 'NOT_FOUND');
    check('Loại file lạ (.exe) bị chặn', errCode(call('files.upload', { taskId: 'DTP-0002', name: 'x.exe', mime: 'application/x-msdownload', data: png }, ba)) === 'VALIDATION');
    check('Dữ liệu không phải base64 bị chặn', errCode(call('files.upload', { taskId: 'DTP-0002', name: 'x.png', mime: 'image/png', data: '<script>' }, ba)) === 'VALIDATION');
    const cfg = Repo.findOne(SHEETS.CONFIG, (r) => r.key === 'MAX_UPLOAD_MB');
    Repo.update(SHEETS.CONFIG, cfg._row, { value: '0.00001' });
    CacheService.getScriptCache().remove('config_map');
    check('File vượt dung lượng bị chặn', errCode(call('files.upload', { taskId: 'DTP-0002', name: 'x.png', mime: 'image/png', data: png }, ba)) === 'VALIDATION');
    Repo.update(SHEETS.CONFIG, cfg._row, { value: '5' });
    CacheService.getScriptCache().remove('config_map');
    setStatus('DTP-0002', 'TODO');
    check('DEV đính kèm được file vào task đã duyệt', call('files.upload', { taskId: 'DTP-0002', name: 'kq.png', mime: 'image/png', data: png }, dev).ok);
    check('DEV không xóa được file của BA', errCode(call('files.remove', { id: up.data.id }, dev)) === 'FORBIDDEN');
    check('Người tải lên xóa được file', call('files.remove', { id: up.data.id }, ba).ok &&
      call('tasks.get', { id: 'DTP-0002' }, ba).data.attachments.length === 2);
    check('Không cần đăng nhập thì không gọi được API task', errCode(call('tasks.list', {})) === 'AUTH');
  } catch (e) {
    results.push({ name: '[Tuần 2] NGOẠI LỆ KHÔNG MONG MUỐN', ok: false, detail: (e && e.stack) || String(e) });
  }
})();
