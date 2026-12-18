/**
 * Config.gs – hằng số, tên sheet, cấu trúc cột (schema) và giá trị cấu hình mặc định.
 * Mọi file .gs dùng chung phạm vi toàn cục của Apps Script.
 */

const APP = {
  NAME: 'Quản lý yêu cầu HIS - Đồng Tháp',
  VERSION: '0.6.0-tuan6',
  TZ: 'Asia/Ho_Chi_Minh',
};

const ROLES = { LEAD: 'LEAD', BA: 'BA', DEV: 'DEV' };
const ROLE_LABELS = { LEAD: 'Team Lead', BA: 'BA', DEV: 'DEV' };

const USER_STATUS = {
  INVITED: 'INVITED', // đã mời, chưa đăng nhập lần đầu
  ACTIVE: 'ACTIVE',
  LOCKED: 'LOCKED',
  REVOKED: 'REVOKED', // lời mời bị thu hồi trước khi tham gia
};

const SHEETS = {
  USERS: 'Users',
  INVITES: 'Invites',
  SESSIONS: 'Sessions',
  TASKS: 'Tasks',
  STATUS_LOG: 'StatusLog',
  COMMENTS: 'Comments',
  HISTORY: 'History',
  ATTACHMENTS: 'Attachments',
  NOTIFY_QUEUE: 'NotifyQueue',
  UNITS: 'Units',
  TEMPLATES: 'Templates',
  STATUSES: 'Statuses',
  TRANSITIONS: 'Transitions',
  HOLIDAYS: 'Holidays',
  SPRINTS: 'Sprints',
  FILTERS: 'Filters',
  CONFIG: 'Config',
  LOGS: 'Logs',
  FEEDBACK: 'Feedback',
};

/** Cấu trúc cột của từng sheet (mục 4.1, 4.2 của kế hoạch). Setup sẽ tạo/bổ sung theo đây. */
const SCHEMA = {
  [SHEETS.USERS]: ['email', 'name', 'role', 'status', 'can_self_approve', 'invited_by', 'invited_at',
    'joined_at', 'last_login_at', 'notify_email', 'notify_telegram', 'telegram_chat_id',
    'notify_events', 'digest_time', 'notify_email_instant'],
  [SHEETS.INVITES]: ['token_hash', 'email', 'name', 'role', 'invited_by', 'created_at', 'expires_at',
    'used_at', 'revoked'],
  [SHEETS.SESSIONS]: ['token_hash', 'email', 'created_at', 'expires_at', 'last_seen_at', 'user_agent',
    'revoked'],
  [SHEETS.TASKS]: ['id', 'title', 'description', 'type', 'module', 'unit_codes', 'priority', 'status',
    'reporter', 'assignee', 'tester', 'approval_mode', 'approver', 'return_reason', 'return_count',
    'reopen_count', 'parent_id', 'template_id', 'menu_path', 'rpt_code', 'due_date', 'sprint_id',
    'labels', 'links', 'created_at', 'submitted_at', 'approved_at', 'started_at', 'dev_done_at',
    'test_ok_at', 'confirmed_at', 'confirmed_by', 'dev_hours', 'ba_test_hours', 'lead_wait_hours',
    'total_hours', 'updated_at', 'updated_by', 'version', 'is_deleted', 'legacy_ref'],
  [SHEETS.STATUS_LOG]: ['id', 'task_id', 'from_status', 'to_status', 'by', 'at', 'actor_role',
    'assignee_at_time', 'duration_in_from_hours', 'note'],
  [SHEETS.COMMENTS]: ['id', 'task_id', 'author', 'created_at', 'body', 'kind', 'is_deleted'],
  [SHEETS.HISTORY]: ['id', 'task_id', 'field', 'old_value', 'new_value', 'by', 'at'],
  [SHEETS.ATTACHMENTS]: ['id', 'task_id', 'drive_file_id', 'name', 'mime', 'url', 'by', 'at', 'is_deleted'],
  [SHEETS.NOTIFY_QUEUE]: ['id', 'to_email', 'channel', 'event', 'task_id', 'payload', 'created_at',
    'sent_at', 'retry', 'error'],
  [SHEETS.UNITS]: ['code', 'full_name', 'short_name', 'aliases', 'area', 'owner_email', 'active'],
  [SHEETS.TEMPLATES]: ['id', 'name', 'type', 'module', 'rpt_code', 'units_applied', 'note'],
  [SHEETS.STATUSES]: ['code', 'name', 'category', 'order', 'color', 'wip_limit'],
  [SHEETS.TRANSITIONS]: ['from', 'to', 'button_label', 'allowed_roles', 'condition', 'require_comment'],
  [SHEETS.HOLIDAYS]: ['date', 'name'],
  [SHEETS.SPRINTS]: ['id', 'name', 'start', 'end', 'goal', 'state'],
  [SHEETS.FILTERS]: ['id', 'owner', 'name', 'json_query', 'shared'],
  [SHEETS.CONFIG]: ['key', 'value', 'note'],
  [SHEETS.LOGS]: ['at', 'level', 'action', 'user', 'message', 'stack'],
  [SHEETS.FEEDBACK]: ['id', 'created_at', 'email', 'role', 'kind', 'page', 'task_id', 'body', 'client_info',
    'status', 'reply', 'replied_by', 'replied_at'],
};

