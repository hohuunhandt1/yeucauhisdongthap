/**
 * LoadTest.gs – thử tải trên BẢN SAO của Google Sheet (tên file phải có chữ "THU TAI").
 *  1. generate(): sinh task giả lập (mặc định 5.000) kèm StatusLog, History, Comments, NotifyQueue, Attachments
 *     với tỷ lệ giống thực tế (task cũ phần lớn đã Hoàn thành, trải đều 36 tháng). Chạy nhiều lần được (tự chạy tiếp).
 *  2. measure(): gọi đúng cổng api() như trình duyệt, đo từng thao tác ở 2 chế độ: chưa tối ưu / đã tối ưu.
 *     Kết quả ghi vào sheet KetQua_ThuTai.
 * Khi đã sinh dữ liệu, file bản sao bật chế độ THỬ TẢI: không gửi email / Telegram thật.
 */
const LoadTest = (function () {
  const TAG = 'THUTAI';
  const RESULT_SHEET = 'KetQua_ThuTai';
  const DAY = 86400000;
  const HOUR = 3600000;
  const FAKE_BA = ['ba1', 'ba2', 'ba3'].map(function (x) { return x + '.thutai@example.invalid'; });
  const FAKE_DEV = ['dev1', 'dev2', 'dev3', 'dev4', 'dev5', 'dev6'].map(function (x) { return x + '.thutai@example.invalid'; });
  const WORDS = ['Phiếu in', 'Báo cáo', 'Bảng kê', 'Phiếu chỉ định', 'Tờ điều trị', 'Phiếu lĩnh thuốc', 'Phiếu thu', 'Giấy ra viện',
    'Báo cáo BHYT', 'Sổ khám bệnh'];
  const ISSUES = ['lệch cột', 'thiếu mã thẻ BHYT', 'sai tổng tiền', 'thiếu chữ ký', 'sai font', 'thiếu chẩn đoán phụ',
    'lệch số lượng tồn', 'sai ngày ra viện', 'cập nhật theo QĐ mới', 'thêm cột ghi chú'];

  function guard_() {
    const name = Repo.spreadsheet().getName();
    if (foldText(name).indexOf('thu tai') < 0) {
      throw appError('VALIDATION', 'Chỉ chạy thử tải trên BẢN SAO có tên chứa "THU TAI" (file hiện tại: "' + name + '"). ' +
        'Hãy vào Tệp → Tạo bản sao, đặt tên ví dụ "QuanLyTask_DTP - THU TAI", rồi chạy menu trong bản sao đó.');
    }
  }

  /** Tạo số ngẫu nhiên lặp lại được (cùng hạt giống → cùng dữ liệu). */
  function rng_(seed) {
    let s = seed % 2147483647; if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }

  function ensureUsers_(now) {
    const have = {};
    Repo.all(SHEETS.USERS).forEach(function (u) { have[normEmail(u.email)] = true; });
    const rows = [];
    FAKE_BA.concat(FAKE_DEV).forEach(function (e, i) {
      if (have[e]) return;
      const isBa = i < FAKE_BA.length;
      rows.push({ email: e, name: (isBa ? 'BA thử tải ' : 'DEV thử tải ') + (isBa ? i + 1 : i - FAKE_BA.length + 1),
        role: isBa ? ROLES.BA : ROLES.DEV, status: USER_STATUS.ACTIVE, can_self_approve: 'Y', invited_by: 'thutai',
        invited_at: now, joined_at: now, notify_email: 'N' });
    });
    Repo.insertMany(SHEETS.USERS, rows);
  }

  function leadEmail_() {
    const l = Repo.all(SHEETS.USERS).filter(function (u) { return u.role === ROLES.LEAD && u.status === USER_STATUS.ACTIVE; })[0];
    if (!l) throw appError('SETUP', 'Không có Team Lead đang hoạt động trong sheet Users.');
    return normEmail(l.email);
  }

  /** Chuỗi trạng thái của một task, dừng ở trạng thái cuối `stop`. */
  function path_(r, stop) {
    const p = [['DRAFT', r() < 0.4 ? 'PENDING_APPROVAL' : 'TODO']];
    if (p[0][1] === 'PENDING_APPROVAL') {
      if (r() < 0.15) p.push(['PENDING_APPROVAL', 'NEED_INFO'], ['NEED_INFO', 'PENDING_APPROVAL']);
      p.push(['PENDING_APPROVAL', 'TODO']);
    }
    p.push(['TODO', 'IN_PROGRESS'], ['IN_PROGRESS', 'READY_TEST']);
    const fails = r() < 0.35 ? (r() < 0.3 ? 2 : 1) : 0;
    for (let k = 0; k < fails; k++) p.push(['READY_TEST', 'TEST_FAIL'], ['TEST_FAIL', 'IN_PROGRESS'], ['IN_PROGRESS', 'READY_TEST']);
    p.push(['READY_TEST', 'TEST_OK'], ['TEST_OK', 'DONE']);
    if (stop === 'DONE') return p;
    if (stop === 'DRAFT') return [];
    for (let i = 0; i < p.length; i++) if (p[i][1] === stop) return p.slice(0, i + 1);
    return p;
  }

  /** Sinh một lô task. @return số task đã sinh */
  function batch_(ctx, count) {
    const T = [], L = [], H = [], C = [], N = [], A = [];
    const r = ctx.r;
    const pickOf = function (arr) { return arr[Math.floor(r() * arr.length)]; };
    const openStatuses = ['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO', 'TODO', 'TODO', 'IN_PROGRESS', 'IN_PROGRESS', 'READY_TEST', 'TEST_FAIL', 'TEST_OK'];
    for (let n = 0; n < count; n++) {
      const no = ++ctx.no;
      const id = ctx.prefix + '-' + (String(no).length < 4 ? ('0000' + no).slice(-4) : String(no));
      // 36 tháng, mật độ tăng dần về gần hiện tại
      const ageDays = Math.floor(Math.pow(r(), 1.6) * 36 * 30);
      const created = new Date(ctx.now.getTime() - ageDays * DAY - Math.floor(r() * 8) * HOUR);
      const want = ageDays > 60 ? (r() < 0.96 ? 'DONE' : pickOf(openStatuses)) : (r() < 0.45 ? 'DONE' : pickOf(openStatuses));
      const ba = pickOf(FAKE_BA);
      const dev = pickOf(FAKE_DEV);
      const steps = path_(r, want);
      const status = steps.length ? steps[steps.length - 1][1] : 'DRAFT';
      const gaps = steps.map(function () { return (2 + r() * 70) * HOUR; });
      const total = gaps.reduce(function (s, g) { return s + g; }, 0);
      const room = (ctx.now.getTime() - created.getTime()) * 0.95;
      const scale = total > room ? room / total : 1;
      let t = created.getTime();
      const marks = {};
      let devH = 0, baH = 0, leadH = 0, reopen = 0, ret = 0;
      steps.forEach(function (s, i) {
        t += gaps[i] * scale;
        const at = new Date(t);
        const hrs = Math.round(gaps[i] * scale / HOUR * 0.3 * 100) / 100;
        if (s[0] === 'IN_PROGRESS' || s[0] === 'TODO' || s[0] === 'TEST_FAIL') devH += hrs;
        if (s[0] === 'READY_TEST') baH += hrs;
        if (s[0] === 'PENDING_APPROVAL' || s[0] === 'TEST_OK') leadH += hrs;
        if (s[1] === 'TEST_FAIL') reopen++;
        if (s[1] === 'NEED_INFO') ret++;
        marks[s[1]] = marks[s[1]] || at;
        if (s[1] === 'READY_TEST') marks.devDone = at;
        const by = ['PENDING_APPROVAL', 'TEST_OK'].indexOf(s[0]) >= 0 && s[1] !== 'NEED_INFO' ? ctx.lead
          : (['TODO', 'IN_PROGRESS', 'TEST_FAIL'].indexOf(s[0]) >= 0 ? dev : ba);
        L.push({ id: 'S' + id.replace(/\W/g, '') + 'x' + i, task_id: id, from_status: s[0], to_status: s[1], by: by, at: at,
          actor_role: by === ctx.lead ? ROLES.LEAD : (by === dev ? ROLES.DEV : ROLES.BA), assignee_at_time: dev,
          duration_in_from_hours: s[0] === 'DRAFT' ? 0 : hrs, note: '' });
        H.push({ id: 'H' + id.replace(/\W/g, '') + 's' + i, task_id: id, field: 'status', old_value: s[0], new_value: s[1], by: by, at: at });
        N.push({ id: 'N' + id.replace(/\W/g, '') + 'n' + i, to_email: by === dev ? ba : dev, channel: 'TELEGRAM', event: s[1],
          task_id: id, payload: 'Thử tải', created_at: at, sent_at: at, retry: 0, error: '' });
        if (s[1] === 'TEST_FAIL') {
          C.push({ id: 'C' + id.replace(/\W/g, '') + 'f' + i, task_id: id, author: ba, created_at: at,
            body: 'Kiểm tra chưa OK: ' + pickOf(ISSUES), kind: 'TEST_FAIL', is_deleted: 'N' });
        }
      });
      const approved = marks.TODO || '';
      const due = approved ? toDay(new Date(approved.getTime() + (3 + Math.floor(r() * 10)) * DAY)) : '';
      const title = 'Thử tải: ' + pickOf(WORDS) + ' ' + pickOf(ISSUES) + ' (' + no + ')';
      T.push({
        id: id, title: title, description: 'Tình huống phát sinh:\n' + title + '.\n\nMong muốn:\nSửa đúng mẫu quy định.',
        type: pickOf(TASK_TYPES)[0], module: pickOf(TASK_MODULES), unit_codes: pickOf(ctx.units), priority: pickOf(PRIORITIES)[0],
        status: status, reporter: ba, assignee: approved ? dev : '', tester: ba, approval_mode: approved ? (marks.PENDING_APPROVAL ? 'LEAD' : 'SELF') : '',
        approver: approved ? (marks.PENDING_APPROVAL ? ctx.lead : ba) : '', return_reason: ret ? 'Bổ sung mẫu cũ' : '', return_count: ret,
        reopen_count: reopen, menu_path: marks.devDone ? 'Menu → ' + pickOf(WORDS) : '', rpt_code: marks.devDone ? 'RPT_' + no : '',
        due_date: due ? parseDay(due) : '', labels: TAG, created_at: created, submitted_at: marks.PENDING_APPROVAL || approved,
        approved_at: approved, started_at: marks.IN_PROGRESS || '', dev_done_at: marks.devDone || '', test_ok_at: marks.TEST_OK || '',
        confirmed_at: marks.DONE || '', confirmed_by: marks.DONE ? ctx.lead : '', dev_hours: Math.round(devH * 100) / 100,
        ba_test_hours: Math.round(baH * 100) / 100, lead_wait_hours: Math.round(leadH * 100) / 100,
        total_hours: Math.round((devH + baH + leadH) * 100) / 100, updated_at: new Date(t), updated_by: ba,
        version: steps.length + 2, is_deleted: 'N',
      });
      H.push({ id: 'H' + id.replace(/\W/g, '') + 'c', task_id: id, field: '_created', old_value: '', new_value: title, by: ba, at: created });
      if (approved) {
        ['assignee', 'priority', 'due_date'].forEach(function (f, k) {
          H.push({ id: 'H' + id.replace(/\W/g, '') + 'a' + k, task_id: id, field: f, old_value: '', new_value: f === 'assignee' ? dev : '', by: ba, at: approved });
        });
      }
      const nc = Math.floor(r() * 3);
      for (let k = 0; k < nc; k++) {
        C.push({ id: 'C' + id.replace(/\W/g, '') + 'c' + k, task_id: id, author: k % 2 ? dev : ba, created_at: new Date(created.getTime() + (k + 1) * HOUR),
          body: 'Trao đổi thử tải số ' + (k + 1), kind: 'COMMENT', is_deleted: 'N' });
      }
      if (r() < 0.3) {
        A.push({ id: 'F' + id.replace(/\W/g, ''), task_id: id, drive_file_id: '', name: 'Ảnh lỗi ' + no, mime: 'text/uri-list',
          url: 'https://example.invalid/anh-' + no, by: ba, at: created, is_deleted: 'N' });
      }
    }
    [[SHEETS.TASKS, T], [SHEETS.STATUS_LOG, L], [SHEETS.HISTORY, H], [SHEETS.COMMENTS, C], [SHEETS.NOTIFY_QUEUE, N], [SHEETS.ATTACHMENTS, A]]
      .forEach(function (x) { Repo.insertMany(x[0], x[1]); });
    return count;
  }

  /**
   * Sinh dữ liệu tới khi đủ `target` task thử tải hoặc hết ~4,5 phút (chạy lại menu để làm tiếp).
   * @return {{ created, total, target, done }}
   */
  function generate(opt) {
    guard_();
    opt = opt || {};
    const props = PropertiesService.getScriptProperties();
    props.setProperty('LOADTEST_MODE', 'Y');
    if (opt.target) props.setProperty('LOADTEST_TARGET', String(opt.target));
    const target = Number(props.getProperty('LOADTEST_TARGET')) || 5000;
    const started = Date.now();
    const budget = opt.budgetMs || 270000;
    const now = opt.now || new Date();
    ensureUsers_(now);
    const prefix = String(getConfig('TASK_PREFIX') || 'DTP').trim().toUpperCase();
    const re = new RegExp('^' + prefix + '-(\\d+)$');
    let maxNo = getConfigNumber('LAST_TASK_NO') || 0;
    let have = 0;
    Repo.all(SHEETS.TASKS).forEach(function (t) {
      const m = re.exec(String(t.id).toUpperCase());
      if (m) maxNo = Math.max(maxNo, Number(m[1]));
      if (String(t.labels || '') === TAG) have++;
    });
    const units = Repo.all(SHEETS.UNITS).map(function (u) { return String(u.code); }).filter(function (c) { return c; });
    const ctx = { r: rng_(maxNo + 7), no: maxNo, prefix: prefix, now: now, lead: leadEmail_(), units: units.length ? units : ['BVDKT'] };
    let created = 0;
    const size = opt.batch || 500;
    while (have + created < target && (created === 0 || Date.now() - started < budget)) {
      created += batch_(ctx, Math.min(size, target - have - created));
    }
    return { created: created, total: have + created, target: target, done: have + created >= target };
  }

  function counts_() {
    const n = function (name) { return Math.max(0, Repo.sheet(name).getLastRow() - 1); };
    return { tasks: n(SHEETS.TASKS), logs: n(SHEETS.STATUS_LOG), history: n(SHEETS.HISTORY), notify: n(SHEETS.NOTIFY_QUEUE),
      comments: n(SHEETS.COMMENTS) };
  }

  function session_(email) {
    const token = randomToken();
    const now = new Date();
    Repo.withLock(function () {
      Repo.insert(SHEETS.SESSIONS, { token_hash: hashSecret('session:' + token), email: email, created_at: now,
        expires_at: addDays(now, 1), last_seen_at: now, user_agent: 'thu-tai', revoked: 'N' });
    });
    return token;
  }

  /**
   * Đo từng thao tác qua api(): 2 lần mỗi chế độ, lấy trung bình. @return {{ rows, counts }}
   */
  function measure(opt) {
    guard_();
    opt = opt || {};
    PropertiesService.getScriptProperties().setProperty('LOADTEST_MODE', 'Y');
    const started = Date.now();
    const budget = opt.budgetMs || 300000;
    const runs = opt.runs || 2;
    const lead = leadEmail_();
    const tasks = Repo.all(SHEETS.TASKS).filter(function (t) { return !isYes(t.is_deleted); });
    const done = tasks.filter(function (t) { return t.status === 'DONE'; });
    const oldDone = done.sort(function (a, b) { return (Number(b.reopen_count) || 0) - (Number(a.reopen_count) || 0); })[0];
    const openTask = tasks.filter(function (t) { return t.status === 'IN_PROGRESS'; })[0] || tasks[tasks.length - 1];
    const todoBy = {};
    tasks.forEach(function (t) { if (t.status === 'TODO' && t.assignee) (todoBy[normEmail(t.assignee)] = todoBy[normEmail(t.assignee)] || []).push(String(t.id)); });
    const devEmail = Object.keys(todoBy).sort(function (a, b) { return todoBy[b].length - todoBy[a].length; })[0];
    const todo = devEmail ? todoBy[devEmail].slice() : [];
    const leadTok = session_(lead);
    const devTok = devEmail ? session_(devEmail) : '';
    const month = Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd').slice(0, 7);

    const ops = [
      ['Mở app / tải danh mục (auth.me)', function () { return { action: 'auth.me', token: leadTok }; }],
      ['Danh sách task – Đang mở', function () { return { action: 'tasks.list', payload: { quick: 'open' }, token: leadTok }; }],
      ['Danh sách – Tất cả, sắp theo hạn', function () { return { action: 'tasks.list', payload: { quick: '', sort: 'due_asc' }, token: leadTok }; }],
      ['Tìm kiếm chữ ("phieu in lech cot")', function () { return { action: 'tasks.list', payload: { quick: '', text: 'phieu in lech cot' }, token: leadTok }; }],
      ['Chi tiết task cũ nhiều nhật ký', function () { return oldDone ? { action: 'tasks.get', payload: { id: String(oldDone.id) }, token: leadTok } : null; }],
      ['Chi tiết task đang làm', function () { return openTask ? { action: 'tasks.get', payload: { id: String(openTask.id) }, token: leadTok } : null; }],
      ['Board Kanban', function () { return { action: 'tasks.board', payload: {}, token: leadTok }; }],
      ['Dashboard', function () { return { action: 'report.dashboard', payload: {}, token: leadTok }; }],
      ['Báo cáo thời gian (tháng này)', function () { return { action: 'report.time', payload: { month: month }, token: leadTok }; }],
      ['Danh sách ngay sau khi có người sửa task (nạp lại bộ nhớ đệm)', function () {
        Repo.snapInvalidate(SHEETS.TASKS);
        return { action: 'tasks.list', payload: { quick: 'open' }, token: leadTok };
      }, { cold: true }],
      ['DEV bấm Thực hiện (ghi dữ liệu)', function () { const id = todo.shift(); return id ? { action: 'workflow.transition', payload: { id: id, to: 'IN_PROGRESS' }, token: devTok } : null; }, { write: true }],
      ['Thêm bình luận (ghi dữ liệu)', function () { return openTask ? { action: 'comments.add', payload: { taskId: String(openTask.id), body: 'Bình luận thử tải' }, token: leadTok } : null; }, { write: true }],
    ];
    const modes = [{ key: 'before', opt: { memo: false, finder: false, snap: false } }, { key: 'after', opt: { memo: true, finder: true, snap: true } }];
    api(JSON.stringify({ action: 'auth.me', token: leadTok })); // làm nóng bộ nhớ đệm phiên / cấu hình
    const rows = [];
    ops.forEach(function (op) {
      const row = { name: op[0], before: null, after: null, note: '' };
      modes.forEach(function (m) {
        if (Date.now() - started > budget) { row.note = 'Hết thời gian đo (chạy lại menu để đo tiếp)'; return; }
        Repo.options(m.opt);
        const flags = op[2] || {};
        // Thao tác đọc: gọi 1 lần không tính giờ để bộ nhớ đệm có sẵn như khi app đang được dùng.
        if (m.key === 'after' && !flags.write && !flags.cold) { const w = op[1](); if (w) api(JSON.stringify(w)); }
        let sum = 0, okRuns = 0;
        for (let i = 0; i < runs; i++) {
          const req = op[1]();
          if (!req) { row.note = 'Không có dữ liệu phù hợp để đo'; break; }
          const t0 = Date.now();
          const res = JSON.parse(api(JSON.stringify(req)));
          const ms = Date.now() - t0;
          if (!res.ok) { row.note = 'Lỗi: ' + res.error.message; break; }
          sum += ms; okRuns++;
        }
        if (okRuns) row[m.key] = sum / okRuns / 1000;
      });
      rows.push(row);
    });
    Repo.options({ memo: true, finder: true, snap: true });
    // Trigger mỗi giờ (chạy nền – không ai phải chờ, chỉ cần dưới giới hạn 6 phút)
    if (Date.now() - started < budget) {
      const t0 = Date.now();
      try { NotifyService.thresholdCheck({ force: true }); rows.push({ name: 'Trigger nhắc việc mỗi giờ (chạy nền)', before: null, after: (Date.now() - t0) / 1000, note: 'Không ai phải chờ; giới hạn 6 phút' }); }
      catch (e) { rows.push({ name: 'Trigger nhắc việc mỗi giờ (chạy nền)', before: null, after: null, note: 'Lỗi: ' + e.message }); }
    }
    const counts = counts_();
    writeResults_(rows, counts);
    return { rows: rows, counts: counts };
  }

  function writeResults_(rows, counts) {
    const ss = Repo.spreadsheet();
    let sh = ss.getSheetByName(RESULT_SHEET);
    const head = ['Lần đo', 'Thời điểm', 'Số task', 'StatusLog', 'History', 'NotifyQueue', 'Thao tác', 'Chưa tối ưu (giây)',
      'Đã tối ưu (giây)', 'Người dùng chờ ước tính (giây) = đã tối ưu + 0,8 mạng', 'Đạt ≤ 5 giây?', 'Ghi chú'];
    if (!sh) {
      sh = ss.insertSheet(RESULT_SHEET);
      sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    let run = 1;
    if (sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (v) { run = Math.max(run, (Number(v[0]) || 0) + 1); });
    }
    const when = new Date();
    const r2 = function (x) { return x === null ? '' : Math.round(x * 100) / 100; };
    const values = rows.map(function (r) {
      const bg = /chạy nền/.test(r.name);
      const est = r.after === null ? '' : (bg ? '' : r2(r.after + 0.8));
      const pass = r.after === null ? '' : (bg ? (r.after < 300 ? 'Đạt' : 'Không đạt') : (r.after + 0.8 <= 5 ? 'Đạt' : 'Không đạt'));
      return [run, when, counts.tasks, counts.logs, counts.history, counts.notify, r.name, r2(r.before), r2(r.after), est, pass, r.note];
    });
    Repo.writeRows(sh, values.map(function (v) { return v.map(function (x) { return typeof x === 'string' ? Repo.toCell(x) : x; }); }));
  }

  return { generate: generate, measure: measure, TAG: TAG, RESULT_SHEET: RESULT_SHEET };
})();

