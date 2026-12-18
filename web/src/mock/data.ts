/**
 * DỮ LIỆU GIẢ cho bản mẫu giao diện (Tuần 1). Không có thông tin bệnh nhân, tên người là tên giả.
 * Sinh cố định (cùng hạt giống) để mọi lần mở đều giống nhau.
 */
import { UNITS, TASK_MODULES, SLA_DAYS, PRIORITY_LABEL, type Priority, type Role, type StatusCode, type TaskType } from '@/lib/domain'
import { addWorkDays, workHours } from '@/lib/worktime'

export interface Person {
  id: string
  name: string
  email: string
  role: Role
  status: 'ACTIVE' | 'INVITED' | 'LOCKED'
  canSelfApprove: boolean
  loginMethods: ('otp' | 'password' | 'google')[]
  lastLogin: string | null
  color: string
}

export interface Task {
  id: string
  title: string
  situation: string
  expectation: string
  type: TaskType
  module: string
  unitCodes: string[]
  priority: Priority
  status: StatusCode
  reporter: string
  assignee: string | null
  tester: string | null
  approvalMode: 'LEAD' | 'SELF' | null
  returnReason: string
  returnCount: number
  rptCode: string
  menuPath: string
  dueDate: string | null
  labels: string[]
  createdAt: string
  submittedAt: string | null
  approvedAt: string | null
  startedAt: string | null
  devDoneAt: string | null
  testOkAt: string | null
  confirmedAt: string | null
  devHours: number
  baTestHours: number
  leadWaitHours: number
  updatedAt: string
  version: number
}

export interface StatusLog {
  id: string
  taskId: string
  from: StatusCode | null
  to: StatusCode
  by: string
  at: string
  hoursInFrom: number
  note: string
}

export interface Comment {
  id: string
  taskId: string
  author: string
  at: string
  body: string
  kind: 'COMMENT' | 'RETURN' | 'SYSTEM'
}

export interface HistoryItem {
  id: string
  taskId: string
  field: string
  oldValue: string
  newValue: string
  by: string
  at: string
}

export interface Notification {
  id: string
  userId: string
  taskId: string
  event: string
  text: string
  at: string
  read: boolean
}

export const PEOPLE: Person[] = [
  { id: 'u1', name: 'Trần Minh Khoa', email: 'lead@test.local', role: 'LEAD', status: 'ACTIVE', canSelfApprove: true, loginMethods: ['otp', 'password', 'google'], lastLogin: '', color: '#0072bc' },
  { id: 'u2', name: 'Lê Thị Hồng', email: 'hong.ba@test.local', role: 'BA', status: 'ACTIVE', canSelfApprove: true, loginMethods: ['otp', 'password'], lastLogin: '', color: '#db2777' },
  { id: 'u3', name: 'Phạm Ngọc Anh', email: 'anh.ba@test.local', role: 'BA', status: 'ACTIVE', canSelfApprove: false, loginMethods: ['otp', 'google'], lastLogin: '', color: '#7c3aed' },
  { id: 'u4', name: 'Võ Thanh Tâm', email: 'tam.ba@test.local', role: 'BA', status: 'ACTIVE', canSelfApprove: false, loginMethods: ['otp'], lastLogin: '', color: '#ea580c' },
  { id: 'u5', name: 'Nguyễn Hoàng Phúc', email: 'phuc.dev@test.local', role: 'DEV', status: 'ACTIVE', canSelfApprove: false, loginMethods: ['password'], lastLogin: '', color: '#059669' },
  { id: 'u6', name: 'Đặng Quốc Bảo', email: 'bao.dev@test.local', role: 'DEV', status: 'ACTIVE', canSelfApprove: false, loginMethods: ['otp', 'password'], lastLogin: '', color: '#0891b2' },
  { id: 'u7', name: 'Huỳnh Gia Huy', email: 'huy.dev@test.local', role: 'DEV', status: 'ACTIVE', canSelfApprove: false, loginMethods: ['google'], lastLogin: '', color: '#4f46e5' },
  { id: 'u8', name: 'Bùi Thị Thu', email: 'thu.dev@test.local', role: 'DEV', status: 'ACTIVE', canSelfApprove: false, loginMethods: ['otp'], lastLogin: '', color: '#ca8a04' },
  { id: 'u9', name: 'Mai Văn Đức', email: 'duc.dev@test.local', role: 'DEV', status: 'INVITED', canSelfApprove: false, loginMethods: [], lastLogin: null, color: '#64748b' },
  { id: 'u10', name: 'Trương Thị Lan', email: 'lan.ba@test.local', role: 'BA', status: 'LOCKED', canSelfApprove: false, loginMethods: ['otp'], lastLogin: '', color: '#64748b' },
]

