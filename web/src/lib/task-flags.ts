/** Cờ hiển thị của task thật: quá hạn, sắp đến hạn. Cảnh báo vượt ngưỡng do máy chủ tính (trường alert). */
import { workDaysUntil } from '@/lib/worktime'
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

