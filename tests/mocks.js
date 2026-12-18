/**
 * mocks.js – giả lập các dịch vụ Google Apps Script trong trình duyệt để kiểm thử mã server (src/*.gs)
 * mà không cần Google. Chỉ dùng cho kiểm thử, KHÔNG đưa lên Apps Script.
 */
(function (g) {
  'use strict';

  // ---------- SHA-256 đồng bộ (cho Utilities.computeDigest) ----------
  function sha256Bytes(str) {
    const bytes = Array.from(new TextEncoder().encode(str));
    const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const l = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(Math.floor(l / Math.pow(2, i * 8)) & 0xff);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let i = 0; i < bytes.length; i += 64) {
      const w = new Array(64);
      for (let t = 0; t < 16; t++) w[t] = (bytes[i + t * 4] << 24) | (bytes[i + t * 4 + 1] << 16) | (bytes[i + t * 4 + 2] << 8) | bytes[i + t * 4 + 3];
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
      let [a, b, c, d, e, f, gg, h] = H;
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & gg);
        const t1 = (h + S1 + ch + K[t] + w[t]) | 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = gg; gg = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H = [H[0] + a, H[1] + b, H[2] + c, H[3] + d, H[4] + e, H[5] + f, H[6] + gg, H[7] + h].map((x) => x | 0);
    }
    const out = [];
    H.forEach((x) => { for (let i = 3; i >= 0; i--) { const v = (x >>> (i * 8)) & 0xff; out.push(v > 127 ? v - 256 : v); } });
    return out; // byte có dấu như Apps Script
  }
  g.__sha256Bytes = sha256Bytes;

  // ---------- Spreadsheet trong bộ nhớ ----------
  function MockRange(sheet, r, c, nr, nc) {
    this.getValues = function () {
      const out = [];
      for (let i = 0; i < nr; i++) {
        const row = [];
        for (let j = 0; j < nc; j++) {
          const v = (sheet._data[r - 1 + i] || [])[c - 1 + j];
          row.push(v === undefined ? '' : v);
        }
        out.push(row);
      }
      return out;
    };
    this.getRow = () => r;
    this.getSheet = () => sheet;
    this.clearContent = () => {
      for (let i = 0; i < nr; i++) { const row = sheet._data[r - 1 + i]; if (row) for (let j = 0; j < nc; j++) row[c - 1 + j] = ''; }
      return this;
    };
    this.createTextFinder = (text) => {
      g.__finderCalls = (g.__finderCalls || 0) + 1;
      const tf = { matchCase: () => tf, matchEntireCell: () => tf, findAll: () => {
        const out = [];
        for (let i = 0; i < nr; i++) {
          const v = (sheet._data[r - 1 + i] || [])[c - 1];
          if (v !== undefined && String(v) === String(text)) out.push(new MockRange(sheet, r + i, c, 1, 1));
        }
        return out;
      } };
      return tf;
    };
    this.setValues = function (vals) {
      if (vals.length !== nr || vals[0].length !== nc) throw new Error('setValues: sai kích thước ' + vals.length + 'x' + vals[0].length + ' vs ' + nr + 'x' + nc);
      if (r - 1 + nr > sheet.getMaxRows()) throw new Error('Range vượt quá số dòng của sheet (' + (r - 1 + nr) + ' > ' + sheet.getMaxRows() + ')');
      for (let i = 0; i < nr; i++) {
        sheet._data[r - 1 + i] = sheet._data[r - 1 + i] || [];
        for (let j = 0; j < nc; j++) sheet._data[r - 1 + i][c - 1 + j] = cellStore(vals[i][j]);
      }
      return this;
    };
    this.getValue = function () { return this.getValues()[0][0]; };
    this.setValue = function (v) { return this.setValues([[v]]); };
    ['setFontWeight', 'setBackground', 'setFontColor', 'setNumberFormat', 'setBackgrounds', 'setFontStyle'].forEach((m) => { this[m] = () => this; });
  }
  // Mô phỏng Sheets: chuỗi bắt đầu bằng ' được lưu dạng văn bản (bỏ dấu ').
  function cellStore(v) {
    if (typeof v === 'string' && v.charAt(0) === "'") return v.slice(1);
    if (typeof v === 'string' && v.charAt(0) === '=') return '#FORMULA:' + v; // phát hiện chèn công thức
    return v;
  }
  function MockSheet(name) {
    this._name = name;
    this._data = [];
    this.getName = () => this._name;
    this.setName = (n) => { this._name = n; return this; };
    this.autoResizeColumns = () => this;
    this.activate = () => this;
    // Lưới dòng như Sheets: 1000 dòng; appendRow tự nới, setValues vượt lưới thì lỗi.
    this._maxRows = 1000;
    this.getMaxRows = () => Math.max(this._maxRows, this._data.length);
    this.insertRowsAfter = (after, n) => { this._maxRows = this.getMaxRows() + n; return this; };
    this.getLastRow = () => {
      for (let i = this._data.length - 1; i >= 0; i--) {
        if ((this._data[i] || []).some((v) => v !== '' && v !== undefined && v !== null)) return i + 1;
      }
      return 0;
    };
    this.getLastColumn = () => {
      let m = 0;
      this._data.forEach((row) => { (row || []).forEach((v, j) => { if (v !== '' && v !== undefined && v !== null) m = Math.max(m, j + 1); }); });
      return m;
    };
    this.getRange = (r, c, nr, nc) => new MockRange(this, r, c, nr || 1, nc || 1);
    this.appendRow = (arr) => { this._data[this.getLastRow()] = arr.map(cellStore); this._maxRows = Math.max(this._maxRows, this.getLastRow()); return this; };
    this.setFrozenRows = () => this;
    this.clear = () => { this._data = []; return this; };
    this.deleteRow = (r) => { this._data.splice(r - 1, 1); return this; };
    this.deleteRows = (r, n) => { this._data.splice(r - 1, n); return this; };
  }
  function MockSpreadsheet() {
    return {
      _sheets: {},
      _tz: 'America/New_York',
      getId() { return 'SSMAIN'; },
      getName() { return 'QuanLyTask_DTP'; },
      getSpreadsheetTimeZone() { return this._tz; },
      setSpreadsheetTimeZone(tz) { this._tz = tz; },
      getSheetByName(n) { return this._sheets[n] || Object.values(this._sheets).find((s) => s.getName() === n) || null; },
      insertSheet(n) { if (this._sheets[n]) throw new Error('Sheet tồn tại: ' + n); this._sheets[n] = new MockSheet(n); return this._sheets[n]; },
      getSheets() { return Object.values(this._sheets); },
    };
  }
  const ss = MockSpreadsheet();
  /** File khác mở bằng openById (dữ liệu Excel cũ khi chuyển dữ liệu). */
  g.__otherFiles = {};
  g.__newSpreadsheet = MockSpreadsheet;
  /** File Google Sheet tạm do ExportService tạo (id → spreadsheet). */
  g.__created = {};
  let createdSeq = 0;
  g.SpreadsheetApp = {
    getActiveSpreadsheet: () => ss,
    getUi: () => { throw new Error('Không có UI trong kiểm thử'); },
    openById: (id) => { const f = g.__otherFiles[id] || g.__created[id]; if (!f) throw new Error('Không mở được ' + id); return f; },
    create: (title) => {
      const s = MockSpreadsheet();
      const id = 'TMP' + (++createdSeq);
      s.getId = () => id;
      s.getName = () => title;
      s.insertSheet('Sheet1');
      g.__created[id] = s;
      g.__drive.files[id] = { id, folder: 'root', name: title, created: new Date() };
      return s;
    },
    flush: () => {},
  };

  // ---------- Cache, Properties, Lock ----------
  const cacheStore = {};
  g.__clock = { offset: 0 };
  const realNow = Date.now.bind(Date);
  g.CacheService = {
    getScriptCache: () => ({
      get(k) { const e = cacheStore[k]; if (!e) return null; if (e.exp < realNow() + g.__clock.offset) { delete cacheStore[k]; return null; } return e.v; },
      put(k, v, ttl) { if (typeof v !== 'string') throw new Error('Cache chỉ nhận chuỗi'); if (k.length > 250) throw new Error('Khóa cache quá dài'); cacheStore[k] = { v, exp: realNow() + g.__clock.offset + (ttl || 600) * 1000 }; },
      remove(k) { delete cacheStore[k]; },
      removeAll(keys) { keys.forEach((k) => delete cacheStore[k]); },
      getAll(keys) { const o = {}; keys.forEach((k) => { const v = this.get(k); if (v !== null) o[k] = v; }); return o; },
      putAll(obj, ttl) { Object.keys(obj).forEach((k) => { if (obj[k].length > 100000) throw new Error('Giá trị cache > 100KB'); this.put(k, obj[k], ttl); }); },
    }),
  };
  const props = {};
  g.__props = props;
  g.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); },
    deleteProperty: (k) => { delete props[k]; } }) };
  let lockHeld = false;
  g.LockService = {
    getScriptLock: () => ({
      tryLock() { if (lockHeld) throw new Error('Lock lồng nhau – sẽ treo trên Apps Script'); lockHeld = true; return true; },
      waitLock() { this.tryLock(); },
      releaseLock() { lockHeld = false; },
    }),
  };

  // ---------- Utilities, Mail, Session, ScriptApp, Logger ----------
  g.Utilities = {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    Charset: { UTF_8: 'UTF_8' },
    getUuid: () => crypto.randomUUID(),
    computeDigest: (alg, str) => sha256Bytes(String(str)),
    // Chỉ hỗ trợ múi giờ Việt Nam (UTC+7) và mẫu yyyy-MM-dd – đủ cho mã server.
    formatDate: (d, tz, fmt) => {
      if (tz !== 'Asia/Ho_Chi_Minh') throw new Error('formatDate mock: không hỗ trợ ' + tz);
      const iso = new Date(d.getTime() + 7 * 3600 * 1000).toISOString();
      const ymd = iso.slice(0, 10);
      const dmy = ymd.split('-').reverse().join('/');
      if (fmt === 'yyyy-MM-dd') return ymd;
      if (fmt === 'dd/MM/yyyy') return dmy;
      if (fmt === 'dd/MM/yyyy HH:mm') return dmy + ' ' + iso.slice(11, 16);
      if (fmt === 'yyyy-MM-dd HHmm') return ymd + ' ' + iso.slice(11, 13) + iso.slice(14, 16);
      throw new Error('formatDate mock: không hỗ trợ ' + fmt);
    },
    base64Decode: (s) => Array.from(atob(s), (c) => { const v = c.charCodeAt(0); return v > 127 ? v - 256 : v; }),
    base64Encode: (bytes) => btoa(bytes.map((b) => String.fromCharCode(b < 0 ? b + 256 : b)).join('')),
    newBlob: (data, mime, name) => {
      const bytes = typeof data === 'string' ? Array.from(new TextEncoder().encode(data), (v) => (v > 127 ? v - 256 : v)) : data;
      return { bytes, mime, name, getBytes: () => bytes, getName: () => name, getContentType: () => mime,
        getDataAsString: () => new TextDecoder().decode(Uint8Array.from(bytes, (b) => (b < 0 ? b + 256 : b))) };
    },
    // Giả lập nén: đánh dấu để kiểm tra có giải nén đúng cặp (trình duyệt không có gzip đồng bộ).
    gzip: (blob) => { g.__gzipCalls = (g.__gzipCalls || 0) + 1; return g.Utilities.newBlob([31, -117].concat(blob.getBytes()), 'application/x-gzip'); },
    ungzip: (blob) => { const b = blob.getBytes(); if (b[0] !== 31 || b[1] !== -117) throw new Error('Không phải gzip'); return g.Utilities.newBlob(b.slice(2)); },
  };

  // ---------- Drive (file đính kèm) ----------
  g.__drive = { folders: {}, files: {}, seq: 0 };
  function fileObj(f) {
    return { getId: () => f.id, getName: () => f.name || (f.blob && f.blob.name), getBlob: () => f.blob,
      getDateCreated: () => f.created, isTrashed: () => !!f.trashed, setTrashed: (v) => { f.trashed = !!v; } };
  }
  function MockFolder(id, name) {
    this.getId = () => id;
    this.getName = () => name;
    this.getUrl = () => 'https://drive.google.com/drive/folders/' + id;
    this.createFile = (blob) => {
      const fid = 'file' + (++g.__drive.seq);
      g.__drive.files[fid] = { id: fid, folder: id, blob, name: blob.name, created: new Date(Date.now() + g.__clock.offset) };
      return fileObj(g.__drive.files[fid]);
    };
    this.getFiles = () => {
      const list = Object.values(g.__drive.files).filter((f) => f.folder === id).map(fileObj);
      let i = 0;
      return { hasNext: () => i < list.length, next: () => list[i++] };
    };
  }
  g.DriveApp = {
    createFolder: (name) => { const id = 'folder' + (++g.__drive.seq); g.__drive.folders[id] = new MockFolder(id, name); return g.__drive.folders[id]; },
    getFolderById: (id) => { if (!g.__drive.folders[id]) throw new Error('No folder ' + id); return g.__drive.folders[id]; },
    getFileById: (id) => {
      if (id === 'SSMAIN') {
        return { makeCopy: (name, folder) => {
          const fid = 'file' + (++g.__drive.seq);
          g.__drive.files[fid] = { id: fid, folder: folder.getId(), name, created: new Date(Date.now() + g.__clock.offset + g.__drive.seq) };
          return fileObj(g.__drive.files[fid]);
        } };
      }
      const f = g.__drive.files[id]; if (!f) throw new Error('No file ' + id); return fileObj(f);
    },
  };
  g.__outbox = [];
  g.__mailQuota = 100;
  g.MailApp = {
    getRemainingDailyQuota: () => g.__mailQuota,
    sendEmail: (o) => { if (g.__mailQuota < 1) throw new Error('quota'); g.__mailQuota--; g.__outbox.push(o); },
  };
  g.Session = { getEffectiveUser: () => ({ getEmail: () => 'owner@gmail.com' }) };
  g.__triggers = [];
  function TriggerBuilder(fn) {
    const t = { fn, spec: {} };
    const tb = {
      everyHours(n) { t.spec.everyHours = n; return tb; }, atHour(h) { t.spec.atHour = h; return tb; },
      everyDays(n) { t.spec.everyDays = n; return tb; }, inTimezone(z) { t.spec.tz = z; return tb; },
      create() { const tr = { getHandlerFunction: () => fn, spec: t.spec }; g.__triggers.push(tr); return tr; },
    };
    return { timeBased: () => tb };
  }
  g.ScriptApp = {
    getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }),
    newTrigger: (fn) => TriggerBuilder(fn),
    getProjectTriggers: () => g.__triggers.slice(),
    deleteTrigger: (tr) => { g.__triggers = g.__triggers.filter((x) => x !== tr); },
    getOAuthToken: () => 'oauth-test-token',
  };
  g.Logger = { log: () => {} };

  // ---------- UrlFetchApp: giả lập Telegram Bot API và link export của Google Sheets ----------
  g.__tg = { token: '', bot: 'dtp_task_bot', updates: [], sent: [], failChats: {}, down: false };
  g.__http = [];
  g.__exportFail = false;
  function response(code, body) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return { getResponseCode: () => code, getContentText: () => text,
      getBlob: () => ({ getBytes: () => Array.from(new TextEncoder().encode(text)) }) };
  }
  function handle(url, opt) {
    opt = opt || {};
    g.__http.push({ url, opt });
    const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
    if (m) {
      if (g.__tg.down) throw new Error('DNS error: api.telegram.org');
      if (!g.__tg.token || m[1] !== g.__tg.token) return response(401, { ok: false, error_code: 401, description: 'Unauthorized' });
      const p = opt.payload ? JSON.parse(opt.payload) : {};
      switch (m[2]) {
        case 'getMe': return response(200, { ok: true, result: { id: 1, is_bot: true, username: g.__tg.bot } });
        case 'deleteWebhook': return response(200, { ok: true, result: true });
        case 'getUpdates': return response(200, { ok: true, result: g.__tg.updates.filter((u) => u.update_id >= (p.offset || 0)) });
        case 'sendMessage':
          if (g.__tg.failChats[p.chat_id]) return response(403, { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' });
          g.__tg.sent.push(p);
          return response(200, { ok: true, result: { message_id: g.__tg.sent.length } });
        default: return response(404, { ok: false, description: 'Not Found' });
      }
    }
    const e = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([^/]+)\/export\?format=(\w+)/.exec(url);
    if (e) {
      if (g.__exportFail) return response(500, 'error');
      if (!opt.headers || opt.headers.Authorization !== 'Bearer oauth-test-token') return response(401, 'no auth');
      return response(200, 'FILE:' + e[2] + ':' + e[1]);
    }
    throw new Error('UrlFetchApp mock: URL không hỗ trợ ' + url);
  }
  g.UrlFetchApp = {
    fetch: (url, opt) => handle(url, opt),
    fetchAll: (reqs) => reqs.map((r) => handle(r.url, r)),
  };
})(window);
