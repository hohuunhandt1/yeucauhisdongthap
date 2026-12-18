/**
 * TaskService.gs – tạo, sửa, xem, tìm kiếm task và file đính kèm.
 * Chuyển trạng thái theo workflow nằm ở WorkflowService.gs.
 */
const TaskService = (function () {
  const APPROVAL_STATUSES = ['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO'];
  /** BA được sửa nội dung task của mình cho tới khi DEV nhận việc. */
  const BA_EDITABLE = ['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO', 'TODO'];
  /** DEV chỉ tạo Bug nội bộ, sửa được khi còn ở Nháp / Cần bổ sung. */
  const DEV_EDITABLE = ['DRAFT', 'NEED_INFO'];

  const EDITABLE_FIELDS = ['title', 'description', 'type', 'module', 'unit_codes', 'priority', 'menu_path',
    'rpt_code', 'due_date', 'labels', 'assignee'];
  const FIELD_LABELS = {
    title: 'Tiêu đề', description: 'Mô tả', type: 'Loại', module: 'Phân hệ', unit_codes: 'Đơn vị',
    priority: 'Ưu tiên', menu_path: 'Đường dẫn chức năng', rpt_code: 'Tên report / RPT', due_date: 'Hạn',
    labels: 'Nhãn', assignee: 'DEV thực hiện', status: 'Trạng thái', _created: 'Tạo task', _deleted: 'Xóa nháp',
    _attach: 'Thêm file', _detach: 'Xóa file', _migrated: 'Chuyển từ Excel',
  };
  const PRIORITY_ORDER = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

  // ---------- Quyền ----------
  function me_(actor) { return normEmail(actor.email); }
  function isReporter_(actor, t) { return normEmail(t.reporter) === me_(actor); }

  function canView(actor, t) {
    if (!t || isYes(t.is_deleted)) return false;
    const status = String(t.status);
    const inApproval = APPROVAL_STATUSES.indexOf(status) >= 0;
    if (actor.role === ROLES.LEAD) return status !== 'DRAFT' || isReporter_(actor, t);
    if (actor.role === ROLES.BA) return !inApproval || isReporter_(actor, t) || normEmail(t.tester) === me_(actor);
    return !inApproval || isReporter_(actor, t); // DEV: chỉ thấy từ TODO trở đi (trừ Bug do mình tạo)
  }

  function canEdit(actor, t) {
    if (!canView(actor, t) || t.status === 'DONE') return false;
    if (actor.role === ROLES.LEAD) return true;
    if (!isReporter_(actor, t)) return false;
    return (actor.role === ROLES.BA ? BA_EDITABLE : DEV_EDITABLE).indexOf(String(t.status)) >= 0;
  }

  function canDelete(actor, t) {
    return canView(actor, t) && t.status === 'DRAFT' && (actor.role === ROLES.LEAD || isReporter_(actor, t));
  }

  /** Thêm file: người xem được task (BA, DEV, Lead) khi task chưa hoàn thành. */
  function canAttach(actor, t) {
    return canView(actor, t) && t.status !== 'DONE';
  }

  // ---------- Đọc dữ liệu ----------
  function findTask_(id) {
    const key = String(id || '').trim().toUpperCase();
    if (!key) return null;
    return Repo.findOne(SHEETS.TASKS, function (t) { return String(t.id).toUpperCase() === key && !isYes(t.is_deleted); });
  }

  function requireTask_(actor, id) {
    const t = findTask_(id);
    if (!t || !canView(actor, t)) throw appError('NOT_FOUND', 'Không tìm thấy task ' + (id || '') + ' hoặc bạn không có quyền xem.');
    return t;
  }

  function splitCsv_(s) {
    return String(s || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
  }

  function num_(v) { const n = Number(v); return isNaN(n) ? 0 : n; }

  function isOverdue_(t) {
    if (!t.due_date || t.status === 'DONE') return false;
    return toDay(t.due_date) < toDay(new Date());
  }

  function toClientSummary_(t) {
    return {
      id: String(t.id), title: String(t.title || ''), type: String(t.type || ''), module: String(t.module || ''),
      unitCodes: splitCsv_(t.unit_codes), priority: String(t.priority || ''), status: String(t.status || ''),
      reporter: normEmail(t.reporter), assignee: normEmail(t.assignee), tester: normEmail(t.tester),
      approvalMode: String(t.approval_mode || ''), dueDate: toDay(t.due_date),
      createdAt: toClientValue(t.created_at), updatedAt: toClientValue(t.updated_at),
      returnCount: num_(t.return_count), reopenCount: num_(t.reopen_count), overdue: isOverdue_(t),
      labels: String(t.labels || ''), version: num_(t.version),
      rptCode: String(t.rpt_code || ''), menuPath: String(t.menu_path || ''),
    };
  }

  function toClientTask_(t, actor) {
    const o = toClientSummary_(t);
    o.description = String(t.description || '');
    o.menuPath = String(t.menu_path || '');
    o.rptCode = String(t.rpt_code || '');
    o.approver = normEmail(t.approver);
    o.returnReason = String(t.return_reason || '');
    o.parentId = String(t.parent_id || '');
    o.updatedBy = normEmail(t.updated_by);
    o.legacyRef = String(t.legacy_ref || '');
    o.approvedAt = toClientValue(t.approved_at);
    o.confirmedBy = normEmail(t.confirmed_by);
    o.confirmedAt = toClientValue(t.confirmed_at);
    o.hours = { dev: num_(t.dev_hours), baTest: num_(t.ba_test_hours), leadWait: num_(t.lead_wait_hours), total: num_(t.total_hours) };
    o.perms = { edit: canEdit(actor, t), delete: canDelete(actor, t), attach: canAttach(actor, t), comment: canView(actor, t) };
    return o;
  }

  // ---------- Kiểm tra dữ liệu nhập ----------
  function str_(v, max, label) {
    const s = String(v === null || v === undefined ? '' : v).trim();
    if (s.length > max) throw appError('VALIDATION', label + ' quá dài (tối đa ' + max + ' ký tự).');
    return s;
  }

  function codeIn_(v, list, label) {
    const s = String(v || '').trim().toUpperCase();
    if (!s) return '';
    if (!list.some(function (x) { return x[0] === s; })) throw appError('VALIDATION', label + ' không hợp lệ.');
    return s;
  }

  /** Chuẩn hóa các trường gửi lên từ form. Chỉ trả về trường có trong payload. */
  function cleanFields_(actor, p) {
    const out = {};
    if (p.title !== undefined) {
      out.title = str_(p.title, 300, 'Tiêu đề').replace(/\s+/g, ' ');
      if (!out.title) throw appError('VALIDATION', 'Vui lòng nhập tiêu đề.');
    }
    if (p.description !== undefined) out.description = str_(p.description, 20000, 'Mô tả');
    if (p.type !== undefined) out.type = codeIn_(p.type, TASK_TYPES, 'Loại yêu cầu');
    if (p.module !== undefined) {
      const m = String(p.module || '').trim();
      if (m && TASK_MODULES.indexOf(m) < 0) throw appError('VALIDATION', 'Phân hệ không hợp lệ.');
      out.module = m;
    }
    if (p.unitCodes !== undefined) {
      const valid = Repo.all(SHEETS.UNITS).map(function (u) { return String(u.code); });
      const codes = (Array.isArray(p.unitCodes) ? p.unitCodes : splitCsv_(p.unitCodes)).map(function (c) { return String(c).trim(); });
      const uniq = codes.filter(function (c, i) { return c && codes.indexOf(c) === i; });
      uniq.forEach(function (c) { if (valid.indexOf(c) < 0) throw appError('VALIDATION', 'Đơn vị không hợp lệ: ' + c); });
      out.unit_codes = uniq.join(',');
    }
    if (p.priority !== undefined) out.priority = codeIn_(p.priority, PRIORITIES, 'Mức ưu tiên');
    if (p.menuPath !== undefined) out.menu_path = str_(p.menuPath, 500, 'Đường dẫn chức năng');
    if (p.rptCode !== undefined) out.rpt_code = str_(p.rptCode, 300, 'Tên report / RPT');
    if (p.labels !== undefined) out.labels = str_(p.labels, 300, 'Nhãn');
    if (p.dueDate !== undefined) out.due_date = parseDay(p.dueDate);
    if (p.assignee !== undefined) {
      const a = normEmail(p.assignee);
      if (a) {
        if (actor.role === ROLES.DEV) throw appError('FORBIDDEN', 'DEV không được chọn người thực hiện.');
        const u = UserService.findByEmail(a);
        if (!u || u.role !== ROLES.DEV || u.status !== USER_STATUS.ACTIVE) {
          throw appError('VALIDATION', 'Người thực hiện phải là DEV đang hoạt động.');
        }
      }
      out.assignee = a;
    }
    // DEV chỉ tạo Bug nội bộ.
    if (actor.role === ROLES.DEV && out.type !== undefined) out.type = 'BUG';
    return out;
  }

  /** So sánh giá trị để ghi History (Date so theo ngày). */
  function cmpVal_(field, v) {
    if (field === 'due_date') return toDay(v);
    if (v instanceof Date) return v.toISOString();
    return String(v === null || v === undefined ? '' : v);
  }

  function addHistory_(taskId, field, oldV, newV, actor, at) {
    Repo.insert(SHEETS.HISTORY, {
      id: 'H' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), task_id: taskId, field: field,
      old_value: String(oldV || '').slice(0, 1000), new_value: String(newV || '').slice(0, 1000),
      by: me_(actor), at: at,
    });
  }

  /** Trả về các trường thực sự thay đổi và ghi History cho từng trường. */
  function applyFields_(t, f, actor, now) {
    const patch = {};
    EDITABLE_FIELDS.forEach(function (k) {
      if (f[k] === undefined) return;
      if (cmpVal_(k, f[k]) === cmpVal_(k, t[k])) return;
      patch[k] = f[k];
      addHistory_(t.id, k, k === 'due_date' ? toDay(t[k]) : t[k], k === 'due_date' ? toDay(f[k]) : f[k], actor, now);
    });
    return patch;
  }

  function nextId_() {
    const prefix = String(getConfig('TASK_PREFIX') || 'DTP').trim().toUpperCase();
    const re = new RegExp('^' + prefix.replace(/[^A-Z0-9]/g, '') + '-(\\d+)$');
    // LAST_TASK_NO: số lớn nhất đã cấp (giữ lại khi task cũ được chuyển sang file lưu trữ) – không cấp trùng mã.
    let max = getConfigNumber('LAST_TASK_NO') || 0;
    Repo.all(SHEETS.TASKS).forEach(function (t) {
      const m = re.exec(String(t.id).toUpperCase());
      if (m) max = Math.max(max, Number(m[1]));
    });
    const n = String(max + 1);
    return prefix + '-' + (n.length < 4 ? ('0000' + n).slice(-4) : n);
  }

  // ---------- Thao tác ----------
  function create(actor, p) {
    p = p || {};
    if (p.title === undefined) p.title = '';
    const f = cleanFields_(actor, p);
    if (actor.role === ROLES.DEV) f.type = 'BUG';
    return Repo.withLock(function () {
      const now = new Date();
      const id = nextId_();
      const row = Object.assign({
        id: id, description: '', type: '', module: '', unit_codes: '', priority: 'MEDIUM', status: 'DRAFT',
        reporter: me_(actor), assignee: '', tester: me_(actor), approval_mode: '', approver: '',
        return_reason: '', return_count: 0, reopen_count: 0, created_at: now, updated_at: now,
        updated_by: me_(actor), version: 1, is_deleted: 'N',
      }, f);
      if (!row.priority) row.priority = 'MEDIUM';
      Repo.insert(SHEETS.TASKS, row);
      addHistory_(id, '_created', '', row.title, actor, now);
      return toClientTask_(findTask_(id), actor);
    });
  }

  function update(actor, p) {
    p = p || {};
    const f = cleanFields_(actor, p);
    return Repo.withLock(function () {
      const t = requireTask_(actor, p.id);
      if (!canEdit(actor, t)) throw appError('FORBIDDEN', 'Bạn không được sửa task này ở trạng thái hiện tại.');
      if (p.version !== undefined && num_(p.version) !== num_(t.version)) {
        throw appError('CONFLICT', 'Task vừa được người khác cập nhật. Hãy tải lại rồi sửa tiếp.');
      }
      if (f.assignee !== undefined && f.assignee !== normEmail(t.assignee) && APPROVAL_STATUSES.indexOf(String(t.status)) < 0) {
        // Sau khi duyệt: Team Lead đổi được; BA chỉ đổi được DEV ở task mình tự duyệt.
        const selfApproved = t.approval_mode === 'SELF' && isReporter_(actor, t);
        if (actor.role !== ROLES.LEAD && !selfApproved) throw appError('FORBIDDEN', 'Sau khi đã duyệt, chỉ Team Lead được đổi DEV thực hiện.');
        if (!f.assignee) throw appError('VALIDATION', 'Task đã duyệt phải có DEV thực hiện.');
      }
      const now = new Date();
      const patch = applyFields_(t, f, actor, now);
      if (!Object.keys(patch).length) return toClientTask_(t, actor);
      patch.updated_at = now;
      patch.updated_by = me_(actor);
      patch.version = num_(t.version) + 1;
      return toClientTask_(Repo.update(SHEETS.TASKS, t._row, patch), actor);
    });
  }

  function remove(actor, p) {
    return Repo.withLock(function () {
      const t = requireTask_(actor, p && p.id);
      if (!canDelete(actor, t)) throw appError('FORBIDDEN', 'Chỉ xóa được task Nháp do bạn tạo.');
      const now = new Date();
      Repo.update(SHEETS.TASKS, t._row, { is_deleted: 'Y', updated_at: now, updated_by: me_(actor) });
      addHistory_(t.id, '_deleted', t.title, '', actor, now);
      return { id: String(t.id) };
    });
  }

  function get(actor, p) {
    const t = requireTask_(actor, p && p.id);
    const o = toClientTask_(t, actor);
    const id = String(t.id);
    o.attachments = Repo.findBy(SHEETS.ATTACHMENTS, 'task_id', id).filter(function (a) { return !isYes(a.is_deleted); })
      .map(function (a) {
        // url: file dạng liên kết (chuyển từ cột "Hình kèm theo" của Excel) – chỉ nhận http(s).
        const url = /^https?:\/\//i.test(String(a.url || '')) && !a.drive_file_id ? String(a.url) : '';
        return { id: String(a.id), name: String(a.name), mime: String(a.mime), url: url, by: normEmail(a.by), at: toClientValue(a.at),
          canRemove: o.perms.attach && (actor.role === ROLES.LEAD || normEmail(a.by) === me_(actor)) };
      });
    o.history = Repo.findBy(SHEETS.HISTORY, 'task_id', id)
      .slice(-200).reverse()
      .map(function (h) {
        return { field: String(h.field), label: FIELD_LABELS[h.field] || String(h.field),
          oldValue: String(h.old_value || ''), newValue: String(h.new_value || ''), by: normEmail(h.by), at: toClientValue(h.at) };
      });
    WorkflowService.decorate(o, t, actor); // nút chuyển trạng thái, bình luận, dòng thời gian
    return o;
  }

  /** Bộ lọc nhanh (mục 5.5). */
  const QUICK = {
    open: function (t) { return t.status !== 'DONE'; },
    mine: function (t, a) { return isReporter_(a, t); },
    assigned: function (t, a) { return normEmail(t.assignee) === me_(a); },
    myApproval: function (t, a) { return a.role === ROLES.LEAD && t.status === 'PENDING_APPROVAL'; },
    myConfirm: function (t, a) { return a.role === ROLES.LEAD && t.status === 'TEST_OK'; },
    selfApproved: function (t) { return t.approval_mode === 'SELF' && t.status !== 'DONE'; },
    needInfo: function (t, a) { return isReporter_(a, t) && t.status === 'NEED_INFO'; },
    myTest: function (t, a) { return normEmail(t.tester) === me_(a) && t.status === 'READY_TEST'; },
    newForMe: function (t, a) { return normEmail(t.assignee) === me_(a) && t.status === 'TODO'; },
    myFix: function (t, a) { return normEmail(t.assignee) === me_(a) && t.status === 'TEST_FAIL'; },
    overdue: function (t) { return isOverdue_(t); },
    returned2: function (t) { return num_(t.return_count) + num_(t.reopen_count) > 2; },
  };

  function list(actor, q) {
    q = q || {};
    const rows = filterRows_(actor, q);
    const pageSize = Math.min(100, Math.max(5, num_(q.pageSize) || 25));
    const total = rows.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, num_(q.page) || 1));
    return {
      total: total, page: page, pages: pages, pageSize: pageSize,
      items: rows.slice((page - 1) * pageSize, page * pageSize).map(toClientSummary_),
    };
  }

  /** Lọc + sắp xếp task theo bộ lọc của trang Danh sách (dùng chung cho xuất Excel). */
  function filterRows_(actor, q) {
    let rows = Repo.all(SHEETS.TASKS).filter(function (t) { return canView(actor, t); });

    if (q.quick) {
      const fn = QUICK[q.quick];
      if (!fn) throw appError('VALIDATION', 'Bộ lọc nhanh không hợp lệ.');
      rows = rows.filter(function (t) { return fn(t, actor); });
    }
    const statuses = Array.isArray(q.status) ? q.status : (q.status ? [q.status] : []);
    if (statuses.length) rows = rows.filter(function (t) { return statuses.indexOf(String(t.status)) >= 0; });
    if (q.unit) rows = rows.filter(function (t) { return splitCsv_(t.unit_codes).indexOf(String(q.unit)) >= 0; });
    if (q.type) rows = rows.filter(function (t) { return t.type === q.type; });
    if (q.module) rows = rows.filter(function (t) { return t.module === q.module; });
    if (q.priority) rows = rows.filter(function (t) { return t.priority === q.priority; });
    if (q.assignee) rows = rows.filter(function (t) { return normEmail(t.assignee) === normEmail(q.assignee); });
    if (q.reporter) rows = rows.filter(function (t) { return normEmail(t.reporter) === normEmail(q.reporter); });
    if (q.approvalMode) rows = rows.filter(function (t) { return t.approval_mode === q.approvalMode; });
    if (q.from) { const f = String(q.from); rows = rows.filter(function (t) { return toDay(t.created_at) >= f; }); }
    if (q.to) { const to = String(q.to); rows = rows.filter(function (t) { return toDay(t.created_at) <= to; }); }
    if (q.text) {
      const words = foldText(q.text).split(/\s+/).filter(function (w) { return w; });
      rows = rows.filter(function (t) {
        const hay = foldText([t.id, t.title, t.description, t.menu_path, t.rpt_code, t.labels, t.legacy_ref].join(' '));
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });
    }

    const time = function (v) { const d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? 0 : d.getTime(); };
    const sorters = {
      updated_desc: function (a, b) { return time(b.updated_at) - time(a.updated_at); },
      created_desc: function (a, b) { return time(b.created_at) - time(a.created_at); },
      created_asc: function (a, b) { return time(a.created_at) - time(b.created_at); },
      due_asc: function (a, b) {
        const da = toDay(a.due_date) || '9999', db = toDay(b.due_date) || '9999';
        return da < db ? -1 : da > db ? 1 : 0;
      },
      priority: function (a, b) {
        const pa = PRIORITY_ORDER[a.priority] !== undefined ? PRIORITY_ORDER[a.priority] : 9;
        const pb = PRIORITY_ORDER[b.priority] !== undefined ? PRIORITY_ORDER[b.priority] : 9;
        return pa - pb || time(b.updated_at) - time(a.updated_at);
      },
    };
    const sorter = sorters[q.sort] || sorters.updated_desc;
    // Cùng giá trị sắp xếp thì task mới hơn (mã lớn hơn) đứng trước.
    rows.sort(function (a, b) { return sorter(a, b) || (b._row - a._row); });
    return rows;
  }

  // ---------- File đính kèm (lưu trên Drive của Team Lead, không chia sẻ công khai) ----------
  function folder_() {
    const id = String(getConfig('DRIVE_FOLDER_ID') || '').trim();
    if (id) {
      try { return DriveApp.getFolderById(id); } catch (e) { /* thư mục bị xóa: tạo lại */ }
    }
    const f = DriveApp.createFolder('QuanLyTask_DTP - File dinh kem');
    const cfg = Repo.findOne(SHEETS.CONFIG, function (r) { return r.key === 'DRIVE_FOLDER_ID'; });
    if (cfg) Repo.update(SHEETS.CONFIG, cfg._row, { value: f.getId() });
    else Repo.insert(SHEETS.CONFIG, { key: 'DRIVE_FOLDER_ID', value: f.getId(), note: 'Thư mục Drive chứa file đính kèm' });
    CacheService.getScriptCache().remove('config_map');
    return f;
  }

  /** Gọi Drive; lỗi thiếu quyền được đổi thành thông báo dễ hiểu cho người dùng. */
  function withDrive_(fn) {
    try {
      return fn();
    } catch (e) {
      if (e instanceof AppError) throw e;
      if (/permission|authoriz|quyền|cấp phép/i.test(String(e && e.message))) {
        throw appError('SETUP', 'App chưa được cấp quyền Google Drive. Team Lead mở Google Sheet → menu Quản lý task → ' +
          'Cấp quyền Google Drive (file đính kèm) → bấm Cho phép, rồi thử lại.');
      }
      throw e;
    }
  }

  function cleanFileName_(name) {
    const s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120);
    return s || 'file';
  }

  function upload(actor, p) {
    p = p || {};
    const mime = String(p.mime || '').toLowerCase();
    if (!UPLOAD_MIME.test(mime)) throw appError('VALIDATION', 'Chỉ đính kèm được ảnh (PNG, JPG, GIF, WEBP), PDF, Word, Excel hoặc TXT.');
    const data = String(p.data || '');
    if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) throw appError('VALIDATION', 'Dữ liệu file không hợp lệ.');
    const maxMb = getConfigNumber('MAX_UPLOAD_MB') || 5;
    const bytes = Math.floor(data.length * 3 / 4);
    if (bytes > maxMb * 1024 * 1024) throw appError('VALIDATION', 'File quá lớn (tối đa ' + maxMb + ' MB).');
    const name = cleanFileName_(p.name);

    return Repo.withLock(function () {
      const t = requireTask_(actor, p.taskId);
      if (!canAttach(actor, t)) throw appError('FORBIDDEN', 'Không thêm được file vào task này.');
      const blob = Utilities.newBlob(Utilities.base64Decode(data), mime, t.id + '_' + name);
      const file = withDrive_(function () { return folder_().createFile(blob); });
      const now = new Date();
      const att = {
        id: 'F' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), task_id: String(t.id), drive_file_id: file.getId(),
        name: name, mime: mime, url: '', by: me_(actor), at: now, is_deleted: 'N',
      };
      Repo.insert(SHEETS.ATTACHMENTS, att);
      addHistory_(t.id, '_attach', '', name, actor, now);
      return { id: att.id, name: name, mime: mime, by: att.by, at: toClientValue(now), canRemove: true };
    });
  }

  function findAttachment_(id) {
    return Repo.findOne(SHEETS.ATTACHMENTS, function (a) { return a.id === String(id || '') && !isYes(a.is_deleted); });
  }

  /** Trả nội dung file (base64) để xem trong app – người xem không cần quyền Drive. */
  function download(actor, p) {
    const a = findAttachment_(p && p.id);
    if (!a) throw appError('NOT_FOUND', 'Không tìm thấy file.');
    requireTask_(actor, a.task_id);
    const blob = withDrive_(function () { return DriveApp.getFileById(String(a.drive_file_id)).getBlob(); });
    return { id: String(a.id), name: String(a.name), mime: String(a.mime), data: Utilities.base64Encode(blob.getBytes()) };
  }

  function removeAttachment(actor, p) {
    return Repo.withLock(function () {
      const a = findAttachment_(p && p.id);
      if (!a) throw appError('NOT_FOUND', 'Không tìm thấy file.');
      const t = requireTask_(actor, a.task_id);
      if (!canAttach(actor, t) || (actor.role !== ROLES.LEAD && normEmail(a.by) !== me_(actor))) {
        throw appError('FORBIDDEN', 'Chỉ người tải lên hoặc Team Lead được xóa file này.');
      }
      const now = new Date();
      Repo.update(SHEETS.ATTACHMENTS, a._row, { is_deleted: 'Y' });
      addHistory_(t.id, '_detach', a.name, '', actor, now);
      return { id: String(a.id) };
    });
  }

  return {
    canView: canView, canEdit: canEdit, canDelete: canDelete,
    create: create, update: update, remove: remove, get: get, list: list,
    upload: upload, download: download, removeAttachment: removeAttachment,
    ensureFolder: folder_,
    QUICK_KEYS: Object.keys(QUICK),
    // Dùng chung với WorkflowService
    _i: {
      findTask: findTask_, requireTask: requireTask_, cleanFields: cleanFields_, applyFields: applyFields_,
      addHistory: addHistory_, toClientSummary: toClientSummary_, toClientTask: toClientTask_, splitCsv: splitCsv_,
      num: num_, nextId: nextId_, isOverdue: isOverdue_, APPROVAL_STATUSES: APPROVAL_STATUSES, filterRows: filterRows_,
    },
  };
})();
