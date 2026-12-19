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

/* ---------- Email tổng hợp, Telegram (migration 0019, Edge Function notify-dispatch / telegram) ---------- */
async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().functions.invoke(fn, { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const j = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
    if (j?.message) throw new ApiError(j.code ?? 'SERVER', j.message)
    throw toApiError(error)
  }
  return data as T
}

export interface DigestTestResult { email: string; waiting: number; alerts: number; overdue: number }
/** Xếp email tổng hợp của mình vào hàng đợi rồi đẩy hàng đợi đi ngay (không chờ lượt mỗi phút). */
export async function digestTest(): Promise<DigestTestResult> {
  const { data, error } = await sb().rpc('digest_test')
  if (error) throw toApiError(error)
  await invoke('notify-dispatch', { job: 'dispatch' }).catch(() => null) // lỗi gửi xem ở Hạn mức & lỗi; pg_cron sẽ thử lại
  return data as DigestTestResult
}

/** Tên bot đã thiết lập ('' = chưa có). */
export async function telegramBotName(): Promise<string> {
  const { data } = await sb().from('config').select('value').eq('key', 'TELEGRAM_BOT_NAME').maybeSingle()
  return (data?.value as string | undefined) ?? ''
}
export async function telegramLink(): Promise<{ code: string; bot: string; url: string }> {
  const { data, error } = await sb().rpc('telegram_link_code')
  if (error) throw toApiError(error)
  return data as { code: string; bot: string; url: string }
}
export async function telegramUnlink() {
  const { error } = await sb().rpc('telegram_unlink')
  if (error) throw toApiError(error)
}
export const telegramTest = () => invoke<{ ok: true }>('telegram', { action: 'test' })
export const telegramSetup = () => invoke<{ ok: true; bot: string }>('telegram', { action: 'setup' })
