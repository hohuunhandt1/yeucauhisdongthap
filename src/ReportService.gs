/**
 * ReportService.gs – Dashboard cơ bản và báo cáo "Thời gian thực hiện" DEV/BA (mục 4.4, 5.10 kế hoạch).
 * Số liệu thời gian lấy hoàn toàn từ StatusLog (giờ làm việc). Task chuyển từ Excel (legacy_ref) không tính
 * vào báo cáo thời gian vì không có dữ liệu theo bước.
 * Quyền: Team Lead, BA xem tất cả; DEV chỉ xem số liệu của mình.
 */
const ReportService = (function () {
  const OPEN_CATS = ['APPROVAL', 'TODO', 'IN_PROGRESS', 'TESTING', 'VERIFY'];

  function me_(a) { return normEmail(a.email); }

  function catOf_() {
    const m = {};
    STATUS_SEED.forEach(function (s) { m[s[0]] = s[2]; });
    return m;
  }

  function month_(v) {
    const d = toDay(v);
    return d ? d.slice(0, 7) : '';
  }

  function round_(n) { return Math.round(n * 100) / 100; }

  function stats_(arr) {
    if (!arr.length) return { n: 0, avg: null, median: null };
    const s = arr.slice().sort(function (a, b) { return a - b; });
    const mid = Math.floor(s.length / 2);
    const med = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    return { n: s.length, avg: round_(s.reduce(function (x, y) { return x + y; }, 0) / s.length), median: round_(med) };
  }

  function people_() {
    const m = {};
    Repo.all(SHEETS.USERS).forEach(function (u) { m[normEmail(u.email)] = u; });
    return m;
  }

  // ---------- Dashboard ----------
  /**
   * @param {Object} q { unit }
   */
  function dashboard(actor, q) {
    q = q || {};
    const TS = TaskService._i;
    const me = me_(actor);
    const isDev = actor.role === ROLES.DEV;
    const now = new Date();
    const thisMonth = month_(now);
    const cat = catOf_();
    let rows = Repo.all(SHEETS.TASKS).filter(function (t) { return TaskService.canView(actor, t); });
    if (isDev) rows = rows.filter(function (t) { return normEmail(t.assignee) === me || normEmail(t.reporter) === me; });
    if (q.unit) rows = rows.filter(function (t) { return TS.splitCsv(t.unit_codes).indexOf(String(q.unit)) >= 0; });

    const open = rows.filter(function (t) { return t.status !== 'DONE'; });
    const ages = WorkflowService.ageInfo(open, now);
    const byStatus = {};
    rows.forEach(function (t) {
      if (t.status === 'DONE' && month_(t.confirmed_at || t.updated_at) !== thisMonth) return;
      byStatus[t.status] = (byStatus[t.status] || 0) + 1;
    });

    // Theo DEV: task đang mở theo nhóm trạng thái + hoàn thành trong tháng.
    const byDev = {};
    const devRow = function (e) {
      return byDev[e] = byDev[e] || { email: e, TODO: 0, IN_PROGRESS: 0, TESTING: 0, VERIFY: 0, open: 0, doneMonth: 0, alerts: 0, overdue: 0 };
    };
    // Theo BA (người tạo): nháp/chờ duyệt, đang làm, chờ mình test.
    const byBa = {};
    const baRow = function (e) {
      return byBa[e] = byBa[e] || { email: e, approval: 0, inDev: 0, waitTest: 0, open: 0, doneMonth: 0, createdMonth: 0 };
    };
    const byUnit = {};
    rows.forEach(function (t) {
      const c = cat[t.status];
      const dev = normEmail(t.assignee);
      const ba = normEmail(t.reporter);
      const doneMonth = t.status === 'DONE' && month_(t.confirmed_at || t.updated_at) === thisMonth;
      if (dev && c !== 'APPROVAL') {
        const d = devRow(dev);
        if (t.status === 'DONE') { if (doneMonth) d.doneMonth++; } else {
          d.open++;
          if (d[c] !== undefined) d[c]++;
          if (ages[String(t.id)] && ages[String(t.id)].kind === 'DEV') d.alerts++;
          if (TS.isOverdue(t)) d.overdue++;
        }
      }
      if (ba && !isDev) {
        const b = baRow(ba);
        if (month_(t.created_at) === thisMonth) b.createdMonth++;
        if (t.status === 'DONE') { if (doneMonth) b.doneMonth++; } else {
          b.open++;
          if (c === 'APPROVAL') b.approval++; else if (t.status === 'READY_TEST') b.waitTest++; else b.inDev++;
        }
      }
      TS.splitCsv(t.unit_codes).forEach(function (u) {
        const r = byUnit[u] = byUnit[u] || { unit: u, open: 0, doneMonth: 0 };
        if (t.status === 'DONE') { if (doneMonth) r.doneMonth++; } else r.open++;
      });
    });

    const summary = function (t) {
      const o = TS.toClientSummary(t);
      const a = ages[String(t.id)];
      o.ageHours = a ? a.ageHours : 0;
      o.alert = a ? a.alert : '';
      return o;
    };
    const sortVals = function (obj, k) { return Object.keys(obj).map(function (x) { return obj[x]; }).sort(function (a, b) { return b[k] - a[k]; }); };
    return {
      month: thisMonth,
      hoursPerDay: WorkTime.hoursPerDay(),
      totals: {
        open: open.length,
        doneMonth: rows.filter(function (t) { return t.status === 'DONE' && month_(t.confirmed_at || t.updated_at) === thisMonth; }).length,
        createdMonth: rows.filter(function (t) { return month_(t.created_at) === thisMonth; }).length,
        overdue: open.filter(TS.isOverdue).length,
        alerts: open.filter(function (t) { return ages[String(t.id)].alert; }).length,
        legacy: open.filter(function (t) { return String(t.legacy_ref || ''); }).length,
      },
      byStatus: STATUS_SEED.map(function (s) { return { code: s[0], count: byStatus[s[0]] || 0 }; }),
      byDev: sortVals(byDev, 'open'),
      byBa: sortVals(byBa, 'open'),
      byUnit: sortVals(byUnit, 'open'),
      alerts: open.filter(function (t) { return ages[String(t.id)].alert; })
        .sort(function (a, b) { return ages[String(b.id)].ageHours - ages[String(a.id)].ageHours; }).slice(0, 50).map(summary),
      overdue: open.filter(TS.isOverdue)
        .sort(function (a, b) { return toDay(a.due_date) < toDay(b.due_date) ? -1 : 1; }).slice(0, 50).map(summary),
    };
  }

  // ---------- Báo cáo thời gian ----------
  /**
   * @param {Object} q { month: 'yyyy-MM' (trống = tất cả), unit, type }
   */
  function timeReport(actor, q) {
    q = q || {};
    const TS = TaskService._i;
    const month = /^\d{4}-\d{2}$/.test(String(q.month || '')) ? String(q.month) : '';
    const inPeriod = function (v) { return !month || month_(v) === month; };
    const me = me_(actor);
    const isDev = actor.role === ROLES.DEV;
    const now = new Date();
    const users = people_();

    const tasks = {};
    Repo.all(SHEETS.TASKS).forEach(function (t) {
      if (isYes(t.is_deleted) || String(t.legacy_ref || '')) return;
      if (q.unit && TS.splitCsv(t.unit_codes).indexOf(String(q.unit)) < 0) return;
      if (q.type && t.type !== q.type) return;
      tasks[String(t.id)] = t;
    });
    const logsBy = {};
    Repo.all(SHEETS.STATUS_LOG).forEach(function (l) {
      const id = String(l.task_id);
      if (!tasks[id] || l.from_status === 'MIGRATED') return;
      (logsBy[id] = logsBy[id] || []).push(l);
    });

    const dev = {};
    const devRow = function (e) {
      return dev[e] = dev[e] || { email: e, received: 0, done: 0, pickup: [], implement: [], fix: {}, tested: 0, firstPass: 0, rounds: [], holding: null, openNow: 0 };
    };
    const ba = {};
    const baRow = function (e) {
      return ba[e] = ba[e] || { email: e, created: 0, self: 0, toLead: 0, returned: 0, test: [], needInfo: [], waitingTest: 0 };
    };
    const lead = { approve: [], confirm: [] };

    Object.keys(tasks).forEach(function (id) {
      const t = tasks[id];
      const logs = logsBy[id] || [];
      const reporter = normEmail(t.reporter);
      const tester = normEmail(t.tester) || reporter;
      if (inPeriod(t.created_at)) baRow(reporter).created++;
      let inProgSeen = false;
      let failedBefore = false;
      logs.forEach(function (l) {
        const from = String(l.from_status);
        const to = String(l.to_status);
        const h = Number(l.duration_in_from_hours) || 0;
        const owner = normEmail(l.assignee_at_time) || normEmail(t.assignee);
        const period = inPeriod(l.at);
        if (from === 'IN_PROGRESS') {
          // Lượt IN_PROGRESS đầu tiên = thời gian thực hiện; các lượt sau = sửa lỗi.
          if (period && owner) { if (!inProgSeen) devRow(owner).implement.push(h); else devRow(owner).fix[id] = (devRow(owner).fix[id] || 0) + h; }
          inProgSeen = true;
        }
        if (!period) {
          if (from === 'READY_TEST' && to === 'TEST_FAIL') failedBefore = true;
          return;
        }
        if (to === 'TODO' && owner) devRow(owner).received++;
        if (from === 'TODO' && owner) devRow(owner).pickup.push(h);
        if (from === 'TEST_FAIL' && owner) devRow(owner).fix[id] = (devRow(owner).fix[id] || 0) + h;
        if (from === 'READY_TEST') {
          baRow(tester).test.push(h);
          if (to === 'TEST_OK' && owner) {
            const d = devRow(owner);
            d.tested++;
            if (!failedBefore) d.firstPass++;
          }
          if (to === 'TEST_FAIL') failedBefore = true;
        }
        if (from === 'NEED_INFO') baRow(reporter).needInfo.push(h);
        if (from === 'DRAFT' && to === 'TODO') baRow(reporter).self++;
        if (from === 'DRAFT' && to === 'PENDING_APPROVAL') baRow(reporter).toLead++;
        if (from === 'PENDING_APPROVAL' && to === 'NEED_INFO') baRow(reporter).returned++;
        if (from === 'PENDING_APPROVAL') lead.approve.push(h);
        if (from === 'TEST_OK') lead.confirm.push(h);
        if (to === 'DONE' && owner) {
          const d = devRow(owner);
          d.done++;
          d.rounds.push(logs.filter(function (x) { return String(x.to_status) === 'TEST_FAIL'; }).length);
        }
      });
    });

    // Việc đang giữ (tính tới hiện tại) – không lọc theo tháng.
    const openRows = Object.keys(tasks).map(function (id) { return tasks[id]; }).filter(function (t) { return t.status !== 'DONE'; });
    const ages = WorkflowService.ageInfo(openRows, now);
    openRows.forEach(function (t) {
      const a = ages[String(t.id)];
      if (['TODO', 'IN_PROGRESS', 'TEST_FAIL'].indexOf(t.status) >= 0 && normEmail(t.assignee)) {
        const d = devRow(normEmail(t.assignee));
        d.openNow++;
        if (!d.holding || a.ageHours > d.holding.hours) d.holding = { id: String(t.id), title: String(t.title), status: String(t.status), hours: a.ageHours };
      }
      if (t.status === 'READY_TEST') baRow(normEmail(t.tester) || normEmail(t.reporter)).waitingTest++;
    });

    const name = function (e) { return users[e] ? String(users[e].name || e) : e; };
    const role = function (e) { return users[e] ? String(users[e].role) : ''; };
    let devOut = Object.keys(dev).filter(function (e) { return e && role(e) !== ROLES.BA; }).map(function (e) {
      const d = dev[e];
      const fix = Object.keys(d.fix).map(function (k) { return d.fix[k]; });
      return {
        email: e, name: name(e), received: d.received, done: d.done, openNow: d.openNow,
        pickup: stats_(d.pickup), implement: stats_(d.implement), fix: stats_(fix),
        tested: d.tested, firstPassRate: d.tested ? round_(d.firstPass / d.tested * 100) : null,
        avgRounds: d.rounds.length ? round_(d.rounds.reduce(function (x, y) { return x + y; }, 0) / d.rounds.length) : null,
        holding: d.holding,
      };
    });
    if (isDev) devOut = devOut.filter(function (d) { return d.email === me; });
    devOut.sort(function (a, b) { return a.name.localeCompare(b.name); });

    const baOut = isDev ? [] : Object.keys(ba).filter(function (e) { return e && role(e) !== ROLES.DEV; }).map(function (e) {
      const b = ba[e];
      const sent = b.self + b.toLead;
      return {
        email: e, name: name(e), created: b.created, self: b.self, toLead: b.toLead,
        selfRate: sent ? round_(b.self / sent * 100) : null, returned: b.returned,
        returnRate: b.toLead ? round_(b.returned / b.toLead * 100) : null,
        test: stats_(b.test), needInfo: stats_(b.needInfo), waitingTest: b.waitingTest,
      };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });

    const months = {};
    Repo.all(SHEETS.STATUS_LOG).forEach(function (l) { const m = month_(l.at); if (m) months[m] = true; });
    return {
      month: month, hoursPerDay: WorkTime.hoursPerDay(), months: Object.keys(months).sort().reverse(),
      dev: devOut, ba: baOut,
      lead: isDev ? null : { approve: stats_(lead.approve), confirm: stats_(lead.confirm) },
    };
  }

  return { dashboard: dashboard, timeReport: timeReport, _stats: stats_ };
})();
