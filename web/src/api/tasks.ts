/**
 * Lớp gọi dữ liệu task thật (Tuần 3): hàm SQL trên Supabase + Edge Function drive-files (file trên Google Drive).
 * Mọi lỗi đổi sang ApiError có câu tiếng Việt hiện thẳng cho người dùng.
 */
import { supabase } from '@/lib/supabase'
import type { Priority, StatusCode, TaskType } from '@/lib/domain'
import { mimeOf } from '@/lib/files'
import type { ActionBtn, Waiting } from './workflow'

export interface TaskRow {
  id: string
  title: string
  type: TaskType
  module: string | null
  unit_codes: string[]
  priority: Priority
  status: StatusCode
  reporter: string
  assignee: string | null
  tester: string | null
  approval_mode: 'LEAD' | 'SELF' | null
  due_date: string | null
  created_at: string
  updated_at: string
  return_count: number
  reopen_count: number
  labels: string[]
  rpt_code: string
  menu_path: string
  version: number
  is_test: boolean
  approved_at: string | null
  dev_done_at: string | null
  /** Cảnh báo ngưỡng (máy chủ tính): 'Quá hạn nhận' / 'Quá hạn test'. */
  alert?: string | null
}

export interface TaskFull extends Omit<TaskRow, 'is_test'> {
  description: string
  expectation: string
  approver: string | null
  return_reason: string
  parent_id: string | null
  template_id: number | null
  sprint_id: number | null
  links: unknown[]
  submitted_at: string | null
  started_at: string | null
  test_ok_at: string | null
  confirmed_at: string | null
  confirmed_by: string | null
  dev_hours: number
  ba_test_hours: number
  lead_wait_hours: number
  total_hours: number
  updated_by: string | null
  is_deleted: boolean
  legacy_ref: string | null
}

export interface Perms {
  view: boolean
  edit: boolean
  delete: boolean
  attach: boolean
  comment: boolean
}
export interface AttachmentRow {
  id: number
  name: string
  mime: string | null
  size_bytes: number | null
  by: string | null
  at: string
  external_url: string | null
  has_file: boolean
  /** File gắn với ghi chú / lý do của một bước chuyển (ảnh kết quả test). */
  comment_id?: number | null
  can_remove: boolean
}
export interface CommentRow {
  id: number
  author: string | null
  created_at: string
  body: string
  kind: 'COMMENT' | 'RETURN' | 'NOTE' | 'SYSTEM' | 'LEGACY'
  mentions: string[]
  can_remove: boolean
}
export interface HistoryRow {
  id: number
  field: string
  old_value: string | null
  new_value: string | null
  by: string | null
  at: string
}
export interface LogRow {
  id: number
  from: StatusCode | null
  to: StatusCode
  by: string | null
  at: string
  hours: number
  note: string
}
export interface TaskDetail {
  task: TaskFull
  perms: Perms
  attachments: AttachmentRow[]
  comments: CommentRow[]
  history: HistoryRow[]
  status_log: LogRow[]
  parent: { id: string; title: string; status: StatusCode } | null
  children: { id: string; title: string; status: StatusCode }[]
  /** Tuần 4: nút người đang đăng nhập được bấm, ai đang phải xử lý, giờ làm việc ở trạng thái hiện tại. */
  actions: ActionBtn[]
  waiting: Waiting | null
  age_hours: number
  alert: string | null
  hours_per_day: number
}
export interface SearchResult {
  total: number
  page: number
  page_size: number
  items: TaskRow[]
}
export interface SavedFilter {
  id: number
  owner: string
  name: string
  json_query: Record<string, string>
  shared: boolean
}
export interface DriveStatus {
  connected: boolean
  account_email?: string | null
  connected_at?: string | null
  folder_id?: string | null
}

export class ApiError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

const BUSINESS = new Set(['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT'])
type PgError = { message: string; code?: string; hint?: string | null; details?: string | null }

/** Đổi lỗi Supabase / mạng sang câu tiếng Việt. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e
  const err = (e ?? {}) as PgError
  if (err.hint && BUSINESS.has(err.hint)) return new ApiError(err.hint, err.message)
  if (err.code === '42501') return new ApiError('FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.')
  if (err.code === 'PGRST301' || /JWT/i.test(err.message ?? '')) {
    return new ApiError('UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.')
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(err.message ?? '')) {
    return new ApiError('NETWORK', 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
  }
  console.error(e)
  return new ApiError('SERVER', 'Có lỗi phía máy chủ, hãy thử lại sau ít phút.')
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

/* ---------- Task ---------- */
export const searchTasks = (q: Record<string, unknown>) => rpc<SearchResult>('task_search', { q })
export const getTask = (id: string) => rpc<TaskDetail>('task_detail', { p_id: id })
export const saveTask = (p: Record<string, unknown>) => rpc<TaskFull>('task_save', { p })
export const deleteDraft = (id: string) => rpc<void>('task_delete_draft', { p_id: id })

