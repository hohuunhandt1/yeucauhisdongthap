import { reactive } from 'vue'
/**
 * Danh mục nghiệp vụ – chép nguyên từ src/Config.gs của bản Apps Script.
 * Tuần 1 (bản mẫu) dùng trực tiếp; từ Tuần 2 đọc từ các bảng danh mục trên Supabase.
 */

export type Role = 'LEAD' | 'BA' | 'DEV'
export const ROLE_LABELS: Record<Role, string> = { LEAD: 'Team Lead', BA: 'BA', DEV: 'DEV' }

export type StatusCode =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'NEED_INFO'
  | 'TODO'
  | 'IN_PROGRESS'
  | 'READY_TEST'
  | 'TEST_FAIL'
  | 'TEST_OK'
  | 'DONE'

export interface Status {
  code: StatusCode
  name: string
  short: string
  category: 'APPROVAL' | 'TODO' | 'IN_PROGRESS' | 'TESTING' | 'VERIFY' | 'DONE'
  order: number
  wip?: number
}

export const STATUSES: Status[] = [
  { code: 'DRAFT', name: 'Nháp', short: 'Nháp', category: 'APPROVAL', order: 1 },
  { code: 'PENDING_APPROVAL', name: 'Chờ Team Lead duyệt', short: 'Chờ duyệt', category: 'APPROVAL', order: 2 },
  { code: 'NEED_INFO', name: 'Cần bổ sung thông tin', short: 'Cần bổ sung', category: 'APPROVAL', order: 3 },
  { code: 'TODO', name: 'Đã duyệt – chờ DEV thực hiện', short: 'Chờ DEV', category: 'TODO', order: 4 },
  { code: 'IN_PROGRESS', name: 'Đang thực hiện', short: 'Đang làm', category: 'IN_PROGRESS', order: 5, wip: 8 },
  { code: 'READY_TEST', name: 'Chờ BA test (đã upcode site chính)', short: 'Chờ test', category: 'TESTING', order: 6 },
  { code: 'TEST_FAIL', name: 'Kiểm tra chưa OK', short: 'Chưa OK', category: 'TESTING', order: 7 },
  { code: 'TEST_OK', name: 'Kiểm tra OK – chờ Team Lead xác nhận', short: 'Chờ xác nhận', category: 'VERIFY', order: 8 },
  { code: 'DONE', name: 'Hoàn thành', short: 'Hoàn thành', category: 'DONE', order: 9 },
]
export const STATUS_BY_CODE = Object.fromEntries(STATUSES.map((s) => [s.code, s])) as Record<StatusCode, Status>

export interface Transition {
  from: StatusCode
  to: StatusCode
  label: string
  roles: Role[]
  /** REPORTER = người tạo; ASSIGNEE = DEV được giao; TESTER = người test/người tạo (Lead luôn được); SELF_APPROVE */
  conditions: ('REPORTER' | 'ASSIGNEE' | 'TESTER' | 'SELF_APPROVE')[]
  requireComment: boolean
}

const t = (
  from: StatusCode,
  to: StatusCode,
  label: string,
  roles: string,
  cond: string,
  req: 'Y' | 'N',
): Transition => ({
  from,
  to,
  label,
  roles: roles.split(',') as Role[],
  conditions: (cond ? cond.split(';') : []) as Transition['conditions'],
  requireComment: req === 'Y',
})

/** 12 bước chuyển – giữ nguyên TRANSITION_SEED. */
export const TRANSITIONS: Transition[] = [
  t('DRAFT', 'PENDING_APPROVAL', 'Gửi Team Lead duyệt', 'BA,LEAD,DEV', 'REPORTER', 'N'),
  t('DRAFT', 'TODO', 'Tự duyệt & giao DEV', 'BA,LEAD', 'REPORTER;SELF_APPROVE', 'N'),
  t('PENDING_APPROVAL', 'TODO', 'Duyệt', 'LEAD', '', 'N'),
  t('PENDING_APPROVAL', 'NEED_INFO', 'Không duyệt', 'LEAD', '', 'Y'),
  t('NEED_INFO', 'PENDING_APPROVAL', 'Gửi duyệt lại', 'BA,LEAD,DEV', 'REPORTER', 'N'),
  t('TODO', 'IN_PROGRESS', 'Thực hiện', 'DEV', 'ASSIGNEE', 'N'),
  t('IN_PROGRESS', 'READY_TEST', 'Đã xong & upcode', 'DEV', 'ASSIGNEE', 'N'),
  t('READY_TEST', 'TEST_FAIL', 'Kiểm tra chưa OK', 'BA,LEAD', 'TESTER', 'Y'),
  t('READY_TEST', 'TEST_OK', 'Kiểm tra OK', 'BA,LEAD', 'TESTER', 'N'),
  t('TEST_FAIL', 'IN_PROGRESS', 'Nhận fix', 'DEV', 'ASSIGNEE', 'N'),
  t('TEST_OK', 'DONE', 'Xác nhận hoàn thành', 'LEAD', '', 'N'),
  t('TEST_OK', 'TEST_FAIL', 'Không xác nhận, trả về DEV', 'LEAD', '', 'Y'),
]

