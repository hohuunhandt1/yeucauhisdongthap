/**
 * week6-tests.js – kiểm thử tuần 6: SLA theo mức ưu tiên, Telegram, thông báo tức thời theo sự kiện,
 * cài đặt thông báo cá nhân, nhắc sắp đến hạn / quá hạn, xuất Excel/PDF.
 * Chạy sau week5-tests.js (dùng lại thành viên ở các tuần trước).
 */
(function () {
  'use strict';
  const results = window.__testResults || (window.__testResults = []);
  function check(name, cond, detail) { results.push({ name: '[Tuần 6] ' + name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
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
  const vn = (s) => new Date(s + ':00+07:00');
  const full = { description: 'Tình huống: ...\nMong muốn: ...', type: 'PRINT', unitCodes: ['BVDKT'], module: 'Khác' };
  const TOKEN = '123456789:AAEabcdefghijklmnopqrstuvwxyz0123456';
  const sentTo = (chat) => __tg.sent.filter((m) => String(m.chat_id) === String(chat));
  const lastTo = (chat) => { const l = sentTo(chat); return l.length ? l[l.length - 1].text : ''; };
  let upd = 100;
  /** Giả lập người dùng bấm Start trong Telegram. */
  const pressStart = (chat, code, type) => __tg.updates.push({ update_id: upd++, message: { chat: { id: chat, type: type || 'private' }, text: '/start ' + code } });

  try {
    __mailQuota = 100;
    __clock.offset += 2 * 3600 * 1000;
    const out = setup();
    const userHead = Repo.spreadsheet().getSheetByName(SHEETS.USERS).getRange(1, 1, 1, 30).getValues()[0];
    check('Cài đặt lại: thêm cột notify_email_instant và cấu hình SLA', userHead.indexOf('notify_email_instant') >= 0 &&
      getConfig('SLA_DAYS') === 'URGENT:1,HIGH:3,MEDIUM:5,LOW:10' && getConfig('DUE_SOON_DAYS') === '1', out.join(' | '));
    const lead = login('owner@gmail.com');
    const ba = login('ba2@gmail.com');
    const ba3 = login('ba3@gmail.com');
    const dev = login('dev2@gmail.com');

    // ---------- 1. Ngày làm việc & SLA ----------
    check('Cộng ngày làm việc: thứ 6 + 1 = thứ 2', WorkTime.addWorkDays(vn('2026-12-18T10:00'), 1) === '2026-12-21');
    check('Cộng ngày làm việc: thứ 6 + 5 = thứ 6 tuần sau', WorkTime.addWorkDays(vn('2026-12-18T10:00'), 5) === '2026-12-25');
    Repo.insert(SHEETS.HOLIDAYS, { date: '21/12/2026', name: 'Nghỉ thử SLA' });
    check('Cộng ngày làm việc bỏ ngày nghỉ', WorkTime.addWorkDays(vn('2026-12-18T10:00'), 1) === '2026-12-22');
    const hol = Repo.findOne(SHEETS.HOLIDAYS, (h) => h.name === 'Nghỉ thử SLA');
    Repo.update(SHEETS.HOLIDAYS, hol._row, { date: '', name: '' });
    check('Còn bao nhiêu ngày làm việc tới hạn', WorkTime.workDaysUntil(vn('2026-12-18T10:00'), '2026-12-21') === 1 &&
      WorkTime.workDaysUntil(vn('2026-12-18T10:00'), '2026-12-18') === 0 && WorkTime.workDaysUntil(vn('2026-12-18T10:00'), '2026-12-17') === -1);
    check('Đọc cấu hình SLA', JSON.stringify(parseSla('URGENT:1, high:3')) === '{"URGENT":1,"HIGH":3}' && parseSla('abc') === null && parseSla('') === null);
    check('SLA sai định dạng / thiếu mức → lỗi', errCode(call('admin.save', { table: 'config', row: { key: 'SLA_DAYS', value: 'URGENT:1,HIGH:3' } }, lead)) === 'VALIDATION' &&
      errCode(call('admin.save', { table: 'config', row: { key: 'SLA_DAYS', value: 'URGENT:0,HIGH:3,MEDIUM:5,LOW:10' } }, lead)) === 'VALIDATION');
    check('Lưu SLA hợp lệ (chuẩn hóa thứ tự)', call('admin.save', { table: 'config', row: { key: 'SLA_DAYS', value: 'low:10, medium:5, high:2, urgent:1' } }, lead).ok &&
      getConfig('SLA_DAYS') === 'URGENT:1,HIGH:2,MEDIUM:5,LOW:10');
    call('admin.save', { table: 'config', row: { key: 'SLA_DAYS', value: 'URGENT:1,HIGH:3,MEDIUM:5,LOW:10' } }, lead);
    const cat = call('auth.me', {}, ba).data.catalog;
    check('Danh mục có hạn gợi ý theo SLA và danh sách sự kiện', cat.sla.HIGH.days === 3 && cat.sla.HIGH.due === WorkTime.addWorkDays(new Date(), 3) &&
      cat.notifyEvents.length === NOTIFY_EVENTS.length && cat.telegramBot === '', JSON.stringify(cat.sla));

    const s1 = call('tasks.create', Object.assign({ title: 'Task SLA' }, full), ba).data.id;
    go(s1, 'PENDING_APPROVAL', ba);
    const ap = go(s1, 'TODO', lead, { assignee: 'dev2@gmail.com', priority: 'HIGH' });
    check('Duyệt không chọn hạn → tự tính theo SLA mức ưu tiên', ap.ok && toDay(raw(s1).due_date) === WorkTime.addWorkDays(new Date(), 3), JSON.stringify(ap));
    const s2 = call('tasks.create', Object.assign({ title: 'Task SLA chọn hạn' }, full), ba).data.id;
    go(s2, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'URGENT', dueDate: '2027-03-01' });
    check('Đã chọn hạn thì giữ nguyên hạn đã chọn', toDay(raw(s2).due_date) === '2027-03-01');

    // ---------- 2. Cài bot Telegram (Team Lead) ----------
    check('BA không cài được bot', errCode(call('admin.telegram', { token: TOKEN }, ba)) === 'FORBIDDEN');
    check('Token sai định dạng → lỗi', errCode(call('admin.telegram', { token: 'abc' }, lead)) === 'VALIDATION');
    const wrong = call('admin.telegram', { token: TOKEN }, lead);
    check('Token Telegram không nhận → lỗi, không lưu', errCode(wrong) === 'VALIDATION' && /Unauthorized/.test(wrong.error.message) && !TelegramService.configured());
    __tg.token = TOKEN;
    const setTok = call('admin.telegram', { token: TOKEN }, lead);
    check('Cài bot: kiểm tra getMe, lưu tên bot', setTok.ok && setTok.data.configured && setTok.data.bot === 'dtp_task_bot' &&
      getConfig('TELEGRAM_BOT_NAME') === 'dtp_task_bot', JSON.stringify(setTok));
    const inSheets = Repo.spreadsheet().getSheets().some((sh) => JSON.stringify(sh._data).indexOf('AAEabcdef') >= 0);
    check('Token chỉ lưu trong Script Properties, không nằm trong Google Sheet, không trả về trình duyệt',
      __props.TELEGRAM_BOT_TOKEN === TOKEN && !inSheets && JSON.stringify(call('admin.get', {}, lead)).indexOf('AAEabcdef') < 0 &&
      JSON.stringify(call('auth.me', {}, lead)).indexOf('AAEabcdef') < 0);
    check('Danh mục báo tên bot cho mọi người', call('auth.me', {}, dev).data.catalog.telegramBot === 'dtp_task_bot');

    // ---------- 3. Kết nối Telegram từng người ----------
    check('Chưa đăng nhập không lấy được mã kết nối', errCode(call('telegram.link', {}, '')) === 'AUTH');
    const lk = call('telegram.link', {}, dev).data;
    check('Tạo link mở bot kèm mã dùng một lần', /^https:\/\/t\.me\/dtp_task_bot\?start=[a-f0-9]{10}$/.test(lk.url) && lk.code.length === 10, JSON.stringify(lk));
    check('Chưa bấm Start → chưa kết nối', call('telegram.check', {}, dev).data.telegramConnected === false);
    pressStart(555, lk.code);
    __tg.updates.push({ update_id: upd++, message: { chat: { id: 777, type: 'private' }, text: 'xin chào' } });
    pressStart(999, lk.code, 'group');
    const ck = call('telegram.check', {}, dev);
    check('Bấm Start → lưu chat_id, bật Telegram', ck.ok && ck.data.telegramConnected && ck.data.notifyTelegram &&
      String(Repo.findOne(SHEETS.USERS, (u) => u.email === 'dev2@gmail.com').telegram_chat_id) === '555', JSON.stringify(ck));
    check('Bot trả lời xác nhận cho người vừa kết nối', /Đã kết nối Telegram/.test(lastTo(555)));
    check('Tin nhắn lạ được hướng dẫn cách kết nối; nhóm chat bị bỏ qua', /Kết nối Telegram/.test(lastTo(777)) && sentTo(999).length === 0);
    check('Ghi nhớ vị trí đã đọc (không xử lý lại tin cũ)', Number(__props.TELEGRAM_OFFSET) === upd);
    pressStart(888, lk.code);
    TelegramService.poll();
    check('Mã đã dùng không dùng lại được', /hết hạn/.test(lastTo(888)) &&
      String(Repo.findOne(SHEETS.USERS, (u) => u.email === 'dev2@gmail.com').telegram_chat_id) === '555');
    const lkBa = call('telegram.link', {}, ba).data;
    const lkLead = call('telegram.link', {}, lead).data;
    __clock.offset += 16 * 60 * 1000;
    pressStart(666, lkBa.code);
    TelegramService.poll();
    check('Mã quá 15 phút hết hạn', /hết hạn/.test(lastTo(666)) && !Repo.findOne(SHEETS.USERS, (u) => u.email === 'ba2@gmail.com').telegram_chat_id);
    pressStart(666, call('telegram.link', {}, ba).data.code);
    pressStart(444, call('telegram.link', {}, lead).data.code);
    triggerHourly();
    check('Trigger mỗi giờ cũng đọc tin Start (BA, Lead đã kết nối)',
      String(Repo.findOne(SHEETS.USERS, (u) => u.email === 'ba2@gmail.com').telegram_chat_id) === '666' &&
      String(Repo.findOne(SHEETS.USERS, (u) => u.email === 'owner@gmail.com').telegram_chat_id) === '444');
    check('Trang Admin đếm số người đã kết nối', call('admin.get', {}, lead).data.telegram.connected === 3 && !!lkLead.code);
    check('Gửi tin thử', call('telegram.test', {}, dev).ok && /Tin nhắn thử/.test(lastTo(555)));
    check('Chưa kết nối mà gửi thử → lỗi', errCode(call('telegram.test', {}, ba3)) === 'VALIDATION');
    check('Chưa kết nối không bật được Telegram', errCode(call('me.update', { notifyTelegram: true }, ba3)) === 'VALIDATION');

    // ---------- 4. Thông báo tức thời theo sự kiện ----------
    const n0 = __tg.sent.length;
    const baBefore = sentTo(666).length;
    const e1 = call('tasks.create', Object.assign({ title: 'Sửa phiếu <b>lĩnh</b> thuốc' }, full), ba).data.id;
    go(e1, 'PENDING_APPROVAL', ba);
    check('Gửi duyệt → Team Lead nhận Telegram (có mã task, link)', new RegExp(e1).test(lastTo(444)) && /chờ Team Lead duyệt/.test(lastTo(444)) &&
      /Mở task/.test(lastTo(444)) && /exec/.test(lastTo(444)), lastTo(444));
    check('Nội dung được escape HTML', /&lt;b&gt;lĩnh&lt;\/b&gt;/.test(lastTo(444)));
    check('Người thao tác không nhận thông báo của chính mình', sentTo(666).length === baBefore, sentTo(666).length + ' vs ' + baBefore);
    const q1 = Repo.find(SHEETS.NOTIFY_QUEUE, (q) => q.task_id === e1 && q.event === 'APPROVAL');
    check('Ghi NotifyQueue (kênh TELEGRAM, đã gửi)', q1.length === 1 && q1[0].channel === 'TELEGRAM' && q1[0].sent_at instanceof Date && q1[0].to_email === 'owner@gmail.com');
    go(e1, 'TODO', lead, { assignee: 'dev2@gmail.com', priority: 'LOW' });
    check('Duyệt → DEV nhận "được giao task" kèm hạn', /Bạn được giao task, hạn \d{2}\/\d{2}\/\d{4}/.test(lastTo(555)), lastTo(555));
    const nAll = __tg.sent.length;
    go(e1, 'IN_PROGRESS', dev);
    check('DEV bấm Thực hiện → không gửi thông báo', __tg.sent.length === nAll);
    go(e1, 'READY_TEST', dev, { rptCode: 'PLT_01', menuPath: 'Kho → Phiếu lĩnh' });
    check('DEV upcode → BA test nhận thông báo', /chờ bạn test/.test(lastTo(666)));
    go(e1, 'TEST_FAIL', ba, { comment: 'Sai số lượng' });
    check('Kiểm tra chưa OK → DEV nhận, kèm mô tả lỗi', /Kiểm tra chưa OK/.test(lastTo(555)) && /Sai số lượng/.test(lastTo(555)));

    // Bình luận + nhắc tên
    call('me.update', { notifyEmailInstant: true }, ba3);
    const mb = __outbox.length;
    call('comments.add', { taskId: e1, body: 'Nhờ @ba3 xem giúp cột số lượng' }, dev);
    check('Bình luận → người tạo (BA) nhận Telegram', /Bình luận mới/.test(lastTo(666)) && /cột số lượng/.test(lastTo(666)));
    const m3 = lastMailTo('ba3@gmail.com');
    check('Người được @nhắc tên nhận email tức thời', __outbox.length === mb + 1 && m3 && new RegExp('\\[' + e1 + '\\]').test(m3.subject), m3 && m3.subject);
    check('NotifyQueue ghi kênh EMAIL cho email tức thời', Repo.find(SHEETS.NOTIFY_QUEUE, (q) => q.task_id === e1 && q.channel === 'EMAIL' && q.event === 'COMMENT').length === 1);

    // Chọn loại sự kiện
    const evs = call('me.update', { notifyEvents: ['ASSIGNED', 'DONE'] }, dev);
    check('Lưu loại sự kiện muốn nhận', evs.ok && evs.data.notifyEvents.join() === 'ASSIGNED,DONE' &&
      Repo.findOne(SHEETS.USERS, (u) => u.email === 'dev2@gmail.com').notify_events === 'ASSIGNED,DONE');
    const nDev2 = sentTo(555).length;
    call('comments.add', { taskId: e1, body: 'BA bổ sung ảnh' }, ba);
    check('Đã bỏ chọn Bình luận → DEV không nhận', sentTo(555).length === nDev2);
    check('Chọn tất cả → lưu trống (mặc định nhận hết)', call('me.update', { notifyEvents: NOTIFY_EVENTS.map((e) => e[0]) }, dev).ok &&
      Repo.findOne(SHEETS.USERS, (u) => u.email === 'dev2@gmail.com').notify_events === '');
    check('Bỏ chọn tất cả → NONE', call('me.update', { notifyEvents: [] }, ba3).data.notifyEvents.length === 0 &&
      Repo.findOne(SHEETS.USERS, (u) => u.email === 'ba3@gmail.com').notify_events === 'NONE');
    check('Danh sách sự kiện không hợp lệ → lỗi', errCode(call('me.update', { notifyEvents: 'ALL' }, dev)) === 'VALIDATION');

    // Tạm tắt Telegram
    call('me.update', { notifyTelegram: false }, dev);
    const nDev3 = sentTo(555).length;
    go(e1, 'IN_PROGRESS', dev);
    go(e1, 'READY_TEST', dev);
    go(e1, 'TEST_FAIL', ba, { comment: 'Vẫn sai' });
    check('Tắt Telegram → không gửi dù đã kết nối', sentTo(555).length === nDev3);
    call('me.update', { notifyTelegram: true }, dev);

    // Lỗi gửi không làm hỏng thao tác
    __tg.failChats[555] = true;
    go(e1, 'IN_PROGRESS', dev);
    go(e1, 'READY_TEST', dev);
    const tf = go(e1, 'TEST_FAIL', ba, { comment: 'Lần 3' });
    const qf = Repo.find(SHEETS.NOTIFY_QUEUE, (q) => q.task_id === e1 && q.event === 'TEST_FAIL');
    check('DEV chặn bot → thao tác vẫn thành công, ghi lỗi vào NotifyQueue', tf.ok && raw(e1).status === 'TEST_FAIL' &&
      /blocked/.test(qf[qf.length - 1].error) && !qf[qf.length - 1].sent_at, JSON.stringify(qf[qf.length - 1]));
    delete __tg.failChats[555];
    __tg.down = true;
    go(e1, 'IN_PROGRESS', dev);
    const rd = go(e1, 'READY_TEST', dev);
    check('Telegram mất kết nối → thao tác vẫn thành công', rd.ok && raw(e1).status === 'READY_TEST');
    __tg.down = false;
    go(e1, 'TEST_OK', ba);
    check('Kiểm tra OK → Team Lead nhận', /chờ Team Lead xác nhận/.test(lastTo(444)));
    go(e1, 'DONE', lead);
    check('Hoàn thành → BA và DEV cùng nhận', /hoàn thành/.test(lastTo(555)) && /hoàn thành/.test(lastTo(666)));
    check('Thao tác hàng loạt cũng gửi thông báo', (() => {
      const b1 = call('tasks.create', Object.assign({ title: 'Bulk 1' }, full), ba).data.id;
      const b2 = call('tasks.create', Object.assign({ title: 'Bulk 2' }, full), ba).data.id;
      const before = sentTo(444).length;
      const r = call('workflow.bulk', { items: [{ id: b1 }, { id: b2 }], to: 'PENDING_APPROVAL' }, ba);
      return r.ok && sentTo(444).length === before + 2;
    })());
    check('Tổng số tin Telegram đã gửi hợp lý', __tg.sent.length > n0);

    // ---------- 5. Nhắc sắp đến hạn / quá hạn ----------
    const today = toDay(new Date());
    const d1 = call('tasks.create', Object.assign({ title: 'Đến hạn hôm nay' }, full), ba).data.id;
    go(d1, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-06-01' });
    Repo.update(SHEETS.TASKS, raw(d1)._row, { due_date: parseDay(today) });
    const d2 = call('tasks.create', Object.assign({ title: 'Đã quá hạn' }, full), ba).data.id;
    go(d2, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-06-01' });
    Repo.update(SHEETS.TASKS, raw(d2)._row, { due_date: parseDay('2026-01-05') });
    const d3 = call('tasks.create', Object.assign({ title: 'Còn xa' }, full), ba).data.id;
    go(d3, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-06-01' });
    const mBefore = __outbox.length;
    const th = NotifyService.thresholdCheck({ force: true });
    const dq = (id) => Repo.find(SHEETS.NOTIFY_QUEUE, (q) => q.task_id === id && q.event === 'THRESHOLD');
    check('Đến hạn hôm nay → nhắc DEV đang giữ', dq(d1).some((q) => q.to_email === 'dev2@gmail.com' && /^DUE_SOON@/.test(q.payload) && /Đến hạn hôm nay/.test(q.payload)),
      JSON.stringify(dq(d1)));
    check('Quá hạn → nhắc DEV và Team Lead', dq(d2).some((q) => q.to_email === 'dev2@gmail.com' && /^OVERDUE@/.test(q.payload)) &&
      dq(d2).some((q) => q.to_email === 'owner@gmail.com' && /^OVERDUE@/.test(q.payload)));
    check('Hạn còn xa → không nhắc', dq(d3).length === 0);
    const devMail = lastMailTo('dev2@gmail.com');
    check('Email nhắc gom chung với vượt ngưỡng', __outbox.length > mBefore && /task cần chú ý/.test(devMail.subject) && new RegExp(d1).test(devMail.body), devMail && devMail.subject);
    check('Telegram nhắc gom thành 1 tin mỗi người', /task cần chú ý/.test(lastTo(555)) && new RegExp(d2).test(lastTo(555)) && th.telegram >= 2, JSON.stringify(th));
    const cnt = dq(d1).length + dq(d2).length;
    NotifyService.thresholdCheck({ force: true });
    check('Mỗi mốc hạn chỉ nhắc một lần', dq(d1).length + dq(d2).length === cnt);
    Repo.update(SHEETS.TASKS, raw(d1)._row, { due_date: parseDay('2026-02-02') });
    NotifyService.thresholdCheck({ force: true });
    check('Đổi hạn thì nhắc lại theo hạn mới', dq(d1).some((q) => /^OVERDUE@2026-02-02/.test(q.payload)));
    call('me.update', { notifyEvents: ['ASSIGNED'] }, ba);
    check('Bỏ chọn "Vượt ngưỡng, hạn" → không nhận email nhắc', (() => {
      const before = __outbox.filter((m) => m.to === 'ba2@gmail.com' && /Nhắc việc/.test(m.subject)).length;
      const d4 = call('tasks.create', Object.assign({ title: 'BA chờ test quá hạn' }, full), ba).data.id;
      go(d4, 'TODO', ba, { assignee: 'dev2@gmail.com', priority: 'LOW', dueDate: '2027-06-01' });
      go(d4, 'IN_PROGRESS', dev); go(d4, 'READY_TEST', dev, { rptCode: 'X', menuPath: 'Y' });
      Repo.update(SHEETS.TASKS, raw(d4)._row, { due_date: parseDay('2026-01-05') });
      NotifyService.thresholdCheck({ force: true });
      return __outbox.filter((m) => m.to === 'ba2@gmail.com' && /Nhắc việc/.test(m.subject)).length === before;
    })());
    call('me.update', { notifyEvents: NOTIFY_EVENTS.map((e) => e[0]) }, ba);

    // ---------- 6. Xuất Excel / PDF ----------
    const fx = call('tasks.create', Object.assign({ title: '=1+1 tiêu đề lạ' }, full), ba).data.id;
    const ex1 = call('export.tasks', { format: 'xlsx', filters: { quick: '' } }, ba);
    const tmpId = ex1.ok && /TMP\d+/.exec(atob(ex1.data.base64))[0];
    const tmp = tmpId && __created[tmpId];
    const sh = tmp && tmp.getSheetByName('Danh sách task');
    check('Xuất danh sách task ra Excel', ex1.ok && /^Danh sach task .*\.xlsx$/.test(ex1.data.name) &&
      ex1.data.mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && /^FILE:xlsx:TMP/.test(atob(ex1.data.base64)), JSON.stringify(ex1).slice(0, 300));
    const totalBa = call('tasks.list', { quick: '' }, ba).data.total;
    check('File có tiêu đề cột + đủ số task theo bộ lọc', sh && sh._data[2][0] === 'Mã' && sh._data.length - 3 === totalBa, sh && (sh._data.length - 3) + ' vs ' + totalBa);
    const rowFx = sh && sh._data.find((r) => r && r[0] === fx);
    check('Ô bắt đầu bằng = không thành công thức', rowFx && rowFx[1] === '=1+1 tiêu đề lạ', rowFx && rowFx[1]);
    check('File tạm được chuyển vào Thùng rác', __drive.files[tmpId].trashed === true);
    check('Xuất dùng token OAuth của chủ script', __http.some((h) => h.url.indexOf(tmpId + '/export?format=xlsx') >= 0 && h.opt.headers.Authorization === 'Bearer oauth-test-token'));
    const exDev = call('export.tasks', { format: 'xlsx', filters: { quick: '' } }, dev);
    const devSheet = __created[/TMP\d+/.exec(atob(exDev.data.base64))[0]].getSheets()[0];
    check('DEV chỉ xuất được task mình được xem', devSheet._data.length - 3 === call('tasks.list', { quick: '' }, dev).data.total);
    const exF = call('export.tasks', { format: 'xlsx', filters: { quick: '', priority: 'URGENT' } }, lead);
    const fSheet = __created[/TMP\d+/.exec(atob(exF.data.base64))[0]].getSheets()[0];
    check('Xuất theo bộ lọc đang chọn', fSheet._data.slice(3).every((r) => r[5] === 'Khẩn cấp') && fSheet._data.length > 3);
    const pdf = call('export.tasks', { format: 'pdf', filters: { quick: 'open' } }, lead);
    check('Xuất PDF (khổ A4 ngang)', pdf.ok && /\.pdf$/.test(pdf.data.name) && pdf.data.mime === 'application/pdf' &&
      __http.some((h) => /format=pdf&size=A4&portrait=false/.test(h.url)));
    check('Định dạng không hỗ trợ → lỗi', errCode(call('export.tasks', { format: 'doc' }, lead)) === 'VALIDATION');
    __exportFail = true;
    const nf = Object.keys(__created).length;
    const exErr = call('export.tasks', { format: 'xlsx', filters: {} }, lead);
    const lastTmp = 'TMP' + nf;
    check('Google lỗi khi xuất → báo lỗi, vẫn dọn file tạm', errCode(exErr) === 'INTERNAL' && __drive.files[lastTmp].trashed === true, JSON.stringify(exErr));
    __exportFail = false;

    const month = toDay(new Date()).slice(0, 7);
    check('DEV không xuất báo cáo tháng', errCode(call('export.month', { format: 'xlsx', month }, dev)) === 'FORBIDDEN');
    check('Thiếu tháng → lỗi', errCode(call('export.month', { format: 'xlsx', month: '2026-1' }, lead)) === 'VALIDATION');
    const em = call('export.month', { format: 'xlsx', month }, ba);
    const mss = em.ok && __created[/TMP\d+/.exec(atob(em.data.base64))[0]];
    const names = mss ? mss.getSheets().map((s) => s.getName()).join('|') : '';
    check('Báo cáo tháng có 5 trang', names === 'Tổng hợp|Theo đơn vị|Theo DEV|Theo BA|Nghiệm thu Outsource', names || JSON.stringify(em));
    const acc = mss && mss.getSheetByName('Nghiệm thu Outsource')._data;
    check('Nghiệm thu Outsource: task Lead xác nhận trong tháng, theo DEV', acc && acc.some((r) => r && r[1] === e1 && r[0] && r[0] !== 'dev2@gmail.com'),
      acc && JSON.stringify(acc.slice(0, 5)));
    const sum = mss && mss.getSheetByName('Tổng hợp')._data;
    check('Tổng hợp có số hoàn thành trong tháng', sum && sum.some((r) => r && /Hoàn thành/.test(r[0]) && Number(r[1]) >= 1), sum && JSON.stringify(sum.slice(0, 6)));
    check('Theo DEV có dòng cho DEV', mss && mss.getSheetByName('Theo DEV')._data.length >= 2);

    // ---------- 7. Gỡ bot ----------
    const rm = call('admin.telegram', { token: '' }, lead);
    const nAfter = __tg.sent.length;
    const g1 = call('tasks.create', Object.assign({ title: 'Sau khi gỡ bot' }, full), ba).data.id;
    go(g1, 'PENDING_APPROVAL', ba);
    check('Gỡ bot → xóa token, ngừng gửi Telegram (thao tác vẫn bình thường)', rm.ok && !rm.data.configured && !__props.TELEGRAM_BOT_TOKEN &&
      __tg.sent.length === nAfter && raw(g1).status === 'PENDING_APPROVAL');
    check('Kết nối khi chưa có bot → báo chưa cài', errCode(call('telegram.link', {}, dev)) === 'SETUP');
    check('Ngắt kết nối Telegram của tôi', call('telegram.unlink', {}, dev).data.telegramConnected === false &&
      !Repo.findOne(SHEETS.USERS, (u) => u.email === 'dev2@gmail.com').telegram_chat_id);
  } catch (e) {
    check('Bộ kiểm thử tuần 6 chạy hết không lỗi', false, String(e && e.stack || e));
  }
})();
