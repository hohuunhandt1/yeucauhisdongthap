/**
 * Thông báo trong app (chuông). Sự kiện sinh ngay trong CSDL khi chuyển bước / bình luận (migration 0017);
 * web chỉ đọc danh sách của mình và đánh dấu đã đọc.
 */
import { supabase } from '@/lib/supabase'
import { ApiError, toApiError } from './tasks'

export interface NotificationItem {
  id: number
  task_id: string | null
  title: string | null
  event: string
  text: string
  body: string
  actor: string | null
  created_at: string
  read: boolean
}
export interface NotificationList {
  unread: number
  items: NotificationItem[]
}

function sb() {
  if (!supabase) throw new ApiError('CONFIG', 'Web chưa được cấu hình kết nối Supabase.')
  return supabase
}

export async function myNotifications(limit = 30): Promise<NotificationList> {
  const { data, error } = await sb().rpc('my_notifications', { p_limit: limit })
  if (error) throw toApiError(error)
  return data as NotificationList
}

/** Đánh dấu đã đọc 1 thông báo, hoặc tất cả khi không truyền id. */
export async function markRead(id?: number): Promise<number> {
  const { data, error } = await sb().rpc('notifications_read', { p_id: id ?? null })
  if (error) throw toApiError(error)
  return data as number
}

/** Nhãn ngắn theo sự kiện (hiện cạnh thông báo). */
export const EVENT_TONE: Record<string, string> = {
  APPROVAL: 'PENDING_APPROVAL',
  NEED_INFO: 'NEED_INFO',
  ASSIGNED: 'TODO',
  READY_TEST: 'READY_TEST',
  TEST_FAIL: 'TEST_FAIL',
  TEST_OK: 'TEST_OK',
  DONE: 'DONE',
  COMMENT: 'IN_PROGRESS',
  FEEDBACK: 'PENDING_APPROVAL',
}