/** Đang ở chế độ thử tải (bản sao) → không gửi email / Telegram thật. */
function isLoadTestMode() {
  try { return PropertiesService.getScriptProperties().getProperty('LOADTEST_MODE') === 'Y'; } catch (e) { return false; }
}

function menuLoadGenerate() {
  requireAllScopes_();
  const ui = SpreadsheetApp.getUi();
  try {
    if (foldText(Repo.spreadsheet().getName()).indexOf('thu tai') < 0) {
      ui.alert('Chỉ chạy trên bản sao', 'Hãy vào Tệp → Tạo bản sao, đặt tên có chữ "THU TAI" (ví dụ "QuanLyTask_DTP - THU TAI"), mở bản sao rồi chạy lại menu này.', ui.ButtonSet.OK);
      return;
    }
    const cur = Number(PropertiesService.getScriptProperties().getProperty('LOADTEST_TARGET')) || 0;
    let target = cur;
    if (!cur) {
      const p = ui.prompt('Sinh dữ liệu thử tải', 'Muốn có tổng cộng bao nhiêu task giả lập? (1000–20000, mặc định 5000)\n' +
        'Từ lúc này bản sao KHÔNG gửi email / Telegram thật.', ui.ButtonSet.OK_CANCEL);
      if (p.getSelectedButton() !== ui.Button.OK) return;
      target = Math.min(20000, Math.max(1000, Number(p.getResponseText()) || 5000));
    }
    const r = LoadTest.generate({ target: target });
    ui.alert(r.done ? 'Đã sinh đủ dữ liệu' : 'Chưa xong – hãy chạy lại menu này',
      'Lần này sinh ' + r.created + ' task. Tổng: ' + r.total + ' / ' + r.target + ' task thử tải.\n' +
      (r.done ? 'Tiếp theo: Thử tải → 2. Đo tốc độ.' : 'Apps Script giới hạn 6 phút mỗi lần chạy, nên mình chia làm nhiều lượt.'), ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Lỗi', String(e.message || e), ui.ButtonSet.OK);
  }
}

function menuLoadMeasure() {
  requireAllScopes_();
  const ui = SpreadsheetApp.getUi();
  try {
    const r = LoadTest.measure({});
    const f = function (x) { return x === null ? '—' : String(Math.round(x * 10) / 10).replace('.', ',') + 's'; };
    const lines = r.rows.map(function (x) { return '• ' + x.name + ': ' + f(x.before) + ' → ' + f(x.after) + (x.note ? ' (' + x.note + ')' : ''); });
    ui.alert('Kết quả đo (' + r.counts.tasks + ' task, ' + r.counts.logs + ' dòng StatusLog, ' + r.counts.history + ' History)',
      'Chưa tối ưu → Đã tối ưu (thời gian xử lý trên server; người dùng chờ thêm khoảng 0,5–1 giây đường truyền):\n\n' +
      lines.join('\n') + '\n\nChi tiết trong sheet ' + LoadTest.RESULT_SHEET + '.', ui.ButtonSet.OK);
    const sh = Repo.spreadsheet().getSheetByName(LoadTest.RESULT_SHEET);
    if (sh) sh.activate();
  } catch (e) {
    ui.alert('Lỗi', String(e.message || e), ui.ButtonSet.OK);
  }
}
