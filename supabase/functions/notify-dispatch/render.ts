// Dựng nội dung email / Telegram từ các dòng notify_queue (dùng chung cho Edge Function notify-dispatch và Vitest).
// Không dùng API riêng của Deno để chạy được cả trong Node.

export interface QueueItem {
  id: number
  channel: 'EMAIL' | 'TELEGRAM'
  event: string
  label: string
  task_id: string | null
  to_user: string | null
  to_email: string | null
  name: string | null
  chat_id: string | null
  payload: Record<string, any>
}

export interface Message {
  ids: number[]
  channel: 'EMAIL' | 'TELEGRAM'
  to: string            // email hoặc chat_id
  subject: string
  html: string          // email: HTML; Telegram: HTML rút gọn (parse_mode HTML)
  text: string
}

const BLUE = '#0057a8'

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

const taskUrl = (site: string, id: string) => `${site}/tasks/${encodeURIComponent(id)}`
const daysVi = (d: unknown) => String(d ?? '').replace('.', ',')

export function layout(title: string, inner: string, site: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif;color:#0f172a">
<div style="max-width:640px;margin:0 auto;padding:16px">
<div style="background:${BLUE};color:#fff;padding:12px 16px;border-radius:8px 8px 0 0;font-weight:600">Quản lý yêu cầu HIS – Đồng Tháp · ${esc(title)}</div>
<div style="background:#fff;padding:16px;border-radius:0 0 8px 8px;font-size:14px;line-height:1.5">${inner}</div>
<p style="color:#64748b;font-size:12px;margin:12px 4px">Email tự động. Đổi cách nhận thông báo tại <a href="${site}/cai-dat?tab=thong-bao" style="color:${BLUE}">Cài đặt → Thông báo</a>.</p>
</div></body></html>`
}

const button = (href: string, label: string) =>
  `<p style="margin-top:16px"><a href="${href}" style="background:${BLUE};color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">${esc(label)}</a></p>`

const taskLine = (site: string, id: string, title: string, extra = '') =>
  `<li style="margin:3px 0"><a href="${taskUrl(site, id)}" style="color:${BLUE};text-decoration:none"><b>${esc(id)}</b></a> ${esc(title)}${extra ? ` <span style="color:#b45309">${esc(extra)}</span>` : ''}</li>`

/** Gom tin: DIGEST / MONITOR mỗi dòng 1 email; các sự kiện khác gom theo (kênh, người nhận) thành 1 tin. */
export function group(items: QueueItem[]): QueueItem[][] {
  const out: QueueItem[][] = []
  const by = new Map<string, QueueItem[]>()
  for (const it of items) {
    if (it.event === 'DIGEST' || it.event === 'MONITOR') { out.push([it]); continue }
    const k = `${it.channel}|${it.to_user ?? it.to_email}`
    if (!by.has(k)) { const arr: QueueItem[] = []; by.set(k, arr); out.push(arr) }
    by.get(k)!.push(it)
  }
  return out
}

function eventLine(it: QueueItem): string {
  const p = it.payload ?? {}
  return [p.head || it.label, p.actor ? `– ${p.actor}` : ''].filter(Boolean).join(' ')
}

export function renderEvents(items: QueueItem[], site: string): Message {
  const first = items[0]
  const ch = first.channel
  const to = (ch === 'EMAIL' ? first.to_email : first.chat_id) ?? ''
  const ids = items.map((x) => x.id)
  const allAlert = items.every((x) => x.event === 'ALERT')
  if (items.length === 1) {
    const p = first.payload ?? {}
    const subject = `[${first.task_id}] ${p.head || first.label}: ${p.title ?? ''}`.trim()
    const bodyHtml = p.body ? `<blockquote style="margin:8px 0;padding:8px 12px;border-left:3px solid #cbd5e1;color:#334155;white-space:pre-wrap">${esc(p.body)}</blockquote>` : ''
    if (ch === 'TELEGRAM') {
      return { ids, channel: ch, to, subject,
        html: `<b>${esc(first.task_id)}</b> ${esc(p.title)}\n${esc(eventLine(first))}${p.body ? `\n<i>${esc(String(p.body).slice(0, 800))}</i>` : ''}\n<a href="${taskUrl(site, first.task_id ?? '')}">Mở task</a>`,
        text: `${first.task_id} ${p.title}\n${eventLine(first)}` }
    }
    const inner = `<p>Chào ${esc(first.name)},</p><p><b>${esc(eventLine(first))}</b></p>
<ul style="padding-left:18px">${taskLine(site, first.task_id ?? '', p.title ?? '')}</ul>${bodyHtml}${button(taskUrl(site, first.task_id ?? ''), 'Mở task')}`
    return { ids, channel: ch, to, subject, html: layout(first.label, inner, site), text: `${first.task_id} ${p.title}\n${eventLine(first)}\n${p.body ?? ''}`.trim() }
  }
  const subject = allAlert ? `[Nhắc việc] ${items.length} task cần chú ý` : `[Thông báo] ${items.length} cập nhật mới`
  const lines = items.map((x) => ({ id: x.task_id ?? '', title: x.payload?.title ?? '', what: eventLine(x) }))
  if (ch === 'TELEGRAM') {
    return { ids, channel: ch, to, subject,
      html: `<b>${esc(subject)}</b>\n` + lines.map((l) => `• <a href="${taskUrl(site, l.id)}">${esc(l.id)}</a> ${esc(l.title)} – ${esc(l.what)}`).join('\n'),
      text: subject + '\n' + lines.map((l) => `${l.id} ${l.title} – ${l.what}`).join('\n') }
  }
  const inner = `<p>Chào ${esc(first.name)},</p><ul style="padding-left:18px">${lines.map((l) => taskLine(site, l.id, l.title, l.what)).join('')}</ul>`
    + (allAlert ? '<p style="color:#64748b">Mỗi lần vượt ngưỡng hoặc mỗi mốc hạn hệ thống chỉ nhắc một lần; task còn tồn sẽ có trong email tổng hợp buổi sáng.</p>' : '')
    + button(site, 'Mở ứng dụng')
  return { ids, channel: ch, to, subject, html: layout(allAlert ? 'Nhắc việc' : 'Thông báo', inner, site),
    text: lines.map((l) => `${l.id} ${l.title} – ${l.what}`).join('\n') }
}

interface DigestRow { id: string; title: string; status_name?: string; what?: string; days?: number; note?: string }

export function renderDigest(it: QueueItem, site: string): Message {
  const p = it.payload ?? {}
  const waiting: DigestRow[] = p.waiting ?? []
  const alerts: DigestRow[] = p.alerts ?? []
  const overdue: DigestRow[] = p.overdue ?? []
  const test = p.test ? '[Thử] ' : ''
  const subject = test + `[Việc hôm nay] ${waiting.length} task chờ bạn`
    + (alerts.length ? `, ${alerts.length} vượt ngưỡng` : '') + (overdue.length ? `, ${overdue.length} quá hạn` : '')
  let inner = `<p>Chào ${esc(p.name ?? it.name)}, đây là việc của bạn hôm nay:</p>`
  if (!waiting.length && !alerts.length && !overdue.length) inner += '<p>Không có việc nào đang chờ bạn. 🎉</p>'
  if (waiting.length) {
    inner += `<h3 style="font-size:15px;margin:16px 0 6px">Đang chờ bạn xử lý (${waiting.length})</h3>`
    const groups = new Map<string, DigestRow[]>()
    for (const w of waiting) { const k = w.status_name ?? ''; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(w) }
    for (const [st, rows] of groups) {
      inner += `<p style="margin:8px 0 2px"><b>${esc(st)}</b> – ${esc(rows[0].what ?? '')}</p><ul style="padding-left:18px">`
        + rows.slice(0, 30).map((r) => taskLine(site, r.id, r.title, (r.days ?? 0) >= 1 ? `(${daysVi(r.days)} ngày)` : '')).join('')
        + (rows.length > 30 ? `<li>… và ${rows.length - 30} task khác</li>` : '') + '</ul>'
    }
  }
  if (alerts.length) {
    inner += `<h3 style="font-size:15px;margin:16px 0 6px;color:#b91c1c">Vượt ngưỡng thời gian (${alerts.length})</h3><ul style="padding-left:18px">`
      + alerts.slice(0, 30).map((r) => taskLine(site, r.id, r.title, r.note)).join('') + '</ul>'
  }
  if (overdue.length) {
    inner += `<h3 style="font-size:15px;margin:16px 0 6px;color:#b91c1c">Quá hạn hoàn thành (${overdue.length})</h3><ul style="padding-left:18px">`
      + overdue.slice(0, 30).map((r) => taskLine(site, r.id, r.title, r.note)).join('') + '</ul>'
  }
  inner += button(site, 'Mở ứng dụng')
  const text = [...waiting, ...alerts, ...overdue].map((r) => `${r.id} ${r.title}`).filter((x, i, a) => a.indexOf(x) === i).join('\n')
  return { ids: [it.id], channel: 'EMAIL', to: it.to_email ?? '', subject, html: layout('Email tổng hợp', inner, site), text: text || 'Không có việc nào đang chờ bạn.' }
}

export function renderMonitor(it: QueueItem, site: string): Message {
  const p = it.payload ?? {}
  const subject = `[Giám sát] ${p.errors ?? 0} lỗi, ${p.feedback ?? 0} góp ý mới` + (p.failed ? `, ${p.failed} tin gửi lỗi` : '')
  let inner = `<p>Chào ${esc(it.name)}, từ lần kiểm tra trước:</p>`
  if ((p.error_items ?? []).length) {
    inner += '<h3 style="font-size:15px;margin:12px 0 6px;color:#b91c1c">Lỗi</h3><ul style="padding-left:18px">'
      + p.error_items.map((e: any) => `<li><code>${esc(e.action)}</code> ${esc(e.message)}</li>`).join('') + '</ul>'
  }
  if ((p.feedback_items ?? []).length) {
    inner += '<h3 style="font-size:15px;margin:12px 0 6px">Góp ý mới</h3><ul style="padding-left:18px">'
      + p.feedback_items.map((f: any) => `<li><b>${esc(f.kind)}</b> ${esc(f.email)}: ${esc(f.body)}</li>`).join('') + '</ul>'
  }
  if (p.failed) inner += `<p>${p.failed} tin email / Telegram gửi lỗi sau 3 lần thử.</p>`
  inner += button(`${site}/cai-dat?tab=han-muc`, 'Xem Hạn mức & lỗi')
  return { ids: [it.id], channel: 'EMAIL', to: it.to_email ?? '', subject, html: layout('Giám sát', inner, site), text: subject }
}

export function render(items: QueueItem[], site: string): Message {
  if (items[0].event === 'DIGEST') return renderDigest(items[0], site)
  if (items[0].event === 'MONITOR') return renderMonitor(items[0], site)
  return renderEvents(items, site)
}