/**
 * Sự kiện thông báo tức thời (mục 4.5). Mỗi người chọn sự kiện muốn nhận trong "Cài đặt của tôi"
 * (cột notify_events: danh sách mã; trống = nhận tất cả; NONE = không nhận gì).
 */
const NOTIFY_EVENTS = [
  ['APPROVAL', 'Có yêu cầu chờ duyệt', 'Team Lead'],
  ['NEED_INFO', 'Yêu cầu bị trả về cần bổ sung', 'BA tạo yêu cầu'],
  ['ASSIGNED', 'Được giao task', 'DEV'],
  ['READY_TEST', 'DEV đã upcode, chờ test', 'BA test'],
  ['TEST_FAIL', 'Kiểm tra chưa OK / Team Lead trả về', 'DEV'],
  ['TEST_OK', 'Kiểm tra OK, chờ xác nhận', 'Team Lead'],
  ['DONE', 'Task đã hoàn thành', 'BA, DEV'],
  ['COMMENT', 'Bình luận mới hoặc được nhắc tên (@)', 'Người liên quan'],
  ['ALERT', 'Vượt ngưỡng, sắp đến hạn, quá hạn', 'Người đang giữ task, Team Lead'],
];

/** Góp ý / báo lỗi trong giai đoạn UAT và vận hành. */
const FEEDBACK_KINDS = [['BUG', 'Báo lỗi'], ['IDEA', 'Góp ý'], ['QUESTION', 'Hỏi cách dùng']];
const FEEDBACK_STATUS = [['NEW', 'Mới'], ['DOING', 'Đang xử lý'], ['DONE', 'Đã xử lý'], ['WONTFIX', 'Không xử lý']];

