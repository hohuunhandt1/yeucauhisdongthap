/**
 * Xuất Excel ngay trên trình duyệt (thay ExportService.gs). Dựng dữ liệu bằng các hàm thuần (có test),
 * thư viện ghi file (write-excel-file) chỉ tải khi bấm nút.
 * Chữ luôn ghi dạng văn bản (kiểu String) nên ô bắt đầu bằng = + - @ không bao giờ thành công thức.
 */
import { PRIORITY_LABEL, STATUS_BY_CODE, TYPE_LABEL, UNIT_BY_CODE, type Priority, type StatusCode, type TaskType } from '@/lib/domain'
import type { BaTime, Dashboard, DevTime, Stats, TimeReport } from '@/api/reports'

export type CellValue = string | number | Date | null
export interface XCell {
  value: CellValue
  type?: typeof String | typeof Number | typeof Date
  format?: string
  fontWeight?: 'bold'
  wrap?: boolean
}
export interface XSheet {
  sheet: string
  data: XCell[][]
  columns: { width: number }[]
  stickyRowsCount?: number
}

const DATE_FMT = 'dd/mm/yyyy'
const DATETIME_FMT = 'dd/mm/yyyy hh:mm'

export const text = (v: unknown, wrap = false): XCell => ({ value: v === null || v === undefined || v === '' ? null : String(v), type: String, ...(wrap ? { wrap } : {}) })
export const num = (v: number | string | null | undefined, format?: string): XCell =>
  v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? { value: null } : { value: Number(v), type: Number, ...(format ? { format } : {}) }
/** Ngày (date) hoặc thời điểm (timestamp) → ô ngày của Excel. */
export function date(v: string | null | undefined, withTime = false): XCell {
  if (!v) return { value: null }
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v)
  return Number.isNaN(d.getTime()) ? { value: null } : { value: d, type: Date, format: withTime ? DATETIME_FMT : DATE_FMT }
}
const head = (labels: string[]): XCell[] => labels.map((l) => ({ value: l, type: String, fontWeight: 'bold' }))

/* ---------- Danh sách task ---------- */
export interface ExportTask {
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
  due_date: string | null
  created_at: string
  updated_at: string
  return_count: number
  reopen_count: number
  rpt_code: string
  menu_path: string
  description?: string
  expectation?: string
  approved_at?: string | null
  dev_done_at?: string | null
  confirmed_at?: string | null
  lead_wait_hours?: number
  dev_hours?: number
  ba_test_hours?: number
  total_hours?: number
}

/** Các cột người dùng chọn hiện ở trang Danh sách (cùng khóa với TaskListView). */
export type ListCol = 'status' | 'type' | 'module' | 'unit' | 'priority' | 'assignee' | 'tester' | 'reporter' | 'due' | 'created' | 'updated'

const units = (c: string[]) => c.map((u) => UNIT_BY_CODE[u]?.short ?? u).join(', ')

export function taskSheet(items: ExportTask[], cols: ListCol[], nameOf: (id: string | null) => string): XSheet {
  const COLS: Record<ListCol, [string, number, (t: ExportTask) => XCell]> = {
    status: ['Trạng thái', 22, (t) => text(STATUS_BY_CODE[t.status]?.name ?? t.status)],
    type: ['Loại', 12, (t) => text(TYPE_LABEL[t.type] ?? t.type)],
    module: ['Phân hệ', 14, (t) => text(t.module)],
    unit: ['Đơn vị', 24, (t) => text(units(t.unit_codes))],
    priority: ['Ưu tiên', 11, (t) => text(PRIORITY_LABEL[t.priority] ?? t.priority)],
    assignee: ['DEV', 18, (t) => text(nameOf(t.assignee))],
    tester: ['BA test', 18, (t) => text(nameOf(t.tester ?? t.reporter))],
    reporter: ['Người tạo', 18, (t) => text(nameOf(t.reporter))],
    due: ['Hạn', 12, (t) => date(t.due_date)],
    created: ['Ngày tạo', 16, (t) => date(t.created_at, true)],
    updated: ['Cập nhật', 16, (t) => date(t.updated_at, true)],
  }
  const shown = cols.filter((c) => COLS[c])
  const extra: [string, number, (t: ExportTask) => XCell][] = [
    ['Tình huống phát sinh', 50, (t) => text(t.description, true)],
    ['Mong muốn', 40, (t) => text(t.expectation, true)],
    ['RPT code', 22, (t) => text(t.rpt_code)],
    ['Đường dẫn chức năng', 30, (t) => text(t.menu_path)],
    ['Lần trả về khi duyệt', 10, (t) => num(t.return_count)],
    ['Lần chưa OK khi test', 10, (t) => num(t.reopen_count)],
    ['Duyệt lúc', 16, (t) => date(t.approved_at, true)],
    ['Upcode lúc', 16, (t) => date(t.dev_done_at, true)],
    ['Hoàn thành lúc', 16, (t) => date(t.confirmed_at, true)],
    ['Giờ chờ Team Lead', 10, (t) => num(t.lead_wait_hours, '0.0')],
    ['Giờ DEV', 10, (t) => num(t.dev_hours, '0.0')],
    ['Giờ BA test', 10, (t) => num(t.ba_test_hours, '0.0')],
    ['Tổng giờ', 10, (t) => num(t.total_hours, '0.0')],
  ]
  const all: [string, number, (t: ExportTask) => XCell][] = [
    ['Mã', 11, (t) => text(t.id)],
    ['Tiêu đề', 45, (t) => text(t.title, true)],
    ...shown.map((c) => COLS[c]),
    ...extra,
  ]
  return {
    sheet: 'Danh sách task',
    data: [head(all.map((c) => c[0])), ...items.map((t) => all.map((c) => c[2](t)))],
    columns: all.map((c) => ({ width: c[1] })),
    stickyRowsCount: 1,
  }
}

