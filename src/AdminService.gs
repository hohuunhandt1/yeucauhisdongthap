/**
 * AdminService.gs – trang Admin của Team Lead: danh mục Đơn vị, Mẫu phiếu/báo cáo, Ngày nghỉ và một số cấu hình.
 */
const AdminService = (function () {
  function requireLead_(actor) {
    if (!actor || actor.role !== ROLES.LEAD) throw appError('FORBIDDEN', 'Chỉ Team Lead được vào trang Admin.');
  }

  function str_(v, max, label, required) {
    const s = String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
    if (required && !s) throw appError('VALIDATION', 'Vui lòng nhập ' + label + '.');
    if (s.length > max) throw appError('VALIDATION', label + ' quá dài (tối đa ' + max + ' ký tự).');
    return s;
  }

  function holidayDay_(v) {
    if (v instanceof Date) return toDay(v);
    const s = String(v || '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return '';
  }

  function get(actor) {
    requireLead_(actor);
    const cfg = {};
    CONFIG_DEFAULTS.forEach(function (r) { cfg[r[0]] = { key: r[0], value: r[1], note: r[2] }; });
    Repo.all(SHEETS.CONFIG).forEach(function (r) {
      const k = String(r.key);
      if (cfg[k]) cfg[k].value = String(r.value === null || r.value === undefined ? '' : r.value);
    });
    return {
      units: Repo.all(SHEETS.UNITS).map(function (u) {
        return { code: String(u.code), full_name: String(u.full_name || ''), short_name: String(u.short_name || ''),
          aliases: String(u.aliases || ''), area: String(u.area || ''), owner_email: normEmail(u.owner_email),
          active: !u.active || isYes(u.active) ? 'Y' : 'N' };
      }),
      templates: Repo.all(SHEETS.TEMPLATES).map(function (t) {
        return { id: String(t.id), name: String(t.name || ''), type: String(t.type || ''), module: String(t.module || ''),
          rpt_code: String(t.rpt_code || ''), units_applied: String(t.units_applied || ''), note: String(t.note || '') };
      }),
      holidays: Repo.all(SHEETS.HOLIDAYS).map(function (h) { return { date: holidayDay_(h.date), name: String(h.name || '') }; })
        .filter(function (h) { return h.date; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }),
      config: ADMIN_CONFIG_KEYS.map(function (k) { return cfg[k]; }).filter(function (c) { return c; }),
      triggers: NotifyService.triggersActive(),
      telegram: { configured: TelegramService.configured(), bot: TelegramService.botName(),
        connected: Repo.all(SHEETS.USERS).filter(function (u) { return u.status === USER_STATUS.ACTIVE && String(u.telegram_chat_id || ''); }).length },
    };
  }

  function cleanConfig_(key, value) {
    const v = String(value === null || value === undefined ? '' : value).trim();
    const intIn = function (min, max, label) {
      if (!/^\d+$/.test(v) || Number(v) < min || Number(v) > max) throw appError('VALIDATION', label + ' phải là số nguyên từ ' + min + ' đến ' + max + '.');
      return v;
    };
    switch (key) {
      case 'WORK_HOURS': {
        const parts = v.split(',');
        const ok = parts.length && parts.every(function (p) {
          const m = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(p);
          return m && Number(m[1]) * 60 + Number(m[2]) < Number(m[3]) * 60 + Number(m[4]) && Number(m[3]) <= 24;
        });
        if (!ok) throw appError('VALIDATION', 'Khung giờ phải có dạng 07:30-11:30,13:30-17:00.');
        return v.replace(/\s+/g, '');
      }
      case 'WORK_DAYS': {
        const days = v.split(',').map(function (x) { return x.trim(); });
        if (!days.length || !days.every(function (d) { return /^[1-7]$/.test(d); })) throw appError('VALIDATION', 'Ngày làm việc là các số 1–7 cách nhau bởi dấu phẩy (1 = Thứ 2).');
        return days.join(',');
      }
      case 'THRESHOLD_DEV_PICKUP_DAYS': case 'THRESHOLD_BA_TEST_DAYS': return intIn(1, 30, 'Ngưỡng');
      case 'DIGEST_HOUR': return intIn(0, 23, 'Giờ gửi email');
      case 'MAX_UPLOAD_MB': return intIn(1, 20, 'Dung lượng file');
      case 'SESSION_DAYS': return intIn(1, 90, 'Số ngày giữ đăng nhập');
      case 'INVITE_DAYS': return intIn(1, 30, 'Số ngày lời mời');
      case 'MIGRATION_RECENT_MONTHS': return intIn(1, 60, 'Số tháng');
      case 'BACKUP_HOUR': return intIn(0, 23, 'Giờ sao lưu');
      case 'BACKUP_KEEP': return intIn(1, 90, 'Số bản sao lưu');
      case 'DUE_SOON_DAYS': return intIn(0, 10, 'Số ngày nhắc trước hạn');
      case 'ARCHIVE_MONTHS': return intIn(3, 60, 'Số tháng trước khi lưu trữ');
      case 'NOTIFY_KEEP_DAYS': return intIn(14, 365, 'Số ngày giữ lịch sử thông báo');
      case 'LOG_KEEP_DAYS': return intIn(14, 365, 'Số ngày giữ nhật ký lỗi');
      case 'SLA_DAYS': {
        const map = parseSla(v);
        const codes = PRIORITIES.map(function (p) { return p[0]; });
        if (!map || codes.some(function (c) { return !(map[c] >= 1 && map[c] <= 60); })) {
          throw appError('VALIDATION', 'SLA phải có đủ 4 mức, mỗi mức 1–60 ngày, dạng URGENT:1,HIGH:3,MEDIUM:5,LOW:10.');
        }
        return codes.map(function (c) { return c + ':' + map[c]; }).join(',');
      }
      case 'NOTIFY_THRESHOLD_EMAIL':
        if (['Y', 'N'].indexOf(v.toUpperCase()) < 0) throw appError('VALIDATION', 'Chỉ nhận Y hoặc N.');
        return v.toUpperCase();
      case 'WEBAPP_URL':
        if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(v)) {
          throw appError('VALIDATION', 'Link Web App phải có dạng https://script.google.com/macros/s/…/exec (không có /u/0/).');
        }
        return v;
      case 'MIGRATION_SOURCE_ID':
        if (v && !/[a-zA-Z0-9_-]{20,}/.test(v)) throw appError('VALIDATION', 'Link/ID file Google Sheets không hợp lệ.');
        return v.slice(0, 300);
      default:
        throw appError('VALIDATION', 'Không sửa được cấu hình này trên trang Admin.');
    }
  }

  /**
   * Thêm/sửa một dòng. p = { table: units|templates|holidays|config, row: {...}, isNew }
   */
  function save(actor, p) {
    requireLead_(actor);
    p = p || {};
    const row = p.row || {};
    const table = String(p.table || '');
    let reinstall = false;
    const result = Repo.withLock(function () {
      if (table === 'units') {
        const code = String(row.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9_]{2,20}$/.test(code)) throw appError('VALIDATION', 'Mã đơn vị gồm 2–20 ký tự chữ hoa, số hoặc _.');
        const owner = normEmail(row.owner_email);
        if (owner) {
          const u = UserService.findByEmail(owner);
          if (!u || u.role === ROLES.DEV) throw appError('VALIDATION', 'BA phụ trách phải là thành viên BA hoặc Team Lead.');
        }
        const full = str_(row.full_name, 200, 'tên đơn vị', true);
        const data = { code: code, full_name: full, short_name: str_(row.short_name, 80, 'tên ngắn') || full,
          aliases: str_(row.aliases, 1000, 'cách viết khác'), area: str_(row.area, 80, 'khu vực'), owner_email: owner,
          active: String(row.active).toUpperCase() === 'N' ? 'N' : 'Y' };
        const ex = Repo.findOne(SHEETS.UNITS, function (u) { return String(u.code).toUpperCase() === code; });
        if (p.isNew && ex) throw appError('CONFLICT', 'Mã đơn vị ' + code + ' đã có.');
        if (!p.isNew && !ex) throw appError('NOT_FOUND', 'Không tìm thấy đơn vị ' + code + '.');
        if (ex) Repo.update(SHEETS.UNITS, ex._row, data); else Repo.insert(SHEETS.UNITS, data);
        return data;
      }
      if (table === 'templates') {
        const type = String(row.type || '').trim().toUpperCase();
        if (type && !TASK_TYPES.some(function (t) { return t[0] === type; })) throw appError('VALIDATION', 'Loại không hợp lệ.');
        const mod = String(row.module || '').trim();
        if (mod && TASK_MODULES.indexOf(mod) < 0) throw appError('VALIDATION', 'Phân hệ không hợp lệ.');
        const data = { name: str_(row.name, 200, 'tên mẫu', true), type: type, module: mod,
          rpt_code: str_(row.rpt_code, 300, 'RPT code'), units_applied: str_(row.units_applied, 500, 'đơn vị áp dụng'),
          note: str_(row.note, 1000, 'ghi chú') };
        if (p.isNew) {
          let max = 0;
          Repo.all(SHEETS.TEMPLATES).forEach(function (t) { const m = /^T(\d+)$/.exec(String(t.id)); if (m) max = Math.max(max, Number(m[1])); });
          data.id = 'T' + ('000' + (max + 1)).slice(-4);
          Repo.insert(SHEETS.TEMPLATES, data);
        } else {
          const ex = Repo.findOne(SHEETS.TEMPLATES, function (t) { return String(t.id) === String(row.id || ''); });
          if (!ex) throw appError('NOT_FOUND', 'Không tìm thấy mẫu.');
          data.id = String(ex.id);
          Repo.update(SHEETS.TEMPLATES, ex._row, data);
        }
        return data;
      }
      if (table === 'holidays') {
        const day = String(row.date || '').trim();
        const d = parseDay(day);
        if (!d) throw appError('VALIDATION', 'Vui lòng chọn ngày.');
        const name = str_(row.name, 120, 'tên ngày nghỉ');
        const ex = Repo.findOne(SHEETS.HOLIDAYS, function (h) { return holidayDay_(h.date) === day; });
        if (ex) Repo.update(SHEETS.HOLIDAYS, ex._row, { date: d, name: name });
        else Repo.insert(SHEETS.HOLIDAYS, { date: d, name: name });
        return { date: day, name: name };
      }
      if (table === 'config') {
        const key = String(row.key || '');
        if (ADMIN_CONFIG_KEYS.indexOf(key) < 0) throw appError('VALIDATION', 'Không sửa được cấu hình này trên trang Admin.');
        const value = cleanConfig_(key, row.value);
        const ex = Repo.findOne(SHEETS.CONFIG, function (r) { return String(r.key) === key; });
        if (ex) Repo.update(SHEETS.CONFIG, ex._row, { value: value });
        else {
          const def = CONFIG_DEFAULTS.filter(function (r) { return r[0] === key; })[0];
          Repo.insert(SHEETS.CONFIG, { key: key, value: value, note: def ? def[2] : '' });
        }
        CacheService.getScriptCache().remove('config_map');
        reinstall = key === 'DIGEST_HOUR' || key === 'BACKUP_HOUR';
        return { key: key, value: value };
      }
      throw appError('VALIDATION', 'Danh mục không hợp lệ.');
    });
    // Đổi giờ gửi email: cài lại trigger nếu đang bật (ngoài khóa vì không ghi Sheet).
    if (reinstall && NotifyService.triggersActive()) {
      try { NotifyService.installTriggers(); } catch (e) { result.warning = 'Đã lưu, nhưng chưa cài lại được lịch gửi email: ' + e.message; }
    }
    return result;
  }

  /** Xóa dòng (chỉ Ngày nghỉ và Mẫu phiếu; đơn vị thì chuyển "Ngừng dùng"). */
  function remove(actor, p) {
    requireLead_(actor);
    p = p || {};
    return Repo.withLock(function () {
      if (p.table === 'holidays') {
        const ex = Repo.findOne(SHEETS.HOLIDAYS, function (h) { return holidayDay_(h.date) === String(p.key || ''); });
        if (!ex) throw appError('NOT_FOUND', 'Không tìm thấy ngày nghỉ.');
        Repo.removeRow(SHEETS.HOLIDAYS, ex._row);
        return { key: String(p.key) };
      }
      if (p.table === 'templates') {
        const ex = Repo.findOne(SHEETS.TEMPLATES, function (t) { return String(t.id) === String(p.key || ''); });
        if (!ex) throw appError('NOT_FOUND', 'Không tìm thấy mẫu.');
        Repo.removeRow(SHEETS.TEMPLATES, ex._row);
        return { key: String(p.key) };
      }
      throw appError('VALIDATION', 'Danh mục này không xóa được.');
    });
  }

  return { get: get, save: save, remove: remove };
})();