export const TASK_TYPES = [
  ['PRINT', 'Phiếu in'],
  ['REPORT', 'Báo cáo'],
  ['LIST', 'Bảng kê'],
  ['FORM', 'Form động'],
  ['EMR', 'Bệnh án/EMR'],
  ['BUG', 'Bug'],
  ['OTHER', 'Khác'],
] as const
export type TaskType = (typeof TASK_TYPES)[number][0]
export const TYPE_LABEL = Object.fromEntries(TASK_TYPES) as Record<TaskType, string>

export const TASK_MODULES = [
  'Điều trị nội trú',
  'Khám ngoại trú',
  'Dược - Vật tư',
  'Tài chính - Viện phí',
  'Xét nghiệm',
  'Chẩn đoán hình ảnh',
  'PTTT',
  'Giám định BHXH',
  'Báo cáo Sở Y tế',
  'TT22',
  'Khác',
]

export const PRIORITIES = [
  ['URGENT', 'Khẩn cấp'],
  ['HIGH', 'Cao'],
  ['MEDIUM', 'Trung bình'],
  ['LOW', 'Thấp'],
] as const
export type Priority = (typeof PRIORITIES)[number][0]
export const PRIORITY_LABEL = Object.fromEntries(PRIORITIES) as Record<Priority, string>
/** SLA_DAYS mặc định: số ngày làm việc theo ưu tiên. */
export const SLA_DAYS: Record<Priority, number> = { URGENT: 1, HIGH: 3, MEDIUM: 5, LOW: 10 }

export interface Unit {
  code: string
  name: string
  short: string
  aliases: string[]
}
const u = (code: string, name: string, short: string, aliases: string): Unit => ({
  code,
  name,
  short,
  aliases: aliases ? aliases.split(';') : [],
})