/* ---------- Báo cáo tháng ---------- */
const statCells = (s: Stats): XCell[] => [num(s.n), num(s.avg, '0.0'), num(s.median, '0.0'), num(s.max, '0.0')]
const statHead = (label: string) => [`${label}: số lượt`, `${label}: TB (giờ)`, `${label}: trung vị`, `${label}: lâu nhất`]

export function overviewSheet(d: Dashboard, title: string, nameOf: (id: string | null) => string): XSheet {
  const rows: XCell[][] = [
    [{ value: title, type: String, fontWeight: 'bold' }],
    [],
    head(['Chỉ số', 'Số task']),
    [text('Đang mở'), num(d.totals.open)],
    [text('Hoàn thành trong tháng'), num(d.totals.done_month)],
    [text('Tạo mới trong tháng'), num(d.totals.created_month)],
    [text('Quá hạn hoàn thành'), num(d.totals.overdue)],
    [text('Vượt ngưỡng thời gian'), num(d.totals.alerts)],
    [],
    head(['Trạng thái', 'Số task']),
    ...d.by_status.map((s) => [text(s.code === 'DONE' ? 'Hoàn thành (trong tháng)' : STATUS_BY_CODE[s.code]?.name ?? s.code), num(s.count)]),
    [],
    head(['Đơn vị', 'Đang mở', 'Hoàn thành trong tháng']),
    ...d.by_unit.map((u) => [text(UNIT_BY_CODE[u.unit]?.name ?? u.unit), num(u.open), num(u.done_month)]),
    [],
    head(['DEV', 'Chờ nhận', 'Đang làm', 'Đang test', 'Chờ xác nhận', 'Tổng mở', 'Hoàn thành trong tháng', 'Vượt ngưỡng', 'Quá hạn']),
    ...d.by_dev.map((x) => [text(nameOf(x.user)), num(x.todo), num(x.in_progress), num(x.testing), num(x.verify), num(x.open), num(x.done_month), num(x.alerts), num(x.overdue)]),
  ]
  return { sheet: 'Tổng quan', data: rows, columns: [{ width: 34 }, ...Array(8).fill({ width: 14 })] }
}

export function devSheet(r: TimeReport, nameOf: (id: string | null) => string): XSheet {
  const h = ['DEV', 'Nhận', 'Xong', 'Đang giữ', ...statHead('Chờ nhận việc'), ...statHead('Thực hiện'), ...statHead('Sửa lỗi'),
    'Lượt test OK', 'Đạt lần đầu (%)', 'Vòng sửa TB', 'Giữ lâu nhất', 'Giờ đang giữ']
  return {
    sheet: 'DEV',
    data: [head(h), ...r.dev.map((x: DevTime) => [
      text(nameOf(x.user)), num(x.received), num(x.done), num(x.open_now),
      ...statCells(x.pickup), ...statCells(x.implement), ...statCells(x.fix),
      num(x.tested), num(x.first_pass_rate, '0.0'), num(x.avg_rounds, '0.00'),
      text(x.holding ? `${x.holding.id} ${x.holding.title}` : null), num(x.holding?.hours, '0.0'),
    ])],
    columns: [{ width: 22 }, ...Array(h.length - 3).fill({ width: 12 }), { width: 40 }, { width: 12 }],
    stickyRowsCount: 1,
  }
}

export function baSheet(r: TimeReport, nameOf: (id: string | null) => string): XSheet {
  const h = ['BA', 'Tạo', 'Tự duyệt', 'Gửi Team Lead', 'Tỷ lệ tự duyệt (%)', 'Bị trả về', 'Tỷ lệ trả về (%)',
    ...statHead('Test'), ...statHead('Bổ sung'), 'Đang chờ test']
  const rows = r.ba.map((x: BaTime) => [
    text(nameOf(x.user)), num(x.created), num(x.self), num(x.to_lead), num(x.self_rate, '0.0'), num(x.returned), num(x.return_rate, '0.0'),
    ...statCells(x.test), ...statCells(x.need_info), num(x.waiting_test),
  ])
  if (r.lead) {
    rows.push([], head(['Team Lead', ...statHead('Duyệt'), ...statHead('Xác nhận')]),
      [text('Team Lead'), ...statCells(r.lead.approve), ...statCells(r.lead.confirm)])
  }
  return { sheet: 'BA và Team Lead', data: [head(h), ...rows], columns: [{ width: 22 }, ...Array(h.length - 1).fill({ width: 12 })], stickyRowsCount: 1 }
}

/** Tên file an toàn: bỏ ký tự Windows không cho phép. */
export const fileName = (base: string) => `${base.replace(/[\\/:*?"<>|]+/g, '-')}.xlsx`

/** Ghi và tải file về máy (thư viện chỉ tải khi gọi). */
export async function download(sheets: XSheet[], name: string) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await writeXlsxFile(sheets as any).toFile(fileName(name))
}
