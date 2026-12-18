/**
 * server-tests.js – kiểm thử luồng tuần 1 trên mã server thật (src/*.gs) với dịch vụ giả lập (mocks.js).
 */
(function () {
  'use strict';
  const results = [];
  function check(name, cond, detail) { results.push({ name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
  function call(action, payload, token) {
    return JSON.parse(api(JSON.stringify({ action, payload: payload || {}, token: token || '' })));
  }
  function lastMailTo(email) {
    for (let i = __outbox.length - 1; i >= 0; i--) if (__outbox[i].to === email) return __outbox[i];
    return null;
  }
  function otpFrom(mail) { const m = mail && /(\d{6})/.exec(mail.body); return m ? m[1] : null; }
  function inviteTokenFrom(mail) { const m = mail && /invite=([a-f0-9]{64})/.exec(mail.body); return m ? m[1] : null; }
  function login(email) {
    call('auth.requestOtp', { email });
    const code = otpFrom(lastMailTo(email));
    return call('auth.verifyOtp', { email, code, ua: 'test' });
  }
  function sheetRows(name) { return Repo.all(name); }

  try {
    // 1. Setup
    const log1 = setup();
    check('Setup tạo đủ sheet theo SCHEMA', Object.keys(SCHEMA).every((n) => SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n)), log1.join('; '));
    check('Có 9 trạng thái', sheetRows(SHEETS.STATUSES).length === 9);
    check('Có 12 bước chuyển trạng thái', sheetRows(SHEETS.TRANSITIONS).length === 12);
    check('Có 25 đơn vị', sheetRows(SHEETS.UNITS).length === 25, sheetRows(SHEETS.UNITS).length);
    const owner = UserService.findByEmail('owner@gmail.com');
    check('Chủ sở hữu được đăng ký Team Lead ACTIVE', owner && owner.role === 'LEAD' && owner.status === 'ACTIVE');
    const log2 = setup();
    check('Chạy setup lần 2 không nhân đôi dữ liệu', sheetRows(SHEETS.STATUSES).length === 9 && sheetRows(SHEETS.USERS).length === 1 && log2.length === 1, log2.join('; '));
    check('Config có giá trị mặc định', getConfig('THRESHOLD_DEV_PICKUP_DAYS') === '3' && getConfig('THRESHOLD_BA_TEST_DAYS') === '1');

    // 2. Đăng nhập Team Lead
    const r0 = call('auth.requestOtp', { email: 'Owner@Gmail.com ' });
    const leadMail = lastMailTo('owner@gmail.com');
    check('Xin OTP: gửi email cho Team Lead (chuẩn hóa email)', r0.ok && leadMail && otpFrom(leadMail));
    const bad = call('auth.verifyOtp', { email: 'owner@gmail.com', code: otpFrom(leadMail) === '000000' ? '111111' : '000000' });
    check('OTP sai bị từ chối', !bad.ok && bad.error.code === 'OTP_INVALID');
    const good = call('auth.verifyOtp', { email: 'owner@gmail.com', code: otpFrom(leadMail), ua: 'test' });
    check('OTP đúng → nhận token', good.ok && /^[a-f0-9]{64}$/.test(good.data.token), JSON.stringify(good));
    const leadToken = good.data.token;
    const reuse = call('auth.verifyOtp', { email: 'owner@gmail.com', code: otpFrom(leadMail) });
    check('OTP chỉ dùng được một lần', !reuse.ok);
    const sess = sheetRows(SHEETS.SESSIONS)[0];
    check('Sheet Sessions chỉ lưu bản băm token', sess && sess.token_hash !== leadToken && sess.token_hash.length === 64);
    const me = call('auth.me', {}, leadToken);
    check('auth.me trả về Team Lead + danh mục', me.ok && me.data.user.role === 'LEAD' && me.data.catalog.statuses.length === 9 && me.data.catalog.units.length === 25);
    check('Không có token → lỗi AUTH', call('auth.me', {}).error.code === 'AUTH');
    check('Token giả → lỗi AUTH', call('auth.me', {}, 'a'.repeat(64)).error.code === 'AUTH');

    // 3. Email lạ không nhận OTP và không bị lộ
    const nBefore = __outbox.length;
    const stranger = call('auth.requestOtp', { email: 'stranger@gmail.com' });
    check('Email lạ: trả về thông điệp chung, không gửi mail', stranger.ok && __outbox.length === nBefore && stranger.data.message === r0.data.message);

    // 4. Mời BA
    const inv = call('users.invite', { name: 'Nguyễn Thị BA', email: 'ba1@gmail.com', role: 'BA' }, leadToken);
    check('Team Lead mời BA thành công', inv.ok && inv.data.status === 'INVITED' && inv.data.canSelfApprove === true, JSON.stringify(inv));
    const invMail = lastMailTo('ba1@gmail.com');
    const invToken = inviteTokenFrom(invMail);
    check('Email mời có link chứa token', !!invToken && invMail.htmlBody.indexOf('BA') >= 0);
    const info = call('invite.info', { token: invToken });
    check('invite.info trả về email, tên, vai trò', info.ok && info.data.email === 'ba1@gmail.com' && info.data.roleLabel === 'BA');
    check('invite.info với token sai bị từ chối', call('invite.info', { token: 'b'.repeat(64) }).error.code === 'INVITE_INVALID');
    check('Mời trùng email đang chờ → cập nhật, gửi lại', call('users.invite', { name: 'Nguyễn Thị BA', email: 'BA1@gmail.com', role: 'BA' }, leadToken).ok);
    const newInvToken = inviteTokenFrom(lastMailTo('ba1@gmail.com'));
    check('Lời mời cũ bị vô hiệu sau khi gửi lại', !call('invite.info', { token: invToken }).ok && call('invite.info', { token: newInvToken }).ok);

    // 5. BA nhận lời mời → ACTIVE
    const baLogin = login('ba1@gmail.com');
    check('BA đăng nhập lần đầu → tài khoản ACTIVE', baLogin.ok && baLogin.data.user.status === 'ACTIVE', JSON.stringify(baLogin));
    const baToken = baLogin.data.token;
    check('Lời mời được đánh dấu đã dùng', !call('invite.info', { token: newInvToken }).ok);
    check('BA không được mời thành viên', call('users.invite', { name: 'X', email: 'x@gmail.com', role: 'DEV' }, baToken).error.code === 'FORBIDDEN');
    const baList = call('users.list', {}, baToken);
    check('BA xem danh sách rút gọn (không có trạng thái/lần đăng nhập)', baList.ok && baList.data.length === 2 && baList.data[0].lastLoginAt === undefined);
    check('Mời lại email đã ACTIVE → báo lỗi', call('users.invite', { name: 'A', email: 'ba1@gmail.com', role: 'BA' }, leadToken).error.code === 'EXISTS');

    // 6. Đổi tên, đổi vai trò, quyền tự duyệt
    check('Người dùng tự đổi tên', call('me.update', { name: '  Thị   BA  ' }, baToken).data.name === 'Thị BA');
    check('Lead tắt quyền tự duyệt của BA', call('users.update', { email: 'ba1@gmail.com', canSelfApprove: false }, leadToken).data.canSelfApprove === false);
    check('Lead không tự đổi vai trò của mình', call('users.update', { email: 'owner@gmail.com', role: 'DEV' }, leadToken).error.code === 'FORBIDDEN');
    check('Vai trò không hợp lệ bị từ chối', call('users.update', { email: 'ba1@gmail.com', role: 'ADMIN' }, leadToken).error.code === 'VALIDATION');

    // 7. Chèn công thức vào tên
    call('users.invite', { name: '=HYPERLINK("http://x","y")', email: 'dev1@gmail.com', role: 'DEV' }, leadToken);
    const dev = UserService.findByEmail('dev1@gmail.com');
    check('Tên bắt đầu bằng "=" được lưu dạng văn bản, không thành công thức', dev && dev.name === '=HYPERLINK("http://x","y")' && String(dev.name).indexOf('#FORMULA') < 0, dev && dev.name);
    check('DEV mặc định không có quyền tự duyệt', dev.can_self_approve === 'N');

    // 8. Thu hồi lời mời
    check('Thu hồi lời mời DEV', call('users.revokeInvite', { email: 'dev1@gmail.com' }, leadToken).data.status === 'REVOKED');
    const nb = __outbox.length;
    call('auth.requestOtp', { email: 'dev1@gmail.com' });
    check('Lời mời bị thu hồi → không nhận được OTP', __outbox.length === nb);
    check('Mời lại sau khi thu hồi', call('users.invite', { name: 'Dev Một', email: 'dev1@gmail.com', role: 'DEV' }, leadToken).data.status === 'INVITED');

    // 9. Khóa / mở khóa
    check('Lead khóa BA', call('users.lock', { email: 'ba1@gmail.com' }, leadToken).data.status === 'LOCKED');
    check('Token của BA bị vô hiệu ngay khi khóa', call('auth.me', {}, baToken).error.code === 'AUTH');
    const nb2 = __outbox.length;
    call('auth.requestOtp', { email: 'ba1@gmail.com' });
    check('Tài khoản bị khóa không nhận OTP', __outbox.length === nb2);
    check('Lead không tự khóa mình', call('users.lock', { email: 'owner@gmail.com' }, leadToken).error.code === 'FORBIDDEN');
    check('Mở khóa BA', call('users.unlock', { email: 'ba1@gmail.com' }, leadToken).data.status === 'ACTIVE');
    const baToken2 = login('ba1@gmail.com').data.token;
    check('BA đăng nhập lại sau khi mở khóa', call('auth.me', {}, baToken2).ok);

    // 10. Giới hạn số lần nhập sai OTP
    call('auth.requestOtp', { email: 'ba1@gmail.com' });
    const realCode = otpFrom(lastMailTo('ba1@gmail.com'));
    const wrong = realCode === '000000' ? '111111' : '000000';
    let lastErr = null;
    for (let i = 0; i < 5; i++) lastErr = call('auth.verifyOtp', { email: 'ba1@gmail.com', code: wrong });
    check('Sai 5 lần → khóa mã OTP', lastErr.error.code === 'OTP_LOCKED', JSON.stringify(lastErr));
    check('Sau khi bị khóa, mã đúng cũng không dùng được', !call('auth.verifyOtp', { email: 'ba1@gmail.com', code: realCode }).ok);

    // 11. Giới hạn số lần xin OTP mỗi giờ. ba1 đã xin 4 lần trong giờ này
    //     (lần đầu, lúc bị khóa, sau khi mở khóa, mục 10) → chỉ còn 1 lần.
    const nb3 = __outbox.length;
    for (let i = 0; i < 5; i++) call('auth.requestOtp', { email: 'ba1@gmail.com' });
    const sentNow = __outbox.length - nb3;
    check('Tối đa 5 lần xin OTP/giờ cho một email', sentNow === 1, 'gửi thêm ' + sentNow);

    // 12. Hết hạn OTP
    __clock.offset = 0;
    call('auth.requestOtp', { email: 'owner@gmail.com' });
    const c2 = otpFrom(lastMailTo('owner@gmail.com'));
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60 * 1000;
    __clock.offset = 11 * 60 * 1000;
    const expired = call('auth.verifyOtp', { email: 'owner@gmail.com', code: c2 });
    Date.now = realNow; __clock.offset = 0;
    check('OTP quá 10 phút bị từ chối', !expired.ok);

    // 13. Đăng xuất, đăng xuất mọi thiết bị
    const t2 = login('owner@gmail.com').data.token;
    check('Đăng xuất một phiên', call('auth.logout', {}, t2).ok && call('auth.me', {}, t2).error.code === 'AUTH');
    check('Phiên khác vẫn còn', call('auth.me', {}, leadToken).ok);
    check('Đăng xuất mọi thiết bị', call('auth.logoutAll', {}, leadToken).ok && call('auth.me', {}, leadToken).error.code === 'AUTH');

    // 14. Phiên hết hạn (7 ngày) – bỏ cache, đọc từ sheet
    const t3 = login('owner@gmail.com').data.token;
    CacheService.getScriptCache().remove('s_' + hashSecret('session:' + t3));
    check('Phiên đọc lại từ sheet khi mất cache', call('auth.me', {}, t3).ok);
    Date.now = () => realNow() + 8 * 24 * 3600 * 1000;
    CacheService.getScriptCache().remove('s_' + hashSecret('session:' + t3));
    const exp7 = call('auth.me', {}, t3);
    Date.now = realNow;
    check('Phiên quá 7 ngày bị từ chối', exp7.error && exp7.error.code === 'AUTH');

    // 15. Lỗi khác
    check('Thao tác không tồn tại → NOT_FOUND', call('xyz', {}, t3).error.code === 'NOT_FOUND');
    check('JSON hỏng → lỗi hệ thống được ghi Logs', JSON.parse(api('{bad')).error.code === 'INTERNAL' && sheetRows(SHEETS.LOGS).length === 1);
    __mailQuota = 0;
    check('Hết hạn mức email → báo lỗi rõ ràng khi mời', call('users.invite', { name: 'Q', email: 'q@gmail.com', role: 'DEV' }, t3).error.code === 'MAIL_QUOTA');
    __mailQuota = 100;
  } catch (e) {
    results.push({ name: 'NGOẠI LỆ KHÔNG MONG MUỐN', ok: false, detail: (e && e.stack) || String(e) });
  }

  window.__testResults = results;
})();