/** Đơn vị đang dùng (chọn khi tạo task, lọc). Ban đầu là 25 đơn vị của UNIT_SEED; nạp lại từ CSDL khi mở app (applyUnits). */
export const UNITS: Unit[] = reactive<Unit[]>([
  u('BVDKT', 'Bệnh viện đa khoa Tỉnh', 'BVĐK Tỉnh', 'BVĐK Tỉnh;BV đa khoa Tỉnh'),
  u('BVSD', 'Bệnh viện đa khoa Sa Đéc', 'BVĐK Sa Đéc', 'BVĐK Sa Đéc'),
  u('BVHN', 'Bệnh viện ĐKKV Hồng Ngự', 'BVĐKKV Hồng Ngự', 'BV Hồng Ngự'),
  u('BVTMI', 'BVĐK Tháp Mười', 'BVĐK Tháp Mười', 'BVĐK KV TMI;BVĐK TMI;BVĐK KV THÁP MƯỜI'),
  u('BVCL', 'BVĐK Cai Lậy', 'BVĐK Cai Lậy', 'BVĐK KV Cai Lậy'),
  u('BVDL', 'Bệnh viện Da liễu', 'BV Da liễu', 'BV DA LIỄU'),
  u('BVPHOI', 'Bệnh viện phổi', 'BV Phổi', ''),
  u('BVPHCN', 'Bệnh viện phục hồi chức năng', 'BV PHCN', ''),
  u('BVTT', 'Bệnh viện Tâm Thần Đồng Tháp', 'BV Tâm thần', ''),
  u('BVYHCT', 'Bệnh viện y học cổ truyền Đồng Tháp', 'BV YHCT', ''),
  u('BVQDY', 'Bệnh viện Quân dân y', 'BV QDY', 'BV QDY'),
  u('BVMQD', 'Bệnh viện Mắt Quang Đức', 'BV Mắt Quang Đức', 'Bệnh viện Măt Quang Đức'),
  u('PKSGTT', 'Phòng khám ĐK Sài Gòn Tân Thành', 'PKĐK SG Tân Thành', 'PKĐK Sài Gòn Tân Thành;Phòng Khám ĐK SG Tân Thành'),
  u('TTYT_SD1', 'Trung tâm Y tế khu vực Sa Đéc 1', 'TTYT Sa Đéc 1', ''),
  u('TTYT_SD2', 'Trung tâm Y tế khu vực Sa Đéc 2', 'TTYT Sa Đéc 2', ''),
  u('TTYT_CL1', 'Trung tâm Y tế khu vực Cao Lãnh 1', 'TTYT Cao Lãnh 1', ''),
  u('TTYT_CL2', 'Trung tâm Y tế khu vực Cao Lãnh 2', 'TTYT Cao Lãnh 2', ''),
  u('TTYT_LV', 'Trung tâm Y tế khu vực Lai Vung', 'TTYT Lai Vung', 'TTYT LVG;TTYT Lai Vung;TTYT LAI VUNG'),
  u('TTYT_LVO', 'Trung tâm Y tế khu vực Lấp Vò', 'TTYT Lấp Vò', 'TTYT Lấp Vò'),
  u('TTYT_TN', 'Trung tâm Y tế khu vực Tam Nông', 'TTYT Tam Nông', 'TTYT Tam Nông;TTYT TAM NÔNG;TTYT KV TAM NÔNG;TTYT TNG'),
  u('TTYT_TH', 'Trung tâm Y tế khu vực Tân Hồng', 'TTYT Tân Hồng', ''),
  u('TTYT_HN1', 'Trung tâm Y tế khu vực Hồng Ngự 1', 'TTYT Hồng Ngự 1', ''),
  u('TTYT_HN2', 'Trung tâm Y tế khu vực Hồng Ngự 2', 'TTYT Hồng Ngự 2', ''),
  u('TTYT_TB', 'Trung tâm Y tế khu vực Thanh Bình', 'TTYT Thanh Bình', ''),
  u('TTYT_TM', 'Trung tâm Y tế khu vực Tháp Mười', 'TTYT Tháp Mười', ''),
])
/** Mọi đơn vị (kể cả đã ngừng dùng) theo mã – để hiện tên trên task cũ. */
export const UNIT_BY_CODE = reactive(Object.fromEntries(UNITS.map((x) => [x.code, x]))) as Record<string, Unit>

/** Dòng bảng units trong CSDL. */
export interface UnitRow { code: string; full_name: string; short_name: string; aliases: string[]; area: string | null; active: boolean }
/** Thay danh sách đơn vị bằng dữ liệu CSDL (giữ nguyên đối tượng để các trang đang mở tự cập nhật). */
export function applyUnits(rows: UnitRow[]) {
  if (!rows.length) return
  const all = rows.map((r) => ({ code: r.code, name: r.full_name, short: r.short_name, aliases: r.aliases ?? [] }))
  for (const k of Object.keys(UNIT_BY_CODE)) delete UNIT_BY_CODE[k]
  for (const x of all) UNIT_BY_CODE[x.code] = x
  const active = new Set(rows.filter((r) => r.active).map((r) => r.code))
  UNITS.splice(0, UNITS.length, ...all.filter((x) => active.has(x.code)))
}

export const NOTIFY_EVENTS = [
  ['APPROVAL', 'Có yêu cầu chờ duyệt', 'Team Lead'],
  ['NEED_INFO', 'Yêu cầu bị trả về cần bổ sung', 'BA tạo yêu cầu'],
  ['ASSIGNED', 'Được giao task', 'DEV'],
  ['READY_TEST', 'DEV đã upcode, chờ test', 'BA test'],
  ['TEST_FAIL', 'Kiểm tra chưa OK / Team Lead trả về', 'DEV'],
  ['TEST_OK', 'Kiểm tra OK, chờ xác nhận', 'Team Lead'],
  ['DONE', 'Task đã hoàn thành', 'BA, DEV'],
  ['COMMENT', 'Bình luận mới hoặc được nhắc tên (@)', 'Người liên quan'],
  ['ALERT', 'Vượt ngưỡng, sắp đến hạn, quá hạn', 'Người đang giữ task, Team Lead'],
] as const

/** Bỏ dấu tiếng Việt để tìm kiếm không phân biệt dấu (giống unaccent trên Postgres). */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}
