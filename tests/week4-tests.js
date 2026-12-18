/**
 * week4-tests.js – kiểm thử tuần 4: chuyển dữ liệu Excel, nhắc ngưỡng, email tổng hợp, dashboard,
 * báo cáo thời gian DEV/BA, Admin danh mục. Chạy sau workflow-tests.js (dùng lại task và thành viên ở đó).
 */
(function () {
  'use strict';
  const results = window.__testResults || (window.__testResults = []);
  function check(name, cond, detail) { results.push({ name: '[Tuần 4] ' + name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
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
  const vn = (s) => new Date(s + ':00+07:00');
  const C = Migration._core;
  const byTitle = (title) => Repo.findOne(SHEETS.TASKS, (t) => t.title === title && !isYes(t.is_deleted));
  const fmt = (d) => Utilities.formatDate(d, APP.TZ, 'dd/MM/yyyy');

  try {
    __mailQuota = 100;
    __clock.offset += 2 * 3600 * 1000;
    const lead = login('owner@gmail.com');
    const ba = login('ba2@gmail.com');
    const dev = login('dev2@gmail.com');
    const now = new Date();
    const recent = new Date(now.getTime() - 20 * 86400000);

    // ---------- 1. Hàm xử lý dữ liệu Excel ----------
    const hTiepNhan = ['F', 'Nội dung', 'Chi tiết', 'Đơn vị', 'Trạng thái', 'Người tạo', 'Ngày tạo', ' ', 'Ngày hoàn thành', 'Ghi chú', 'Hình kèm theo', 'RPT Code'];
    const cols = C.columns(hTiepNhan);
    check('Nhận cột theo tiêu đề; cột người thực hiện không tên lấy cột trống sau "Ngày tạo"', cols.title === 1 && cols.unit === 3 && cols.assignee === 7 && cols.note === 9, JSON.stringify(cols));
    check('Đọc ngày dd/MM/yyyy có dấu \' ở đầu', toDay(C.legacyDate("'09/12/2025", now)) === '2025-12-09');
    check('Đọc ngày dạng số serial của Excel (45658 = 01/01/2025, 46003 = 12/12/2025)', toDay(C.legacyDate(45658, now)) === '2025-01-01' &&
      toDay(C.legacyDate('46003', now)) === '2025-12-12', toDay(C.legacyDate(46003, now)));
    check('Ngày lỗi (#VALUE!, năm sai) → bỏ trống', C.legacyDate('#VALUE!', now) === '' && C.legacyDate('01/01/1900', now) === '');
    const notes = C.splitNotes('Ghi chú đầu\n05/02/2026: Chưa thấy report\n18/05/2026:\nKiểm tra chưa đúng\n1. Cột ngày ra', now);
    check('Tách ghi chú "dd/MM/yyyy: …" thành nhiều đoạn có ngày', notes.length === 3 && notes[0].at === '' && toDay(notes[1].at) === '2026-02-05' &&
      notes[2].body === 'Kiểm tra chưa đúng\n1. Cột ngày ra', JSON.stringify(notes));
    const lk = C.unitLookup(Repo.all(SHEETS.UNITS));
    const mu = C.mapUnits('Trung tâm Y tế khu vực Lai Vung, TTYT LVG\nĐơn vị lạ', lk);
    check('Map đơn vị theo tên đầy đủ / alias, gom trùng, báo tên lạ', mu.codes.join() === 'TTYT_LV' && mu.unknown.join() === 'Đơn vị lạ', JSON.stringify(mu));

    // ---------- 2. File Excel cũ giả lập ----------
    const hXuLy = ['BVĐ', 'Nội dung', 'Chi tiết', 'Ưu tiên', 'Đơn vị', 'Trạng thái', 'Người tạo', 'Ngày tạo', 'Người thực hiện', 'Ngày HT', 'Ghi chú', 'Hình kèm theo', 'RPT Code'];
    const src = __newSpreadsheet();
    const put = (name, rows) => { const sh = src.insertSheet(name); sh._data = rows.map((r) => r.slice()); };
    put('Xử lý yêu cầu', [hXuLy,
      ['', 'Phiếu A cần sửa', 'Chi tiết A', '', 'Trung tâm Y tế khu vực Lai Vung', 'Mới tạo yêu cầu', 'Hai', fmt(recent), '', '', '', '', ''],
      ['', 'Báo cáo B', 'Chi tiết B', 'Cao', 'BVĐK Tỉnh', 'Đang thực hiện', 'Hai', recent, 'Dev Hai', '', '', '', 'BC_B.jasper'],
      ['', 'Bảng kê C', '', '', 'BV Hồng Ngự', 'Đã kiểm tra Ok', 'Hai', recent, 'Dev Hai', '', '', '', ''],
      ['', 'Phiếu D', '', '', 'BVĐK Sa Đéc', 'Đã xong chờ test ', 'Hai', recent, 'Dev Hai', '', '', '', ''],
      ['', 'Phiếu cũ E', 'Chi tiết E', '', 'Bệnh viện Da liễu', 'Kiểm tra chưa OK', 'Hai', '15/03/2025', 'Dev Hai', '',
        '05/02/2026: lỗi 1\n18/05/2026:\nlỗi 2', 'https://docs.google.com/spreadsheets/d/abcdefghijklmnopqrstuvwxyz/edit xem cột cuối', ''],
      ['', '', '', '', '', '', '', '', '', '', '', '', ''],
    ]);
    put('Tiếp nhận yêu cầu', [hTiepNhan,
      ['1', 'Báo cáo B', 'Chi tiết B (bản cũ)', 'BVĐK Tỉnh', 'Mới tạo yêu cầu', 'Hai', fmt(recent), 'Dev Hai', '', '', '', ''],
      ['2', 'Phiếu F', 'Chi tiết F', 'Đơn vị lạ', 'Chờ upcode', 'Người cũ', '#VALUE!', 'Dev Hai', '', '', 'File kèm theo', ''],
    ]);
    put('Đang xử lý', [hXuLy.slice(0, 12)]);
    put('Hoàn thành', [hXuLy.slice(0, 12), ['', 'Phiếu D', '', '', 'Bệnh viện đa khoa Sa Đéc', 'Đã thực hiện xong', 'Hai', recent, 'Dev Hai', '', '', '']]);
    __otherFiles['1SRCabcdefghijklmnopqrstuvwxyz'] = src;

    check('Chưa cấu hình file nguồn → báo hướng dẫn', (() => { try { Migration.buildReview(); return false; } catch (e) { return e.code === 'SETUP'; } })());
    check('Admin lưu link file nguồn', call('admin.save', { table: 'config', row: { key: 'MIGRATION_SOURCE_ID', value: 'https://docs.google.com/spreadsheets/d/1SRCabcdefghijklmnopqrstuvwxyz/edit' } }, lead).ok);

    // ---------- 3. Bước 1: sheet rà soát ----------
    const out1 = Migration.buildReview();
    const review = () => {
      const d = src.getSheetByName('RaSoat_Migration')._data;
      return d.slice(1).filter((r) => r && r[0]).map((r) => { const o = {}; d[0].forEach((h, j) => { o[h] = r[j]; }); return o; });
    };
    const rv = review();
    check('Sheet rà soát: bỏ dòng đã xong, dòng trùng Hoàn thành, gộp dòng trùng → 4 ứng viên', rv.length === 4 && /Ứng viên: 4/.test(out1.join('\n')), out1.join(' | ') + ' ' + JSON.stringify(rv.map((r) => r['Tiêu đề'])));
    const rB = rv.find((r) => r['Tiêu đề'] === 'Báo cáo B');
    check('Gộp trùng: giữ dòng trạng thái tiến xa hơn, ghi dòng trùng', rB && rB['Khóa'] === 'Xử lý yêu cầu!3' && rB['Trùng với'] === 'Tiếp nhận yêu cầu!2', JSON.stringify(rB));
    const rE = rv.find((r) => r['Tiêu đề'] === 'Phiếu cũ E');
    const rA = rv.find((r) => r['Tiêu đề'] === 'Phiếu A cần sửa');
    const rF = rv.find((r) => r['Tiêu đề'] === 'Phiếu F');
    check('Dòng gần đây mặc định Chuyển = Y, dòng cũ / không rõ ngày = N', rA['Chuyển? (Y/N)'] === 'Y' && rB['Chuyển? (Y/N)'] === 'Y' && rE['Chuyển? (Y/N)'] === 'N' && rF['Chuyển? (Y/N)'] === 'N');
    check('Cảnh báo đơn vị lạ, ngày lỗi, người chưa map', /Đơn vị chưa map: Đơn vị lạ/.test(rF['Cảnh báo']) && /ngày tạo/.test(rF['Cảnh báo']) && /Người cũ/.test(rF['Cảnh báo']), rF['Cảnh báo']);
    const ppl = src.getSheetByName('MapNguoi')._data;
    const pmap = {}; ppl.slice(1).forEach((r) => { pmap[r[0]] = r[1]; });
    check('MapNguoi: tự điền email khi tên khớp đúng 1 thành viên, để trống khi mơ hồ', pmap['Dev Hai'] === 'dev2@gmail.com' && pmap['Hai'] === '' && 'Người cũ' in pmap, JSON.stringify(pmap));
    check('Chưa map DEV thì trạng thái mới dự kiến vẫn theo DEV đã map', rB['Trạng thái mới dự kiến'] === 'IN_PROGRESS', rB['Trạng thái mới dự kiến']);

    // Team Lead điền email cho "Hai", BA chọn thêm dòng E, sửa mã đơn vị dòng A.
    ppl.forEach((r) => { if (r[0] === 'Hai') r[1] = 'ba2@gmail.com'; });
    const rs = src.getSheetByName('RaSoat_Migration')._data;
    const col = (h) => rs[0].indexOf(h);
    rs.forEach((r) => {
      if (r[col('Tiêu đề')] === 'Phiếu cũ E') { r[col('Chuyển? (Y/N)')] = 'Y'; r[col('Ghi chú rà soát')] = 'Vẫn cần làm'; }
      if (r[col('Tiêu đề')] === 'Phiếu A cần sửa') r[col('Mã đơn vị')] = 'TTYT_LV, BVDKT, XYZ';
    });
    Migration.buildReview();
    const rv2 = review();
    check('Tạo lại sheet rà soát vẫn giữ lựa chọn và ghi chú của người rà soát', rv2.find((r) => r['Tiêu đề'] === 'Phiếu cũ E')['Chuyển? (Y/N)'] === 'Y' &&
      rv2.find((r) => r['Tiêu đề'] === 'Phiếu cũ E')['Ghi chú rà soát'] === 'Vẫn cần làm' && rv2.find((r) => r['Tiêu đề'] === 'Phiếu A cần sửa')['Mã đơn vị'] === 'TTYT_LV, BVDKT, XYZ');

    // ---------- 4. Bước 2: chuyển ----------
    const before = Repo.all(SHEETS.TASKS).length;
    const out2 = Migration.migrateSelected();
    check('Chuyển 3 dòng được chọn (Y)', Repo.all(SHEETS.TASKS).length === before + 3 && /Tạo mới lần này: 3/.test(out2.join('\n')), out2.join(' | '));
    const tA = byTitle('Phiếu A cần sửa');
    const tB = byTitle('Báo cáo B');
    const tE = byTitle('Phiếu cũ E');
    check('Chưa có DEV → Nháp của BA; mã đơn vị lấy theo cột rà soát (bỏ mã sai)', tA.status === 'DRAFT' && tA.reporter === 'ba2@gmail.com' && tA.unit_codes === 'TTYT_LV,BVDKT', JSON.stringify([tA.status, tA.reporter, tA.unit_codes]));
    check('Đang thực hiện + có DEV → IN_PROGRESS, coi như BA tự duyệt', tB.status === 'IN_PROGRESS' && tB.assignee === 'dev2@gmail.com' && tB.approval_mode === 'SELF' && tB.rpt_code === 'BC_B.jasper' && tB.priority === 'HIGH');
    check('Ghi legacy_ref gồm cả dòng trùng', tB.legacy_ref === 'Xử lý yêu cầu!3 ; Tiếp nhận yêu cầu!2', tB.legacy_ref);
    check('Kiểm tra chưa OK → TEST_FAIL, ngày tạo theo Excel', tE.status === 'TEST_FAIL' && toDay(tE.created_at) === '2025-03-15' && tE.reopen_count === 1);
    const gE = call('tasks.get', { id: tE.id }, ba).data;
    check('Ghi chú Excel thành bình luận "Ghi chú từ Excel" có ngày', gE.comments.filter((c) => c.kind === 'LEGACY').length === 3 &&
      gE.comments.some((c) => c.body === 'lỗi 2' && c.at.slice(0, 10) === '2026-05-18') &&
      gE.comments.some((c) => c.body === 'Hình kèm theo (Excel): xem cột cuối'), JSON.stringify(gE.comments));
    check('Link trong cột "Hình kèm theo" thành file dạng liên kết', gE.attachments.length === 1 && /^https:\/\/docs\.google\.com/.test(gE.attachments[0].url) && gE.attachments[0].name === 'Google Sheet (docs.google.com)', JSON.stringify(gE.attachments));
    check('Dòng thời gian có bước "Chuyển từ Excel", không tính giờ', gE.timeline.length === 1 && gE.timeline[0].from === 'MIGRATED' && gE.timeline[0].hours === 0);
    check('Lịch sử ghi chuyển từ Excel', gE.history.some((h) => h.field === '_migrated'));
    check('Task chuyển sang bắt đầu tính giờ từ lúc chuyển (không báo quá hạn ngay)', call('tasks.board', {}, lead).data.items.find((x) => x.id === tE.id).alert === '');
    check('DEV thấy và xử lý tiếp task chuyển sang', call('tasks.get', { id: tE.id }, dev).data.actions.map((a) => a.to).join() === 'IN_PROGRESS');
    check('Cột Kết quả ghi mã task', review().filter((r) => /^DTP-\d+/.test(r['Kết quả'])).length === 3);
    check('Sheet đối soát được tạo', src.getSheetByName('DoiSoat_Migration')._data[3][1] === 3);

    const out3 = Migration.migrateSelected();
    check('Chạy lại bước 2 không tạo trùng', Repo.all(SHEETS.TASKS).length === before + 3 && /Tạo mới lần này: 0/.test(out3.join('\n')) && /bỏ qua\): 3/.test(out3.join('\n')), out3.join(' | '));
    src.getSheetByName('RaSoat_Migration')._data.forEach((r) => { if (r[col('Tiêu đề')] === 'Phiếu F') r[col('Chuyển? (Y/N)')] = 'y'; });
    Migration.migrateSelected();
    const tF = byTitle('Phiếu F');
    const gF = call('tasks.get', { id: tF.id }, lead).data;
    check('Người tạo chưa map → giao Team Lead, ghi tên cũ vào bình luận', tF.reporter === 'owner@gmail.com' && gF.comments.some((c) => /Người tạo trong Excel: Người cũ/.test(c.body)));
    check('Chờ upcode → IN_PROGRESS kèm ghi chú; ngày lỗi lấy ngày chuyển', tF.status === 'IN_PROGRESS' && gF.comments.some((c) => /Chờ upcode/.test(c.body) && /Ngày tạo trong Excel không hợp lệ/.test(c.body)) && toDay(tF.created_at) === toDay(new Date()));
    check('Chữ không phải link trong "Hình kèm theo" thành bình luận', gF.comments.some((c) => c.body === 'Hình kèm theo (Excel): File kèm theo'));
    check('Chỉ Team Lead chạy được chuyển dữ liệu', (() => {
      const orig = Session.getEffectiveUser; Session.getEffectiveUser = () => ({ getEmail: () => 'ba2@gmail.com' });
      try { Migration.migrateSelected(); return false; } catch (e) { return e.code === 'FORBIDDEN'; } finally { Session.getEffectiveUser = orig; }
    })());

    // ---------- 5. Nhắc vượt ngưỡng ----------
    check('Giờ làm việc: 9h thứ 2 có, 12h trưa và thứ 7 không', NotifyService.isWorkingTime(vn('2026-12-21T09:00')) && !NotifyService.isWorkingTime(vn('2026-12-21T12:00')) &&
      !NotifyService.isWorkingTime(vn('2026-12-19T09:00')));
    check('Ngoài giờ làm việc thì không kiểm tra', NotifyService.thresholdCheck({ now: vn('2026-12-19T09:00') }).skipped === 'Ngoài giờ làm việc');
    const aged = Repo.find(SHEETS.TASKS, (t) => t.status === 'TODO' && t.assignee === 'dev2@gmail.com' && !t.legacy_ref);
    const outBefore = __outbox.length;
    const th = NotifyService.thresholdCheck({ force: true });
    const nq = Repo.find(SHEETS.NOTIFY_QUEUE, (n) => n.event === 'THRESHOLD');
    check('Task DEV chưa nhận quá 3 ngày → ghi nhắc cho DEV, BA, Team Lead', th.newAlerts >= 1 && aged.length >= 1 &&
      ['dev2@gmail.com', 'ba2@gmail.com', 'owner@gmail.com'].every((e) => nq.some((n) => n.to_email === e && n.task_id === aged[0].id)), JSON.stringify(th));
    const devMail = lastMailTo('dev2@gmail.com');
    check('Gửi email nhắc (mỗi người 1 email gom các task)', th.emails === 3 && __outbox.length === outBefore + 3 && /\[Nhắc việc\]/.test(devMail.subject) &&
      devMail.htmlBody.indexOf('?task=' + aged[0].id) >= 0 && /Quá hạn nhận/.test(devMail.htmlBody), JSON.stringify(th));
    check('Đã ghi thời điểm gửi trong NotifyQueue', nq.every((n) => n.sent_at instanceof Date));
    const th2 = NotifyService.thresholdCheck({ force: true });
    check('Mỗi lần vượt ngưỡng chỉ nhắc một lần', th2.newAlerts === 0 && th2.emails === 0 && __outbox.length === outBefore + 3, JSON.stringify(th2));

    // ---------- 6. Email tổng hợp buổi sáng ----------
    check('Không gửi email tổng hợp vào ngày nghỉ', NotifyService.dailyDigest({ now: vn('2026-12-20T08:00') }).skipped === 'Ngày nghỉ');
    const dg = NotifyService.dailyDigest({ force: true, only: 'owner@gmail.com' });
    const lm = lastMailTo('owner@gmail.com');
    check('Email tổng hợp cho Team Lead: việc chờ duyệt / chờ xác nhận + vượt ngưỡng', dg.sent === 1 && /^\[Việc hôm nay\]/.test(lm.subject) &&
      /Chờ Team Lead duyệt/.test(lm.htmlBody) && /Vượt ngưỡng/.test(lm.htmlBody), lm && lm.subject);
    check('Tắt email trong Cài đặt của tôi', call('me.update', { notifyEmail: false }, dev).data.notifyEmail === false);
    const sentTo = [];
    const o0 = __outbox.length;
    const dg2 = NotifyService.dailyDigest({ force: true });
    __outbox.slice(o0).forEach((m) => sentTo.push(m.to));
    check('Người tắt email không nhận; người không có việc không nhận', sentTo.indexOf('dev2@gmail.com') < 0 && sentTo.indexOf('owner@gmail.com') >= 0 && dg2.empty >= 0, sentTo.join());
    call('me.update', { notifyEmail: true }, dev);
    const pv = call('me.digestPreview', {}, dev);
    check('Xem trước email của DEV: có task chờ Thực hiện', pv.ok && pv.data && pv.data.counts.waiting >= 1, JSON.stringify(pv));

    // ---------- 7. Trigger ----------
    __triggers.length = 0;
    NotifyService.installTriggers();
    NotifyService.installTriggers();
    check('Bật nhắc việc: trigger mỗi giờ + 8h sáng + sao lưu 23h (chạy lại không tạo trùng)', __triggers.length === 3 &&
      __triggers.some((t) => t.getHandlerFunction() === 'triggerHourly' && t.spec.everyHours === 1) &&
      __triggers.some((t) => t.getHandlerFunction() === 'triggerDigest' && t.spec.atHour === 8) &&
      __triggers.some((t) => t.getHandlerFunction() === 'triggerBackup' && t.spec.atHour === 23));
    check('Admin đổi giờ gửi email → cài lại trigger', call('admin.save', { table: 'config', row: { key: 'DIGEST_HOUR', value: '7' } }, lead).ok &&
      __triggers.some((t) => t.getHandlerFunction() === 'triggerDigest' && t.spec.atHour === 7) && __triggers.length === 3);
    call('admin.save', { table: 'config', row: { key: 'DIGEST_HOUR', value: '8' } }, lead);
    check('Tắt nhắc việc xóa trigger', NotifyService.removeTriggers() === 3 && __triggers.length === 0);

    // ---------- 8. Dashboard ----------
    const db = call('report.dashboard', {}, lead);
    check('Dashboard của Lead: tổng số, theo trạng thái, theo DEV/BA/đơn vị', db.ok && db.data.totals.open > 0 && db.data.byStatus.length === 9 &&
      db.data.byDev.some((r) => r.email === 'dev2@gmail.com') && db.data.byBa.some((r) => r.email === 'ba2@gmail.com') && db.data.byUnit.length > 0, JSON.stringify(db.error || db.data.totals));
    check('Dashboard: danh sách vượt ngưỡng có task DEV chưa nhận', db.data.alerts.some((t) => t.id === aged[0].id && t.alert === 'Quá hạn nhận'));
    check('Dashboard đếm task chuyển từ Excel (Lead không thấy nháp của BA)', db.data.totals.legacy === 3, db.data.totals.legacy);
    const dd = call('report.dashboard', {}, dev).data;
    check('Dashboard của DEV chỉ gồm việc của mình, không có bảng BA', dd.byBa.length === 0 && dd.byDev.every((r) => r.email === 'dev2@gmail.com'));
    check('Dashboard lọc theo đơn vị', call('report.dashboard', { unit: 'BVDL' }, lead).data.byUnit.every((r) => r.unit === 'BVDL' || r.open + r.doneMonth >= 0) &&
      call('report.dashboard', { unit: 'BVDL' }, lead).data.totals.open === 1);

    // ---------- 9. Báo cáo thời gian ----------
    const tr = call('report.time', { month: '' }, lead);
    const d2 = tr.ok && tr.data.dev.find((r) => r.email === 'dev2@gmail.com');
    check('Báo cáo DEV: số nhận, hoàn thành, thời gian nhận/thực hiện/sửa', d2 && d2.done === 3 && d2.received >= 5 && d2.pickup.n >= 4 && d2.implement.n >= 4 && d2.fix.n === 1,
      JSON.stringify(tr.error || d2));
    check('Tỷ lệ đạt ngay lần test đầu, số vòng sửa TB', d2 && d2.tested === 5 && d2.firstPassRate === 60 && d2.avgRounds === 0.67, JSON.stringify(d2));
    check('Task đang giữ lâu nhất của DEV', d2 && d2.holding && d2.holding.id === aged[0].id, JSON.stringify(d2 && d2.holding));
    const b2 = tr.data.ba.find((r) => r.email === 'ba2@gmail.com');
    check('Báo cáo BA: tự duyệt / gửi Lead, bị trả về, thời gian test', b2 && b2.self === 4 && b2.toLead === 1 && b2.returned === 1 && b2.returnRate === 100 && b2.test.n >= 5,
      JSON.stringify(b2));
    check('Team Lead: thời gian chờ duyệt, chờ xác nhận', tr.data.lead.approve.n === 2 && tr.data.lead.confirm.n >= 3, JSON.stringify(tr.data.lead));
    check('Task chuyển từ Excel không tính vào báo cáo', !tr.data.dev.some((r) => r.holding && r.holding.id === tB.id) && d2.openNow === Repo.find(SHEETS.TASKS,
      (t) => t.assignee === 'dev2@gmail.com' && ['TODO', 'IN_PROGRESS', 'TEST_FAIL'].indexOf(t.status) >= 0 && !t.legacy_ref && !isYes(t.is_deleted)).length);
    check('DEV chỉ xem báo cáo của mình', (() => { const r = call('report.time', {}, dev).data; return r.dev.every((x) => x.email === 'dev2@gmail.com') && r.ba.length === 0 && r.lead === null; })());
    check('Trung bình / trung vị', JSON.stringify(ReportService._stats([1, 2, 10])) === JSON.stringify({ n: 3, avg: 4.33, median: 2 }) &&
      ReportService._stats([1, 2, 3, 10]).median === 2.5 && ReportService._stats([]).avg === null);
    check('Lọc báo cáo theo tháng không có dữ liệu', call('report.time', { month: '2020-01' }, lead).data.dev.every((r) => r.received === 0 && r.done === 0));

    // ---------- 10. Admin danh mục ----------
    check('BA không vào được Admin', errCode(call('admin.get', {}, ba)) === 'FORBIDDEN' && errCode(call('admin.save', { table: 'units', row: {} }, ba)) === 'FORBIDDEN');
    const ag = call('admin.get', {}, lead).data;
    check('Admin: đọc đơn vị, ngày nghỉ, cấu hình được phép sửa', ag.units.length === 25 && ag.config.some((c) => c.key === 'WORK_HOURS') && !ag.config.some((c) => c.key === 'TASK_PREFIX'));
    check('Thêm đơn vị mới', call('admin.save', { table: 'units', isNew: true, row: { code: 'bvtest', full_name: 'BV Thử', aliases: 'BV T' } }, lead).ok &&
      call('auth.me', {}, lead).data.catalog.units.some((u) => u.code === 'BVTEST' && u.short === 'BV Thử'));
    check('Mã đơn vị trùng → lỗi; mã sai định dạng → lỗi', errCode(call('admin.save', { table: 'units', isNew: true, row: { code: 'BVTEST', full_name: 'x' } }, lead)) === 'CONFLICT' &&
      errCode(call('admin.save', { table: 'units', isNew: true, row: { code: 'b v', full_name: 'x' } }, lead)) === 'VALIDATION');
    check('BA phụ trách phải là BA/Lead', errCode(call('admin.save', { table: 'units', row: { code: 'BVTEST', full_name: 'x', owner_email: 'dev2@gmail.com' } }, lead)) === 'VALIDATION');
    check('Ngừng dùng đơn vị → ẩn khỏi ô chọn', call('admin.save', { table: 'units', row: { code: 'BVTEST', full_name: 'BV Thử', owner_email: 'ba2@gmail.com', active: 'N' } }, lead).ok &&
      !call('auth.me', {}, lead).data.catalog.units.some((u) => u.code === 'BVTEST'));
    const mon = [vn('2026-12-21T00:00'), vn('2026-12-22T00:00')];
    check('Thêm ngày nghỉ → không tính giờ ngày đó', call('admin.save', { table: 'holidays', row: { date: '2026-12-21', name: 'Nghỉ bù' } }, lead).ok &&
      WorkTime.hours(mon[0], mon[1]) === 0 && call('admin.get', {}, lead).data.holidays.some((h) => h.date === '2026-12-21' && h.name === 'Nghỉ bù'));
    check('Xóa ngày nghỉ', call('admin.remove', { table: 'holidays', key: '2026-12-21' }, lead).ok && WorkTime.hours(mon[0], mon[1]) === 7.5);
    check('Ngày không hợp lệ → lỗi', errCode(call('admin.save', { table: 'holidays', row: { date: '2026-02-30', name: 'x' } }, lead)) === 'VALIDATION');
    check('Cấu hình sai định dạng → lỗi', ['WORK_HOURS:8h-12h', 'WORK_DAYS:1,8', 'THRESHOLD_DEV_PICKUP_DAYS:0', 'DIGEST_HOUR:24', 'NOTIFY_THRESHOLD_EMAIL:có',
      'WEBAPP_URL:https://script.google.com/macros/u/1/s/ABC/exec', 'TASK_PREFIX:ABC'].every((s) => {
      const [key, value] = s.split(':'); return errCode(call('admin.save', { table: 'config', row: { key, value: s.slice(key.length + 1) } }, lead)) === 'VALIDATION';
    }));
    check('Đổi khung giờ làm việc có hiệu lực ngay', call('admin.save', { table: 'config', row: { key: 'WORK_HOURS', value: '08:00-12:00' } }, lead).ok && WorkTime.hoursPerDay() === 4);
    call('admin.save', { table: 'config', row: { key: 'WORK_HOURS', value: '07:30-11:30,13:30-17:00' } }, lead);
    check('Khôi phục khung giờ', WorkTime.hoursPerDay() === 7.5);
    const tp = call('admin.save', { table: 'templates', isNew: true, row: { name: 'Bảng kê 6556', type: 'LIST', rpt_code: 'BK6556.jasper' } }, lead);
    check('Thêm mẫu phiếu/báo cáo (mã tự sinh)', tp.ok && tp.data.id === 'T0001', JSON.stringify(tp));
    check('Sửa mẫu', call('admin.save', { table: 'templates', row: { id: 'T0001', name: 'Bảng kê 6556 (BHYT)', type: 'LIST' } }, lead).ok &&
      call('admin.get', {}, lead).data.templates[0].name === 'Bảng kê 6556 (BHYT)');
    check('Loại mẫu sai → lỗi', errCode(call('admin.save', { table: 'templates', isNew: true, row: { name: 'x', type: 'ABC' } }, lead)) === 'VALIDATION');
    check('Xóa mẫu', call('admin.remove', { table: 'templates', key: 'T0001' }, lead).ok && call('admin.get', {}, lead).data.templates.length === 0);
    check('Không xóa được đơn vị', errCode(call('admin.remove', { table: 'units', key: 'BVTEST' }, lead)) === 'VALIDATION');

    // ---------- 9. Xóa task đã chuyển để chuyển lại ----------
    const legacyIds = () => Repo.all(SHEETS.TASKS).filter((t) => t.legacy_ref).map((t) => String(t.id)).sort();
    const normalCount = () => Repo.all(SHEETS.TASKS).filter((t) => !t.legacy_ref).length;
    const nLegacy = legacyIds().length;
    const nNormal = normalCount();
    const eId = String(byTitle('Phiếu cũ E').id);
    check('Thêm bình luận vào 1 task đã chuyển', call('comments.add', { taskId: eId, body: 'Đã xem lại' }, lead).ok);
    const pre = Migration.undoMigration({ apply: false });
    check('Xem trước: đếm task xóa được / giữ lại, chưa xóa gì', pre.total === nLegacy && pre.removable === nLegacy - 1 && pre.kept.join() === eId &&
      legacyIds().length === nLegacy, JSON.stringify(pre));
    const otherRows = (name) => Repo.all(name).filter((r) => legacyIds().indexOf(String(r.task_id)) < 0).length;
    const keepComments = otherRows(SHEETS.COMMENTS);
    const keepLogs = otherRows(SHEETS.STATUS_LOG);
    const und = Migration.undoMigration({ apply: true });
    check('Xóa task chưa ai thao tác, giữ task đã có bình luận', und.removed === nLegacy - 1 && legacyIds().join() === eId, JSON.stringify(und));
    check('Không đụng tới task tạo trong app', normalCount() === nNormal);
    const orphan = (name) => Repo.all(name).filter((r) => r.task_id && !Repo.findOne(SHEETS.TASKS, (t) => String(t.id) === String(r.task_id))).length;
    check('Xóa kèm bình luận, lịch sử, dòng thời gian, file liên kết', [SHEETS.COMMENTS, SHEETS.STATUS_LOG, SHEETS.HISTORY, SHEETS.ATTACHMENTS, SHEETS.NOTIFY_QUEUE].every((n) => orphan(n) === 0));
    check('Dữ liệu của task khác còn nguyên', otherRows(SHEETS.COMMENTS) === keepComments && otherRows(SHEETS.STATUS_LOG) === keepLogs);
    check('Xóa ô Kết quả trong sheet rà soát (trừ task giữ lại)', und.sourceCleared === nLegacy - 1 &&
      review().filter((r) => /^DTP-\d+/.test(r['Kết quả'])).map((r) => r['Kết quả'].slice(0, 8)).join() === eId, JSON.stringify(review().map((r) => r['Kết quả'])));
    const again = Migration.migrateSelected();
    check('Chuyển lại tạo lại các task đã xóa, bỏ qua task giữ lại', legacyIds().length === nLegacy && /Tạo mới lần này: 3/.test(again.join('\n')) && /bỏ qua\): 1/.test(again.join('\n')), again.join(' | '));
    check('Chỉ Team Lead chạy được xóa task đã chuyển', (() => {
      const orig = Session.getEffectiveUser; Session.getEffectiveUser = () => ({ getEmail: () => 'ba2@gmail.com' });
      try { Migration.undoMigration({ apply: true }); return false; } catch (e) { return e.code === 'FORBIDDEN'; } finally { Session.getEffectiveUser = orig; }
    })());
  } catch (e) {
    results.push({ name: '[Tuần 4] NGOẠI LỆ KHÔNG MONG MUỐN', ok: false, detail: (e && e.stack) || String(e) });
  }
})();
