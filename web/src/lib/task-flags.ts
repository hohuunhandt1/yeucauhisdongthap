/** Cờ hiển thị của task thật: quá hạn, sắp đến hạn, vượt ngưỡng (giống bản mẫu / NotifyService cũ). */
import { workDaysUntil, workHours } from '@/lib/worktime'
import type { StatusCode } from '@/lib/domain'

interface Flaggable {
  status: StatusCode
  due_date: string | null
  approved_at?: string | null
  dev_done_at?: string | null
}

export const daysLeft = (t: Flaggable) => (t.due_date ? workDaysUntil(t.due_date) : null)
export const isOverdue = (t: Flaggable) => t.status !== 'DONE' && t.due_date !== null && (daysLeft(t) ?? 0) < 0
export const isDueSoon = (t: Flaggable) => t.status !== 'DONE' && t.due_date !== null && !isOverdue(t) && (daysLeft(t) ?? 9) <= 1

/** Vượt ngưỡng: DEV chưa nhận việc sau 3 ngày làm việc; BA chưa test sau 1 ngày làm việc. */
export function threshold(t: Flaggable, now = new Date()): string | null {
  if (t.status === 'TODO' && t.approved_at && workHours(new Date(t.approved_at), now) > 3 * 7.5) return 'DEV chưa nhận việc quá 3 ngày'
  if (t.status === 'READY_TEST' && t.dev_done_at && workHours(new Date(t.dev_done_at), now) > 1 * 7.5) return 'BA chưa test quá 1 ngày'
  return null
}
