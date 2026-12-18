/**
 * workflow-tests.js – kiểm thử tuần 3: giờ làm việc, chuyển trạng thái, StatusLog, bình luận, Board, xác nhận hàng loạt.
 * Chạy sau task-tests.js (dùng lại thành viên owner, ba2, ba3, dev2).
 */
(function () {
  'use strict';
  const results = window.__testResults || (window.__testResults = []);
  function check(name, cond, detail) { results.push({ name: '[Tuần 3] ' + name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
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
  const raw = (id) => Repo.findOne(SHEETS.TASKS, (x) => x.id === id);
  const go = (id, to, token, extra) => call('workflow.transition', Object.assign({ id, to }, extra || {}), token);
  const sleep = (ms) => { const end = Date.now() + ms; while (Date.now() < end) { /* chờ */ } };
  const vn = (s) => new Date(s + ':00+07:00');
  const logsOf = (id) => Repo.find(SHEETS.STATUS_LOG, (l) => l.task_id === id);
  /** Lùi thời điểm vào trạng thái hiện tại về 30 ngày trước (giả lập task nằm lâu). */
  const age = (id) => { const ls = logsOf(id); Repo.update(SHEETS.STATUS_LOG, ls[ls.length - 1]._row, { at: new Date(Date.now() - 30 * 86400000) }); };
  const full = { description: 'Tình huống: ...\nMong muốn: ...', type: 'PRINT', unitCodes: ['BVDKT'], module: 'Khác' };

  try {
    // ---------- 1. Giờ làm việc ----------
    check('Giờ làm việc: 08:00 → 10:00 thứ 2 = 2 giờ', WorkTime.hours(vn('2026-12-14T08:00'), vn('2026-12-14T10:00')) === 2);
    check('Bỏ giờ nghỉ trưa: 11:00 → 14:00 = 1 giờ', WorkTime.hours(vn('2026-12-14T11:00'), vn('2026-12-14T14:00')) === 1);
    check('Bỏ cuối tuần: 16:00 thứ 6 → 08:30 thứ 2 = 2 giờ', WorkTime.hours(vn('2026-12-18T16:00'), vn('2026-12-21T08:30')) === 2,
      WorkTime.hours(vn('2026-12-18T16:00'), vn('2026-12-21T08:30')));
    check('Một ngày làm việc = 7,5 giờ', WorkTime.hours(vn('2026-12-14T00:00'), vn('2026-12-15T00:00')) === 7.5 && WorkTime.hoursPerDay() === 7.5);
    check('Thời điểm kết thúc trước bắt đầu → 0', WorkTime.hours(vn('2026-12-15T09:00'), vn('2026-12-14T09:00')) === 0);
    Repo.insert(SHEETS.HOLIDAYS, { date: '15/12/2026', name: 'Nghỉ thử' });
    check('Bỏ ngày lễ trong sheet Holidays', WorkTime.hours(vn('2026-12-14T00:00'), vn('2026-12-16T00:00')) === 7.5);
    const hol = Repo.findOne(SHEETS.HOLIDAYS, (h) => h.name === 'Nghỉ thử');
    Repo.update(SHEETS.HOLIDAYS, hol._row, { date: '', name: '' });

    __clock.offset += 2 * 3600 * 1000;
    const lead = login('owner@gmail.com');
    const ba = login('ba2@gmail.com');
    const ba3 = login('ba3@gmail.com');
    const dev = login('dev2@gmail.com');

    // ---------- 2. Gửi Team Lead duyệt ----------
    const w1 = call('tasks.create', { title: 'Sửa phiếu in tờ điều trị' }, ba).data.id;
    check('Gửi duyệt khi thiếu mô tả/loại/đơn vị → báo thiếu', errCode(go(w1, 'PENDING_APPROVAL', ba)) === 'VALIDATION');
    call('tasks.update', Object.assign({ id: w1 }, full), ba);
    const a1 = call('tasks.get', { id: w1 }, ba).data.actions.map((a) => a.to).sort().join();
    check('Nháp: BA có nút Gửi duyệt và Tự duyệt', a1 === 'PENDING_APPROVAL,TODO', a1);
    const s1 = go(w1, 'PENDING_APPROVAL', ba);
    check('BA gửi Team Lead duyệt', s1.ok && s1.data.status === 'PENDING_APPROVAL', JSON.stringify(s1));
    check('Ghi mốc submitted_at', raw(w1).submitted_at instanceof Date);
    const gl = call('tasks.get', { id: w1 }, lead).data;
    check('Team Lead thấy task chờ duyệt, có nút Duyệt / Không duyệt', gl.actions.map((a) => a.to).sort().join() === 'NEED_INFO,TODO');
    check('Nút Không duyệt bắt buộc lý do', gl.actions.find((a) => a.to === 'NEED_INFO').comment === 'required');
    check('BA không có nút nào khi đang chờ duyệt', call('tasks.get', { id: w1 }, ba).data.actions.length === 0);
    check('DEV không thấy task chờ duyệt', errCode(call('tasks.get', { id: w1 }, dev)) === 'NOT_FOUND');
    check('Hàng chờ "Chờ tôi duyệt" của Lead có task', call('tasks.list', { quick: 'myApproval' }, lead).data.items.some((t) => t.id === w1));

    // ---------- 3. Không duyệt → bổ sung → gửi lại ----------
    check('Không duyệt mà không ghi lý do → lỗi', errCode(go(w1, 'NEED_INFO', lead)) === 'VALIDATION');
    check('BA không được tự bấm Không duyệt', errCode(go(w1, 'NEED_INFO', ba, { comment: 'x' })) === 'FORBIDDEN');
    const r1 = go(w1, 'NEED_INFO', lead, { comment: 'Thiếu mẫu phiếu cũ' });
    check('Team Lead không duyệt → Cần bổ sung, đếm số lần trả về', r1.ok && raw(w1).status === 'NEED_INFO' && raw(w1).return_count === 1 &&
      raw(w1).return_reason === 'Thiếu mẫu phiếu cũ', JSON.stringify(r1));
    const gb = call('tasks.get', { id: w1 }, ba).data;
    check('Lý do lưu thành bình luận loại "Lý do không duyệt"', gb.comments.some((c) => c.kind === 'RETURN_REASON' && c.body === 'Thiếu mẫu phiếu cũ' && !c.canRemove));
    check('Bị trả về chỉ được gửi lại Team Lead (không có nút Tự duyệt)', gb.actions.map((a) => a.to).join() === 'PENDING_APPROVAL');
    check('Không chuyển thẳng Cần bổ sung → TODO', errCode(go(w1, 'TODO', ba, { assignee: 'dev2@gmail.com' })) === 'VALIDATION');
    check('Gửi lại khi chưa sửa gì và không ghi chú → lỗi', errCode(go(w1, 'PENDING_APPROVAL', ba)) === 'VALIDATION');
    sleep(5);
    call('tasks.update', { id: w1, description: full.description + '\nĐã gửi mẫu cũ.' }, ba);
    check('Đã sửa nội dung → gửi lại được', go(w1, 'PENDING_APPROVAL', ba).ok && raw(w1).status === 'PENDING_APPROVAL');

    // ---------- 4. Duyệt ----------
    check('Duyệt khi chưa chọn DEV → lỗi', errCode(go(w1, 'TODO', lead, { priority: 'HIGH', dueDate: '2027-01-15' })) === 'VALIDATION');
    check('Duyệt chọn người không phải DEV → lỗi', errCode(go(w1, 'TODO', lead, { assignee: 'ba3@gmail.com', priority: 'HIGH', dueDate: '2027-01-15' })) === 'VALIDATION');
    const v1 = call('tasks.get', { id: w1 }, lead).data.version;
    check('Duyệt với version cũ → báo xung đột', errCode(go(w1, 'TODO', lead, { version: v1 - 1, assignee: 'dev2@gmail.com', priority: 'HIGH', dueDate: '2027-01-15' })) === 'CONFLICT');
    const ap = go(w1, 'TODO', lead, { version: v1, assignee: 'dev2@gmail.com', priority: 'HIGH', dueDate: '2027-01-15' });
    const t1 = raw(w1);
    check('Team Lead duyệt: giao DEV, ưu tiên, hạn', ap.ok && t1.status === 'TODO' && t1.assignee === 'dev2@gmail.com' && t1.priority === 'HIGH' &&
      toDay(t1.due_date) === '2027-01-15', JSON.stringify(ap));
    check('Ghi cách duyệt = LEAD, người duyệt, thời điểm', t1.approval_mode === 'LEAD' && t1.approver === 'owner@gmail.com' && t1.approved_at instanceof Date);
    check('Duyệt ghi History cho DEV/ưu tiên/hạn', (() => { const h = call('tasks.get', { id: w1 }, lead).data.history.map((x) => x.field); return ['assignee', 'priority', 'due_date', 'status'].every((f) => h.indexOf(f) >= 0); })());

    // ---------- 5. DEV thực hiện → upcode → BA test ----------
    check('DEV thấy task và có nút Thực hiện', call('tasks.get', { id: w1 }, dev).data.actions.map((a) => a.to).join() === 'IN_PROGRESS');
    check('BA không bấm được Thực hiện', errCode(go(w1, 'IN_PROGRESS', ba)) === 'FORBIDDEN');
    check('Việc mới giao cho DEV', call('tasks.list', { quick: 'newForMe' }, dev).data.items.some((t) => t.id === w1));
    check('DEV bấm Thực hiện', go(w1, 'IN_PROGRESS', dev).ok && raw(w1).status === 'IN_PROGRESS' && raw(w1).started_at instanceof Date);
    const started = raw(w1).started_at.getTime();
    check('Chuyển BA test khi chưa ghi RPT/đường dẫn → lỗi', errCode(go(w1, 'READY_TEST', dev)) === 'VALIDATION');
    const dn = go(w1, 'READY_TEST', dev, { rptCode: 'TDT_01.jrxml', menuPath: 'Nội trú → Tờ điều trị' });
    check('DEV ghi RPT + đường dẫn rồi chuyển BA test', dn.ok && raw(w1).status === 'READY_TEST' && raw(w1).rpt_code === 'TDT_01.jrxml' && raw(w1).dev_done_at instanceof Date, JSON.stringify(dn));
    check('DEV không tự bấm Kiểm tra OK', errCode(go(w1, 'TEST_OK', dev)) === 'FORBIDDEN');
    check('BA khác (không phải người test) không bấm được', errCode(go(w1, 'TEST_OK', ba3)) === 'FORBIDDEN');
    check('Chờ tôi test (BA)', call('tasks.list', { quick: 'myTest' }, ba).data.items.some((t) => t.id === w1));
    check('Kiểm tra chưa OK bắt buộc mô tả lỗi', errCode(go(w1, 'TEST_FAIL', ba)) === 'VALIDATION');
    check('BA báo Kiểm tra chưa OK → tăng số lần mở lại', go(w1, 'TEST_FAIL', ba, { comment: 'Lệch cột ngày' }).ok && raw(w1).reopen_count === 1);
    check('Bị trả lỗi (DEV) có task', call('tasks.list', { quick: 'myFix' }, dev).data.items.some((t) => t.id === w1));
    check('DEV Nhận fix → Đang thực hiện, giữ nguyên mốc bắt đầu lần đầu', go(w1, 'IN_PROGRESS', dev).ok && raw(w1).started_at.getTime() === started);
    go(w1, 'READY_TEST', dev);
    check('Đã có RPT thì chuyển test lại không cần nhập lại', raw(w1).status === 'READY_TEST');
    check('BA Kiểm tra OK', go(w1, 'TEST_OK', ba).ok && raw(w1).status === 'TEST_OK' && raw(w1).test_ok_at instanceof Date);

    // ---------- 6. Team Lead xác nhận / trả về DEV ----------
    check('BA không xác nhận hoàn thành được', errCode(go(w1, 'DONE', ba)) === 'FORBIDDEN');
    check('Chờ tôi xác nhận (Lead)', call('tasks.list', { quick: 'myConfirm' }, lead).data.items.some((t) => t.id === w1));
    check('Không xác nhận mà không ghi lý do → lỗi', errCode(go(w1, 'TEST_FAIL', lead)) === 'VALIDATION');
    check('Team Lead không xác nhận → trả thẳng về DEV', go(w1, 'TEST_FAIL', lead, { comment: 'Sai font chữ' }).ok && raw(w1).status === 'TEST_FAIL' && raw(w1).reopen_count === 2);
    const lr = logsOf(w1);
    check('StatusLog đánh dấu lượt "Lead trả về"', lr[lr.length - 1].note === 'LEAD_RETURN' && lr[lr.length - 1].actor_role === 'LEAD');
    check('Lý do lưu thành bình luận "Team Lead trả về DEV"', call('tasks.get', { id: w1 }, dev).data.comments.some((c) => c.kind === 'LEAD_RETURN' && c.body === 'Sai font chữ'));
    go(w1, 'IN_PROGRESS', dev); go(w1, 'READY_TEST', dev); go(w1, 'TEST_OK', ba);
    const dd = go(w1, 'DONE', lead);
    check('Team Lead xác nhận hoàn thành', dd.ok && raw(w1).status === 'DONE' && raw(w1).confirmed_by === 'owner@gmail.com' && raw(w1).confirmed_at instanceof Date);
    const gd = call('tasks.get', { id: w1 }, lead).data;
    check('Task hoàn thành: hết nút chuyển, không sửa được', gd.actions.length === 0 && !gd.perms.edit);
    // 15 lượt: gửi, trả về, gửi lại, duyệt, thực hiện, upcode, chưa OK, nhận fix, upcode, OK, Lead trả về, nhận fix, upcode, OK, xác nhận
    check('Mỗi lần chuyển ghi 1 dòng StatusLog', logsOf(w1).length === 15, logsOf(w1).length);
    check('Dòng thời gian trên trang chi tiết đủ các bước', gd.timeline.length === 15 && gd.timeline[0].from === 'DRAFT' && gd.timeline[14].to === 'DONE');
    check('History ghi đổi trạng thái', gd.history.filter((h) => h.field === 'status').length === 15);

    // ---------- 7. BA tự duyệt & giao DEV ----------
    const w2 = call('tasks.create', Object.assign({ title: 'Báo cáo BHYT 79a' }, full), ba).data.id;
    check('Tự duyệt thiếu DEV → lỗi', errCode(go(w2, 'TODO', ba, { priority: 'MEDIUM', dueDate: '2027-02-01' })) === 'VALIDATION');
    const sa = go(w2, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'MEDIUM', dueDate: '2027-02-01' });
    check('BA tự duyệt & giao DEV', sa.ok && raw(w2).status === 'TODO' && raw(w2).approval_mode === 'SELF' && raw(w2).approver === 'ba2@gmail.com', JSON.stringify(sa));
    check('Task tự duyệt hiện ở bộ lọc "BA tự duyệt" của Lead', call('tasks.list', { quick: 'selfApproved' }, lead).data.items.some((t) => t.id === w2));
    check('BA không được bỏ trống DEV của task đã duyệt', errCode(call('tasks.update', { id: w2, assignee: '' }, ba)) === 'VALIDATION');
    const ba3u = call('users.update', { email: 'ba3@gmail.com', canSelfApprove: false }, lead);
    const w3 = call('tasks.create', Object.assign({ title: 'Task BA3' }, full), ba3).data.id;
    check('BA bị tắt quyền tự duyệt: không có nút Tự duyệt', ba3u.ok && call('tasks.get', { id: w3 }, ba3).data.actions.map((a) => a.to).join() === 'PENDING_APPROVAL');
    check('BA bị tắt quyền tự duyệt: gọi thẳng API cũng bị chặn',
      errCode(go(w3, 'TODO', ba3, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-02-01' })) === 'FORBIDDEN');
    check('BA khác không thao tác được nháp của người khác', errCode(go(w2, 'IN_PROGRESS', ba3)) === 'FORBIDDEN');

    // ---------- 8. DEV tạo Bug → gửi Lead duyệt ----------
    const b1 = call('tasks.create', { title: 'Lỗi in mã vạch', description: 'Mã vạch bị mờ' }, dev).data.id;
    check('Bug nháp của DEV chỉ có nút Gửi Team Lead duyệt', call('tasks.get', { id: b1 }, dev).data.actions.map((a) => a.to).join() === 'PENDING_APPROVAL');
    check('DEV không tự duyệt Bug', errCode(go(b1, 'TODO', dev, { assignee: 'dev2@gmail.com' })) !== 'OK' && raw(b1).status === 'DRAFT');
    check('DEV gửi Bug cho Team Lead duyệt (không cần đơn vị)', go(b1, 'PENDING_APPROVAL', dev).ok && raw(b1).status === 'PENDING_APPROVAL');

    // ---------- 9. Thời gian theo bên ----------
    age(w2);
    go(w2, 'IN_PROGRESS', dev);
    const t2 = raw(w2);
    check('Thời gian chờ DEV nhận việc cộng vào dev_hours (giờ làm việc)', t2.dev_hours > 0 && t2.dev_hours <= 30 * 7.5 && t2.total_hours === t2.dev_hours, [t2.dev_hours, t2.total_hours].join());
    const lw = logsOf(w2);
    check('StatusLog lưu số giờ ở trạng thái trước + DEV lúc đó', lw[lw.length - 1].duration_in_from_hours === t2.dev_hours && lw[lw.length - 1].assignee_at_time === 'dev2@gmail.com');
    go(w2, 'READY_TEST', dev, { rptCode: 'BC79a', menuPath: 'Báo cáo → BHYT' });
    age(w2);
    go(w2, 'TEST_OK', ba);
    check('Thời gian BA test cộng vào ba_test_hours', raw(w2).ba_test_hours > 0 && raw(w2).total_hours > raw(w2).dev_hours);
    check('Thời gian DRAFT không tính vào tổng', (() => { const l = logsOf(w2)[0]; return l.from_status === 'DRAFT' && l.duration_in_from_hours === 0; })());

    // ---------- 10. Board ----------
    const w4 = call('tasks.create', Object.assign({ title: 'Phiếu chỉ định XN' }, full), ba).data.id;
    go(w4, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'URGENT', dueDate: '2027-01-05' });
    age(w4);
    const bl = call('tasks.board', {}, lead).data;
    const card = bl.items.find((x) => x.id === w4);
    check('Board: thẻ có số giờ ở trạng thái và cảnh báo "Quá hạn nhận"', card && card.ageHours > 22.5 && card.alert === 'Quá hạn nhận', JSON.stringify(card));
    check('Board: thẻ của Lead không có nút cho task TODO', card && card.actions.length === 0);
    const bd = call('tasks.board', {}, dev).data;
    check('Board của DEV: có nút Thực hiện, không có task chờ duyệt của BA', bd.items.find((x) => x.id === w4).actions[0].to === 'IN_PROGRESS' &&
      !bd.items.some((x) => x.id === w3));
    check('Board có task vừa hoàn thành', bl.items.some((x) => x.id === w1 && x.status === 'DONE'));
    check('Board lọc "Việc của tôi"', call('tasks.board', { mine: true }, ba3).data.items.every((x) => x.reporter === 'ba3@gmail.com' || x.tester === 'ba3@gmail.com'));
    check('Board tìm không dấu', call('tasks.board', { text: 'phieu chi dinh' }, lead).data.items.map((x) => x.id).join() === w4);

    // ---------- 11. Xác nhận hàng loạt ----------
    const w5 = call('tasks.create', Object.assign({ title: 'Phiếu thu' }, full), ba).data.id;
    go(w5, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-01-05' });
    go(w5, 'IN_PROGRESS', dev); go(w5, 'READY_TEST', dev, { rptCode: 'PT', menuPath: 'Viện phí' }); go(w5, 'TEST_OK', ba);
    check('Chỉ Team Lead xác nhận hàng loạt', call('workflow.bulk', { to: 'DONE', items: [{ id: w5 }] }, ba).data.failed.length === 1);
    const bk = call('workflow.bulk', { to: 'DONE', items: [{ id: w2 }, { id: w5 }, { id: w4 }] }, lead);
    check('Xác nhận hàng loạt: task hợp lệ xong, task sai trạng thái báo riêng', bk.ok && bk.data.ok.join() === [w2, w5].join() &&
      bk.data.failed.length === 1 && bk.data.failed[0].id === w4 && raw(w2).status === 'DONE' && raw(w5).status === 'DONE', JSON.stringify(bk));
    check('Danh sách trống → lỗi', errCode(call('workflow.bulk', { to: 'DONE', items: [] }, lead)) === 'VALIDATION');

    // ---------- 12. Task con ----------
    const p1 = call('tasks.create', Object.assign({ title: 'Yêu cầu gốc' }, full), ba).data.id;
    go(p1, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-01-05' });
    go(p1, 'IN_PROGRESS', dev); go(p1, 'READY_TEST', dev, { rptCode: 'X', menuPath: 'Y' }); go(p1, 'TEST_OK', ba);
    const ch = call('tasks.create', { title: 'Task con' }, ba).data.id;
    Repo.update(SHEETS.TASKS, raw(ch)._row, { parent_id: p1 });
    check('Không xác nhận yêu cầu gốc khi task con chưa xong', errCode(go(p1, 'DONE', lead)) === 'VALIDATION');

    // ---------- 13. Bình luận ----------
    const cm = call('comments.add', { taskId: w4, body: '  Em đang xem, chiều xong  ' }, dev);
    check('DEV bình luận vào task được giao', cm.ok && cm.data.body === 'Em đang xem, chiều xong' && cm.data.canRemove);
    check('Bình luận rỗng → lỗi', errCode(call('comments.add', { taskId: w4, body: '   ' }, dev)) === 'VALIDATION');
    check('Không bình luận được vào task không xem được', errCode(call('comments.add', { taskId: w3, body: 'x' }, dev)) === 'NOT_FOUND');
    check('Người khác không xóa được bình luận', errCode(call('comments.remove', { id: cm.data.id }, ba)) === 'FORBIDDEN');
    check('Người viết xóa được bình luận', call('comments.remove', { id: cm.data.id }, dev).ok &&
      !call('tasks.get', { id: w4 }, dev).data.comments.some((c) => c.id === cm.data.id));
    const rc = call('tasks.get', { id: w1 }, lead).data.comments.find((c) => c.kind === 'LEAD_RETURN');
    check('Bình luận sinh ra khi chuyển trạng thái không xóa được', errCode(call('comments.remove', { id: rc.id }, lead)) === 'FORBIDDEN');
    check('Bước chuyển lạ → lỗi', errCode(go(w4, 'HACK', lead)) === 'VALIDATION');
  } catch (e) {
    results.push({ name: '[Tuần 3] NGOẠI LỆ KHÔNG MONG MUỐN', ok: false, detail: (e && e.stack) || String(e) });
  }
})();
