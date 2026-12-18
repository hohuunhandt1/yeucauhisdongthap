/**
 * Migration.gs – chuyển task CÒN MỞ từ file Excel cũ sang app (mục 7.1 kế hoạch).
 *
 * Quy trình (chạy từ menu Google Sheet của app, chỉ Team Lead):
 *   1. Upload file Excel lên Drive → mở bằng Google Sheets → Lưu dưới dạng Google Trang tính.
 *      Dán link/ID file đó vào Config MIGRATION_SOURCE_ID.
 *   2. Menu "Chuyển dữ liệu cũ → 1. Tạo sheet rà soát": tạo sheet RaSoat_Migration và MapNguoi NGAY TRONG FILE CŨ
 *      (BA vốn đã có quyền file cũ nên rà soát được mà không cần quyền vào Sheet dữ liệu của app).
 *   3. BA đánh dấu cột "Chuyển? (Y/N)", sửa "Mã đơn vị" nếu sai; Team Lead điền email trong MapNguoi.
 *   4. Menu "2. Chuyển các dòng đã chọn": tạo task, ghi kết quả từng dòng + sheet DoiSoat_Migration.
 *      Chạy lại được nhiều lần: dòng đã có kết quả (mã task) sẽ bỏ qua.
 *
 * Phần xử lý dữ liệu (_core) là hàm thuần, nhận mảng 2 chiều – kiểm thử được ngoài Google.
 */
