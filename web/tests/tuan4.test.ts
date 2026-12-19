import { describe, expect, it } from 'vitest'
import { actionOf, stepFields } from '@/lib/workflow'
import { allowsFiles, cleanInput } from '@/api/workflow'
import { needsDialog } from '@/stores/workflow'
import { filtersFromQuery } from '@/lib/task-query'
import { TRANSITIONS } from '@/lib/domain'

describe('Bước chuyển: trường phải nhập (cùng quy tắc _transition_fields)', () => {
  it('duyệt / tự duyệt: DEV, ưu tiên, hạn', () => {
    expect(stepFields('PENDING_APPROVAL', 'TODO')).toEqual(['assignee', 'priority', 'due_date'])
    expect(stepFields('DRAFT', 'TODO')).toEqual(['assignee', 'priority', 'due_date'])
  })
  it('DEV đã xong: RPT + đường dẫn; bước khác không có', () => {
    expect(stepFields('IN_PROGRESS', 'READY_TEST')).toEqual(['rpt_code', 'menu_path'])
    expect(stepFields('TODO', 'IN_PROGRESS')).toEqual([])
    expect(stepFields('TEST_OK', 'DONE')).toEqual([])
  })
})

describe('Nút theo danh mục 12 bước', () => {
  it('có đủ 12 bước, đúng nhãn và bước bắt buộc lý do', () => {
    expect(TRANSITIONS).toHaveLength(12)
    expect(actionOf('PENDING_APPROVAL', 'NEED_INFO')).toMatchObject({ label: 'Không duyệt', require_comment: true, danger: true })
    expect(actionOf('TEST_OK', 'DONE')).toMatchObject({ label: 'Xác nhận hoàn thành', require_comment: false, danger: false, fields: [] })
    expect(actionOf('TEST_OK', 'TEST_FAIL')?.require_comment).toBe(true)
  })
  it('bước không có trong quy trình', () => {
    expect(actionOf('DRAFT', 'DONE')).toBeUndefined()
    expect(actionOf('DONE', 'TODO')).toBeUndefined()
  })
  it('chỉ mở hộp thoại khi cần nhập', () => {
    expect(needsDialog(actionOf('TODO', 'IN_PROGRESS')!)).toBe(false)
    expect(needsDialog(actionOf('TEST_OK', 'DONE')!)).toBe(false)
    expect(needsDialog(actionOf('PENDING_APPROVAL', 'TODO')!)).toBe(true)
    expect(needsDialog(actionOf('READY_TEST', 'TEST_FAIL')!)).toBe(true)
    expect(needsDialog(actionOf('IN_PROGRESS', 'READY_TEST')!)).toBe(true)
  })
  it('Kiểm tra OK / chưa OK / Team Lead trả DEV: mở hộp thoại để đính kèm ảnh, file (không bắt buộc)', () => {
    expect(needsDialog(actionOf('READY_TEST', 'TEST_OK')!)).toBe(true)
    expect(needsDialog(actionOf('TEST_OK', 'TEST_FAIL')!)).toBe(true)
    expect(actionOf('READY_TEST', 'TEST_OK')!.require_comment).toBe(false)
  })
  it('mọi bước từ chối / trả về đều đính kèm được ảnh, file; bước thường thì không', () => {
    for (const [from, to] of [['PENDING_APPROVAL', 'NEED_INFO'], ['READY_TEST', 'TEST_FAIL'], ['TEST_OK', 'TEST_FAIL']] as const) {
      expect(allowsFiles(actionOf(from, to)!)).toBe(true)
    }
    expect(allowsFiles(actionOf('READY_TEST', 'TEST_OK')!)).toBe(true)
    expect(allowsFiles(actionOf('PENDING_APPROVAL', 'TODO')!)).toBe(false)
    expect(allowsFiles(actionOf('TODO', 'IN_PROGRESS')!)).toBe(false)
  })
})

describe('Dữ liệu gửi khi chuyển bước', () => {
  it('chỉ gửi trường của bước, bỏ rỗng, cắt khoảng trắng', () => {
    const input = { comment: '  Thiếu ảnh  ', assignee: 'u1', priority: 'HIGH' as const, due_date: '', rpt_code: 'RPT', menu_path: '  ' }
    expect(cleanInput(input, ['assignee', 'priority', 'due_date'])).toEqual({ comment: 'Thiếu ảnh', assignee: 'u1', priority: 'HIGH' })
    expect(cleanInput(input, ['rpt_code', 'menu_path'])).toEqual({ comment: 'Thiếu ảnh', rpt_code: 'RPT' })
    expect(cleanInput({ comment: '   ' }, [])).toEqual({})
  })
})

describe('Lọc nhanh mới', () => {
  it('Vượt ngưỡng và Tôi cần fix đọc được từ URL', () => {
    expect(filtersFromQuery({ quick: 'threshold' }).quick).toBe('threshold')
    expect(filtersFromQuery({ quick: 'myFix' }).quick).toBe('myFix')
  })
})
