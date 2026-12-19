import { describe, expect, it } from 'vitest'
import { esc, group, render, type QueueItem } from '../../supabase/functions/notify-dispatch/render'

const SITE = 'https://yeucauhisdongthap.pages.dev'
const item = (o: Partial<QueueItem>): QueueItem => ({
  id: 1, channel: 'EMAIL', event: 'ASSIGNED', label: 'Được giao task', task_id: 'DTP-0001', to_user: 'u1',
  to_email: 'a@x.vn', name: 'DEV 1', chat_id: null, payload: { head: 'Bạn được giao task', title: 'Phiếu <in>', actor: 'Lead' }, ...o,
})

describe('gom tin', () => {
  it('cùng người cùng kênh gom 1 tin; tổng hợp / giám sát tách riêng', () => {
    const g = group([
      item({ id: 1 }), item({ id: 2, task_id: 'DTP-0002' }), item({ id: 3, channel: 'TELEGRAM', chat_id: '9' }),
      item({ id: 4, to_user: 'u2', to_email: 'b@x.vn' }), item({ id: 5, event: 'DIGEST' }), item({ id: 6, event: 'DIGEST' }),
    ])
    expect(g.map((x) => x.map((y) => y.id))).toEqual([[1, 2], [3], [4], [5], [6]])
  })
})

describe('dựng nội dung', () => {
  it('1 sự kiện: tiêu đề có mã task, link mở task, chặn HTML', () => {
    const m = render([item({})], SITE)
    expect(m.subject).toBe('[DTP-0001] Bạn được giao task: Phiếu <in>')
    expect(m.html).toContain(`${SITE}/tasks/DTP-0001`)
    expect(m.html).toContain('Phiếu &lt;in&gt;')
    expect(m.html).not.toContain('Phiếu <in>')
    expect(m.to).toBe('a@x.vn')
  })
  it('nhiều nhắc việc gom thành 1 email "Nhắc việc"', () => {
    const m = render([item({ event: 'ALERT', payload: { head: 'Quá hạn nhận: Chờ DEV 3,5 ngày làm việc', title: 'A' } }),
      item({ id: 2, event: 'ALERT', task_id: 'DTP-0002', payload: { head: 'Quá hạn hoàn thành (hạn 01/12/2026)', title: 'B' } })], SITE)
    expect(m.subject).toBe('[Nhắc việc] 2 task cần chú ý')
    expect(m.ids).toEqual([1, 2])
    expect(m.text).toContain('DTP-0002 B – Quá hạn hoàn thành (hạn 01/12/2026)')
  })
  it('Telegram gửi tới chat_id, HTML rút gọn', () => {
    const m = render([item({ channel: 'TELEGRAM', chat_id: '123' })], SITE)
    expect(m.to).toBe('123')
    expect(m.html).toMatch(/^<b>DTP-0001<\/b> Phiếu &lt;in&gt;/)
    expect(m.html).not.toContain('<!doctype')
  })
  it('email tổng hợp: tiêu đề đếm số, nhóm theo trạng thái, bản thử có [Thử]', () => {
    const m = render([item({ event: 'DIGEST', payload: {
      name: 'DEV 1', test: true,
      waiting: [{ id: 'DTP-0001', title: 'A', status_name: 'Chờ DEV', what: 'bấm Thực hiện', days: 2.5 }],
      alerts: [{ id: 'DTP-0001', title: 'A', note: 'Quá hạn nhận' }], overdue: [],
    } })], SITE)
    expect(m.subject).toBe('[Thử] [Việc hôm nay] 1 task chờ bạn, 1 vượt ngưỡng')
    expect(m.html).toContain('<b>Chờ DEV</b> – bấm Thực hiện')
    expect(m.html).toContain('(2,5 ngày)')
    expect(m.text).toBe('DTP-0001 A')
  })
  it('email tổng hợp trống (gửi thử) vẫn có nội dung', () => {
    const m = render([item({ event: 'DIGEST', payload: { name: 'X', test: true, waiting: [], alerts: [], overdue: [] } })], SITE)
    expect(m.html).toContain('Không có việc nào đang chờ bạn')
  })
  it('giám sát', () => {
    const m = render([item({ event: 'MONITOR', payload: { errors: 2, feedback: 1, failed: 0,
      error_items: [{ action: 'WEB:x', message: '<script>' }], feedback_items: [] } })], SITE)
    expect(m.subject).toBe('[Giám sát] 2 lỗi, 1 góp ý mới')
    expect(m.html).toContain('&lt;script&gt;')
  })
  it('esc', () => expect(esc(`a&"'`)).toBe('a&amp;&quot;&#39;'))
})
