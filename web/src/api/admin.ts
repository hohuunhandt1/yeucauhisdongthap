/**
 * Quản trị (Team Lead), góp ý và ghi lỗi phía web – gọi các hàm SQL của migration 0018.
 * Đọc danh mục trực tiếp từ bảng (RLS: mọi thành viên đọc); ghi chỉ qua hàm (có kiểm tra + nhật ký).
 */
import { supabase } from '@/lib/supabase'
import { applyUnits, type UnitRow } from '@/lib/domain'
import { ApiError, toApiError } from './tasks'

function sb() {
  if (!supabase) throw new ApiError('CONFIG', 'Web chưa được cấu hình kết nối Supabase.')
  return supabase
}
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb().rpc(fn, args)
  if (error) throw toApiError(error)
  return data as T
}
async function select<T>(table: string, cols: string, order: string): Promise<T[]> {
  const { data, error } = await sb().from(table).select(cols).order(order)
  if (error) throw toApiError(error)
  return (data ?? []) as T[]
}

/* ---------- Đơn vị ---------- */
export type { UnitRow }
export const listUnits = () => select<UnitRow>('units', 'code,full_name,short_name,aliases,area,active', 'code')
/** Nạp đơn vị từ CSDL vào danh mục dùng chung của web (gọi khi mở app và sau khi sửa). */
export async function loadUnits() {
  const rows = await listUnits()
  applyUnits(rows)
  return rows
}
export const saveUnit = (p: Partial<UnitRow> & { code: string; is_new?: boolean }) => rpc<UnitRow>('admin_save_unit', { p })
export const deleteUnit = (code: string) => rpc<void>('admin_delete_unit', { p_code: code })

/* ---------- Ngày lễ ---------- */
export interface Holiday { date: string; name: string }
export const listHolidays = () => select<Holiday>('holidays', 'date,name', 'date')
export const saveHolidays = (items: Holiday[]) => rpc<number>('admin_save_holidays', { p: items })
export const deleteHoliday = (date: string) => rpc<void>('admin_delete_holiday', { p_date: date })

/**
 * Nhập nhanh nhiều ngày lễ: mỗi dòng "dd/mm/yyyy Tên" hoặc "dd/mm/yyyy - dd/mm/yyyy Tên" (khoảng ngày).
 * Trả danh sách ngày (yyyy-mm-dd) và các dòng không đọc được.
 */
export function parseHolidayLines(text: string): { items: Holiday[]; bad: string[] } {
  const items: Holiday[] = []
  const bad: string[] = []
  const DATE = String.raw`(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})`
  const re = new RegExp(String.raw`^${DATE}(?:\s*(?:-|–|đến)\s*${DATE})?\s*[:\-–]?\s*(.*)$`, 'i')
  const mk = (d: string, m: string, y: string) => {
    const dt = new Date(Date.UTC(+y, +m - 1, +d))
    return dt.getUTCFullYear() === +y && dt.getUTCMonth() === +m - 1 && dt.getUTCDate() === +d ? dt : null
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const g = re.exec(line)
    const a = g && mk(g[1], g[2], g[3])
    const b = g && (g[4] ? mk(g[4], g[5], g[6]) : a)
    if (!g || !a || !b || b < a || (b.getTime() - a.getTime()) / 864e5 > 31) {
      bad.push(line)
      continue
    }
    const name = g[7].trim() || 'Ngày nghỉ'
    for (let t = a.getTime(); t <= b.getTime(); t += 864e5) items.push({ date: new Date(t).toISOString().slice(0, 10), name })
  }
  return { items, bad }
}

/* ---------- Mẫu phiếu ---------- */
export interface TemplateRow { id: number; name: string; type: string | null; module: string | null; rpt_code: string | null; units_applied: string[]; note: string | null }
export const listTemplates = () => select<TemplateRow>('templates', 'id,name,type,module,rpt_code,units_applied,note', 'name')
export const saveTemplate = (p: Partial<TemplateRow> & { name: string }) => rpc<TemplateRow>('admin_save_template', { p })
export const deleteTemplate = (id: number) => rpc<void>('admin_delete_template', { p_id: id })

