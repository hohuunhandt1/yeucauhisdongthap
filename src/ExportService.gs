/**
 * ExportService.gs – xuất báo cáo Excel (.xlsx) / PDF (mục 5, giai đoạn 2, mục 18 kế hoạch).
 * Cách làm: tạo một Google Sheet tạm trên Drive của Team Lead → xuất qua link export của Google → chuyển
 * file tạm vào Thùng rác → trả nội dung (base64) cho trình duyệt tải về.
 *  - export.tasks: danh sách task theo bộ lọc đang dùng ở trang Danh sách (ai cũng xuất được, chỉ task mình được xem).
 *  - export.month: báo cáo tháng gồm Tổng hợp, Theo đơn vị, Theo DEV, Theo BA, Nghiệm thu Outsource (Team Lead, BA).
 */
const ExportService = (function () {
  const MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf' };
  const MAX_ROWS = 5000;

  function format_(p) {
    const f = String((p && p.format) || 'xlsx').toLowerCase();
    if (!MIME[f]) throw appError('VALIDATION', 'Định dạng chỉ là xlsx hoặc pdf.');
    return f;
  }

  function day_(v) { const d = toDay(v); return d ? d.split('-').reverse().join('/') : ''; }
  function r1_(x) { return x === null || x === undefined || x === '' ? '' : Math.round(Number(x) * 10) / 10; }

  /** Ô dạng chữ bắt đầu bằng = + - @ được ghi như văn bản (không thành công thức). */
  function cell_(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
    return v;
  }

  function lookups_() {
    const units = {};
    Repo.all(SHEETS.UNITS).forEach(function (u) { units[String(u.code)] = String(u.short_name || u.full_name || u.code); });
    const people = {};
    Repo.all(SHEETS.USERS).forEach(function (u) { people[normEmail(u.email)] = String(u.name || u.email); });
    const st = {};
    STATUS_SEED.forEach(function (s) { st[s[0]] = s[1]; });
    const ty = {};
    TASK_TYPES.forEach(function (t) { ty[t[0]] = t[1]; });
    const pr = {};
    PRIORITIES.forEach(function (p) { pr[p[0]] = p[1]; });
    return {
      units: function (csv) { return TaskService._i.splitCsv(csv).map(function (c) { return units[c] || c; }).join(', '); },
      person: function (e) { e = normEmail(e); return e ? (people[e] || e) : ''; },
      status: function (c) { return st[c] || c || ''; },
      type: function (c) { return ty[c] || c || ''; },
      prio: function (c) { return pr[c] || c || ''; },
    };
  }

  /**
   * Tạo file từ các bảng. sheets: [{ name, header: [...], rows: [[...]], note }] → { name, mime, base64, size }
   */
  function build_(title, sheets, format) {
    const ss = SpreadsheetApp.create(title);
    const fileId = ss.getId();
    try {
      sheets.forEach(function (s, i) {
        const sh = i === 0 ? ss.getSheets()[0].setName(s.name) : ss.insertSheet(s.name);
        let r = 1;
        if (s.note) { sh.getRange(1, 1).setValue(cell_(s.note)).setFontStyle('italic'); r = 3; }
        const values = [s.header].concat(s.rows.length ? s.rows : [s.header.map(function (_, j) { return j ? '' : '(không có dữ liệu)'; })]);
        sh.getRange(r, 1, values.length, s.header.length).setValues(values.map(function (row) { return row.map(cell_); }));
        sh.getRange(r, 1, 1, s.header.length).setFontWeight('bold').setBackground('#e2e8f0');
        sh.setFrozenRows(r);
        sh.autoResizeColumns(1, s.header.length);
      });
      SpreadsheetApp.flush();
      let url = 'https://docs.google.com/spreadsheets/d/' + fileId + '/export?format=' + format;
      if (format === 'pdf') url += '&size=A4&portrait=false&fitw=true&gridlines=true&sheetnames=true&printtitle=false&pagenum=CENTER&fzr=true';
      const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
      if (res.getResponseCode() !== 200) throw appError('INTERNAL', 'Google không xuất được file (HTTP ' + res.getResponseCode() + '). Thử lại sau ít phút.');
      const bytes = res.getBlob().getBytes();
      return { name: title + '.' + format, mime: MIME[format], base64: Utilities.base64Encode(bytes), size: bytes.length };
    } finally {
      try { DriveApp.getFileById(fileId).setTrashed(true); } catch (e) { /* bỏ qua */ }
    }
  }

  function stamp_() { return Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd HHmm'); }

  /** Danh sách task theo bộ lọc (q giống trang Danh sách). */
  function tasks(actor, p) {
    p = p || {};
    const format = format_(p);
    const rows = TaskService._i.filterRows(actor, p.filters || {});
    if (rows.length > MAX_ROWS) throw appError('VALIDATION', 'Quá nhiều task (' + rows.length + '). Hãy lọc bớt (tối đa ' + MAX_ROWS + ').');
    const L = lookups_();
    const header = ['Mã', 'Tiêu đề', 'Loại', 'Phân hệ', 'Đơn vị', 'Ưu tiên', 'Trạng thái', 'Người tạo', 'DEV', 'Người test',
      'Cách duyệt', 'Ngày tạo', 'Ngày duyệt', 'Hạn', 'Quá hạn', 'Ngày hoàn thành', 'Giờ DEV', 'Giờ BA test', 'Số lần bị trả về',
      'Số vòng sửa lỗi', 'Report / RPT', 'Đường dẫn chức năng', 'Nguồn'];
    const data = rows.map(function (t) {
      return [String(t.id), String(t.title || ''), L.type(t.type), String(t.module || ''), L.units(t.unit_codes), L.prio(t.priority),
        L.status(t.status), L.person(t.reporter), L.person(t.assignee), L.person(t.tester),
        t.approval_mode === 'SELF' ? 'BA tự duyệt' : (t.approval_mode === 'LEAD' ? 'Team Lead duyệt' : ''),
        day_(t.created_at), day_(t.approved_at), day_(t.due_date), TaskService._i.isOverdue(t) ? 'Quá hạn' : '', day_(t.confirmed_at),
        r1_(t.dev_hours), r1_(t.ba_test_hours), Number(t.return_count) || 0, Number(t.reopen_count) || 0,
        String(t.rpt_code || ''), String(t.menu_path || ''), String(t.legacy_ref || '') ? 'Excel cũ' : ''];
    });
    return build_('Danh sach task ' + stamp_(), [{ name: 'Danh sách task', header: header, rows: data,
      note: 'Xuất lúc ' + Utilities.formatDate(new Date(), APP.TZ, 'dd/MM/yyyy HH:mm') + ' bởi ' + L.person(actor.email) + ' – ' + data.length + ' task' }], format);
  }

  /** Báo cáo tháng (yyyy-MM). */
  function month(actor, p) {
    p = p || {};
    if (actor.role === ROLES.DEV) throw appError('FORBIDDEN', 'Báo cáo tháng dành cho Team Lead và BA.');
    const format = format_(p);
    const m = String(p.month || '');
    if (!/^\d{4}-\d{2}$/.test(m)) throw appError('VALIDATION', 'Vui lòng chọn tháng.');
    const inMonth = function (v) { const d = toDay(v); return d && d.slice(0, 7) === m; };
    const L = lookups_();
    const tr = ReportService.timeReport(actor, { month: m });
    const hpd = tr.hoursPerDay || 7.5;
    const days = function (st) { return st && st.n ? r1_(st.avg / hpd) : ''; };
    const all = Repo.all(SHEETS.TASKS).filter(function (t) { return !isYes(t.is_deleted); });
    const created = all.filter(function (t) { return inMonth(t.created_at); });
    const done = all.filter(function (t) { return t.status === 'DONE' && inMonth(t.confirmed_at); });
    const open = all.filter(function (t) { return t.status !== 'DONE'; });
    const label = m.slice(5) + '/' + m.slice(0, 4);

    const summary = [
      ['Tháng', label],
      ['Yêu cầu tạo mới trong tháng', created.length],
      ['Hoàn thành (Team Lead xác nhận) trong tháng', done.length],
      ['Đang mở (tại thời điểm xuất)', open.length],
      ['Quá hạn (tại thời điểm xuất)', open.filter(function (t) { return TaskService._i.isOverdue(t); }).length],
      ['BA tự duyệt trong tháng', tr.ba.reduce(function (s, b) { return s + b.self; }, 0)],
      ['Gửi Team Lead duyệt trong tháng', tr.ba.reduce(function (s, b) { return s + b.toLead; }, 0)],
      ['Thời gian Team Lead duyệt TB (giờ)', tr.lead && tr.lead.approve.n ? r1_(tr.lead.approve.avg) : ''],
      ['Thời gian Team Lead xác nhận TB (giờ)', tr.lead && tr.lead.confirm.n ? r1_(tr.lead.confirm.avg) : ''],
    ];
    STATUS_SEED.forEach(function (s) {
      if (s[0] === 'DONE') return;
      summary.push(['Đang ở trạng thái: ' + s[1], open.filter(function (t) { return t.status === s[0]; }).length]);
    });

    const units = {};
    const unitRow = function (c) { return units[c] = units[c] || [L.units(c), 0, 0, 0]; };
    created.forEach(function (t) { TaskService._i.splitCsv(t.unit_codes).forEach(function (c) { unitRow(c)[1]++; }); });
    done.forEach(function (t) { TaskService._i.splitCsv(t.unit_codes).forEach(function (c) { unitRow(c)[2]++; }); });
    open.forEach(function (t) { TaskService._i.splitCsv(t.unit_codes).forEach(function (c) { unitRow(c)[3]++; }); });
    const unitRows = Object.keys(units).map(function (k) { return units[k]; }).sort(function (a, b) { return String(a[0]).localeCompare(String(b[0])); });

    const devRows = tr.dev.map(function (d) {
      return [d.name, d.received, d.done, d.openNow, days(d.pickup), days(d.implement), days(d.fix),
        d.firstPassRate === null ? '' : d.firstPassRate, d.avgRounds === null ? '' : d.avgRounds,
        d.holding ? d.holding.id + ' (' + r1_(d.holding.hours / hpd) + ' ngày)' : ''];
    });
    const baRows = tr.ba.map(function (b) {
      return [b.name, b.created, b.self, b.toLead, b.selfRate === null ? '' : b.selfRate, b.returned,
        b.test.n ? r1_(b.test.avg) : '', b.needInfo.n ? r1_(b.needInfo.avg) : '', b.waitingTest];
    });
    const accRows = done.sort(function (a, b) { return String(L.person(a.assignee)).localeCompare(String(L.person(b.assignee))) || String(a.id).localeCompare(String(b.id)); })
      .map(function (t) {
        return [L.person(t.assignee), String(t.id), String(t.title || ''), L.type(t.type), L.units(t.unit_codes), L.person(t.reporter),
          day_(t.approved_at), day_(t.dev_done_at), day_(t.confirmed_at), r1_(t.dev_hours), r1_((Number(t.dev_hours) || 0) / hpd),
          Number(t.reopen_count) || 0, String(t.rpt_code || ''), String(t.legacy_ref || '') ? 'Chuyển từ Excel (giờ chỉ tính từ lúc chuyển)' : ''];
      });

    return build_('Bao cao thang ' + m, [
      { name: 'Tổng hợp', header: ['Chỉ số', 'Giá trị'], rows: summary,
        note: 'Báo cáo tháng ' + label + ' – xuất ' + Utilities.formatDate(new Date(), APP.TZ, 'dd/MM/yyyy HH:mm') + '. Thời gian tính theo giờ làm việc (1 ngày = ' + hpd + ' giờ).' },
      { name: 'Theo đơn vị', header: ['Đơn vị', 'Tạo mới trong tháng', 'Hoàn thành trong tháng', 'Đang mở'], rows: unitRows },
      { name: 'Theo DEV', header: ['DEV', 'Nhận', 'Hoàn thành', 'Đang giữ', 'Nhận việc TB (ngày)', 'Thực hiện TB (ngày)',
        'Sửa lỗi TB (ngày)', 'Đạt ngay lần test đầu (%)', 'Số vòng sửa TB', 'Giữ lâu nhất'], rows: devRows },
      { name: 'Theo BA', header: ['BA', 'Tạo', 'Tự duyệt', 'Gửi Lead', 'Tỷ lệ tự duyệt (%)', 'Bị trả về', 'Test TB (giờ)',
        'Bổ sung TB (giờ)', 'Đang chờ test'], rows: baRows },
      { name: 'Nghiệm thu Outsource', header: ['DEV', 'Mã', 'Tiêu đề', 'Loại', 'Đơn vị', 'BA', 'Ngày duyệt', 'Ngày upcode (lần cuối)',
        'Ngày xác nhận', 'Giờ DEV', 'Ngày DEV', 'Số vòng sửa lỗi', 'Report / RPT', 'Ghi chú'], rows: accRows,
        note: 'Task Team Lead xác nhận hoàn thành trong tháng ' + label + ': ' + accRows.length },
    ], format);
  }

  return { tasks: tasks, month: month };
})();
