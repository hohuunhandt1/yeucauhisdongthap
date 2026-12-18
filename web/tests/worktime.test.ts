/**
 * Test hàm giờ làm việc (TypeScript) – cùng bộ ca với bản Apps Script (tests/workflow-tests.js, week4, week6)
 * và với supabase/tests/tuan1_test.sql, để 3 bản cho kết quả giống nhau.
 */
import { describe, expect, it } from 'vitest'
import { addWorkDays, DEFAULT_WORK_CONFIG, workDaysUntil, workHours, type WorkConfig } from '../src/lib/worktime'

const vn = (s: string) => new Date(s + ':00+07:00')
const cfg = (patch: Partial<WorkConfig> = {}): WorkConfig => ({ ...DEFAULT_WORK_CONFIG, ...patch })

describe('workHours', () => {
  it('08:00 → 10:00 thứ 2 = 2 giờ', () => expect(workHours(vn('2026-12-14T08:00'), vn('2026-12-14T10:00'))).toBe(2))
  it('bỏ nghỉ trưa: 11:00 → 14:00 = 1 giờ', () => expect(workHours(vn('2026-12-14T11:00'), vn('2026-12-14T14:00'))).toBe(1))
  it('bỏ cuối tuần: 16:00 thứ 6 → 08:30 thứ 2 = 2 giờ', () =>
    expect(workHours(vn('2026-12-18T16:00'), vn('2026-12-21T08:30'))).toBe(2))
  it('một ngày làm việc = 7,5 giờ', () => expect(workHours(vn('2026-12-14T00:00'), vn('2026-12-15T00:00'))).toBe(7.5))
  it('kết thúc trước bắt đầu → 0', () => expect(workHours(vn('2026-12-15T09:00'), vn('2026-12-14T09:00'))).toBe(0))
  it('đầu vào giờ UTC quy đúng về giờ VN', () =>
    expect(workHours(new Date('2026-12-14T01:00:00Z'), new Date('2026-12-14T03:00:00Z'))).toBe(2))
  it('bỏ ngày lễ', () =>
    expect(workHours(vn('2026-12-14T00:00'), vn('2026-12-16T00:00'), cfg({ holidays: ['2026-12-15'] }))).toBe(7.5))
  it('đổi khung giờ làm việc', () =>
    expect(workHours(vn('2026-12-14T07:00'), vn('2026-12-14T13:00'), cfg({ workHours: '08:00-12:00' }))).toBe(4))
  it('thêm thứ 7 vào ngày làm việc', () =>
    expect(workHours(vn('2026-12-19T00:00'), vn('2026-12-20T00:00'), cfg({ workDays: [1, 2, 3, 4, 5, 6] }))).toBe(7.5))
})

describe('addWorkDays', () => {
  it('thứ 6 + 1 = thứ 2', () => expect(addWorkDays(vn('2026-12-18T10:00'), 1)).toBe('2026-12-21'))
  it('thứ 6 + 5 = thứ 6 tuần sau', () => expect(addWorkDays(vn('2026-12-18T10:00'), 5)).toBe('2026-12-25'))
  it('bỏ ngày nghỉ bù', () => expect(addWorkDays(vn('2026-12-18T10:00'), 1, cfg({ holidays: ['2026-12-21'] }))).toBe('2026-12-22'))
})

describe('workDaysUntil', () => {
  const now = vn('2026-12-18T10:00')
  it('còn 1 ngày', () => expect(workDaysUntil('2026-12-21', now)).toBe(1))
  it('hạn hôm nay = 0', () => expect(workDaysUntil('2026-12-18', now)).toBe(0))
  it('quá hạn 1 ngày', () => expect(workDaysUntil('2026-12-17', now)).toBe(-1))
  it('hạn thứ 6, hôm nay thứ 7 = quá 1 ngày', () => expect(workDaysUntil('2026-12-18', vn('2026-12-19T10:00'))).toBe(-1))
  it('quá hạn 4 ngày làm việc', () => expect(workDaysUntil('2026-12-14', now)).toBe(-4))
})
