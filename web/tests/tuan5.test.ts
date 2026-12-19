import { describe, expect, it } from 'vitest'
import writeXlsxFile from 'write-excel-file/universal'
import { baSheet, date, devSheet, fileName, num, taskSheet, text, type ExportTask } from '@/lib/excel'
import { monthLabel, type TimeReport } from '@/api/reports'

const task: ExportTask = {
  id: 'DTP-0007', title: '=HYPERLINK("http://x")', type: 'PRINT', module: 'Nội trú', unit_codes: ['BVDK'],
  priority: 'HIGH', status: 'READY_TEST', reporter: 'u-ba', assignee: 'u-dev', tester: null, due_date: '2026-12-23',
  created_at: '2026-12-19T06:15:00Z', updated_at: '2026-12-19T07:00:00Z', return_count: 1, reopen_count: 0,
  rpt_code: '+RPT', menu_path: '@menu', description: '-tình huống', expectation: '', dev_hours: 3.25,
}
const names: Record<string, string> = { 'u-ba': 'BA 1', 'u-dev': 'DEV 1' }
const nameOf = (id: string | null) => (id ? names[id] ?? '' : '')

describe('Xuất Excel – ô dữ liệu', () => {
  it('chữ luôn là văn bản (không thành công thức), ô rỗng là null', () => {
    expect(text('=SUM(A1)')).toEqual({ value: '=SUM(A1)', type: String })
    expect(text('')).toEqual({ value: null, type: String })
    expect(num(null)).toEqual({ value: null })
    expect(num('2.5', '0.0')).toEqual({ value: 2.5, type: Number, format: '0.0' })
  })
  it('ngày và thời điểm thành ô ngày dd/mm/yyyy', () => {
    const d = date('2026-12-23')
    expect(d.type).toBe(Date)
    expect(d.format).toBe('dd/mm/yyyy')
    expect((d.value as Date).getDate()).toBe(23)
    expect(date('2026-12-19T06:15:00Z', true).format).toBe('dd/mm/yyyy hh:mm')
    expect(date(null)).toEqual({ value: null })
  })
  it('tên file bỏ ký tự Windows không cho phép', () => {
    expect(fileName('Bao cao 12/2026: DEV?')).toBe('Bao cao 12-2026- DEV-.xlsx')
  })
})

describe('Xuất Excel – danh sách task', () => {
  it('mã, tiêu đề, đúng các cột đang hiện, rồi nội dung và giờ', () => {
    const s = taskSheet([task], ['status', 'unit', 'assignee', 'tester', 'due'], nameOf)
    const header = s.data[0].map((c) => c.value)
    expect(header.slice(0, 7)).toEqual(['Mã', 'Tiêu đề', 'Trạng thái', 'Đơn vị', 'DEV', 'BA test', 'Hạn'])
    expect(header).toContain('Giờ DEV')
    const row = s.data[1]
    expect(row[1]).toMatchObject({ value: '=HYPERLINK("http://x")', type: String })
    expect(row[2].value).toBe('Chờ BA test (đã upcode site chính)')
    expect(row[4].value).toBe('DEV 1')
    expect(row[5].value).toBe('BA 1') // BA test trống → người tạo
    expect(row[header.indexOf('RPT code')]).toMatchObject({ value: '+RPT', type: String })
    expect(row[header.indexOf('Giờ DEV')]).toMatchObject({ value: 3.25, type: Number })
    expect(s.columns).toHaveLength(header.length)
  })
  it('dựng được file .xlsx thật (kể cả dòng trống giữa các bảng)', async () => {
    const report: TimeReport = {
      month: '2026-12', hours_per_day: 7.5, months: ['2026-12'], ba: [],
      lead: { approve: { n: 2, avg: 5, median: 5, max: 8 }, confirm: { n: 0, avg: null, median: null, max: null } },
      dev: [{
        user: 'u-dev', received: 2, done: 1, open_now: 1, tested: 1, first_pass_rate: 0, avg_rounds: 1,
        pickup: { n: 1, avg: 2, median: 2, max: 2 }, implement: { n: 0, avg: null, median: null, max: null },
        fix: { n: 1, avg: 5, median: 5, max: 5 }, holding: { id: 'DTP-0008', title: 'B', status: 'TODO', hours: 4 },
      }],
    }
    const sheets = [taskSheet([task], ['status'], nameOf), devSheet(report, nameOf), baSheet(report, nameOf)]
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const buf = await writeXlsxFile(sheets as any).toArrayBuffer()
    expect(buf.byteLength).toBeGreaterThan(1000)
    expect(new Uint8Array(buf).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b])) // file zip "PK"
  })
})

describe('Báo cáo', () => {
  it('nhãn tháng', () => {
    expect(monthLabel('2026-01')).toBe('Tháng 1/2026')
  })
})

describe('Quản trị – nhập nhanh ngày lễ', () => {
  it('đọc từng ngày, khoảng ngày, tên mặc định; báo dòng sai', async () => {
    const { parseHolidayLines } = await import('@/api/admin')
    const r = parseHolidayLines('01/01/2027 Tết Dương lịch\n05/02/2027 - 07/02/2027 Tết Nguyên đán\n\n30.04.2027\n31/02/2027 Sai\nabc')
    expect(r.items).toEqual([
      { date: '2027-01-01', name: 'Tết Dương lịch' },
      { date: '2027-02-05', name: 'Tết Nguyên đán' },
      { date: '2027-02-06', name: 'Tết Nguyên đán' },
      { date: '2027-02-07', name: 'Tết Nguyên đán' },
      { date: '2027-04-30', name: 'Ngày nghỉ' },
    ])
    expect(r.bad).toEqual(['31/02/2027 Sai', 'abc'])
  })
  it('khoảng ngày ngược hoặc quá 31 ngày bị chặn', async () => {
    const { parseHolidayLines } = await import('@/api/admin')
    expect(parseHolidayLines('10/02/2027 - 05/02/2027 x').bad).toHaveLength(1)
    expect(parseHolidayLines('01/01/2027 - 15/03/2027 x').bad).toHaveLength(1)
  })
})

describe('Quản trị – đơn vị nạp từ CSDL', () => {
  it('chỉ đơn vị đang dùng vào danh sách chọn; mọi đơn vị vẫn tra được tên', async () => {
    const { UNITS, UNIT_BY_CODE, applyUnits } = await import('@/lib/domain')
    const before = UNITS.length
    applyUnits([])
    expect(UNITS.length).toBe(before) // danh sách rỗng (lỗi mạng) thì giữ nguyên
    applyUnits([
      { code: 'A1', full_name: 'Đơn vị A', short_name: 'ĐV A', aliases: ['A'], area: null, active: true },
      { code: 'B2', full_name: 'Đơn vị B', short_name: 'ĐV B', aliases: [], area: null, active: false },
    ])
    expect(UNITS.map((u) => u.code)).toEqual(['A1'])
    expect(UNIT_BY_CODE.B2.short).toBe('ĐV B')
    expect(UNIT_BY_CODE.BVDKT).toBeUndefined()
  })
})