/** Giá trị cấu hình mặc định – Team Lead sửa trực tiếp trong sheet Config. */
const CONFIG_DEFAULTS = [
  ['TASK_PREFIX', 'DTP', 'Tiền tố mã task, ví dụ DTP-0001'],
  ['WORK_HOURS', '07:30-11:30,13:30-17:00', 'Khung giờ hành chính dùng để tính thời gian'],
  ['WORK_DAYS', '1,2,3,4,5', 'Ngày làm việc trong tuần (1 = Thứ 2 … 7 = Chủ nhật)'],
  ['THRESHOLD_DEV_PICKUP_DAYS', '3', 'Cảnh báo khi DEV chưa nhận việc sau N ngày làm việc'],
  ['THRESHOLD_BA_TEST_DAYS', '1', 'Cảnh báo khi BA chưa test sau N ngày làm việc'],
  ['SESSION_DAYS', '7', 'Số ngày giữ đăng nhập'],
  ['INVITE_DAYS', '7', 'Số ngày lời mời còn hiệu lực'],
  ['OTP_MINUTES', '10', 'Số phút mã OTP còn hiệu lực'],
  ['OTP_MAX_PER_HOUR', '5', 'Số lần xin OTP tối đa mỗi giờ cho một email'],
  ['WEBAPP_URL', '', 'Dán URL /exec của bản deploy (dùng cho link trong email mời). Để trống thì hệ thống tự lấy'],
  ['DIGEST_HOUR', '8', 'Giờ gửi email tổng hợp hằng ngày (0–23). Đổi giờ xong hãy chạy lại menu Bật nhắc việc'],
  ['DRIVE_FOLDER_ID', '', 'Thư mục Drive chứa file đính kèm. Để trống: hệ thống tự tạo khi có file đầu tiên'],
  ['MAX_UPLOAD_MB', '5', 'Dung lượng tối đa mỗi file đính kèm (MB)'],
  ['NOTIFY_THRESHOLD_EMAIL', 'Y', 'Y = gửi email ngay khi task vượt ngưỡng DEV/BA (mỗi lần vượt chỉ nhắc 1 lần); N = chỉ đưa vào email 8h sáng'],
  ['MIGRATION_SOURCE_ID', '', 'Link hoặc ID file Google Sheets chứa dữ liệu Excel cũ (dùng khi chuyển dữ liệu)'],
  ['MIGRATION_RECENT_MONTHS', '6', 'Dòng tạo trong N tháng gần đây mặc định Chuyển = Y khi rà soát'],
  ['BACKUP_HOUR', '23', 'Giờ sao lưu tự động mỗi ngày (0–23). Đổi giờ xong hãy chạy lại menu Bật nhắc việc'],
  ['BACKUP_KEEP', '30', 'Số bản sao lưu giữ lại (bản cũ hơn chuyển vào Thùng rác của Drive)'],
  ['BACKUP_FOLDER_ID', '', 'Thư mục Drive chứa bản sao lưu. Để trống: hệ thống tự tạo khi sao lưu lần đầu'],
  ['SLA_DAYS', 'URGENT:1,HIGH:3,MEDIUM:5,LOW:10', 'Hạn hoàn thành tự tính khi duyệt (số ngày làm việc theo mức ưu tiên)'],
  ['DUE_SOON_DAYS', '1', 'Nhắc "sắp đến hạn" khi còn N ngày làm việc (0 = chỉ nhắc đúng ngày hạn)'],
  ['TELEGRAM_BOT_NAME', '', 'Tên bot Telegram (tự điền khi Team Lead nhập token trên trang Admin)'],
  ['ARCHIVE_MONTHS', '12', 'Lưu trữ: task Hoàn thành quá N tháng được chuyển sang file lưu trữ (menu Lưu trữ task cũ)'],
  ['ARCHIVE_FILE_ID', '', 'File Google Sheet lưu trữ. Để trống: hệ thống tự tạo khi lưu trữ lần đầu'],
  ['NOTIFY_KEEP_DAYS', '60', 'Dọn nhật ký: giữ lịch sử gửi thông báo (NotifyQueue) N ngày'],
  ['LOG_KEEP_DAYS', '90', 'Dọn nhật ký: giữ nhật ký lỗi (Logs) N ngày'],
  ['LAST_TASK_NO', '0', 'Số thứ tự task lớn nhất đã cấp (hệ thống tự ghi khi lưu trữ – không sửa tay)'],
];

/** Các khóa Config Team Lead được sửa trên trang Admin. */
const ADMIN_CONFIG_KEYS = ['WORK_HOURS', 'WORK_DAYS', 'THRESHOLD_DEV_PICKUP_DAYS', 'THRESHOLD_BA_TEST_DAYS', 'DIGEST_HOUR',
  'NOTIFY_THRESHOLD_EMAIL', 'MAX_UPLOAD_MB', 'SESSION_DAYS', 'INVITE_DAYS', 'WEBAPP_URL', 'MIGRATION_SOURCE_ID',
  'MIGRATION_RECENT_MONTHS', 'BACKUP_HOUR', 'BACKUP_KEEP', 'SLA_DAYS', 'DUE_SOON_DAYS', 'ARCHIVE_MONTHS', 'NOTIFY_KEEP_DAYS', 'LOG_KEEP_DAYS'];

/** Danh mục dùng cho form task (mục 4.1). */
const TASK_TYPES = [
  ['PRINT', 'Phiếu in'], ['REPORT', 'Báo cáo'], ['LIST', 'Bảng kê'], ['FORM', 'Form động'],
  ['EMR', 'Bệnh án/EMR'], ['BUG', 'Bug'], ['OTHER', 'Khác'],
];
const TASK_MODULES = [
  'Điều trị nội trú', 'Khám ngoại trú', 'Dược - Vật tư', 'Tài chính - Viện phí', 'Xét nghiệm',
  'Chẩn đoán hình ảnh', 'PTTT', 'Giám định BHXH', 'Báo cáo Sở Y tế', 'TT22', 'Khác',
];
const PRIORITIES = [['URGENT', 'Khẩn cấp'], ['HIGH', 'Cao'], ['MEDIUM', 'Trung bình'], ['LOW', 'Thấp']];

/** Loại file được đính kèm. */
const UPLOAD_MIME = /^(image\/(png|jpeg|gif|webp)|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/msword|application\/vnd\.ms-excel|text\/plain)$/;

