/**
 * Luật chuyển trạng thái và quyền xem – cùng quy tắc với WorkflowService.gs / TaskService.canView.
 * Bản mẫu chạy trên trình duyệt; từ Tuần 3 hàm SQL task_transition() trên Supabase là nơi kiểm tra chính thức,
 * file này vẫn dùng để giao diện biết nút nào được hiện.
 */
import { STATUS_BY_CODE, TRANSITIONS, type Role, type StatusCode, type Transition } from './domain'

export interface Actor {
  id: string
  role: Role
  canSelfApprove: boolean
}

export interface TaskLike {
  status: StatusCode
  reporter: string
  assignee: string | null
  tester: string | null
  type: string
}

function meets(t: Transition, task: TaskLike, me: Actor): boolean {
  if (!t.roles.includes(me.role)) return false
  for (const c of t.conditions) {
    if (c === 'REPORTER' && task.reporter !== me.id) return false
    if (c === 'ASSIGNEE' && task.assignee !== me.id) return false
    if (c === 'TESTER' && me.role !== 'LEAD' && task.tester !== me.id && task.reporter !== me.id) return false
    if (c === 'SELF_APPROVE' && me.role !== 'LEAD' && !me.canSelfApprove) return false
  }
  return true
}

/** Các bước chuyển người này được bấm cho task này. */
export function allowedTransitions(task: TaskLike, me: Actor): Transition[] {
  return TRANSITIONS.filter((t) => t.from === task.status && meets(t, task, me))
}

export function findTransition(task: TaskLike, to: StatusCode, me: Actor): Transition | undefined {
  return allowedTransitions(task, me).find((t) => t.to === to)
}

/** Quyền xem task (RLS): Lead thấy mọi task trừ Nháp người khác; BA/DEV thấy từ "Đã duyệt" trở đi + task của mình. */
export function canView(task: TaskLike, me: Actor): boolean {
  const approved = STATUS_BY_CODE[task.status].order >= STATUS_BY_CODE.TODO.order
  if (me.role === 'LEAD') return task.status !== 'DRAFT' || task.reporter === me.id
  if (me.role === 'BA') return approved || task.reporter === me.id || task.tester === me.id
  return approved || (task.type === 'BUG' && task.reporter === me.id)
}

/** Sửa nội dung: người tạo khi còn Nháp / Cần bổ sung; Team Lead mọi lúc trước khi Hoàn thành. */
export function canEdit(task: TaskLike, me: Actor): boolean {
  if (task.status === 'DONE') return false
  if (me.role === 'LEAD') return true
  return task.reporter === me.id && (task.status === 'DRAFT' || task.status === 'NEED_INFO')
}

/** Trường phải nhập ở từng bước – cùng quy tắc với hàm SQL _transition_fields(). */
export function stepFields(from: StatusCode, to: StatusCode): ('assignee' | 'priority' | 'due_date' | 'rpt_code' | 'menu_path')[] {
  if (to === 'TODO') return ['assignee', 'priority', 'due_date']
  if (from === 'IN_PROGRESS' && to === 'READY_TEST') return ['rpt_code', 'menu_path']
  return []
}

/** Nút của 1 bước theo danh mục (dùng ở danh sách không kèm actions từ máy chủ, ví dụ Hàng chờ Team Lead). */
export function actionOf(from: StatusCode, to: StatusCode) {
  const t = TRANSITIONS.find((x) => x.from === from && x.to === to)
  if (!t) return undefined
  return { to, label: t.label, require_comment: t.requireComment, fields: stepFields(from, to), danger: to === 'NEED_INFO' || to === 'TEST_FAIL' }
}
