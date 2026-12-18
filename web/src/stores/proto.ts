/**
 * Kho dữ liệu của BẢN MẪU: giữ dữ liệu giả trong bộ nhớ trình duyệt, tải lại trang là về ban đầu.
 * Từ Tuần 2–3 các hàm ở đây được thay bằng lệnh gọi Supabase (đọc bảng + hàm SQL).
 */
import { defineStore } from 'pinia'
import { computed, reactive, ref } from 'vue'
import { SLA_DAYS, STATUS_BY_CODE, type Role, type StatusCode } from '@/lib/domain'
import { allowedTransitions, canView, type Actor } from '@/lib/workflow'
import { addWorkDays, workDaysUntil, workHours } from '@/lib/worktime'
import { buildMockDb, PEOPLE, type Person, type Task } from '@/mock/data'

export interface Toast {
  id: number
  text: string
  tone: 'ok' | 'error' | 'info'
}

export const useProto = defineStore('proto', () => {
  const db = reactive(buildMockDb())
  const people = reactive(PEOPLE.map((p) => ({ ...p })))
  const meId = ref(localStorage.getItem('proto.me') || 'u1')
  const toasts = ref<Toast[]>([])
  let toastNo = 0

  const me = computed<Person>(() => people.find((p) => p.id === meId.value)!)
  const actor = computed<Actor>(() => ({ id: me.value.id, role: me.value.role, canSelfApprove: me.value.canSelfApprove }))

  function switchRole(role: Role) {
    const p = people.find((x) => x.role === role && x.status === 'ACTIVE')!
    meId.value = p.id
    localStorage.setItem('proto.me', p.id)
  }
  function switchUser(id: string) {
    meId.value = id
    localStorage.setItem('proto.me', id)
  }

  const person = (id: string | null | undefined) => people.find((p) => p.id === id)
  const activePeople = (role?: Role) => people.filter((p) => p.status === 'ACTIVE' && (!role || p.role === role))

  /** Task người đang đăng nhập được xem (giống RLS). */
  const visibleTasks = computed(() => db.tasks.filter((t) => canView(t, actor.value)))
  const taskById = (id: string) => db.tasks.find((t) => t.id === id)

  function toast(text: string, tone: Toast['tone'] = 'ok') {
    const id = ++toastNo
    toasts.value.push({ id, text, tone })
    setTimeout(() => (toasts.value = toasts.value.filter((x) => x.id !== id)), 3800)
  }

  /* ---------- Trạng thái suy ra ---------- */
  const isOpen = (t: Task) => t.status !== 'DONE'
  const daysLeft = (t: Task) => (t.dueDate ? workDaysUntil(t.dueDate) : null)
  const isOverdue = (t: Task) => isOpen(t) && t.dueDate !== null && (daysLeft(t) ?? 0) < 0
  const isDueSoon = (t: Task) => isOpen(t) && t.dueDate !== null && !isOverdue(t) && (daysLeft(t) ?? 9) <= 1
  /** Vượt ngưỡng: DEV chưa nhận việc sau 3 ngày làm việc; BA chưa test sau 1 ngày làm việc. */
  function threshold(t: Task): string | null {
    const now = new Date()
    if (t.status === 'TODO' && t.approvedAt && workHours(new Date(t.approvedAt), now) > 3 * 7.5) return 'DEV chưa nhận việc quá 3 ngày'
    if (t.status === 'READY_TEST' && t.devDoneAt && workHours(new Date(t.devDoneAt), now) > 1 * 7.5) return 'BA chưa test quá 1 ngày'
    return null
  }

  /* ---------- Thao tác ---------- */
  const transitionsFor = (t: Task) => allowedTransitions(t, actor.value)

  interface TransitionInput {
    note?: string
    assignee?: string
    tester?: string
  }

  function transition(taskId: string, to: StatusCode, input: TransitionInput = {}): boolean {
    const t = taskById(taskId)
    if (!t) return false
    const tr = transitionsFor(t).find((x) => x.to === to)
    if (!tr) {
      toast('Bạn không được chuyển task này sang trạng thái đó', 'error')
      return false
    }
    if (tr.requireComment && !input.note?.trim()) {
      toast('Bước này cần nhập lý do', 'error')
      return false
    }
    const nowD = new Date()
    const now = nowD.toISOString()
    const lastAt = t.updatedAt
    const hrs = workHours(new Date(lastAt), nowD)
    const from = t.status

    if (to === 'PENDING_APPROVAL') t.submittedAt = now
    if (to === 'TODO') {
      t.approvalMode = from === 'DRAFT' ? 'SELF' : 'LEAD'
      t.approvedAt = now
      if (from === 'PENDING_APPROVAL') t.leadWaitHours = round(t.leadWaitHours + hrs)
      if (input.assignee) t.assignee = input.assignee
      if (input.tester) t.tester = input.tester
      if (!t.tester) t.tester = t.reporter
      t.dueDate = addWorkDays(nowD, SLA_DAYS[t.priority])
    }
    if (to === 'IN_PROGRESS' && !t.startedAt) t.startedAt = now
    if (to === 'READY_TEST') {
      t.devHours = round(t.devHours + hrs)
      t.devDoneAt = now
    }
    if (to === 'TEST_FAIL') {
      t.returnCount++
      t.returnReason = input.note ?? ''
      if (from === 'READY_TEST') t.baTestHours = round(t.baTestHours + hrs)
    }
    if (to === 'NEED_INFO') t.returnReason = input.note ?? ''
    if (to === 'TEST_OK') {
      t.baTestHours = round(t.baTestHours + hrs)
      t.testOkAt = now
    }
    if (to === 'DONE') {
      t.confirmedAt = now
      t.leadWaitHours = round(t.leadWaitHours + hrs)
    }
    t.status = to
    t.updatedAt = now
    t.version++
    db.statusLog.push({ id: `L${Date.now()}`, taskId, from, to, by: me.value.id, at: now, hoursInFrom: hrs, note: input.note ?? '' })
    if (input.note?.trim()) db.comments.push({ id: `C${Date.now()}`, taskId, author: me.value.id, at: now, body: input.note.trim(), kind: tr.requireComment ? 'RETURN' : 'COMMENT' })
    toast(`${taskId}: ${tr.label} → ${STATUS_BY_CODE[to].short}`)
    return true
  }

  /** Hộp thoại chuyển trạng thái: mở khi bước cần lý do hoặc cần chọn người (duyệt). */
  const pending = ref<{ taskId: string; to: StatusCode } | null>(null)
  function requestTransition(taskId: string, to: StatusCode) {
    const t = taskById(taskId)
    if (!t) return
    const tr = transitionsFor(t).find((x) => x.to === to)
    if (!tr) {
      toast('Bạn không được chuyển task này sang trạng thái đó', 'error')
      return
    }
    if (tr.requireComment || to === 'TODO') pending.value = { taskId, to }
    else transition(taskId, to)
  }

  function addComment(taskId: string, body: string) {
    db.comments.push({ id: `C${Date.now()}`, taskId, author: me.value.id, at: new Date().toISOString(), body, kind: 'COMMENT' })
  }

  function saveTask(data: Partial<Task> & { id?: string }, submit: 'draft' | 'submit' | 'self'): Task {
    const now = new Date().toISOString()
    let t: Task
    if (data.id && taskById(data.id)) {
      t = taskById(data.id)!
      for (const [k, v] of Object.entries(data)) {
        const key = k as keyof Task
        if (key === 'id') continue
        const old = JSON.stringify(t[key])
        if (old !== JSON.stringify(v)) {
          db.history.push({ id: `H${Date.now()}${k}`, taskId: t.id, field: k, oldValue: String(t[key] ?? ''), newValue: String(v ?? ''), by: me.value.id, at: now })
          ;(t as unknown as Record<string, unknown>)[key] = v
        }
      }
      t.updatedAt = now
      t.version++
    } else {
      const no = Math.max(...db.tasks.map((x) => Number(x.id.slice(4)))) + 1
      t = reactive({
        id: `DTP-${String(no).padStart(4, '0')}`,
        title: '', situation: '', expectation: '', type: 'PRINT', module: 'Khác', unitCodes: [], priority: 'MEDIUM',
        status: 'DRAFT', reporter: me.value.id, assignee: null, tester: null, approvalMode: null, returnReason: '',
        returnCount: 0, rptCode: '', menuPath: '', dueDate: null, labels: [], createdAt: now, submittedAt: null,
        approvedAt: null, startedAt: null, devDoneAt: null, testOkAt: null, confirmedAt: null, devHours: 0,
        baTestHours: 0, leadWaitHours: 0, updatedAt: now, version: 1,
        ...data,
      } as Task)
      db.tasks.unshift(t)
      db.statusLog.push({ id: `L${Date.now()}`, taskId: t.id, from: null, to: 'DRAFT', by: me.value.id, at: now, hoursInFrom: 0, note: '' })
    }
    if (submit === 'submit' && (t.status === 'DRAFT' || t.status === 'NEED_INFO')) transition(t.id, 'PENDING_APPROVAL')
    else if (submit === 'self' && t.status === 'DRAFT') transition(t.id, 'TODO', { assignee: data.assignee ?? undefined })
    else toast(`Đã lưu ${t.id}`)
    return t
  }

  const myNotifications = computed(() =>
    db.notifications.filter((n) => n.userId === me.value.id).sort((a, b) => b.at.localeCompare(a.at)),
  )
  const unread = computed(() => myNotifications.value.filter((n) => !n.read).length)
  function markAllRead() {
    myNotifications.value.forEach((n) => (n.read = true))
  }

  /* ---------- Bộ lọc đã lưu ---------- */
  const savedFilters = ref<{ id: string; name: string; query: Record<string, string[]>; shared: boolean }[]>([
    { id: 'f1', name: 'Báo cáo Sở đang mở', query: { type: ['REPORT'], status: ['TODO', 'IN_PROGRESS', 'READY_TEST', 'TEST_FAIL'] }, shared: true },
    { id: 'f2', name: 'Khẩn cấp + Cao', query: { priority: ['URGENT', 'HIGH'] }, shared: false },
  ])

  return {
    db, people, me, meId, actor, switchRole, switchUser, person, activePeople, visibleTasks, taskById,
    toasts, toast, isOpen, isOverdue, isDueSoon, daysLeft, threshold, transitionsFor, transition, pending, requestTransition, addComment,
    saveTask, myNotifications, unread, markAllRead, savedFilters,
  }
})

function round(n: number) {
  return Math.round(n * 10) / 10
}