/** 9 trạng thái của workflow (mục 4.3). */
const STATUS_SEED = [
  ['DRAFT', 'Nháp', 'APPROVAL', 1, '#94a3b8', ''],
  ['PENDING_APPROVAL', 'Chờ Team Lead duyệt', 'APPROVAL', 2, '#f59e0b', ''],
  ['NEED_INFO', 'Cần bổ sung thông tin', 'APPROVAL', 3, '#ef4444', ''],
  ['TODO', 'Đã duyệt – chờ DEV thực hiện', 'TODO', 4, '#3b82f6', ''],
  ['IN_PROGRESS', 'Đang thực hiện', 'IN_PROGRESS', 5, '#6366f1', ''],
  ['READY_TEST', 'Chờ BA test (đã upcode site chính)', 'TESTING', 6, '#06b6d4', ''],
  ['TEST_FAIL', 'Kiểm tra chưa OK', 'TESTING', 7, '#dc2626', ''],
  ['TEST_OK', 'Kiểm tra OK – chờ Team Lead xác nhận', 'VERIFY', 8, '#22c55e', ''],
  ['DONE', 'Hoàn thành', 'DONE', 9, '#15803d', ''],
];

/**
 * Các bước chuyển trạng thái được phép – WorkflowService kiểm tra theo bảng này (sheet Transitions chỉ để tra cứu).
 * condition: REPORTER = người tạo; ASSIGNEE = DEV được giao; TESTER = người test/người tạo (Team Lead luôn được);
 * SELF_APPROVE = BA phải được bật quyền tự duyệt. DEV tạo Bug nội bộ nên được gửi Team Lead duyệt.
 */
const TRANSITION_SEED = [
  ['DRAFT', 'PENDING_APPROVAL', 'Gửi Team Lead duyệt', 'BA,LEAD,DEV', 'REPORTER', 'N'],
  ['DRAFT', 'TODO', 'Tự duyệt & giao DEV', 'BA,LEAD', 'REPORTER;SELF_APPROVE', 'N'],
  ['PENDING_APPROVAL', 'TODO', 'Duyệt', 'LEAD', '', 'N'],
  ['PENDING_APPROVAL', 'NEED_INFO', 'Không duyệt', 'LEAD', '', 'Y'],
  ['NEED_INFO', 'PENDING_APPROVAL', 'Gửi duyệt lại', 'BA,LEAD,DEV', 'REPORTER', 'N'],
  ['TODO', 'IN_PROGRESS', 'Thực hiện', 'DEV', 'ASSIGNEE', 'N'],
  ['IN_PROGRESS', 'READY_TEST', 'Đã xong & upcode', 'DEV', 'ASSIGNEE', 'N'],
  ['READY_TEST', 'TEST_FAIL', 'Kiểm tra chưa OK', 'BA,LEAD', 'TESTER', 'Y'],
  ['READY_TEST', 'TEST_OK', 'Kiểm tra OK', 'BA,LEAD', 'TESTER', 'N'],
  ['TEST_FAIL', 'IN_PROGRESS', 'Nhận fix', 'DEV', 'ASSIGNEE', 'N'],
  ['TEST_OK', 'DONE', 'Xác nhận hoàn thành', 'LEAD', '', 'N'],
  ['TEST_OK', 'TEST_FAIL', 'Không xác nhận, trả về DEV', 'LEAD', '', 'Y'],
];