/* ---------- Bộ sinh số ngẫu nhiên cố định ---------- */
let seed = 20261218
function rnd(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)]
const between = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1))

const TITLES: [TaskType, string, string][] = [
  ['PRINT', 'Phiếu in Giấy ra viện thiếu mã ICD bệnh kèm theo', 'Giấy ra viện chỉ in mã ICD chính, mã bệnh kèm theo bị bỏ trống.'],
  ['PRINT', 'Phiếu lĩnh thuốc in sai thứ tự theo khoa', 'Phiếu lĩnh thuốc không sắp xếp theo khoa, khó đối chiếu khi phát thuốc.'],
  ['PRINT', 'Phiếu chỉ định xét nghiệm thiếu mã vạch', 'Phiếu chỉ định không có mã vạch nên phòng xét nghiệm phải nhập tay.'],
  ['PRINT', 'Phiếu thanh toán ra viện lệch tổng tiền BHYT', 'Tổng tiền BHYT chi trả trên phiếu khác số liệu trên màn hình viện phí.'],
  ['PRINT', 'Tóm tắt hồ sơ bệnh án in tràn sang trang 2', 'Mẫu in tóm tắt bệnh án bị tràn trang khi chẩn đoán dài.'],
  ['PRINT', 'Phiếu khám vào viện thiếu chữ ký bác sĩ điều trị', 'Ô chữ ký bác sĩ điều trị không hiển thị họ tên.'],
  ['REPORT', 'Báo cáo hoạt động khám bệnh lệch số lượt khám', 'Số lượt khám trên báo cáo thấp hơn thống kê ở màn hình tiếp đón.'],
  ['REPORT', 'Báo cáo Sở Y tế mẫu 01 thiếu cột tuyến dưới chuyển lên', 'Báo cáo tháng gửi Sở thiếu cột số ca chuyển từ tuyến dưới.'],
  ['REPORT', 'Báo cáo sử dụng kháng sinh theo khoa chạy rất chậm', 'Chạy báo cáo tháng mất hơn 5 phút, thường bị hết thời gian chờ.'],
  ['REPORT', 'Báo cáo doanh thu theo nhóm dịch vụ sai nhóm PTTT', 'Một số dịch vụ PTTT bị tính vào nhóm khám bệnh.'],
  ['REPORT', 'Báo cáo xuất nhập tồn kho dược lệch tồn đầu kỳ', 'Tồn đầu kỳ tháng này không bằng tồn cuối kỳ tháng trước.'],
  ['LIST', 'Bảng kê 01/BV sai đơn giá vật tư y tế', 'Đơn giá vật tư trên bảng kê khác đơn giá đã duyệt trong danh mục.'],
  ['LIST', 'Bảng kê chi phí điều trị nội trú thiếu dòng tiền giường', 'Bảng kê không có dòng tiền giường cho bệnh nhân chuyển khoa.'],
  ['LIST', 'Bảng kê thuốc ngoại trú gộp sai số lượng', 'Cùng một thuốc kê 2 lần bị gộp sai tổng số lượng.'],
  ['FORM', 'Form động phiếu chăm sóc cấp 1 không lưu chữ ký số', 'Điều dưỡng ký số xong nhưng mở lại phiếu không còn chữ ký.'],
  ['FORM', 'Form động biên bản hội chẩn thiếu trường thành phần', 'Cần thêm trường danh sách thành viên tham gia hội chẩn.'],
  ['FORM', 'Form đánh giá dinh dưỡng không tính được BMI', 'Nhập cân nặng, chiều cao nhưng BMI không tự tính.'],
  ['EMR', 'Bệnh án điện tử ngoại khoa thiếu mục tường trình phẫu thuật', 'Mẫu bệnh án ngoại khoa chưa có mục tường trình phẫu thuật.'],
  ['EMR', 'Ký số bệnh án ra viện báo lỗi chứng thư', 'Ký số hàng loạt bệnh án ra viện báo lỗi không tìm thấy chứng thư.'],
  ['EMR', 'Bệnh án sản khoa hiển thị sai tuổi thai', 'Tuổi thai tính từ ngày kinh cuối bị lệch 1 tuần.'],
  ['BUG', 'Màn hình tiếp đón treo khi quét CCCD gắn chip', 'Quét CCCD gắn chip thì màn hình tiếp đón treo khoảng 30 giây.'],
  ['BUG', 'Đẩy cổng giám định BHXH lỗi XML 130 bảng 3', 'Cổng giám định trả lỗi định dạng ở bảng 3 của XML 130.'],
  ['BUG', 'Không hủy được phiếu thu tạm ứng đã in', 'Bấm hủy phiếu thu tạm ứng báo lỗi không có quyền dù đúng tài khoản.'],
  ['BUG', 'Đồng bộ kết quả xét nghiệm từ LIS bị trùng dòng', 'Kết quả xét nghiệm đồng bộ về bị lặp 2 lần cho cùng chỉ định.'],
  ['OTHER', 'Thêm quyền xem báo cáo cho phòng Kế hoạch tổng hợp', 'Phòng KHTH cần quyền xem nhóm báo cáo thống kê.'],
  ['OTHER', 'Cập nhật danh mục dịch vụ kỹ thuật theo giá mới', 'Áp dụng bảng giá dịch vụ kỹ thuật mới từ ngày 01 tháng sau.'],
]

