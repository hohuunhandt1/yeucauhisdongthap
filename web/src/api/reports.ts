/**
 * Báo cáo (Tuần 5): Dashboard và báo cáo thời gian DEV / BA / Team Lead.
 * Mọi số liệu tính trên máy chủ (hàm SQL report_dashboard, report_time); web chỉ hiển thị.
 */
import { supabase } from '@/lib/supabase'
import type { Priority, StatusCode } from '@/lib/domain'
import { ApiError, toApiError } from './tasks'

/** Thống kê giờ làm việc: số lượt, trung bình, trung vị, lớn nhất. */
export interface Stats {
  n: number
  avg: number | null
  median: number | null
  max: number | null
}

export interface ReportTask {
  id: string
  title: string
  status: StatusCode
  priority: Priority
  unit_codes: string[]
  assignee: string | null
  tester: string | null
  due_date: string | null
  age_hours: number | null
  alert: string | null
}

export interface Dashboard {
  month: string
  hours_per_day: number
  totals: { open: number; done_month: number; created_month: number; overdue: number; alerts: number; legacy: number }
  by_status: { code: StatusCode; count: number }[]
  by_dev: { user: string; todo: number; in_progress: number; testing: number; verify: number; open: number; done_month: number; alerts: number; overdue: number }[]
  by_ba: { user: string; approval: number; in_dev: number; wait_test: number; open: number; done_month: number; created_month: number }[]
  by_unit: { unit: string; open: number; done_month: number }[]
  alerts: ReportTask[]
  overdue: ReportTask[]
}

export interface DevTime {
  user: string
  received: number
  done: number
  open_now: number
  pickup: Stats
  implement: Stats
  fix: Stats
  tested: number
  first_pass_rate: number | null
  avg_rounds: number | null
  holding: { id: string; title: string; status: StatusCode; hours: number } | null
}
export interface BaTime {
  user: string
  created: number
  self: number
  to_lead: number
  self_rate: number | null
  returned: number
  return_rate: number | null
  test: Stats
  need_info: Stats
  waiting_test: number
}
export interface TimeReport {
  month: string | null
  hours_per_day: number
  dev: DevTime[]
  ba: BaTime[]
  lead: { approve: Stats; confirm: Stats } | null
  months: string[]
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

export const reportDashboard = (q: { unit?: string }) => rpc<Dashboard>('report_dashboard', { q })
export const reportTime = (q: { month?: string; unit?: string; type?: string }) => rpc<TimeReport>('report_time', { q })

/** "2026-12" → "Tháng 12/2026". */
export function monthLabel(m: string): string {
  const [y, mo] = m.split('-')
  return `Tháng ${Number(mo)}/${y}`
}
