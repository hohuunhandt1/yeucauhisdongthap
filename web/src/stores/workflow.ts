/**
 * Chuyển trạng thái dùng chung cho Chi tiết task, Board, Hàng chờ, Việc của tôi.
 * Bước cần nhập (lý do, DEV, RPT…) mở hộp thoại TransitionDialog (gắn 1 lần ở AppShell); bước đơn giản chạy ngay.
 */
import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import type { Priority, StatusCode } from '@/lib/domain'
import { ApiError } from '@/api/tasks'
import { allowsFiles, cleanInput, transition, type ActionBtn, type TransitionInput } from '@/api/workflow'
import { useUi } from './ui'

/** Phần task hộp thoại cần biết (từ chi tiết, thẻ Board hoặc dòng Hàng chờ). */
export interface TaskRef {
  id: string
  title: string
  status: StatusCode
  version: number
  priority: Priority
  assignee: string | null
  due_date: string | null
  rpt_code?: string
  menu_path?: string
}

/** Mở hộp thoại khi bước cần nhập thêm, hoặc cho đính kèm ảnh / file kết quả test. */
export const needsDialog = (a: ActionBtn) => a.require_comment || a.fields.length > 0 || allowsFiles(a)

/** Các danh sách phải tải lại sau khi task đổi trạng thái. */
export const TASK_QUERY_KEYS = [['task'], ['tasks'], ['board'], ['my-work'], ['queue']]

export const useWorkflow = defineStore('workflow', () => {
  const pending = ref<{ task: TaskRef; action: ActionBtn } | null>(null)
  const busy = ref(false)
  const ui = useUi()
  const qc = useQueryClient()

  function refresh() {
    for (const k of TASK_QUERY_KEYS) qc.invalidateQueries({ queryKey: k })
  }

  /** Chạy 1 bước; trả true nếu thành công. Lỗi hiện thông báo tiếng Việt, xung đột phiên bản thì tải lại. */
  async function run(task: TaskRef, action: ActionBtn, input: TransitionInput = {}): Promise<boolean> {
    busy.value = true
    try {
      await transition(task.id, action.to, task.version, cleanInput(input, action.fields))
      ui.toast(`${task.id}: ${action.label}`)
      return true
    } catch (e) {
      const err = e as ApiError
      if (err.code === 'CONFLICT') ui.toast('Task vừa được người khác cập nhật – đã tải lại, hãy xem rồi thao tác lại.', 'error')
      else ui.toast(err.message, 'error')
      return false
    } finally {
      busy.value = false
      refresh()
    }
  }

  /** Bấm nút: bước cần nhập thì mở hộp thoại, còn lại chạy ngay. */
  async function start(task: TaskRef, action: ActionBtn): Promise<boolean> {
    if (needsDialog(action)) {
      pending.value = { task, action }
      return false
    }
    return run(task, action)
  }

  /** Gửi hộp thoại; trả true nếu đã chuyển bước (hộp thoại tự đóng). */
  async function submit(input: TransitionInput): Promise<boolean> {
    if (!pending.value) return false
    const ok = await run(pending.value.task, pending.value.action, input)
    if (ok) pending.value = null
    return ok
  }

  return { pending, busy, start, submit, run, refresh }
})
