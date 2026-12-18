/**
 * Repo.gs – lớp truy cập dữ liệu dùng chung: đọc/ghi Sheet theo tên cột (header ở dòng 1).
 * Mỗi bản ghi trả về là object { tênCột: giáTrị, _row: sốDòng }.
 * Mọi thao tác ghi nên được bọc trong Repo.withLock() để tránh hai người ghi cùng lúc.
 */
const Repo = (function () {
  function spreadsheet() {
    return SpreadsheetApp.getActiveSpreadsheet();
  }

  function sheet(name) {
    const sh = spreadsheet().getSheetByName(name);
    if (!sh) throw appError('SETUP', 'Thiếu sheet "' + name + '". Hãy chạy menu Quản lý task → Cài đặt / cập nhật cấu trúc.');
    return sh;
  }

  // ---------- Tối ưu tốc độ ----------
  // memo: trong một lệnh API, mỗi sheet chỉ đọc 1 lần (đọc lại sau khi chính lệnh đó ghi vào sheet).
  // finder: tìm dòng theo mã task bằng TextFinder thay vì đọc cả sheet nhật ký lớn.
  // snap: sheet Tasks được nén và giữ trong CacheService (dùng chung mọi người, tối đa 30 phút),
  //   để mở danh sách / Board / Dashboard không phải đọc lại 5.000 dòng × 41 cột mỗi lần.
  //   Ghi qua Repo, sửa tay trên sheet (onEdit) hoặc số dòng/cột thay đổi → bản lưu tự bị bỏ.
  const OPT = { memo: true, finder: true, finderMinRows: 2000, snap: true };
  let memo = null;
  let snapDirty = false;
  const SNAP_TTL = 1800;
  const SNAP_CHUNK = 90000; // < 100 KB mỗi khóa CacheService
  const SNAP_MAX_CHUNKS = 80;

  function options(o) { if (o) Object.keys(o).forEach(function (k) { OPT[k] = o[k]; }); return Object.assign({}, OPT); }
  /** Bắt đầu / kết thúc một lệnh API (Code.gs gọi). Ngoài lệnh API (trigger, menu) không dùng bộ nhớ đệm. */
  function beginRequest() { memo = OPT.memo ? { rows: {}, heads: {} } : null; }
  function endRequest() { memo = null; }
  function forget_(name) {
    if (memo) delete memo.rows[name];
    if (snapSheet_(name)) { snapDirty = true; snapInvalidate(name); }
  }

  // ---------- Bản lưu sheet Tasks trong CacheService ----------
  function snapSheet_(name) { return name === SHEETS.TASKS; }
  function snapCache_() { return CacheService.getScriptCache(); }
  /** Mã thế hệ: mỗi lần dữ liệu đổi thì đổi mã; bản lưu mang mã cũ coi như hết hạn. */
  function snapGen_(name, renew) {
    try {
      const c = snapCache_();
      const k = 'snap_gen_' + name;
      let g = renew ? '' : c.get(k);
      if (!g) { g = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); c.put(k, g, 21600); }
      return g;
    } catch (e) { return ''; }
  }
  function snapInvalidate(name) { snapGen_(name || SHEETS.TASKS, true); }

  function snapGet_(name, sh) {
    try {
      const c = snapCache_();
      const raw = c.get('snap_meta_' + name);
      if (!raw) return null;
      const meta = JSON.parse(raw);
      if (meta.gen !== snapGen_(name) || meta.lastRow !== sh.getLastRow() || meta.lastCol !== sh.getLastColumn()) return null;
      const keys = [];
      for (let i = 0; i < meta.n; i++) keys.push('snap_' + meta.gen + '_' + i);
      const got = c.getAll(keys);
      let b64 = '';
      for (let i = 0; i < keys.length; i++) { if (!got[keys[i]]) return null; b64 += got[keys[i]]; }
      const blob = Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(b64), 'application/x-gzip'));
      const values = JSON.parse(blob.getDataAsString('UTF-8'));
      for (let r = 0; r < values.length; r++) {
        const row = values[r];
        for (let j = 0; j < row.length; j++) if (row[j] !== null && typeof row[j] === 'object') row[j] = new Date(row[j].d);
      }
      if (memo) memo.heads[name] = meta.h;
      return { h: meta.h, values: values };
    } catch (e) { return null; }
  }

  function snapPut_(name, gen, sh, h, values) {
    try {
      const enc = values.map(function (row) { return row.map(function (v) { return v instanceof Date ? { d: v.getTime() } : v; }); });
      const gz = Utilities.gzip(Utilities.newBlob(JSON.stringify(enc), 'application/json'));
      const b64 = Utilities.base64Encode(gz.getBytes());
      const n = Math.ceil(b64.length / SNAP_CHUNK);
      if (!n || n > SNAP_MAX_CHUNKS) return;
      const obj = {};
      for (let i = 0; i < n; i++) obj['snap_' + gen + '_' + i] = b64.slice(i * SNAP_CHUNK, (i + 1) * SNAP_CHUNK);
      const c = snapCache_();
      c.putAll(obj, SNAP_TTL);
      c.put('snap_meta_' + name, JSON.stringify({ gen: gen, n: n, h: h, lastRow: sh.getLastRow(), lastCol: sh.getLastColumn() }), SNAP_TTL);
    } catch (e) { /* bộ nhớ đệm chỉ để nhanh hơn – lỗi thì đọc sheet như cũ */ }
  }

  function headers(sh) {
    const name = sh.getName();
    if (memo && memo.heads[name]) return memo.heads[name];
    const lastCol = sh.getLastColumn();
    if (!lastCol) return [];
    const h = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (x) { return String(x).trim(); });
    if (memo) memo.heads[name] = h;
    return h;
  }

  /** Chuẩn hóa giá trị trước khi ghi xuống ô. */
  function toCell(v) {
    if (v === undefined || v === null) return '';
    if (v instanceof Date) return v;
    if (typeof v === 'boolean') return v ? 'Y' : 'N';
    if (typeof v === 'number') return v;
    if (typeof v === 'object') return JSON.stringify(v);
    const s = String(v);
    // Mọi chuỗi được ghi dạng văn bản (tiền tố '): chặn chèn công thức (= + - @) và
    // không để Sheets tự đổi "1/2", "0123", "TRUE"… thành ngày/số/boolean.
    return s ? "'" + s : s;
  }

  function rowToObject(h, values, rowNum) {
    const o = { _row: rowNum };
    for (let j = 0; j < h.length; j++) {
      if (h[j]) o[h[j]] = values[j];
    }
    return o;
  }

  function readAll_(name) {
    const sh = sheet(name);
    const useSnap = OPT.snap && snapSheet_(name);
    const hit = useSnap ? snapGet_(name, sh) : null;
    // Lấy mã thế hệ TRƯỚC khi đọc sheet: nếu có người ghi trong lúc đọc, mã đổi và bản lưu này tự bị bỏ.
    const gen = useSnap && !hit ? snapGen_(name) : '';
    const h = hit ? hit.h : headers(sh);
    const lastRow = sh.getLastRow();
    if (!hit && (lastRow < 2 || !h.length)) return [];
    const values = hit ? hit.values : sh.getRange(2, 1, lastRow - 1, h.length).getValues();
    if (gen && values.length >= 200) snapPut_(name, gen, sh, h, values);
    const out = [];
    for (let i = 0; i < values.length; i++) {
      out.push(rowToObject(h, values[i], i + 2));
    }
    return out;
  }

  function all(name) {
    if (!memo) return readAll_(name);
    if (!memo.rows[name]) memo.rows[name] = readAll_(name);
    // Trả bản sao từng dòng: nơi gọi có sửa object cũng không làm hỏng bộ nhớ đệm.
    return memo.rows[name].map(function (o) { return Object.assign({}, o); });
  }

  /**
   * Các dòng có cột `field` đúng bằng `value` (dùng cho nhật ký theo mã task).
   * Sheet lớn: dùng TextFinder tìm số dòng rồi chỉ đọc các dòng đó.
   */
  function findBy(name, field, value) {
    const v = String(value === null || value === undefined ? '' : value);
    const match = function (r) { return String(r[field]) === v; };
    if (!v) return [];
    if (memo && memo.rows[name]) return all(name).filter(match);
    const sh = sheet(name);
    const h = headers(sh);
    const col = h.indexOf(field) + 1;
    const lastRow = sh.getLastRow();
    if (lastRow < 2 || !col) return [];
    if (!OPT.finder || lastRow - 1 < OPT.finderMinRows) return all(name).filter(match);
    const cells = sh.getRange(2, col, lastRow - 1, 1).createTextFinder(v).matchCase(true).matchEntireCell(true).findAll();
    const nums = cells.map(function (c) { return c.getRow(); }).sort(function (a, b) { return a - b; });
    const out = [];
    let i = 0;
    while (i < nums.length) { // gom các dòng liền nhau để đọc một lần
      let n = 1;
      while (i + n < nums.length && nums[i + n] === nums[i] + n) n++;
      const values = sh.getRange(nums[i], 1, n, h.length).getValues();
      for (let k = 0; k < n; k++) out.push(rowToObject(h, values[k], nums[i] + k));
      i += n;
    }
    return out.filter(match);
  }

  function find(name, predicate) {
    return all(name).filter(predicate);
  }

  function findOne(name, predicate) {
    const rows = all(name);
    for (let i = 0; i < rows.length; i++) {
      if (predicate(rows[i])) return rows[i];
    }
    return null;
  }

  function insert(name, obj) {
    const sh = sheet(name);
    const h = headers(sh);
    sh.appendRow(h.map(function (k) { return toCell(obj[k]); }));
    forget_(name);
    return obj;
  }

  /** Thêm nhiều dòng một lần (nhanh hơn appendRow từng dòng – dùng khi chuyển dữ liệu). */
  function insertMany(name, objs) {
    if (!objs || !objs.length) return 0;
    const sh = sheet(name);
    const h = headers(sh);
    const values = objs.map(function (o) { return h.map(function (k) { return toCell(o[k]); }); });
    writeRows(sh, values);
    forget_(name);
    return values.length;
  }

  /** Ghi các dòng giá trị (đã chuẩn hóa) xuống cuối sheet; tự thêm dòng nếu lưới sheet không đủ. */
  function writeRows(sh, values) {
    if (!values.length) return;
    const start = sh.getLastRow() + 1;
    const need = start + values.length - 1 - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
    sh.getRange(start, 1, values.length, values[0].length).setValues(values);
  }

  /** Xóa hẳn một dòng (chỉ dùng cho danh mục như Holidays, Templates). */
  function removeRow(name, rowNum) {
    if (!rowNum || rowNum < 2) throw appError('INTERNAL', 'Số dòng không hợp lệ');
    sheet(name).deleteRow(rowNum);
    forget_(name);
  }

  /** Xóa nhiều dòng (gom các dòng liền nhau, xóa từ dưới lên để số dòng không lệch). */
  function removeRows(name, rowNums) {
    const rows = (rowNums || []).filter(function (r) { return r >= 2; }).sort(function (a, b) { return b - a; });
    if (!rows.length) return 0;
    const sh = sheet(name);
    if (rows.length > 100) {
      // Xóa nhiều dòng rải rác: đọc 1 lần, ghi lại các dòng giữ lại (nhanh hơn hàng nghìn lệnh deleteRows).
      const lastRow = sh.getLastRow();
      const lastCol = sh.getLastColumn();
      const range = sh.getRange(2, 1, lastRow - 1, lastCol);
      const del = {};
      rows.forEach(function (r) { del[r] = true; });
      const keep = range.getValues().filter(function (v, i) { return !del[i + 2]; }).map(function (v) { return v.map(toCell); });
      range.clearContent();
      if (keep.length) sh.getRange(2, 1, keep.length, lastCol).setValues(keep);
      forget_(name);
      return rows.length;
    }
    let i = 0;
    while (i < rows.length) {
      let start = rows[i];
      let n = 1;
      while (i + n < rows.length && rows[i + n] === start - 1) { start--; n++; }
      sh.deleteRows(start, n);
      i += n;
    }
    forget_(name);
    return rows.length;
  }

  /** Cập nhật một dòng theo số dòng (_row). Chỉ các cột có trong patch bị thay đổi. */
  function update(name, rowNum, patch) {
    if (!rowNum || rowNum < 2) throw appError('INTERNAL', 'Số dòng không hợp lệ');
    const sh = sheet(name);
    const h = headers(sh);
    const range = sh.getRange(rowNum, 1, 1, h.length);
    const current = range.getValues()[0];
    let changed = false;
    for (let j = 0; j < h.length; j++) {
      if (Object.prototype.hasOwnProperty.call(patch, h[j])) {
        current[j] = patch[h[j]];
        changed = true;
      }
    }
    // Ghi lại cả dòng: các ô không đổi cũng qua toCell để chuỗi vẫn giữ dạng văn bản.
    if (changed) { range.setValues([current.map(toCell)]); forget_(name); }
    return rowToObject(h, current, rowNum);
  }

  /** Cập nhật mọi dòng thỏa điều kiện; trả về số dòng đã sửa. */
  function updateWhere(name, predicate, patch) {
    const rows = all(name).filter(predicate);
    rows.forEach(function (r) { update(name, r._row, patch); });
    return rows.length;
  }

  function withLock(fn) {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) throw appError('BUSY', 'Hệ thống đang bận, vui lòng thử lại sau vài giây.');
    // Vào vùng ghi: bỏ dữ liệu đã đọc trước khi có khóa (người khác có thể vừa ghi).
    if (memo) memo.rows = {};
    snapDirty = false;
    try {
      return fn();
    } finally {
      if (snapDirty) {
        // Ghi xuống sheet hẳn rồi mới đổi mã thế hệ, để người đọc sau không lưu lại dữ liệu cũ.
        try { SpreadsheetApp.flush(); } catch (e) { /* bỏ qua */ }
        snapInvalidate();
        snapDirty = false;
      }
      lock.releaseLock();
    }
  }

  return {
    spreadsheet: spreadsheet,
    sheet: sheet,
    headers: headers,
    toCell: toCell,
    all: all,
    findBy: findBy,
    writeRows: writeRows,
    options: options,
    snapInvalidate: snapInvalidate,
    beginRequest: beginRequest,
    endRequest: endRequest,
    find: find,
    findOne: findOne,
    insert: insert,
    insertMany: insertMany,
    removeRow: removeRow,
    removeRows: removeRows,
    update: update,
    updateWhere: updateWhere,
    withLock: withLock,
  };
})();
