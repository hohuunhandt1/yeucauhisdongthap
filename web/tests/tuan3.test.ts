import { describe, expect, it } from 'vitest'
import { emptyFilters, filtersFromQuery, filtersToQuery, hasFilter, searchPayload } from '@/lib/task-query'
import { fileProblem, fitSize, mimeOf, shouldCompress, webpName, fmtSize } from '@/lib/files'
import { applyMention, canSeeTask, extractMentions, mentionQuery, renderComment } from '@/lib/mentions'
import { toApiError } from '@/api/tasks'

describe('Bộ lọc danh sách ↔ URL', () => {
  it('đọc URL, bỏ giá trị lạ', () => {
    const f = filtersFromQuery({ status: 'TODO,IN_PROGRESS', quick: 'xyz', sort: 'due_asc', page: '3', from: '2026-12-01', to: 'hôm qua', q: ' phieu in ' })
    expect(f.lists.status).toEqual(['TODO', 'IN_PROGRESS'])
    expect(f.quick).toBe('')
    expect(f.sort).toBe('due_asc')
    expect(f.page).toBe(3)
    expect(f.from).toBe('2026-12-01')
    expect(f.to).toBe('')
    expect(f.text).toBe(' phieu in ')
  })
  it('trang âm / chữ → trang 1; sắp xếp lạ → mặc định', () => {
    expect(filtersFromQuery({ page: '-2' }).page).toBe(1)
    expect(filtersFromQuery({ page: 'abc', sort: 'DROP' }).sort).toBe('updated_desc')
  })
  it('ghi ra URL gọn và giữ ?task=', () => {
    const f = emptyFilters()
    f.lists.unit = ['BVDKT']
    f.quick = 'overdue'
    f.text = '  bhyt '
    expect(filtersToQuery(f, { task: 'DTP-0001', status: 'TODO' })).toEqual({ task: 'DTP-0001', unit: 'BVDKT', quick: 'overdue', q: 'bhyt' })
  })
  it('đi một vòng URL → bộ lọc → URL không đổi', () => {
    const q = { status: 'DONE', unit: 'BVSD,BVHN', sort: 'priority', page: '2', quick: 'mine', from: '2026-01-01' }
    expect(filtersToQuery(filtersFromQuery(q))).toEqual(q)
  })
  it('tham số gửi task_search', () => {
    const f = filtersFromQuery({ assignee: 'none', q: 'DTP-12', page: '2' })
    expect(searchPayload(f, 50)).toEqual({ sort: 'updated_desc', page: 2, page_size: 50, text: 'DTP-12', assignee: ['none'] })
    expect(hasFilter(f)).toBe(true)
    expect(hasFilter(emptyFilters())).toBe(false)
  })
})

describe('File đính kèm', () => {
  it('kiểm tra loại và dung lượng', () => {
    expect(fileProblem('a.png', 'image/png', 1000)).toBe('')
    expect(fileProblem('bao-cao.xlsx', '', 1000)).toBe('')
    expect(fileProblem('virus.exe', 'application/x-msdownload', 1000)).toMatch(/chỉ đính kèm/)
    expect(fileProblem('to.pdf', 'application/pdf', 11 * 1024 * 1024)).toMatch(/10 MB/)
    expect(fileProblem('rong.txt', 'text/plain', 0)).toMatch(/rỗng/)
  })
  it('đoán loại theo đuôi khi trình duyệt không báo', () => {
    expect(mimeOf('A.DOCX', '')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    expect(mimeOf('x.jpg', 'image/jpeg')).toBe('image/jpeg')
  })
  it('chỉ nén ảnh lớn, không nén GIF', () => {
    expect(shouldCompress('image/png', 2_000_000)).toBe(true)
    expect(shouldCompress('image/png', 100_000)).toBe(false)
    expect(shouldCompress('image/gif', 5_000_000)).toBe(false)
    expect(shouldCompress('application/pdf', 5_000_000)).toBe(false)
  })
  it('thu nhỏ cạnh dài về 1.600 px, giữ tỷ lệ, không phóng to', () => {
    expect(fitSize(3200, 1800)).toEqual({ w: 1600, h: 900 })
    expect(fitSize(1000, 4000)).toEqual({ w: 400, h: 1600 })
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 })
  })
  it('tên file sau khi nén', () => {
    expect(webpName('loi phieu.png')).toBe('loi phieu.webp')
    expect(webpName('image.png', new Date('2026-12-19T03:04:05Z'))).toBe('anh-dan-20261219030405.webp')
    expect(fmtSize(1536)).toBe('2 KB')
    expect(fmtSize(2.5 * 1024 * 1024)).toBe('2,5 MB')
  })
})

