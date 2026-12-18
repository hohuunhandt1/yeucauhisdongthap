/**
 * Utils.gs – hàm tiện ích dùng chung: lỗi nghiệp vụ, băm, sinh token/OTP, email, ngày giờ.
 */

/** Lỗi nghiệp vụ: được trả về cho giao diện với code + message tiếng Việt. */
function AppError(code, message) {
  this.name = 'AppError';
  this.code = code;
  this.message = message;
}
AppError.prototype = Object.create(Error.prototype);
AppError.prototype.constructor = AppError;

function appError(code, message) {
  return new AppError(code, message);
}

/** SHA-256, trả về chuỗi hex. */
function sha256Hex(text) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/** Muối bí mật sinh một lần khi setup, lưu trong Script Properties (không nằm trong Sheet). */
function getSecretSalt() {
  const props = PropertiesService.getScriptProperties();
  let salt = props.getProperty('SECRET_SALT');
  if (!salt) {
    salt = randomToken();
    props.setProperty('SECRET_SALT', salt);
  }
  return salt;
}

/** Băm token/OTP có muối – chỉ bản băm được lưu lại. */
function hashSecret(value) {
  return sha256Hex(getSecretSalt() + ':' + String(value));
}

/** Token ngẫu nhiên 64 ký tự hex (2 UUID v4). */
function randomToken() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
}

/** Mã OTP 6 chữ số, lấy từ băm của một UUID ngẫu nhiên. */
function randomOtp() {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid(), Utilities.Charset.UTF_8);
  let n = 0;
  for (let i = 0; i < 4; i++) n = n * 256 + (bytes[i] < 0 ? bytes[i] + 256 : bytes[i]);
  const s = String(n % 1000000);
  return ('000000' + s).slice(-6);
}

function normEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email);
}

function isHexToken(token) {
  return /^[a-f0-9]{64}$/.test(String(token || ''));
}

/** So sánh chuỗi không rò rỉ thời gian. */
function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 3600 * 1000);
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

/** Chuyển giá trị ô (Date, Y/N…) về dạng gửi được cho trình duyệt. */
function toClientValue(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  return v;
}

/** Ngày (Date) → 'yyyy-MM-dd' theo giờ Việt Nam; '' nếu trống. */
function toDay(v) {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, APP.TZ, 'yyyy-MM-dd');
}

/** 'yyyy-MM-dd' → Date lúc 12:00 trưa giờ Việt Nam (tránh lệch ngày do múi giờ); '' nếu trống. */
function parseDay(s) {
  const str = String(s || '').trim();
  if (!str) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) throw appError('VALIDATION', 'Ngày không hợp lệ: ' + str);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 5, 0, 0));
  if (toDay(d) !== str) throw appError('VALIDATION', 'Ngày không hợp lệ: ' + str);
  return d;
}

/** Bỏ dấu tiếng Việt + chữ thường, dùng cho tìm kiếm. */
function foldText(s) {
  return String(s === null || s === undefined ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
}

function isYes(v) {
  return v === true || String(v).toUpperCase() === 'Y' || String(v).toUpperCase() === 'TRUE';
}

/** Escape HTML cho nội dung email. */
function escapeHtml(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Ghi log lỗi vào sheet Logs (không bao giờ ném lỗi). */
function logError(action, user, err) {
  try {
    Repo.insert(SHEETS.LOGS, {
      at: new Date(),
      level: 'ERROR',
      action: action || '',
      user: user || '',
      message: String((err && err.message) || err),
      stack: String((err && err.stack) || '').slice(0, 2000),
    });
  } catch (e) {
    console.error(e);
  }
}