const EXPECT = [
  'Sửa đúng theo mẫu của Bộ Y tế, in thử được trên site chính.',
  'Số liệu khớp với màn hình nghiệp vụ, kiểm tra được trên dữ liệu tháng trước.',
  'Không phải nhập tay, thao tác như trước khi phát sinh lỗi.',
  'Chạy dưới 30 giây với dữ liệu 1 tháng.',
  'Đơn vị xác nhận đúng trước khi đóng.',
]

const MENUS = ['Nội trú > In ấn > Giấy ra viện', 'Báo cáo > Sở Y tế > Mẫu 01', 'Viện phí > Bảng kê > 01/BV', 'Dược > Kho > Xuất nhập tồn', 'Tiếp đón > Đăng ký khám', 'EMR > Bệnh án > Ngoại khoa']
const LABELS = ['TT22', 'XML130', 'Gấp Sở', 'Ký số', 'Đơn vị nhắc']

const PATH: StatusCode[] = ['DRAFT', 'PENDING_APPROVAL', 'TODO', 'IN_PROGRESS', 'READY_TEST', 'TEST_OK', 'DONE']
function pathTo(st: StatusCode, selfApprove: boolean): StatusCode[] {
  if (st === 'NEED_INFO') return ['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO']
  if (st === 'TEST_FAIL') return ['DRAFT', 'PENDING_APPROVAL', 'TODO', 'IN_PROGRESS', 'READY_TEST', 'TEST_FAIL']
  const p = PATH.slice(0, PATH.indexOf(st) + 1)
  if (selfApprove && p.includes('TODO')) return p.filter((x) => x !== 'PENDING_APPROVAL')
  return p
}

/** Phân bổ 64 task theo trạng thái (nhiều task Hoàn thành để Dashboard có số liệu). */
const DISTRIBUTION: [StatusCode, number][] = [
  ['DRAFT', 3], ['PENDING_APPROVAL', 5], ['NEED_INFO', 2], ['TODO', 7], ['IN_PROGRESS', 8],
  ['READY_TEST', 6], ['TEST_FAIL', 3], ['TEST_OK', 4], ['DONE', 26],
]

const RETURN_REASONS = [
  'Thiếu ảnh chụp màn hình lỗi và mã phiếu cụ thể, bổ sung giúp em.',
  'Chưa ghi rõ đơn vị nào phát sinh, cần bổ sung.',
]
const FAIL_REASONS = [
  'In thử ở BVĐK Tỉnh vẫn thiếu mã ICD thứ 2.',
  'Số liệu tháng 11 vẫn lệch 3 lượt khám, kiểm tra lại điều kiện lọc.',
  'Chạy được nhưng mất 2 phút, chưa đạt yêu cầu.',
]
const CHAT = [
  'Đơn vị gọi điện hỏi tiến độ, nhờ anh em ưu tiên giúp.',
  'Đã liên hệ đơn vị lấy mẫu phiếu mới, đính kèm bên dưới.',
  'Em đang dò lại câu SQL, chiều nay có kết quả.',
  'Lỗi này bên BVĐK Sa Đéc cũng gặp, gộp chung luôn nhé.',
  'Đã test trên site chính OK, chờ đơn vị xác nhận thêm.',
]

export interface MockDb {
  tasks: Task[]
  statusLog: StatusLog[]
  comments: Comment[]
  history: HistoryItem[]
  notifications: Notification[]
}

const iso = (ms: number) => new Date(ms).toISOString()
const HOUR = 3600_000