/** 25 đơn vị chuẩn hóa từ sheet Danhmuc và các cách viết thực tế trong file Excel. */
const UNIT_SEED = [
  ['BVDKT', 'Bệnh viện đa khoa Tỉnh', 'BVĐK Tỉnh', 'BVĐK Tỉnh;BV đa khoa Tỉnh'],
  ['BVSD', 'Bệnh viện đa khoa Sa Đéc', 'BVĐK Sa Đéc', 'BVĐK Sa Đéc'],
  ['BVHN', 'Bệnh viện ĐKKV Hồng Ngự', 'BVĐKKV Hồng Ngự', 'BV Hồng Ngự'],
  ['BVTMI', 'BVĐK Tháp Mười', 'BVĐK Tháp Mười', 'BVĐK KV TMI;BVĐK TMI;BVĐK KV THÁP MƯỜI'],
  ['BVCL', 'BVĐK Cai Lậy', 'BVĐK Cai Lậy', 'BVĐK KV Cai Lậy'],
  ['BVDL', 'Bệnh viện Da liễu', 'BV Da liễu', 'BV DA LIỄU'],
  ['BVPHOI', 'Bệnh viện phổi', 'BV Phổi', ''],
  ['BVPHCN', 'Bệnh viện phục hồi chức năng', 'BV PHCN', ''],
  ['BVTT', 'Bệnh viện Tâm Thần Đồng Tháp', 'BV Tâm thần', ''],
  ['BVYHCT', 'Bệnh viện y học cổ truyền Đồng Tháp', 'BV YHCT', ''],
  ['BVQDY', 'Bệnh viện Quân dân y', 'BV QDY', 'BV QDY'],
  ['BVMQD', 'Bệnh viện Mắt Quang Đức', 'BV Mắt Quang Đức', 'Bệnh viện Măt Quang Đức'],
  ['PKSGTT', 'Phòng khám ĐK Sài Gòn Tân Thành', 'PKĐK SG Tân Thành', 'PKĐK Sài Gòn Tân Thành;Phòng Khám ĐK SG Tân Thành'],
  ['TTYT_SD1', 'Trung tâm Y tế khu vực Sa Đéc 1', 'TTYT Sa Đéc 1', ''],
  ['TTYT_SD2', 'Trung tâm Y tế khu vực Sa Đéc 2', 'TTYT Sa Đéc 2', ''],
  ['TTYT_CL1', 'Trung tâm Y tế khu vực Cao Lãnh 1', 'TTYT Cao Lãnh 1', ''],
  ['TTYT_CL2', 'Trung tâm Y tế khu vực Cao Lãnh 2', 'TTYT Cao Lãnh 2', ''],
  ['TTYT_LV', 'Trung tâm Y tế khu vực Lai Vung', 'TTYT Lai Vung', 'TTYT LVG;TTYT Lai Vung;TTYT LAI VUNG'],
  ['TTYT_LVO', 'Trung tâm Y tế khu vực Lấp Vò', 'TTYT Lấp Vò', 'TTYT Lấp Vò'],
  ['TTYT_TN', 'Trung tâm Y tế khu vực Tam Nông', 'TTYT Tam Nông', 'TTYT Tam Nông;TTYT TAM NÔNG;TTYT KV TAM NÔNG;TTYT TNG'],
  ['TTYT_TH', 'Trung tâm Y tế khu vực Tân Hồng', 'TTYT Tân Hồng', ''],
  ['TTYT_HN1', 'Trung tâm Y tế khu vực Hồng Ngự 1', 'TTYT Hồng Ngự 1', ''],
  ['TTYT_HN2', 'Trung tâm Y tế khu vực Hồng Ngự 2', 'TTYT Hồng Ngự 2', ''],
  ['TTYT_TB', 'Trung tâm Y tế khu vực Thanh Bình', 'TTYT Thanh Bình', ''],
  ['TTYT_TM', 'Trung tâm Y tế khu vực Tháp Mười', 'TTYT Tháp Mười', ''],
];

/** Đọc một giá trị trong sheet Config (cache 5 phút). */
function getConfig(key) {
  const cache = CacheService.getScriptCache();
  let map = null;
  const cached = cache.get('config_map');
  if (cached) {
    map = JSON.parse(cached);
  } else {
    map = {};
    CONFIG_DEFAULTS.forEach(function (r) { map[r[0]] = r[1]; });
    Repo.all(SHEETS.CONFIG).forEach(function (r) {
      if (r.key) map[String(r.key)] = String(r.value === null || r.value === undefined ? '' : r.value);
    });
    cache.put('config_map', JSON.stringify(map), 300);
  }
  return map[key] === undefined ? '' : map[key];
}

/** Ghi một khóa vào sheet Config (gọi bên trong Repo.withLock). */
function setConfigValue(key, value) {
  const ex = Repo.findOne(SHEETS.CONFIG, function (r) { return String(r.key) === key; });
  if (ex) Repo.update(SHEETS.CONFIG, ex._row, { value: value });
  else Repo.insert(SHEETS.CONFIG, { key: key, value: value, note: '' });
  CacheService.getScriptCache().remove('config_map');
}

/** 'URGENT:1,HIGH:3' → { URGENT: 1, HIGH: 3 }; null nếu sai định dạng. */
function parseSla(s) {
  const out = {};
  const parts = String(s || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
  if (!parts.length) return null;
  for (let i = 0; i < parts.length; i++) {
    const m = /^([A-Za-z]+)\s*:\s*(\d{1,3})$/.exec(parts[i]);
    if (!m) return null;
    out[m[1].toUpperCase()] = Number(m[2]);
  }
  return out;
}

function getConfigNumber(key) {
  const n = Number(getConfig(key));
  return isNaN(n) ? 0 : n;
}
