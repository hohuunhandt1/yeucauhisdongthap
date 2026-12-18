/**
 * WorkTime.gs – tính số giờ làm việc giữa hai thời điểm (mục 4.4 kế hoạch).
 * Chỉ tính khung giờ hành chính (Config WORK_HOURS), ngày làm việc (WORK_DAYS) và bỏ ngày trong sheet Holidays.
 * Giờ Việt Nam = UTC+7 cố định (không có giờ mùa hè) nên tính trực tiếp theo mili-giây.
 */
const WorkTime = (function () {
  const OFFSET = 7 * 3600 * 1000;
  const DAY = 24 * 3600 * 1000;
  const DEFAULT_HOURS = '07:30-11:30,13:30-17:00';

  function parseWindows_(s) {
    return String(s || '').split(',').map(function (part) {
      const m = /^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$/.exec(part);
      if (!m) return null;
      const a = (Number(m[1]) * 60 + Number(m[2])) * 60000;
      const b = (Number(m[3]) * 60 + Number(m[4])) * 60000;
      return b > a && b <= DAY ? [a, b] : null;
    }).filter(function (w) { return w; });
  }

  function dayKey_(localMs) {
    const d = new Date(localMs);
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  }

  /** Ngày nghỉ: ô kiểu Date, hoặc chuỗi yyyy-MM-dd / dd/MM/yyyy. */
  function holidayKey_(v) {
    if (v instanceof Date) return isNaN(v.getTime()) ? '' : dayKey_(v.getTime() + OFFSET);
    const s = String(v || '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    return '';
  }

  /** Đọc cấu hình một lần cho mỗi lượt xử lý. */
  function settings() {
    let windows = parseWindows_(getConfig('WORK_HOURS'));
    if (!windows.length) windows = parseWindows_(DEFAULT_HOURS);
    let days = String(getConfig('WORK_DAYS') || '').split(',').map(Number)
      .filter(function (n) { return n >= 1 && n <= 7; });
    if (!days.length) days = [1, 2, 3, 4, 5];
    const holidays = {};
    Repo.all(SHEETS.HOLIDAYS).forEach(function (h) {
      const k = holidayKey_(h.date);
      if (k) holidays[k] = true;
    });
    return { windows: windows, days: days, holidays: holidays };
  }

  function time_(v) {
    const d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? NaN : d.getTime();
  }

  /** Số giờ làm việc trong [from, to), làm tròn 2 chữ số. */
  function hours(from, to, s) {
    s = s || settings();
    const a = time_(from) + OFFSET;
    const b = time_(to) + OFFSET;
    if (!(b > a)) return 0;
    let total = 0;
    let guard = 0;
    for (let d = Math.floor(a / DAY) * DAY; d < b && guard < 4000; d += DAY, guard++) {
      const wd = new Date(d).getUTCDay() || 7; // 1 = Thứ 2 … 7 = Chủ nhật
      if (s.days.indexOf(wd) < 0 || s.holidays[dayKey_(d)]) continue;
      s.windows.forEach(function (w) {
        const st = Math.max(a, d + w[0]);
        const en = Math.min(b, d + w[1]);
        if (en > st) total += en - st;
      });
    }
    return Math.round(total / 36000) / 100;
  }

  /** Số giờ của một ngày làm việc (mặc định 7,5). */
  function hoursPerDay(s) {
    s = s || settings();
    const ms = s.windows.reduce(function (sum, w) { return sum + (w[1] - w[0]); }, 0);
    return Math.round(ms / 36000) / 100 || 7.5;
  }

  function isWorkDay_(d, s) {
    const wd = new Date(d).getUTCDay() || 7;
    return s.days.indexOf(wd) >= 0 && !s.holidays[dayKey_(d)];
  }

  /** Ngày (yyyy-MM-dd) sau n ngày làm việc kể từ ngày của `start` (không tính ngày bắt đầu). */
  function addWorkDays(start, n, s) {
    s = s || settings();
    let d = Math.floor((time_(start) + OFFSET) / DAY) * DAY;
    let count = 0;
    let guard = 0;
    while (count < n && guard < 800) {
      d += DAY; guard++;
      if (isWorkDay_(d, s)) count++;
    }
    return dayKey_(d);
  }

  /** Số ngày làm việc trong khoảng (hôm nay, ngày hạn] – 0 nếu hạn là hôm nay; -1 nếu đã quá hạn. */
  function workDaysUntil(now, dayKey, s) {
    s = s || settings();
    const today = Math.floor((time_(now) + OFFSET) / DAY) * DAY;
    const todayKey = dayKey_(today);
    if (dayKey < todayKey) return -1;
    let count = 0;
    let guard = 0;
    for (let d = today + DAY; dayKey_(d) <= dayKey && guard < 800; d += DAY, guard++) {
      if (isWorkDay_(d, s)) count++;
    }
    return count;
  }

  return { settings: settings, hours: hours, hoursPerDay: hoursPerDay, addWorkDays: addWorkDays, workDaysUntil: workDaysUntil };
})();
