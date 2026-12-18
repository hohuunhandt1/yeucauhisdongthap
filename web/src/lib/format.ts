/** Định dạng ngày giờ, số theo kiểu Việt Nam. */
const TZ = 'Asia/Ho_Chi_Minh'

export function fmtDate(v: string | null | undefined): string {
  if (!v) return '—'
  const d = v.length === 10 ? new Date(v + 'T00:00:00+07:00') : new Date(v)
  return d.toLocaleDateString('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' })
}

export function fmtDateTime(v: string | null | undefined): string {
  if (!v) return '—'
  const d = new Date(new Date(v).getTime() + 7 * 3600_000)
  const p2 = (n: number) => String(n).padStart(2, '0')
  return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}

/** "5 phút trước", "3 giờ trước", "2 ngày trước" */
export function timeAgo(v: string): string {
  const s = (Date.now() - new Date(v).getTime()) / 1000
  if (s < 60) return 'vừa xong'
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} ngày trước`
  return fmtDate(v)
}

export function fmtHours(h: number): string {
  if (!h) return '—'
  if (h < 1) return `${Math.round(h * 60)} phút`
  return `${h.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giờ`
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return ((parts.at(-2)?.[0] ?? '') + (parts.at(-1)?.[0] ?? '')).toUpperCase()
}
