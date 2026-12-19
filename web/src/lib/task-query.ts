/**
 * Bộ lọc trang Danh sách: chuyển qua lại giữa thanh địa chỉ (?status=TODO,IN_PROGRESS&unit=…)
 * và tham số gửi hàm SQL task_search. Giữ bộ lọc trên URL để gửi link được và bấm Quay lại không mất lọc.
 */
export const LIST_KEYS = ['status', 'type', 'module', 'unit', 'priority', 'assignee', 'reporter'] as const
export type ListKey = (typeof LIST_KEYS)[number]

export const SORTS = [
  ['updated_desc', 'Mới cập nhật'],
  ['created_desc', 'Mới tạo'],
  ['created_asc', 'Cũ nhất'],
  ['due_asc', 'Hạn gần nhất'],
  ['priority', 'Ưu tiên cao trước'],
] as const
export type SortKey = (typeof SORTS)[number][0]

export const QUICK = [
  ['open', 'Đang mở'],
  ['mine', 'Tôi tạo'],
  ['assigned', 'Giao cho tôi'],
  ['myTest', 'Chờ tôi test'],
  ['needInfo', 'Cần tôi bổ sung'],
  ['myFix', 'Tôi cần fix'],
  ['overdue', 'Quá hạn'],
  ['returned2', 'Trả về > 2 lần'],
  ['threshold', 'Vượt ngưỡng'],
  ['myApproval', 'Chờ tôi duyệt'],
  ['myConfirm', 'Chờ tôi xác nhận'],
  ['selfApproved', 'BA tự duyệt'],
] as const
export type QuickKey = (typeof QUICK)[number][0]
export const LEAD_ONLY_QUICK: QuickKey[] = ['myApproval', 'myConfirm']

export interface ListFilters {
  text: string
  quick: QuickKey | ''
  from: string
  to: string
  sort: SortKey
  page: number
  lists: Record<ListKey, string[]>
}

export function emptyFilters(): ListFilters {
  return {
    text: '', quick: '', from: '', to: '', sort: 'updated_desc', page: 1,
    lists: Object.fromEntries(LIST_KEYS.map((k) => [k, []])) as unknown as Record<ListKey, string[]>,
  }
}

type RouteQuery = Record<string, string | null | (string | null)[] | undefined>
const one = (v: RouteQuery[string]) => (Array.isArray(v) ? (v[0] ?? '') : (v ?? '')).toString()
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

/** Đọc bộ lọc từ query của URL (bỏ qua giá trị lạ). */
export function filtersFromQuery(q: RouteQuery): ListFilters {
  const f = emptyFilters()
  f.text = one(q.q).slice(0, 200)
  const quick = one(q.quick)
  if (QUICK.some(([k]) => k === quick)) f.quick = quick as QuickKey
  const sort = one(q.sort)
  if (SORTS.some(([k]) => k === sort)) f.sort = sort as SortKey
  f.from = isDate(one(q.from)) ? one(q.from) : ''
  f.to = isDate(one(q.to)) ? one(q.to) : ''
  const page = Number(one(q.page))
  f.page = Number.isInteger(page) && page > 0 ? page : 1
  for (const k of LIST_KEYS) {
    f.lists[k] = one(q[k]).split(',').map((s) => s.trim()).filter(Boolean)
  }
  return f
}

/** Ghi bộ lọc ra query của URL (bỏ giá trị mặc định cho gọn). Giữ nguyên các khóa khác như ?task=. */
export function filtersToQuery(f: ListFilters, keep: RouteQuery = {}): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(keep)) {
    if (!['q', 'quick', 'sort', 'from', 'to', 'page', ...LIST_KEYS].includes(k) && typeof v === 'string') out[k] = v
  }
  if (f.text.trim()) out.q = f.text.trim()
  if (f.quick) out.quick = f.quick
  if (f.sort !== 'updated_desc') out.sort = f.sort
  if (f.from) out.from = f.from
  if (f.to) out.to = f.to
  if (f.page > 1) out.page = String(f.page)
  for (const k of LIST_KEYS) if (f.lists[k].length) out[k] = f.lists[k].join(',')
  return out
}

/** Tham số gửi hàm SQL task_search. */
export function searchPayload(f: ListFilters, pageSize = 50) {
  const p: Record<string, unknown> = { sort: f.sort, page: f.page, page_size: pageSize }
  if (f.text.trim()) p.text = f.text.trim()
  if (f.quick) p.quick = f.quick
  if (f.from) p.from = f.from
  if (f.to) p.to = f.to
  for (const k of LIST_KEYS) if (f.lists[k].length) p[k] = [...f.lists[k]]
  return p
}

/** Có lọc gì không (để hiện nút "Xóa lọc" / "Lưu bộ lọc"). */
export function hasFilter(f: ListFilters) {
  return !!(f.text.trim() || f.quick || f.from || f.to || LIST_KEYS.some((k) => f.lists[k].length))
}

/** Phần lưu vào bộ lọc đã lưu (không lưu trang, sắp xếp lưu kèm). */
export function savedQueryOf(f: ListFilters) {
  const q = filtersToQuery({ ...f, page: 1 })
  return q
}