/* ---------- Cấu hình ---------- */
export interface ConfigRow { key: string; value: string; note: string | null; updated_at: string; updated_by: string | null }
export const listConfig = () => select<ConfigRow>('config', 'key,value,note,updated_at,updated_by', 'key')
export const saveConfig = (p: Record<string, string>) => rpc<Record<string, string>>('admin_save_config', { p })

/* ---------- Hạn mức và lỗi ---------- */
export interface LogRow { id: number; at: string; level: 'INFO' | 'WARN' | 'ERROR'; action: string | null; user: string | null; message: string | null }
export interface FailedSend { id: number; at: string; channel: string; event: string; task_id: string | null; to: string | null; error: string | null }
export interface Usage {
  db_bytes: number
  db_limit_bytes: number
  tasks: number
  tasks_legacy: number
  attachments: number
  attachment_bytes: number
  users_active: number
  email_today: number
  email_day_limit: number
  telegram_today: number
  queue_pending: number
  queue_failed: number
  errors_24h: number
  feedback_new: number
  logs: LogRow[]
  failed: FailedSend[]
}
export const adminUsage = () => rpc<Usage>('admin_usage')

/* ---------- Góp ý ---------- */
export type FeedbackKind = 'BUG' | 'IDEA' | 'QUESTION'
export type FeedbackStatus = 'NEW' | 'DOING' | 'DONE' | 'WONTFIX'
export const FEEDBACK_KINDS: [FeedbackKind, string][] = [['BUG', 'Báo lỗi'], ['IDEA', 'Góp ý'], ['QUESTION', 'Hỏi cách dùng']]
export const FEEDBACK_STATUS: [FeedbackStatus, string][] = [['NEW', 'Mới'], ['DOING', 'Đang xử lý'], ['DONE', 'Đã xong'], ['WONTFIX', 'Không làm']]
export interface FeedbackRow {
  id: number
  created_at: string
  user_id: string | null
  role: string | null
  kind: FeedbackKind
  page: string | null
  task_id: string | null
  body: string
  status: FeedbackStatus
  reply: string | null
  replied_by: string | null
  replied_at: string | null
}
/** RLS: người dùng thấy góp ý của mình; Team Lead thấy tất cả. */
export async function listFeedback(onlyMine: string | null): Promise<FeedbackRow[]> {
  let q = sb().from('feedback').select('id,created_at,user_id,role,kind,page,task_id,body,status,reply,replied_by,replied_at').order('created_at', { ascending: false }).limit(300)
  if (onlyMine) q = q.eq('user_id', onlyMine)
  const { data, error } = await q
  if (error) throw toApiError(error)
  return (data ?? []) as FeedbackRow[]
}
export const addFeedback = (p: { kind: FeedbackKind; body: string; page?: string; task_id?: string | null; client_info?: string }) =>
  rpc<number>('feedback_add', { p })
export const replyFeedback = (id: number, status: FeedbackStatus, reply?: string) =>
  rpc<FeedbackRow>('feedback_reply', { p_id: id, p_status: status, p_reply: reply ?? null })

/* ---------- Ghi lỗi phía web ---------- */
let lastSig = ''
let lastAt = 0
/** Ghi lỗi không bắt được lên app_logs. Bỏ qua lỗi trùng liên tiếp trong 10 giây; không bao giờ ném lỗi. */
export async function logClientError(action: string, err: unknown) {
  try {
    if (!supabase) return
    const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err))
    const sig = action + '|' + e.message
    if (sig === lastSig && Date.now() - lastAt < 10_000) return
    lastSig = sig
    lastAt = Date.now()
    const { data } = await supabase.auth.getSession()
    if (!data.session) return
    await supabase.rpc('log_client_error', {
      p_action: action,
      p_message: `${e.message} @ ${location.pathname}${location.search}`.slice(0, 2000),
      p_stack: (e.stack ?? '').slice(0, 4000),
    })
  } catch {
    /* ghi lỗi thất bại thì bỏ qua */
  }
}