export function buildMockDb(now = Date.now()): MockDb {
  seed = 20261218
  const devs = PEOPLE.filter((p) => p.role === 'DEV' && p.status === 'ACTIVE')
  const bas = PEOPLE.filter((p) => p.role === 'BA' && p.status === 'ACTIVE')
  const db: MockDb = { tasks: [], statusLog: [], comments: [], history: [], notifications: [] }
  let no = 0
  let logNo = 0
  let cmNo = 0

  const plan: StatusCode[] = DISTRIBUTION.flatMap(([s, n]) => Array<StatusCode>(n).fill(s))
  // trộn thứ tự để mã task không xếp theo trạng thái
  for (let i = plan.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[plan[i], plan[j]] = [plan[j], plan[i]]
  }

  for (const target of plan) {
    no++
    const id = `DTP-${String(no).padStart(4, '0')}`
    const [type, title, situation] = pick(TITLES)
    const isBug = type === 'BUG' && rnd() < 0.5
    const reporterP = isBug ? pick(devs) : rnd() < 0.15 ? PEOPLE[0] : pick(bas)
    const selfApprove = reporterP.role !== 'DEV' && reporterP.canSelfApprove && rnd() < 0.4
    const priority: Priority = pick(['URGENT', 'HIGH', 'HIGH', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'LOW'] as const)
    const unitCount = rnd() < 0.2 ? 2 : 1
    const unitCodes = Array.from(new Set(Array.from({ length: unitCount }, () => pick(UNITS).code)))
    const done = target === 'DONE'
    const ageDays = done ? between(8, 120) : between(1, 25)
    let t = now - ageDays * 24 * HOUR + between(0, 8) * HOUR
    const path = pathTo(target, selfApprove)

    const task: Task = {
      id,
      title,
      situation,
      expectation: pick(EXPECT),
      type,
      module: type === 'REPORT' ? pick(['Báo cáo Sở Y tế', 'Tài chính - Viện phí', 'Dược - Vật tư']) : pick(TASK_MODULES),
      unitCodes,
      priority,
      status: 'DRAFT',
      reporter: reporterP.id,
      assignee: null,
      tester: null,
      approvalMode: null,
      returnReason: '',
      returnCount: 0,
      rptCode: type === 'PRINT' || type === 'REPORT' || type === 'LIST' ? `RPT_${between(100, 999)}` : '',
      menuPath: pick(MENUS),
      dueDate: null,
      labels: rnd() < 0.35 ? [pick(LABELS)] : [],
      createdAt: iso(t),
      submittedAt: null,
      approvedAt: null,
      startedAt: null,
      devDoneAt: null,
      testOkAt: null,
      confirmedAt: null,
      devHours: 0,
      baTestHours: 0,
      leadWaitHours: 0,
      updatedAt: iso(t),
      version: 1,
    }
    const dev = pick(devs)
    const tester = reporterP.role === 'BA' ? reporterP : pick(bas)

    db.statusLog.push({ id: `L${++logNo}`, taskId: id, from: null, to: 'DRAFT', by: reporterP.id, at: iso(t), hoursInFrom: 0, note: '' })
    let prev: StatusCode = 'DRAFT'
    let prevAt = t
    // Một số task bị "chưa OK" một vòng trước khi đạt
    const failLoop = (target === 'DONE' || target === 'TEST_OK') && rnd() < 0.3
    const steps = [...path.slice(1)]
    if (failLoop) {
      const k = steps.indexOf('TEST_OK')
      steps.splice(k, 0, 'TEST_FAIL', 'IN_PROGRESS', 'READY_TEST')
    }
    for (const st of steps) {
      const gap = st === 'READY_TEST' ? between(4, 40) : st === 'IN_PROGRESS' ? between(2, 30) : between(1, 20)
      t = Math.min(t + gap * HOUR, now - between(1, 6) * HOUR)
      if (t <= prevAt) t = prevAt + HOUR / 2
      const hrs = workHours(new Date(prevAt), new Date(t))
      let by = reporterP.id
      let note = ''
      if (st === 'PENDING_APPROVAL') task.submittedAt = iso(t)
      if (st === 'NEED_INFO') {
        by = 'u1'
        note = pick(RETURN_REASONS)
        task.returnReason = note
      }
      if (st === 'TODO') {
        by = selfApprove ? reporterP.id : 'u1'
        task.approvalMode = selfApprove ? 'SELF' : 'LEAD'
        task.approvedAt = iso(t)
        task.assignee = dev.id
        task.tester = tester.id
        task.dueDate = addWorkDays(new Date(t), SLA_DAYS[priority])
        if (prev === 'PENDING_APPROVAL') task.leadWaitHours += hrs
      }
      if (st === 'IN_PROGRESS') {
        by = dev.id
        if (!task.startedAt) task.startedAt = iso(t)
      }
      if (st === 'READY_TEST') {
        by = dev.id
        task.devHours += hrs
        task.devDoneAt = iso(t)
      }
      if (st === 'TEST_FAIL') {
        by = prev === 'TEST_OK' ? 'u1' : tester.id
        note = pick(FAIL_REASONS)
        task.returnReason = note
        task.returnCount++
        if (prev === 'READY_TEST') task.baTestHours += hrs
      }
      if (st === 'TEST_OK') {
        by = tester.id
        task.baTestHours += hrs
        task.testOkAt = iso(t)
      }
      if (st === 'DONE') {
        by = 'u1'
        task.confirmedAt = iso(t)
        task.leadWaitHours += hrs
      }
      db.statusLog.push({ id: `L${++logNo}`, taskId: id, from: prev, to: st, by, at: iso(t), hoursInFrom: hrs, note })
      if (note) db.comments.push({ id: `C${++cmNo}`, taskId: id, author: by, at: iso(t), body: note, kind: 'RETURN' })
      prev = st
      prevAt = t
    }
    task.devHours = Math.round(task.devHours * 10) / 10
    task.baTestHours = Math.round(task.baTestHours * 10) / 10
    task.leadWaitHours = Math.round(task.leadWaitHours * 10) / 10
    task.status = prev
    task.updatedAt = iso(prevAt)
    task.version = steps.length + 1

    // Một vài task quá hạn để thấy cảnh báo
    if (task.dueDate && !done) task.dueDate = rnd() < 0.2 ? addWorkDays(new Date(now - 7 * 24 * HOUR), between(1, 3)) : addWorkDays(new Date(now), between(0, 7))

    if (rnd() < 0.55) {
      const n = between(1, 3)
      for (let i = 0; i < n; i++) {
        const at = Math.min(prevAt, Date.parse(task.createdAt) + between(1, 48) * HOUR)
        db.comments.push({ id: `C${++cmNo}`, taskId: id, author: pick([reporterP.id, dev.id, 'u1']), at: iso(at), body: pick(CHAT), kind: 'COMMENT' })
      }
    }
    if (task.status !== 'DRAFT' && priority !== 'MEDIUM') {
      db.history.push({ id: `H${id}a`, taskId: id, field: 'Ưu tiên', oldValue: 'Trung bình', newValue: PRIORITY_LABEL[priority], by: 'u1', at: task.submittedAt ?? task.createdAt })
    }
    db.tasks.push(task)
  }

  // Thông báo trong app
  const recent = [...db.statusLog].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40)
  let nNo = 0
  for (const l of recent) {
    const task = db.tasks.find((x) => x.id === l.taskId)!
    const targets: [string | null, string, string][] = []
    if (l.to === 'PENDING_APPROVAL') targets.push(['u1', 'APPROVAL', `${task.id} chờ bạn duyệt`])
    if (l.to === 'TEST_OK') targets.push(['u1', 'TEST_OK', `${task.id} đã kiểm tra OK, chờ xác nhận`])
    if (l.to === 'TODO') targets.push([task.assignee, 'ASSIGNED', `Bạn được giao ${task.id}`])
    if (l.to === 'READY_TEST') targets.push([task.tester, 'READY_TEST', `${task.id} đã upcode, chờ bạn test`])
    if (l.to === 'TEST_FAIL') targets.push([task.assignee, 'TEST_FAIL', `${task.id} kiểm tra chưa OK`])
    if (l.to === 'NEED_INFO') targets.push([task.reporter, 'NEED_INFO', `${task.id} cần bổ sung thông tin`])
    if (l.to === 'DONE') targets.push([task.reporter, 'DONE', `${task.id} đã hoàn thành`])
    for (const [uid, event, text] of targets) {
      if (!uid) continue
      db.notifications.push({ id: `N${++nNo}`, userId: uid, taskId: task.id, event, text, at: l.at, read: nNo > 6 })
    }
  }

  // Lần đăng nhập gần nhất (giả)
  PEOPLE.forEach((p, i) => {
    if (p.lastLogin !== null) p.lastLogin = iso(now - (i + 1) * 5 * HOUR)
  })
  return db
}

export const SAMPLE_HOLIDAYS = [
  { date: '2027-01-01', name: 'Tết Dương lịch' },
  { date: '2027-02-05', name: 'Nghỉ Tết Nguyên đán' },
  { date: '2027-02-08', name: 'Nghỉ Tết Nguyên đán' },
  { date: '2027-04-16', name: 'Giỗ Tổ Hùng Vương' },
  { date: '2027-04-30', name: 'Ngày Giải phóng miền Nam' },
  { date: '2027-05-01', name: 'Quốc tế Lao động' },
  { date: '2027-09-02', name: 'Quốc khánh' },
]
