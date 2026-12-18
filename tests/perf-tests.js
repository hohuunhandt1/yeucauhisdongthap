/**
 * perf-tests.js – kiểm thử phần tối ưu tốc độ và thử tải:
 *  1. Mỗi lệnh API đọc mỗi sheet 1 lần (memo), vẫn đúng sau khi ghi.
 *  2. Chi tiết task đọc nhật ký bằng TextFinder cho kết quả giống đọc cả sheet.
 *  3. Ghi nhiều dòng vượt lưới sheet; xóa nhiều dòng rải rác; lưu trữ task cũ; dọn nhật ký; mã task không bị dùng lại.
 *  4. Bộ thử tải: chặn chạy trên file chính, sinh dữ liệu, đo, không gửi email thật.
 * Chạy cuối cùng (sinh nhiều dữ liệu giả).
 */
(function () {
  'use strict';
  const results = window.__testResults || (window.__testResults = []);
  function check(name, cond, detail) { results.push({ name: '[Tốc độ] ' + name, ok: !!cond, detail: cond ? '' : (detail || '') }); }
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
    return call('auth.verifyOtp', { email, code: m[1], ua: 'test' }).data.token;
  }
  const errCode = (r) => (r.error && r.error.code) || 'OK';
  const ss = Repo.spreadsheet();
  /** Đếm số lần đọc toàn bộ sheet (mọi sheet) trong khi chạy fn. */
  function countFullReads(fn) {
    let n = 0;
    const restore = ss.getSheets().map((sh) => {
      const orig = sh.getRange;
      sh.getRange = function (r, c, nr, nc) { if (r === 2 && c === 1 && nr === sh.getLastRow() - 1 && nr > 1) n++; return orig(r, c, nr, nc); };
      return () => { sh.getRange = orig; };
    });
    try { fn(); } finally { restore.forEach((f) => f()); }
    return n;
  }

  try {
    __mailQuota = 1000;
    __clock.offset += 2 * 3600 * 1000;
    setup();
    const lead = login('owner@gmail.com');
    const ba = login('ba2@gmail.com');
    const full = { description: 'Tình huống: ...\nMong muốn: ...', type: 'PRINT', unitCodes: ['BVDKT'], module: 'Khác' };
    const tid = call('tasks.create', Object.assign({ title: 'Task đo tốc độ' }, full), ba).data.id;
    call('comments.add', { taskId: tid, body: 'Bình luận 1' }, ba);
    call('workflow.transition', { id: tid, to: 'TODO', assignee: 'dev2@gmail.com', priority: 'HIGH', dueDate: '2027-06-01' }, ba);

    // ---------- 1. Memo ----------
    const reads = {};
    ['tasks.get', 'report.dashboard', 'tasks.board', 'auth.me'].forEach((a) => {
      const p = a === 'tasks.get' ? { id: tid } : {};
      Repo.options({ memo: false });
      const off = countFullReads(() => call(a, p, lead));
      Repo.options({ memo: true });
      const on = countFullReads(() => call(a, p, lead));
      reads[a] = off + '→' + on;
    });
    check('Bộ nhớ đệm giảm số lần đọc sheet mỗi lệnh (' + JSON.stringify(reads) + ')',
      Object.keys(reads).every((a) => { const x = reads[a].split('→').map(Number); return x[1] <= x[0]; }) &&
      Object.keys(reads).some((a) => { const x = reads[a].split('→').map(Number); return x[1] < x[0]; }), JSON.stringify(reads));
    const before = call('tasks.get', { id: tid }, lead).data.version;
    const tr = call('tasks.update', { id: tid, labels: 'memo-test' }, ba);
    check('Sau khi ghi, cùng lệnh vẫn trả dữ liệu mới', tr.ok && tr.data.labels === 'memo-test' && tr.data.version === before + 1, JSON.stringify(tr).slice(0, 200));
    check('Ngoài lệnh API (trigger, menu) không dùng bộ nhớ đệm', (() => {
      const a = Repo.all(SHEETS.TASKS)[0];
      a.title = 'SỬA TẠM';
      return Repo.all(SHEETS.TASKS)[0].title !== 'SỬA TẠM';
    })());

    // ---------- 2. TextFinder ----------
    Repo.options({ finder: false });
    const d1 = call('tasks.get', { id: tid }, lead).data;
    Repo.options({ finder: true, finderMinRows: 0 });
    const fc = window.__finderCalls || 0;
    const d2 = call('tasks.get', { id: tid }, lead).data;
    check('Chi tiết task đọc nhật ký bằng TextFinder', (window.__finderCalls || 0) > fc);
    check('TextFinder cho kết quả giống đọc cả sheet (dòng thời gian, bình luận, lịch sử)',
      JSON.stringify(d1.timeline) === JSON.stringify(d2.timeline) && JSON.stringify(d1.comments) === JSON.stringify(d2.comments) &&
      JSON.stringify(d1.history) === JSON.stringify(d2.history) && d2.timeline.length >= 1 && d2.comments.length >= 1,
      JSON.stringify([d1.timeline.length, d2.timeline.length, d1.history.length, d2.history.length]));
    const mv = call('workflow.transition', { id: tid, to: 'IN_PROGRESS' }, login('dev2@gmail.com'));
    check('Chuyển trạng thái dùng nhật ký đọc bằng TextFinder', mv.ok && call('tasks.get', { id: tid }, lead).data.timeline.length === d2.timeline.length + 1);
    check('Mã gần giống (DTP-0001 vs DTP-00011) không bị lẫn', Repo.findBy(SHEETS.STATUS_LOG, 'task_id', tid).every((l) => l.task_id === tid));
    Repo.options({ finderMinRows: 2000 });

    // ---------- 3. Ghi / xóa nhiều dòng ----------
    const many = [];
    for (let i = 0; i < 1200; i++) many.push({ at: new Date(Date.now() - 200 * 86400000), level: 'ERROR', action: 'thu', user: '', message: i % 2 ? '=1+' + i : 'dòng ' + i, stack: '' });
    let okMany = true;
    try { Repo.insertMany(SHEETS.LOGS, many); } catch (e) { okMany = String(e.message); }
    check('Ghi 1.200 dòng một lần vượt lưới 1.000 dòng của sheet', okMany === true && Repo.all(SHEETS.LOGS).length >= 1200, okMany);
    const logs = Repo.all(SHEETS.LOGS);
    const keepBefore = logs.filter((l) => l.action !== 'thu').length;
    const del = logs.filter((l) => l.action === 'thu' && Number(String(l.message).replace(/\D/g, '')) % 3 !== 0).map((l) => l._row);
    Repo.removeRows(SHEETS.LOGS, del);
    const after = Repo.all(SHEETS.LOGS);
    check('Xóa nhiều dòng rải rác: còn đúng các dòng giữ lại', after.length === logs.length - del.length &&
      after.filter((l) => l.action !== 'thu').length === keepBefore, after.length + ' vs ' + (logs.length - del.length));
    check('Ghi lại không biến chữ "=..." thành công thức', after.every((l) => String(l.message).indexOf('#FORMULA') < 0) &&
      after.some((l) => /^=1\+/.test(String(l.message))));

    // ---------- 4. Dọn nhật ký ----------
    const cl0 = ArchiveService.cleanup({});
    check('Xem trước dọn nhật ký: đếm Logs cũ hơn 90 ngày', cl0.logs >= 400 && !cl0.applied, JSON.stringify(cl0));
    const cl1 = ArchiveService.cleanup({ apply: true });
    check('Dọn nhật ký: xóa Logs cũ', cl1.applied && Repo.all(SHEETS.LOGS).every((l) => l.action !== 'thu'), JSON.stringify(cl1));

    // ---------- 5. Bộ thử tải ----------
    const gErr = (() => { try { LoadTest.generate({ target: 10 }); return 'OK'; } catch (e) { return e.code; } })();
    check('Thử tải bị chặn trên file chính (tên không có THU TAI)', gErr === 'VALIDATION' && !__props.LOADTEST_MODE);
    const realName = ss.getName;
    ss.getName = () => 'QuanLyTask_DTP - THU TAI';
    const nTasks0 = Repo.all(SHEETS.TASKS).length;
    const g1 = LoadTest.generate({ target: 300, batch: 100, budgetMs: 1 });
    check('Sinh dữ liệu theo lượt (hết giờ thì dừng, chạy lại làm tiếp)', g1.created === 100 && !g1.done, JSON.stringify(g1));
    const g2 = LoadTest.generate({ batch: 100 });
    const tasks = Repo.all(SHEETS.TASKS).filter((t) => t.labels === 'THUTAI');
    check('Chạy lại sinh tiếp tới đủ 300 task', g2.done && g2.total === 300 && tasks.length === 300 && Repo.all(SHEETS.TASKS).length === nTasks0 + 300, JSON.stringify(g2));
    const done = tasks.filter((t) => t.status === 'DONE');
    check('Dữ liệu giống thực tế: phần lớn đã Hoàn thành, có task đang mở', done.length > 150 && tasks.some((t) => t.status === 'TODO') && tasks.some((t) => t.status === 'IN_PROGRESS'),
      done.length + ' DONE');
    const logsOf = (id) => Repo.findBy(SHEETS.STATUS_LOG, 'task_id', id);
    const sample = done[0];
    const sl = logsOf(sample.id);
    check('Mỗi task có chuỗi StatusLog hợp lệ, kết thúc ở trạng thái hiện tại', sl.length >= 5 && sl[0].from_status === 'DRAFT' && sl[sl.length - 1].to_status === 'DONE' &&
      sl.every((l, i) => !i || sl[i - 1].to_status === l.from_status));
    check('Thời gian các bước tăng dần, không vượt hiện tại', sl.every((l, i) => (!i || l.at >= sl[i - 1].at) && l.at.getTime() <= Date.now() + 60000));
    const mails = __outbox.length;
    check('Bản sao thử tải không gửi email thật', __props.LOADTEST_MODE === 'Y' && (sendMail_('x@example.invalid', 'a', 'b', 'c'), __outbox.length === mails));
    const leadView = call('tasks.get', { id: sample.id }, lead);
    check('App mở được task giả lập', leadView.ok && leadView.data.timeline.length === sl.length);

    // ---------- Bộ nhớ đệm sheet Tasks (CacheService) ----------
    const tasksSheet = ss.getSheetByName(SHEETS.TASKS);
    const tasksReads = (fn) => {
      const orig = tasksSheet.getRange; let n = 0;
      tasksSheet.getRange = function (r, c, nr, nc) { if (r === 2 && nr > 1) n++; return orig(r, c, nr, nc); };
      try { fn(); } finally { tasksSheet.getRange = orig; }
      return n;
    };
    const q1 = { quick: '', sort: 'due_asc', pageSize: 100 };
    let L1, L2;
    tasksReads(() => { L1 = call('tasks.list', q1, lead).data; });
    const reads2 = tasksReads(() => { L2 = call('tasks.list', q1, lead).data; });
    check('Lần mở sau lấy Tasks từ bộ nhớ đệm, không đọc lại sheet', reads2 === 0 && (window.__gzipCalls || 0) > 0, 'reads=' + reads2);
    check('Dữ liệu từ bộ nhớ đệm giống hệt đọc sheet (kể cả ngày giờ)', JSON.stringify(L1) === JSON.stringify(L2) && L1.items.length === 100);
    check('Cột ngày từ bộ nhớ đệm vẫn là kiểu Date', Repo.all(SHEETS.TASKS)[0].created_at instanceof Date);
    const tgt = L2.items.find((t) => t.status !== 'DONE');
    const upd = call('tasks.update', { id: tgt.id, title: 'Đổi tên sau bộ nhớ đệm', version: tgt.version }, lead);
    const L3 = call('tasks.list', q1, lead).data;
    check('Sửa task qua app → lần mở sau thấy ngay dữ liệu mới', upd.ok && L3.items.find((t) => t.id === tgt.id).title === 'Đổi tên sau bộ nhớ đệm', JSON.stringify(upd).slice(0, 200));
    const r0 = Repo.all(SHEETS.TASKS).find((t) => t.id === tgt.id)._row;
    const titleCol = Repo.headers(tasksSheet).indexOf('title');
    tasksSheet._data[r0 - 1][titleCol] = 'Sửa tay trên sheet';
    check('Sửa tay trên sheet: trước khi onEdit chạy vẫn là bản lưu', call('tasks.list', q1, lead).data.items.find((t) => t.id === tgt.id).title === 'Đổi tên sau bộ nhớ đệm');
    onEdit({ range: tasksSheet.getRange(r0, titleCol + 1) });
    check('Sửa tay trên sheet → onEdit làm mới bộ nhớ đệm', call('tasks.list', q1, lead).data.items.find((t) => t.id === tgt.id).title === 'Sửa tay trên sheet');
    tasksSheet.appendRow(Repo.headers(tasksSheet).map((k) => (k === 'id' ? 'DTP-9999' : k === 'title' ? 'Thêm ngoài app' : k === 'status' ? 'TODO' : k === 'reporter' ? 'owner@gmail.com' : '')));
    check('Sheet thêm dòng ngoài app → không dùng bản lưu cũ', call('tasks.list', { quick: '', text: 'Thêm ngoài app' }, lead).data.total === 1);
    Repo.removeRows(SHEETS.TASKS, [tasksSheet.getLastRow()]);
    Repo.options({ snap: false });
    const L4 = call('tasks.list', q1, lead);
    Repo.options({ snap: true });
    check('Có / không bộ nhớ đệm cho kết quả giống nhau', JSON.stringify(L4) === JSON.stringify(call('tasks.list', q1, lead)));

    const m = LoadTest.measure({ runs: 1 });
    const bad = m.rows.filter((r) => /Lỗi/.test(r.note) || (r.after === null && !/Không có dữ liệu/.test(r.note)));
    check('Đo đủ các thao tác ở 2 chế độ, không lỗi', m.rows.length >= 11 && !bad.length && m.rows.filter((r) => r.before !== null).length >= 10,
      JSON.stringify(bad.length ? bad : m.rows.map((r) => r.name + ':' + r.before + '/' + r.after)));
    const rs = ss.getSheetByName('KetQua_ThuTai');
    check('Ghi kết quả vào sheet KetQua_ThuTai', rs && rs.getLastRow() === 1 + m.rows.length && rs._data[1][2] === m.counts.tasks);
    check('Sau khi đo, tối ưu được bật lại', Repo.options().memo === true && Repo.options().finder === true);
    LoadTest.measure({ runs: 1 });
    check('Đo lần 2 ghi thêm, đánh số lần đo', rs._data[rs.getLastRow() - 1][0] === 2);

    // ---------- 6. Lưu trữ ----------
    const maxNo = Math.max(...Repo.all(SHEETS.TASKS).map((t) => Number(/-(\d+)$/.exec(t.id)[1])));
    const prev = ArchiveService.archive({});
    check('Xem trước lưu trữ: chỉ task Hoàn thành quá 12 tháng', prev.tasks > 50 && !prev.applied && prev.rows[SHEETS.STATUS_LOG] > prev.tasks * 4, JSON.stringify(prev));
    const openIds = Repo.all(SHEETS.TASKS).filter((t) => t.status !== 'DONE').map((t) => t.id);
    const openLogs = openIds.reduce((s, id) => s + logsOf(id).length, 0);
    const nAll = Repo.all(SHEETS.TASKS).length;
    const nLogs = Repo.all(SHEETS.STATUS_LOG).length;
    const ar = ArchiveService.archive({ apply: true });
    const book = __created[getConfig('ARCHIVE_FILE_ID')];
    check('Lưu trữ: chuyển task + nhật ký sang file lưu trữ', ar.applied && book && book.getSheetByName(SHEETS.TASKS).getLastRow() - 1 === ar.tasks &&
      book.getSheetByName(SHEETS.STATUS_LOG).getLastRow() - 1 === ar.rows[SHEETS.STATUS_LOG] &&
      book.getSheetByName(SHEETS.TASKS)._data[0][0] === 'id', JSON.stringify(ar));
    check('File chính bớt đúng số dòng', Repo.all(SHEETS.TASKS).length === nAll - ar.tasks && Repo.all(SHEETS.STATUS_LOG).length === nLogs - ar.rows[SHEETS.STATUS_LOG]);
    check('Task đang mở và nhật ký của chúng giữ nguyên', openIds.every((id) => !!Repo.findOne(SHEETS.TASKS, (t) => t.id === id)) &&
      openIds.reduce((s, id) => s + logsOf(id).length, 0) === openLogs);
    check('Task đã lưu trữ không còn trong app', errCode(call('tasks.get', { id: prev.sampleIds[0] }, lead)) === 'NOT_FOUND');
    check('Không có task Hoàn thành cũ hơn mốc còn sót', ArchiveService.archive({}).tasks === 0);
    const nid = call('tasks.create', { title: 'Sau lưu trữ' }, ba).data.id;
    check('Mã task mới không trùng mã đã lưu trữ', Number(/-(\d+)$/.exec(nid)[1]) === maxNo + 1 && getConfigNumber('LAST_TASK_NO') === maxNo, nid + ' vs ' + maxNo);
    const ar2Before = book.getSheetByName(SHEETS.TASKS).getLastRow();
    Repo.update(SHEETS.TASKS, Repo.findOne(SHEETS.TASKS, (t) => t.status === 'DONE')._row, { confirmed_at: new Date(Date.now() - 500 * 86400000) });
    const ar2 = ArchiveService.archive({ apply: true });
    check('Lưu trữ lần sau ghi tiếp vào cùng file', ar2.tasks === 1 && book.getSheetByName(SHEETS.TASKS).getLastRow() === ar2Before + 1);
    const nq = ArchiveService.cleanup({});
    check('Dọn NotifyQueue cũ (giữ nhắc ngưỡng của task còn mở)', nq.notify > 0, JSON.stringify(nq));
    ArchiveService.cleanup({ apply: true });
    check('Sau khi dọn app vẫn chạy bình thường', call('tasks.list', { quick: 'open' }, lead).ok && call('report.dashboard', {}, lead).ok && call('tasks.board', {}, lead).ok);

    ss.getName = realName;
    delete __props.LOADTEST_MODE;
    delete __props.LOADTEST_TARGET;
  } catch (e) {
    check('Bộ kiểm thử tốc độ chạy hết không lỗi', false, String(e && e.stack || e));
  }
})();