const Migration = (function () {
  const SOURCE_SHEETS = ['Tiếp nhận yêu cầu', 'Xử lý yêu cầu', 'Đang xử lý'];
  const DONE_SHEET = 'Hoàn thành';
  const REVIEW = 'RaSoat_Migration';
  const PEOPLE = 'MapNguoi';
  const RECON = 'DoiSoat_Migration';
  const REVIEW_COLS = ['Khóa', 'Sheet gốc', 'Dòng', 'Trùng với', 'Tiêu đề', 'Đơn vị (gốc)', 'Mã đơn vị',
    'Trạng thái cũ', 'Trạng thái mới dự kiến', 'Người tạo (cũ)', 'Người thực hiện (cũ)', 'Ngày tạo',
    'Chuyển? (Y/N)', 'Người rà soát', 'Ghi chú rà soát', 'Cảnh báo', 'Kết quả'];
  const PEOPLE_COLS = ['Tên trong Excel', 'Email', 'Vai trò trong Excel', 'Số dòng'];
  const DAY = 24 * 3600 * 1000;

  /** Tên cột (đã bỏ dấu) → trường. */
  const HEADER_MAP = {
    title: ['noi dung'], detail: ['chi tiet'], priority: ['uu tien'], unit: ['don vi'], status: ['trang thai'],
    creator: ['nguoi tao'], created: ['ngay tao'], assignee: ['nguoi thuc hien'],
    doneAt: ['ngay ht', 'ngay hoan thanh'], note: ['ghi chu'], image: ['hinh kem theo'], rpt: ['rpt code'],
  };

  /** Trạng thái cũ (đã bỏ dấu) → trạng thái mới khi CÓ người thực hiện. null = đã xong, không chuyển. */
  const STATUS_MAP = {
    '': 'NEW', 'moi tao yeu cau': 'NEW',
    'dang thuc hien': 'IN_PROGRESS', 'cho upcode': 'IN_PROGRESS',
    'da xong cho test': 'READY_TEST', 'da thuc hien xong': 'READY_TEST',
    'kiem tra chua ok': 'TEST_FAIL',
    'da kiem tra ok': null, 'doi task': null,
  };
  const STATUS_RANK = { DRAFT: 0, TODO: 1, IN_PROGRESS: 2, READY_TEST: 3, TEST_FAIL: 4 };

  function key_(s) { return foldText(s).replace(/\s+/g, ' ').trim(); }
  function cell_(v) { return v === null || v === undefined ? '' : (v instanceof Date ? v : String(v).replace(/^'/, '').trim()); }

  /** Vị trí cột theo tiêu đề. Sheet "Tiếp nhận yêu cầu" để trống tiêu đề cột người thực hiện → lấy cột trống ngay sau "Ngày tạo". */
  function columns_(header) {
    const h = header.map(function (x) { return key_(x); });
    const idx = {};
    Object.keys(HEADER_MAP).forEach(function (f) {
      const i = h.findIndex(function (x) { return HEADER_MAP[f].indexOf(x) >= 0; });
      if (i >= 0) idx[f] = i;
    });
    if (idx.assignee === undefined && idx.created !== undefined && h[idx.created + 1] === '') idx.assignee = idx.created + 1;
    return idx;
  }

  /** Ngày trong Excel: ô Date, số serial, chuỗi dd/MM/yyyy (có thể có ' ở đầu hoặc chữ phía sau). '' nếu không hợp lệ. */
  function legacyDate_(v, now) {
    let d = null;
    if (v instanceof Date) d = v;
    else if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v).trim())) {
      d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * DAY + 5 * 3600 * 1000);
    } else {
      const s = String(v || '').replace(/^'/, '').trim();
      let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
      if (m) d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 5, 0, 0));
      m = !d && /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
      if (m) d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 5, 0, 0));
    }
    if (!d || isNaN(d.getTime())) return '';
    const y = d.getUTCFullYear();
    const maxYear = (now || new Date()).getUTCFullYear() + 1;
    return y >= 2015 && y <= maxYear ? d : '';
  }

  /** Bảng tra đơn vị: mọi cách viết (mã, tên đầy đủ, tên ngắn, alias) → mã. */
  function unitLookup_(units) {
    const m = {};
    units.forEach(function (u) {
      const code = String(u.code);
      [code, u.full_name, u.short_name].concat(String(u.aliases || '').split(';')).forEach(function (n) {
        const k = key_(n);
        if (k) m[k] = code;
      });
    });
    return m;
  }

  function mapUnits_(raw, lookup) {
    const parts = String(raw || '').split(/[,;\n\r]+/).map(function (p) { return p.trim(); }).filter(function (p) { return p; });
    const codes = [];
    const unknown = [];
    parts.forEach(function (p) {
      const c = lookup[key_(p)];
      if (c) { if (codes.indexOf(c) < 0) codes.push(c); } else unknown.push(p);
    });
    return { codes: codes, unknown: unknown };
  }

  /** Trạng thái mới theo trạng thái cũ + có DEV hay không (bảng ở mục 7.1). */
  function newStatus_(mapped, hasDev) {
    if (!hasDev) return 'DRAFT';
    return mapped === 'NEW' ? 'TODO' : mapped;
  }

  /**
   * Lập danh sách ứng viên từ dữ liệu các sheet.
   * @param {Object} sheets { 'Tên sheet': [[header...], [row...], ...] } – gồm 3 sheet nguồn + sheet Hoàn thành
   * @param {Object[]} units dòng sheet Units
   * @param {Object} people { 'khóa tên': email }
   * @param {Date} now
   * @param {number} months số tháng "gần đây" (mặc định chuyển = Y)
   */
  function buildCandidates(sheets, units, people, now, months) {
    const lookup = unitLookup_(units);
    const recentSince = now.getTime() - (months || 6) * 30.44 * DAY;
    const stats = { scanned: 0, closed: 0, doneDup: 0, merged: 0, candidates: 0 };

    const doneKeys = {};
    const done = sheets[DONE_SHEET] || [];
    if (done.length) {
      const c = columns_(done[0]);
      done.slice(1).forEach(function (r) {
        const title = key_(r[c.title]);
        if (title) doneKeys[title + '|' + mapUnits_(r[c.unit], lookup).codes.sort().join(',')] = true;
      });
    }

    const groups = {};
    const order = [];
    SOURCE_SHEETS.forEach(function (name) {
      const data = sheets[name] || [];
      if (!data.length) return;
      const c = columns_(data[0]);
      for (let i = 1; i < data.length; i++) {
        const r = data[i];
        const title = String(cell_(r[c.title]) || '').replace(/\s+/g, ' ').trim();
        if (!title) continue;
        stats.scanned++;
        const oldStatus = String(cell_(r[c.status]) || '');
        const sk = key_(oldStatus);
        let mapped = Object.prototype.hasOwnProperty.call(STATUS_MAP, sk) ? STATUS_MAP[sk] : 'NEW';
        if (mapped === null) { stats.closed++; continue; }
        const units = mapUnits_(r[c.unit], lookup);
        const dupKey = key_(title) + '|' + units.codes.slice().sort().join(',');
        if (doneKeys[dupKey]) { stats.doneDup++; continue; }
        const creator = String(cell_(r[c.creator]) || '');
        const devName = c.assignee !== undefined ? String(cell_(r[c.assignee]) || '') : '';
        const created = legacyDate_(r[c.created], now);
        const devEmail = people[key_(devName)] || '';
        const warnings = [];
        if (units.unknown.length) warnings.push('Đơn vị chưa map: ' + units.unknown.join(', ').slice(0, 120));
        if (!units.codes.length && !units.unknown.length) warnings.push('Không có đơn vị');
        if (!Object.prototype.hasOwnProperty.call(STATUS_MAP, sk)) warnings.push('Trạng thái lạ "' + oldStatus + '" → coi như mới tạo');
        if (devName && !devEmail) warnings.push('Chưa map email DEV "' + devName + '"');
        if (creator && !people[key_(creator)]) warnings.push('Chưa map email người tạo "' + creator + '"');
        if (!created) warnings.push('Không đọc được ngày tạo');
        const cand = {
          key: name + '!' + (i + 1), sheet: name, row: i + 1, title: title, unitRaw: String(cell_(r[c.unit]) || ''),
          unitCodes: units.codes, oldStatus: oldStatus, mapped: mapped, upcode: sk === 'cho upcode',
          newStatus: newStatus_(mapped, !!devEmail), creator: creator, devName: devName, created: created,
          move: created && created.getTime() >= recentSince ? 'Y' : 'N', warnings: warnings, dups: [],
        };
        if (groups[dupKey]) {
          stats.merged++;
          const g = groups[dupKey];
          // Giữ dòng có trạng thái tiến xa hơn; bằng nhau thì giữ dòng tạo sau.
          const better = STATUS_RANK[newStatus_(cand.mapped, true)] - STATUS_RANK[newStatus_(g.mapped, true)] ||
            ((cand.created ? cand.created.getTime() : 0) - (g.created ? g.created.getTime() : 0));
          if (better > 0) { cand.dups = g.dups.concat([g.key]); groups[dupKey] = cand; order[order.indexOf(g)] = cand; }
          else g.dups.push(cand.key);
        } else {
          groups[dupKey] = cand;
          order.push(cand);
        }
      }
    });
    stats.candidates = order.length;
    return { candidates: order, stats: stats };
  }

  /** Tách ghi chú dạng "dd/MM/yyyy: …" thành nhiều đoạn có ngày. */
  function splitNotes(text, now) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const out = [];
    let cur = null;
    lines.forEach(function (line) {
      const m = /^\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*:?\s*(.*)$/.exec(line);
      if (m) {
        if (cur && cur.body.trim()) out.push(cur);
        cur = { at: legacyDate_(m[1], now), body: m[2] };
      } else {
        if (!cur) cur = { at: '', body: '' };
        cur.body += (cur.body ? '\n' : '') + line;
      }
    });
    if (cur && cur.body.trim()) out.push(cur);
    return out.map(function (c) { return { at: c.at, body: c.body.trim().slice(0, 5000) }; });
  }

  function urls_(text) {
    return (String(text || '').match(/https?:\/\/[^\s"'<>]+/g) || []).filter(function (u, i, a) { return a.indexOf(u) === i; });
  }

  function guessType_(title) {
    const t = key_(title);
    if (t.indexOf('bang ke') >= 0) return 'LIST';
    if (t.indexOf('bao cao') >= 0 || t.indexOf('thong ke') >= 0) return 'REPORT';
    if (t.indexOf('benh an') >= 0 || t.indexOf('emr') >= 0) return 'EMR';
    if (t.indexOf('phieu') >= 0 || t.indexOf('don thuoc') >= 0 || t.indexOf('giay') >= 0) return 'PRINT';
    return 'OTHER';
  }

  function guessPriority_(v) {
    const p = key_(v);
    if (!p) return 'MEDIUM';
    if (p.indexOf('khan') >= 0 || p.indexOf('gap') >= 0) return 'URGENT';
    if (p.indexOf('cao') >= 0 || p === 'uu tien' || p === 'x' || p === 'co') return 'HIGH';
    if (p.indexOf('thap') >= 0) return 'LOW';
    return 'MEDIUM';
  }

  /**
   * Dựng dữ liệu task từ một dòng nguồn. Trả về { task, comments[], attachments[], warnings[] } (chưa ghi).
   * @param {Object} ctx { lead, people {khóa tên: email}, users {email: user}, unitCodes[], now }
   */
  function buildTask(rowArr, header, review, ctx) {
    const c = columns_(header);
    const get = function (f) { return c[f] === undefined ? '' : cell_(rowArr[c[f]]); };
    const now = ctx.now;
    const warnings = [];
    const notes = [];

    const creatorName = String(get('creator') || '');
    let reporter = ctx.people[key_(creatorName)] || '';
    const ru = ctx.users[reporter];
    if (!ru || ru.status !== USER_STATUS.ACTIVE) {
      if (creatorName) notes.push('Người tạo trong Excel: ' + creatorName + (reporter ? ' (' + reporter + ' chưa hoạt động)' : ''));
      reporter = ctx.lead;
    }

    const devName = String(get('assignee') || '');
    let assignee = ctx.people[key_(devName)] || '';
    const du = ctx.users[assignee];
    if (assignee && (!du || du.role !== ROLES.DEV || du.status !== USER_STATUS.ACTIVE)) {
      warnings.push('Email "' + assignee + '" của DEV "' + devName + '" chưa là DEV đang hoạt động');
      assignee = '';
    }
    if (devName && !assignee) notes.push('Người thực hiện trong Excel: ' + devName + ' (chưa giao lại trong app)');

    const sk = key_(get('status'));
    const mapped = Object.prototype.hasOwnProperty.call(STATUS_MAP, sk) && STATUS_MAP[sk] !== null ? STATUS_MAP[sk] : 'NEW';
    const status = newStatus_(mapped, !!assignee);
    if (sk === 'cho upcode') notes.push('Trạng thái trong Excel: Chờ upcode. DEV upcode lên site chính xong thì bấm "Đã xong & upcode".');
    if (status === 'DRAFT' && mapped !== 'NEW') notes.push('Trạng thái trong Excel: ' + get('status') + ' – chưa có DEV nên chuyển về Nháp.');

    // Mã đơn vị: ưu tiên cột người rà soát sửa trong sheet RaSoat_Migration.
    const units = String(review.unitCodes || '').split(/[,;\s]+/).map(function (x) { return x.trim().toUpperCase(); })
      .filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    const badUnits = units.filter(function (u) { return ctx.unitCodes.indexOf(u) < 0; });
    if (badUnits.length) warnings.push('Bỏ mã đơn vị không có trong Units: ' + badUnits.join(', '));
    const unitCodes = units.filter(function (u) { return ctx.unitCodes.indexOf(u) >= 0; });

    const created = legacyDate_(get('created'), now) || now;
    if (!legacyDate_(get('created'), now)) notes.push('Ngày tạo trong Excel không hợp lệ ("' + String(get('created')) + '"), lấy ngày chuyển dữ liệu.');

    const title = String(get('title')).replace(/\s+/g, ' ').trim().slice(0, 300);
    const approved = status !== 'DRAFT';
    const task = {
      title: title, description: String(get('detail') || '').replace(/\r/g, '').slice(0, 20000),
      type: guessType_(title), module: '', unit_codes: unitCodes.join(','), priority: guessPriority_(get('priority')),
      status: status, reporter: reporter, assignee: assignee, tester: reporter,
      approval_mode: approved ? 'SELF' : '', approver: approved ? reporter : '', return_reason: '', return_count: 0,
      reopen_count: status === 'TEST_FAIL' ? 1 : 0, rpt_code: String(get('rpt') || '').slice(0, 300), menu_path: '',
      created_at: created, submitted_at: approved ? created : '', approved_at: approved ? created : '',
      updated_at: now, updated_by: ctx.lead, version: 1, is_deleted: 'N',
      dev_hours: 0, ba_test_hours: 0, lead_wait_hours: 0, total_hours: 0,
      legacy_ref: [review.key].concat(review.dups || []).join(' ; '),
    };

    const comments = [];
    if (notes.length) comments.push({ at: now, body: notes.join('\n') });
    splitNotes(get('note'), now).forEach(function (n) { comments.push({ at: n.at || created, body: n.body }); });
    const doneText = get('doneAt');
    if (doneText && !(doneText instanceof Date) && !/^\d{5}(\.\d+)?$/.test(String(doneText))) {
      comments.push({ at: created, body: 'Ngày HT / ghi chú trong Excel: ' + String(doneText).slice(0, 2000) });
    }
    const imageText = String(get('image') || '');
    const links = urls_(imageText);
    const leftover = imageText.replace(/https?:\/\/[^\s"'<>]+/g, '').trim();
    if (leftover) comments.push({ at: created, body: 'Hình kèm theo (Excel): ' + leftover.slice(0, 2000) });
    const attachments = links.slice(0, 20).map(function (u) { return { url: u.slice(0, 1000), name: linkName_(u) }; });
    return { task: task, comments: comments, attachments: attachments, warnings: warnings };
  }

  function linkName_(u) {
    const m = /^https?:\/\/([^/]+)/.exec(u);
    const host = m ? m[1] : 'link';
    if (/docs\.google\.com\/spreadsheets/.test(u)) return 'Google Sheet (' + host + ')';
    if (/docs\.google\.com\/document/.test(u)) return 'Google Doc (' + host + ')';
    if (/drive\.google\.com/.test(u)) return 'File Drive (' + host + ')';
    return 'Liên kết ' + host;
  }

  // =================== Phần chạy trên Google ===================

  function sourceId_() {
    const raw = String(getConfig('MIGRATION_SOURCE_ID') || '').trim();
    const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(raw);
    const id = m ? m[1] : raw;
    if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) {
      throw appError('SETUP', 'Chưa có file dữ liệu cũ. Upload file Excel lên Drive → mở bằng Google Sheets → Tệp → Lưu dưới dạng Google Trang tính, ' +
        'rồi dán link file đó vào dòng MIGRATION_SOURCE_ID trong sheet Config (hoặc trang Admin).');
    }
    return id;
  }

  function openSource_() {
    try {
      return SpreadsheetApp.openById(sourceId_());
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw appError('SETUP', 'Không mở được file dữ liệu cũ (MIGRATION_SOURCE_ID). Kiểm tra link và quyền truy cập: ' + e.message);
    }
  }

  function readSheet_(ss, name) {
    const sh = ss.getSheetByName(name);
    if (!sh) return [];
    const lr = sh.getLastRow();
    const lc = sh.getLastColumn();
    return lr && lc ? sh.getRange(1, 1, lr, lc).getValues() : [];
  }

  function readTable_(sh) {
    const lr = sh.getLastRow();
    const lc = sh.getLastColumn();
    if (lr < 2 || !lc) return [];
    const vals = sh.getRange(1, 1, lr, lc).getValues();
    const h = vals[0].map(function (x) { return String(x).trim(); });
    return vals.slice(1).map(function (r, i) {
      const o = { _row: i + 2 };
      h.forEach(function (k, j) { if (k) o[k] = r[j]; });
      return o;
    });
  }

  function requireOwnerLead_() {
    const email = normEmail(Session.getEffectiveUser().getEmail());
    const u = UserService.findByEmail(email);
    if (!u || u.role !== ROLES.LEAD) throw appError('FORBIDDEN', 'Chỉ Team Lead (chủ file) chạy được chức năng chuyển dữ liệu.');
    return u;
  }

  /** Đọc MapNguoi: khóa tên → email. */
  function peopleMap_(ss) {
    const m = {};
    const sh = ss.getSheetByName(PEOPLE);
    if (!sh) return m;
    readTable_(sh).forEach(function (r) {
      const k = key_(r[PEOPLE_COLS[0]]);
      const e = normEmail(r[PEOPLE_COLS[1]]);
      if (k && e) m[k] = e;
    });
    return m;
  }

  /** Bước 1: tạo/ghi đè sheet RaSoat_Migration + bổ sung MapNguoi trong file cũ. */
  function buildReview() {
    requireOwnerLead_();
    const src = openSource_();
    const sheets = {};
    SOURCE_SHEETS.concat([DONE_SHEET]).forEach(function (n) { sheets[n] = readSheet_(src, n); });
    const missing = SOURCE_SHEETS.filter(function (n) { return !sheets[n].length; });
    if (missing.length === SOURCE_SHEETS.length) throw appError('SETUP', 'File cũ không có sheet nào trong: ' + SOURCE_SHEETS.join(', '));

    // MapNguoi: thêm tên mới, tự điền email nếu tên trùng với thành viên trong app (không ghi đè email đã nhập).
    let pSh = src.getSheetByName(PEOPLE);
    if (!pSh) { pSh = src.insertSheet(PEOPLE); pSh.getRange(1, 1, 1, PEOPLE_COLS.length).setValues([PEOPLE_COLS]); }
    const existing = readTable_(pSh);
    const have = {};
    existing.forEach(function (r) { have[key_(r[PEOPLE_COLS[0]])] = r; });
    const users = Repo.all(SHEETS.USERS).filter(function (u) { return u.status === USER_STATUS.ACTIVE || u.status === USER_STATUS.INVITED; });
    const people = peopleMap_(src);
    const counts = {};
    const now = new Date();
    const first = buildCandidates(sheets, Repo.all(SHEETS.UNITS), people, now, getConfigNumber('MIGRATION_RECENT_MONTHS') || 6);
    first.candidates.forEach(function (c) {
      [[c.creator, 'Người tạo'], [c.devName, 'Người thực hiện']].forEach(function (p) {
        const k = key_(p[0]);
        if (!k) return;
        counts[k] = counts[k] || { name: p[0], role: {}, n: 0 };
        counts[k].n++;
        counts[k].role[p[1]] = true;
      });
    });
    const newRows = [];
    Object.keys(counts).forEach(function (k) {
      if (have[k]) return;
      const hits = users.filter(function (u) { const n = key_(u.name); return n === k || n.slice(-(k.length + 1)) === ' ' + k; });
      newRows.push([counts[k].name, hits.length === 1 ? normEmail(hits[0].email) : '', Object.keys(counts[k].role).join(', '), counts[k].n]);
    });
    if (newRows.length) pSh.getRange(pSh.getLastRow() + 1, 1, newRows.length, PEOPLE_COLS.length).setValues(newRows);

    // Tính lại với MapNguoi mới nhất.
    const res = buildCandidates(sheets, Repo.all(SHEETS.UNITS), peopleMap_(src), now, getConfigNumber('MIGRATION_RECENT_MONTHS') || 6);

    // Giữ lại lựa chọn / ghi chú / kết quả đã có nếu tạo lại sheet rà soát.
    let rSh = src.getSheetByName(REVIEW);
    const prev = {};
    if (rSh) readTable_(rSh).forEach(function (r) { prev[String(r['Khóa'])] = r; });
    else rSh = src.insertSheet(REVIEW);
    rSh.clear();
    const out = res.candidates.map(function (c) {
      const p = prev[c.key] || {};
      return [c.key, c.sheet, c.row, c.dups.join(' ; '), c.title, c.unitRaw, p['Mã đơn vị'] !== undefined && p['Mã đơn vị'] !== '' ? String(p['Mã đơn vị']) : c.unitCodes.join(','),
        c.oldStatus, c.newStatus, c.creator, c.devName, c.created ? Utilities.formatDate(c.created, APP.TZ, 'dd/MM/yyyy') : '',
        p['Chuyển? (Y/N)'] ? String(p['Chuyển? (Y/N)']).toUpperCase() : c.move, p['Người rà soát'] || '', p['Ghi chú rà soát'] || '',
        c.warnings.join('; '), p['Kết quả'] || ''];
    });
    rSh.getRange(1, 1, 1, REVIEW_COLS.length).setValues([REVIEW_COLS]).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    if (out.length) {
      // Ghi dạng văn bản để Sheets không tự đổi "1/2" thành ngày.
      rSh.getRange(2, 1, out.length, REVIEW_COLS.length).setNumberFormat('@').setValues(out);
      const bg = out.map(function (r) {
        const color = r[12] === 'Y' ? null : '#fef9c3';
        return REVIEW_COLS.map(function () { return color; });
      });
      rSh.getRange(2, 1, out.length, REVIEW_COLS.length).setBackgrounds(bg);
    }
    rSh.setFrozenRows(1);
    const yes = out.filter(function (r) { return r[12] === 'Y'; }).length;
    const s = res.stats;
    return [
      'Đã tạo sheet "' + REVIEW + '" trong file dữ liệu cũ.',
      'Số dòng có tiêu đề ở 3 sheet: ' + s.scanned,
      'Bỏ qua: ' + s.closed + ' dòng đã xong/đổi task, ' + s.doneDup + ' dòng trùng sheet Hoàn thành, gộp ' + s.merged + ' dòng trùng nhau.',
      'Ứng viên: ' + s.candidates + ' (mặc định Chuyển = Y: ' + yes + '; dòng tô vàng = N).',
      newRows.length ? 'Đã thêm ' + newRows.length + ' tên vào sheet "' + PEOPLE + '" – hãy điền email còn trống.' : 'Sheet "' + PEOPLE + '" không có tên mới.',
      'Tiếp theo: BA rà soát cột "Chuyển? (Y/N)" và "Mã đơn vị", rồi chạy bước 2.',
    ];
  }

  /** Bước 2: tạo task cho các dòng Chuyển = Y chưa có kết quả. */
  function migrateSelected() {
    const leadUser = requireOwnerLead_();
    const lead = normEmail(leadUser.email);
    const started = Date.now();
    const src = openSource_();
    const rSh = src.getSheetByName(REVIEW);
    if (!rSh) throw appError('SETUP', 'Chưa có sheet "' + REVIEW + '". Hãy chạy bước 1 trước.');
    const review = readTable_(rSh);
    const resultCol = REVIEW_COLS.indexOf('Kết quả') + 1;
    const people = peopleMap_(src);
    const users = {};
    Repo.all(SHEETS.USERS).forEach(function (u) { users[normEmail(u.email)] = u; });
    const unitCodes = Repo.all(SHEETS.UNITS).map(function (u) { return String(u.code); });
    const sources = {};
    SOURCE_SHEETS.forEach(function (n) { sources[n] = readSheet_(src, n); });

    return Repo.withLock(function () {
      const now = new Date();
      const already = {};
      Repo.all(SHEETS.TASKS).forEach(function (t) {
        String(t.legacy_ref || '').split(' ; ').forEach(function (k) { if (k) already[k] = String(t.id); });
      });
      let nextNo = TaskService._i.nextId();
      const prefix = nextNo.replace(/-\d+$/, '');
      let seq = Number(nextNo.replace(/^.*-/, ''));
      const id_ = function () { const n = String(seq++); return prefix + '-' + (n.length < 4 ? ('0000' + n).slice(-4) : n); };
      const uid = function (p) { return p + Utilities.getUuid().replace(/-/g, '').slice(0, 12); };

      const rows = { tasks: [], comments: [], attach: [], logs: [], hist: [] };
      const results = []; // [row, text]
      const summary = { selected: 0, created: 0, skipped: 0, failed: 0, byStatus: {}, errors: [], warnings: [] };
      let timedOut = false;
      review.forEach(function (r) {
        if (String(r['Chuyển? (Y/N)']).trim().toUpperCase() !== 'Y') return;
        summary.selected++;
        const key = String(r['Khóa']);
        if (String(r['Kết quả'] || '').trim() && !/^LỖI/.test(String(r['Kết quả']))) { summary.skipped++; return; }
        if (already[key]) { summary.skipped++; results.push([r._row, already[key]]); return; }
        if (Date.now() - started > 270000) { timedOut = true; return; }
        try {
          const data = sources[String(r['Sheet gốc'])];
          const rowNo = Number(r['Dòng']);
          if (!data || !data[rowNo - 1]) throw new Error('Không tìm thấy dòng gốc ' + key);
          const b = buildTask(data[rowNo - 1], data[0], {
            key: key, dups: String(r['Trùng với'] || '').split(' ; ').filter(function (x) { return x; }), unitCodes: r['Mã đơn vị'],
          }, { lead: lead, people: people, users: users, unitCodes: unitCodes, now: now });
          const id = id_();
          const t = Object.assign({ id: id }, b.task);
          rows.tasks.push(t);
          rows.hist.push({ id: uid('H'), task_id: id, field: '_migrated', old_value: '', new_value: t.legacy_ref, by: lead, at: now });
          rows.logs.push({ id: uid('S'), task_id: id, from_status: 'MIGRATED', to_status: t.status, by: lead, at: now,
            actor_role: ROLES.LEAD, assignee_at_time: t.assignee, duration_in_from_hours: 0, note: 'MIGRATION' });
          b.comments.forEach(function (c) {
            rows.comments.push({ id: uid('C'), task_id: id, author: lead, created_at: c.at, body: c.body, kind: 'LEGACY', is_deleted: 'N' });
          });
          b.attachments.forEach(function (a) {
            rows.attach.push({ id: uid('F'), task_id: id, drive_file_id: '', name: a.name, mime: 'text/uri-list', url: a.url, by: lead, at: now, is_deleted: 'N' });
          });
          summary.created++;
          summary.byStatus[t.status] = (summary.byStatus[t.status] || 0) + 1;
          if (b.warnings.length) summary.warnings.push(id + ' (' + key + '): ' + b.warnings.join('; '));
          results.push([r._row, id + (b.warnings.length ? ' – ' + b.warnings.join('; ') : '')]);
        } catch (e) {
          summary.failed++;
          summary.errors.push(key + ': ' + e.message);
          results.push([r._row, 'LỖI: ' + e.message]);
        }
      });

      Repo.insertMany(SHEETS.TASKS, rows.tasks);
      Repo.insertMany(SHEETS.HISTORY, rows.hist);
      Repo.insertMany(SHEETS.STATUS_LOG, rows.logs);
      Repo.insertMany(SHEETS.COMMENTS, rows.comments);
      Repo.insertMany(SHEETS.ATTACHMENTS, rows.attach);
      results.forEach(function (x) { rSh.getRange(x[0], resultCol).setValue(x[1]); });
      writeRecon_(src, review.length, summary, now);

      const lines = [
        'Ứng viên trong sheet rà soát: ' + review.length,
        'Được chọn chuyển (Y): ' + summary.selected,
        'Tạo mới lần này: ' + summary.created + ' task' + (summary.created ? ' (' + Object.keys(summary.byStatus).map(function (k) { return k + ': ' + summary.byStatus[k]; }).join(', ') + ')' : ''),
        'Đã chuyển từ trước (bỏ qua): ' + summary.skipped,
        'Lỗi: ' + summary.failed,
      ];
      if (timedOut) lines.push('CHƯA XONG: hết thời gian một lượt chạy. Hãy chạy lại bước 2 để chuyển tiếp các dòng còn lại.');
      lines.push('Chi tiết ở cột "Kết quả" và sheet "' + RECON + '" trong file dữ liệu cũ.');
      return lines;
    });
  }

  /**
   * Xóa các task đã chuyển từ Excel để chuyển lại. Chỉ xóa task CHƯA ai thao tác sau khi chuyển
   * (không đổi trạng thái, không bình luận mới, không tải file, không sửa trường nào);
   * task đã có thao tác được giữ lại và liệt kê. apply = false: chỉ đếm, không xóa.
   */
  function undoMigration(opts) {
    opts = opts || {};
    requireOwnerLead_();
    const run = function () {
      const legacy = Repo.all(SHEETS.TASKS).filter(function (t) { return String(t.legacy_ref || '').trim(); });
      const ids = {};
      legacy.forEach(function (t) { ids[String(t.id)] = true; });
      const touched = {};
      const mark = function (id) { if (ids[id]) touched[id] = true; };
      const logs = Repo.all(SHEETS.STATUS_LOG);
      const comments = Repo.all(SHEETS.COMMENTS);
      const attach = Repo.all(SHEETS.ATTACHMENTS);
      const hist = Repo.all(SHEETS.HISTORY);
      logs.forEach(function (r) { if (String(r.from_status) !== 'MIGRATED') mark(String(r.task_id)); });
      comments.forEach(function (r) { if (String(r.kind) !== 'LEGACY') mark(String(r.task_id)); });
      attach.forEach(function (r) { if (String(r.drive_file_id || '')) mark(String(r.task_id)); });
      hist.forEach(function (r) { if (String(r.field) !== '_migrated') mark(String(r.task_id)); });
      const removable = legacy.filter(function (t) { return !touched[String(t.id)]; });
      const kept = legacy.filter(function (t) { return touched[String(t.id)]; });
      const res = { total: legacy.length, removed: 0, kept: kept.map(function (t) { return String(t.id); }), removable: removable.length, sourceCleared: 0 };
      if (!opts.apply || !removable.length) return res;

      const del = {};
      removable.forEach(function (t) { del[String(t.id)] = true; });
      const byTask = function (rows) { return rows.filter(function (r) { return del[String(r.task_id)]; }).map(function (r) { return r._row; }); };
      Repo.removeRows(SHEETS.STATUS_LOG, byTask(logs));
      Repo.removeRows(SHEETS.COMMENTS, byTask(comments));
      Repo.removeRows(SHEETS.ATTACHMENTS, byTask(attach));
      Repo.removeRows(SHEETS.HISTORY, byTask(hist));
      Repo.removeRows(SHEETS.NOTIFY_QUEUE, byTask(Repo.all(SHEETS.NOTIFY_QUEUE)));
      res.removed = Repo.removeRows(SHEETS.TASKS, removable.map(function (t) { return t._row; }));
      return res;
    };
    const res = opts.apply ? Repo.withLock(run) : run();

    // Xóa cột "Kết quả" của các dòng tương ứng trong sheet rà soát để bước 2 chuyển lại được.
    if (opts.apply && res.removed) {
      try {
        const rSh = openSource_().getSheetByName(REVIEW);
        if (rSh) {
          const resultCol = REVIEW_COLS.indexOf('Kết quả') + 1;
          const keptSet = {};
          res.kept.forEach(function (id) { keptSet[id] = true; });
          readTable_(rSh).forEach(function (r) {
            const m = /^([A-Za-z0-9]+-\d+)/.exec(String(r['Kết quả'] || ''));
            if (m && !keptSet[m[1]]) { rSh.getRange(r._row, resultCol).setValue(''); res.sourceCleared++; }
          });
        }
      } catch (e) {
        res.sourceError = e.message;
      }
    }
    return res;
  }

  function writeRecon_(src, total, s, now) {
    let sh = src.getSheetByName(RECON);
    if (!sh) sh = src.insertSheet(RECON);
    sh.clear();
    const rows = [
      ['Báo cáo đối soát chuyển dữ liệu', Utilities.formatDate(now, APP.TZ, 'dd/MM/yyyy HH:mm')],
      ['Ứng viên trong sheet rà soát', total],
      ['Được chọn chuyển (Y)', s.selected],
      ['Tạo mới lần chạy này', s.created],
      ['Đã chuyển từ trước', s.skipped],
      ['Lỗi', s.failed],
      ['', ''],
      ['Trạng thái mới', 'Số task tạo lần này'],
    ];
    Object.keys(s.byStatus).forEach(function (k) { rows.push([k, s.byStatus[k]]); });
    rows.push(['', '']);
    rows.push(['Cảnh báo / lỗi', '']);
    s.errors.concat(s.warnings).slice(0, 500).forEach(function (e) { rows.push([e, '']); });
    sh.getRange(1, 1, rows.length, 2).setValues(rows);
  }

  return {
    buildReview: buildReview, migrateSelected: migrateSelected, undoMigration: undoMigration,
    _core: { columns: columns_, legacyDate: legacyDate_, buildCandidates: buildCandidates, buildTask: buildTask,
      splitNotes: splitNotes, mapUnits: mapUnits_, unitLookup: unitLookup_, REVIEW_COLS: REVIEW_COLS },
  };
})();