/* ---------- Bình luận ---------- */
export const addComment = (taskId: string, body: string, mentions: string[]) =>
  rpc<CommentRow>('comment_add', { p_task_id: taskId, p_body: body, p_mentions: mentions })
export const deleteComment = (id: number) => rpc<void>('comment_delete', { p_id: id })

/* ---------- Bộ lọc đã lưu (bảng filters, RLS: của mình + bộ lọc chung) ---------- */
export async function listFilters(): Promise<SavedFilter[]> {
  const { data, error } = await sb().from('filters').select('id,owner,name,json_query,shared').order('name')
  if (error) throw toApiError(error)
  return (data ?? []) as SavedFilter[]
}
export async function createFilter(owner: string, name: string, query: Record<string, string>, shared: boolean) {
  const { data, error } = await sb().from('filters').insert({ owner, name, json_query: query, shared }).select().single()
  if (error) throw toApiError(error)
  return data as SavedFilter
}
/** Đổi tên / bật tắt chia sẻ: chỉ người tạo (RLS); chỉ Team Lead được để chia sẻ. */
export async function updateFilter(id: number, patch: { name?: string; shared?: boolean }) {
  const { data, error } = await sb().from('filters').update(patch).eq('id', id).select().single()
  if (error) throw toApiError(error)
  return data as SavedFilter
}
export async function removeFilter(id: number) {
  const { error } = await sb().from('filters').delete().eq('id', id)
  if (error) throw toApiError(error)
}

/* ---------- File trên Google Drive ---------- */
async function invokeDrive<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().functions.invoke('drive-files', { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    const j = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null
    if (j?.message) throw new ApiError(j.code ?? 'SERVER', j.message)
    throw toApiError(error)
  }
  return data as T
}

export const driveStatus = () => rpc<DriveStatus | null>('drive_status', {})
export const driveConnectUrl = () =>
  invokeDrive<{ url: string }>({ action: 'connect', return_to: location.origin }).then((r) => r.url)
export const driveDisconnect = () => invokeDrive<{ ok: true }>({ action: 'disconnect' })
export const removeAttachment = (id: number) => rpc<void>('attachment_remove', { p_id: id })

/** Tải 1 file lên Drive: xin phiên tải → PUT thẳng lên Google (có tiến trình) → báo máy chủ ghi nhận. */
export async function uploadAttachment(taskId: string, file: File, onProgress?: (pct: number) => void) {
  const mime = mimeOf(file.name, file.type)
  const start = await invokeDrive<{ upload_url: string }>({
    action: 'start', task_id: taskId, name: file.name, mime, size: file.size,
  })
  const uploaded = await new Promise<{ id: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', start.upload_url)
    xhr.setRequestHeader('Content-Type', mime)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100))
    xhr.onload = () => {
      try {
        if (xhr.status >= 200 && xhr.status < 300) resolve(JSON.parse(xhr.responseText))
        else reject(new ApiError('DRIVE', `Tải file lên Google Drive không thành công (mã ${xhr.status}).`))
      } catch {
        reject(new ApiError('DRIVE', 'Google Drive trả kết quả không đọc được.'))
      }
    }
    xhr.onerror = () => reject(new ApiError('NETWORK', 'Mất kết nối khi tải file lên Google Drive.'))
    xhr.send(file)
  })
  const done = await invokeDrive<{ attachment: { id: number } }>({ action: 'finish', task_id: taskId, file_id: uploaded.id })
  return done.attachment
}

const blobCache = new Map<number, Promise<Blob>>()
/** Nội dung file (qua Edge Function, kiểm tra quyền xem task). Lưu tạm trong phiên để mở lại nhanh. */
export function fetchAttachment(id: number): Promise<Blob> {
  if (!blobCache.has(id)) {
    const p = (async () => {
      const { data } = await sb().auth.getSession()
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/drive-files`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          Authorization: `Bearer ${data.session?.access_token ?? ''}`,
        },
        body: JSON.stringify({ action: 'file', id }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => null)
        throw new ApiError(j?.code ?? 'SERVER', j?.message ?? 'Không mở được file.')
      }
      return await res.blob()
    })()
    p.catch(() => blobCache.delete(id))
    blobCache.set(id, p)
  }
  return blobCache.get(id)!
}
