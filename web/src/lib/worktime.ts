/**
 * Tính giờ làm việc – cùng quy tắc với src/WorkTime.gs:
 * chỉ tính khung giờ hành chính (WORK_HOURS), ngày làm việc (WORK_DAYS), bỏ ngày lễ.
 * Giờ Việt Nam = UTC+7 cố định (không có giờ mùa hè).
 */

export interface WorkConfig {
  /** Ví dụ '07:30-11:30,13:30-17:00' */
  workHours: string
  /** 1 = Thứ 2 … 7 = Chủ nhật */
  workDays: number[]
  /** 'YYYY-MM-DD' */
  holidays: string[]
}

export const DEFAULT_WORK_CONFIG: WorkConfig = {
  workHours: '07:30-11:30,13:30-17:00',
  workDays: [1, 2, 3, 4, 5],
  holidays: [],
}

const TZ_MS = 7 * 3600_000
const DAY_MS = 86_400_000

function segments(cfg: WorkConfig): [number, number][] {
  return cfg.workHours.split(',').map((seg) => {
    const [a, b] = seg.trim().split('-')
    const toMin = (x: string) => {
      const [h, m] = x.split(':').map(Number)
      return h * 60 + (m || 0)
    }
    return [toMin(a), toMin(b)]
  })
}

/** Ngày (theo giờ VN) có phải ngày làm việc không. dayStartUtc = 00:00 giờ VN tính bằng ms UTC. */
function isWorkDay(dayStartUtc: number, cfg: WorkConfig): boolean {
  const d = new Date(dayStartUtc + TZ_MS)
  const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay()
  if (!cfg.workDays.includes(dow)) return false
  const iso = d.toISOString().slice(0, 10)
  return !cfg.holidays.includes(iso)
}

function vnDayStart(ms: number): number {
  return Math.floor((ms + TZ_MS) / DAY_MS) * DAY_MS - TZ_MS
}

/** Số giờ làm việc giữa hai thời điểm. */
export function workHours(from: Date, to: Date, cfg: WorkConfig = DEFAULT_WORK_CONFIG): number {
  const a = from.getTime()
  const b = to.getTime()
  if (!(b > a)) return 0
  const segs = segments(cfg)
  let total = 0
  for (let day = vnDayStart(a); day < b; day += DAY_MS) {
    if (!isWorkDay(day, cfg)) continue
    for (const [s, e] of segs) {
      const segA = Math.max(a, day + s * 60_000)
      const segB = Math.min(b, day + e * 60_000)
      if (segB > segA) total += segB - segA
    }
  }
  return Math.round((total / 3600_000) * 100) / 100
}

/** Cộng n ngày làm việc (trả về cuối ngày làm việc thứ n, 'YYYY-MM-DD'). */
export function addWorkDays(start: Date, n: number, cfg: WorkConfig = DEFAULT_WORK_CONFIG): string {
  let day = vnDayStart(start.getTime())
  let left = n
  while (left > 0) {
    day += DAY_MS
    if (isWorkDay(day, cfg)) left--
  }
  return new Date(day + TZ_MS).toISOString().slice(0, 10)
}

/** Số ngày làm việc còn lại tới hạn (âm = quá hạn). */
export function workDaysUntil(due: string, now: Date = new Date(), cfg: WorkConfig = DEFAULT_WORK_CONFIG): number {
  const target = Date.parse(due + 'T00:00:00+07:00')
  let day = vnDayStart(now.getTime())
  if (target === day) return 0
  const step = target > day ? DAY_MS : -DAY_MS
  let count = 0
  while (day !== target) {
    day += step
    if (isWorkDay(day, cfg)) count += step > 0 ? 1 : -1
  }
  return count
}
