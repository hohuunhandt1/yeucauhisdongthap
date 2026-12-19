/** Nhắc tên @ trong bình luận. Tên người có dấu cách nên so khớp theo danh sách người thật, tên dài ưu tiên trước. */
export interface MentionPerson {
  id: string
  name: string
}

/** Đoạn đang gõ sau dấu @ ở cuối ô soạn (null nếu không đang nhắc tên). */
export function mentionQuery(text: string): string | null {
  const m = /(?:^|\s)@([\p{L}\p{N}]*(?:\s[\p{L}\p{N}]+){0,3})$/u.exec(text)
  return m ? m[1] : null
}

/** Thay đoạn @đang-gõ ở cuối bằng @Tên đầy đủ. */
export function applyMention(text: string, name: string): string {
  return text.replace(/(^|\s)@([\p{L}\p{N}]*(?:\s[\p{L}\p{N}]+){0,3})$/u, `$1@${name} `)
}

/** Những người được nhắc (@Tên) trong nội dung, không trùng. */
export function extractMentions(body: string, people: MentionPerson[]): string[] {
  const ids: string[] = []
  const sorted = [...people].filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length)
  let rest = body
  for (const p of sorted) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])@${escapeRe(p.name.trim())}(?![\\p{L}\\p{N}])`, 'u')
    if (re.test(rest)) {
      ids.push(p.id)
      rest = rest.replace(new RegExp(re.source, 'gu'), '$1')
    }
  }
  return ids
}

/** HTML an toàn để hiển thị bình luận: thoát ký tự đặc biệt, tô đậm @Tên của người được nhắc. */
export function renderComment(body: string, names: string[]): string {
  let html = body.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
  for (const n of [...names].sort((a, b) => b.length - a.length)) {
    const safe = n.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
    html = html.replace(new RegExp(`@${escapeRe(safe)}(?![\\p{L}\\p{N}])`, 'gu'), `<b class="text-brand-700 dark:text-brand-300">@${safe}</b>`)
  }
  return html
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Ai xem được task (giống hàm SQL task_visible_for) – để chỉ gợi ý nhắc tên người thấy được task. */
export function canSeeTask(
  t: { status: string; type: string; reporter: string; tester: string | null },
  p: { id: string; role: 'LEAD' | 'BA' | 'DEV'; status: string },
): boolean {
  if (p.status !== 'ACTIVE') return false
  const early = ['DRAFT', 'PENDING_APPROVAL', 'NEED_INFO'].includes(t.status)
  if (p.role === 'LEAD') return t.status !== 'DRAFT' || t.reporter === p.id
  if (p.role === 'BA') return !early || t.reporter === p.id || t.tester === p.id
  return !early || (t.type === 'BUG' && t.reporter === p.id)
}