describe('Nhắc tên @', () => {
  const people = [
    { id: 'a', name: 'Nguyễn Văn An' },
    { id: 'b', name: 'An' },
    { id: 'c', name: 'Trần Thị Bình' },
  ]
  it('nhận ra đoạn đang gõ sau @', () => {
    expect(mentionQuery('chào @Ng')).toBe('Ng')
    expect(mentionQuery('@')).toBe('')
    expect(mentionQuery('email a@b')).toBeNull()
    expect(mentionQuery('xong rồi')).toBeNull()
  })
  it('chèn tên đầy đủ', () => {
    expect(applyMention('nhờ @tr', 'Trần Thị Bình')).toBe('nhờ @Trần Thị Bình ')
  })
  it('tách người được nhắc, ưu tiên tên dài', () => {
    expect(extractMentions('@Nguyễn Văn An xem giúp, cc @Trần Thị Bình', people).sort()).toEqual(['a', 'c'])
    expect(extractMentions('@An ơi', people)).toEqual(['b'])
    expect(extractMentions('@Anh Tuấn', people)).toEqual([])
  })
  it('hiển thị an toàn (chặn HTML)', () => {
    const html = renderComment('<img src=x onerror=alert(1)> @An', ['An'])
    expect(html).not.toContain('<img')
    expect(html).toContain('<b class="text-brand-700 dark:text-brand-300">@An</b>')
  })
  it('chỉ gợi ý người xem được task', () => {
    const draft = { status: 'DRAFT', type: 'PRINT', reporter: 'ba1', tester: 'ba1' }
    const pending = { ...draft, status: 'PENDING_APPROVAL' }
    const todo = { ...draft, status: 'TODO' }
    const lead = { id: 'l', role: 'LEAD' as const, status: 'ACTIVE' }
    const ba2 = { id: 'ba2', role: 'BA' as const, status: 'ACTIVE' }
    const dev = { id: 'd', role: 'DEV' as const, status: 'ACTIVE' }
    expect(canSeeTask(draft, lead)).toBe(false)
    expect(canSeeTask(pending, lead)).toBe(true)
    expect(canSeeTask(pending, ba2)).toBe(false)
    expect(canSeeTask(pending, dev)).toBe(false)
    expect(canSeeTask(todo, dev)).toBe(true)
    expect(canSeeTask(todo, { ...dev, status: 'LOCKED' })).toBe(false)
  })
})

describe('Đổi lỗi máy chủ sang tiếng Việt', () => {
  it('lỗi nghiệp vụ giữ nguyên câu của CSDL', () => {
    const e = toApiError({ message: 'Task vừa được người khác cập nhật.', code: 'P0001', hint: 'CONFLICT' })
    expect(e.code).toBe('CONFLICT')
    expect(e.message).toBe('Task vừa được người khác cập nhật.')
  })
  it('thiếu quyền, mất mạng, lỗi lạ', () => {
    expect(toApiError({ message: 'permission denied for function x', code: '42501' }).code).toBe('FORBIDDEN')
    expect(toApiError({ message: 'TypeError: Failed to fetch' }).code).toBe('NETWORK')
    const orig = console.error
    console.error = () => {}
    expect(toApiError({ message: 'syntax error', code: '42601' }).message).toMatch(/máy chủ/)
    console.error = orig
  })
})
