/**
 * Chuyển trạng thái (Tuần 4): mọi kiểm tra quyền / điều kiện nằm ở hàm SQL task_transition().
 * Nút được bấm do máy chủ trả về (actions) nên giao diện không tự đoán quyền.
 */
import { supabase } from '@/lib/supabase'
import type { Priority, StatusCode, TaskType } from '@/lib/domain'
import { ApiError, toApiError, type TaskFull } from './tasks'

export type StepField = 'assignee' | 'priority' | 'due_date' | 'rpt_code' | 'menu_path'

/** Một nút chuyển bước người đang đăng nhập được bấm. */
export interface ActionBtn {
  to: StatusCode
  label: string
  require_comment: boolean
  fields: StepField[]
  danger: boolean
}

/** Ai đang phải xử lý task: 'LEAD' hoặc id người dùng. */
export interface Waiting {
  who: string
  what: string
}

export interface TransitionInput {
  comment?: string
  assignee?: string
  priority?: Priority
  due_date?: string | null
  rpt_code?: string
  menu_path?: string
}

export interface BoardItem {
  id: string
  title: string
  type: TaskType
  unit_codes: string[]
  priority: Priority
  status: StatusCode
  reporter: string
  assignee: string | null
  tester: string | null
  due_date: string | null
  version: number
  updated_at: string
  return_count: number
  reopen_count: number
  age_hours: number
  alert: string | null
  is_test: boolean
  actions: ActionBtn[]
}
export interface BoardResult {
  items: BoardItem[]
  hours_per_day: number
  done_days: number
}

export interface WaitingItem {
  id: string
  title: string
  status: StatusCode
  priority: Priority
  unit_codes: string[]
  assignee: string | null
  reporter: string
  due_date: string | null
  what: string
  alert: string | null
  age_hours: number | null
  version: number
  comments: number
}
export interface ActivityItem {
  task_id: string
  title: string
  from: StatusCode
  to: StatusCode
  by: string | null
  at: string
}
export interface MyWork {
  counts: { my_approval: number; my_confirm: number; returned: number; overdue: number; threshold: number; waiting: number }
  waiting: WaitingItem[]
  activity: ActivityItem[]
}

export interface BulkResult {
  ok: string[]
  failed: { id: string; message: string }[]
}

function sb() {
  if (!supabase) throw new ApiError('CONFIG', 'Web chưa được cấu hình kết nối Supabase.')
  return supabase
}
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().rpc(fn, args)
  if (error) throw toApiError(error)
  return data as T
}

/** Bỏ trường rỗng để máy chủ chỉ đổi những gì người dùng nhập. */
export function cleanInput(p: TransitionInput, fields: StepField[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (p.comment?.trim()) out.comment = p.comment.trim()
  for (const f of fields) {
    const v = p[f]
    if (v !== undefined && v !== null && String(v).trim() !== '') out[f] = typeof v === 'string' ? v.trim() : v
  }
  return out
}

export const transition = (id: string, to: StatusCode, version: number | null, p: Record<string, unknown> = {}) =>
  rpc<TaskFull>('task_transition', { p_id: id, p_to: to, p_version: version, p })

export const transitionBulk = (items: { id: string; version?: number }[], to: StatusCode, p: Record<string, unknown> = {}) =>
  rpc<BulkResult>('task_transition_bulk', { p_items: items, p_to: to, p })

export const boardTasks = (q: Record<string, unknown> = {}) => rpc<BoardResult>('board_tasks', { q })
export const myWork = () => rpc<MyWork>('my_work', {})

/** Bước có thể đính kèm ảnh / file (không bắt buộc): Kiểm tra OK và mọi bước từ chối / trả về (bắt buộc lý do):
 *  Team Lead không duyệt, Kiểm tra chưa OK, Team Lead trả về DEV. */
export const allowsFiles = (a: Pick<ActionBtn, 'to' | 'require_comment'>) => a.require_comment || a.to === 'TEST_OK'

/** Gắn các file vừa tải lên vào ghi chú của bước vừa chuyển (để hiện cạnh lý do / ghi chú). */
export const linkAttachments = (taskId: string, ids: number[]) => rpc<number>('attachment_link', { p_task: taskId, p_ids: ids })
