<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import {
  AlertTriangle, CalendarClock, Clock3, Download, ExternalLink, Flame, History, ImagePlus, Link2, Loader2, MessageSquare,
  Paperclip, Pencil, RotateCw, Send, ShieldAlert, Trash2, X, FileText,
} from 'lucide-vue-next'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import AttachmentThumb from './AttachmentThumb.vue'
import { PRIORITY_LABEL, STATUS_BY_CODE, TYPE_LABEL, UNIT_BY_CODE } from '@/lib/domain'
import { fmtDate, fmtDateTime, fmtHours, timeAgo } from '@/lib/format'
import { fmtSize } from '@/lib/files'
import { daysLeft } from '@/lib/task-flags'
import { applyMention, canSeeTask, extractMentions, mentionQuery, renderComment } from '@/lib/mentions'
import { normalize } from '@/lib/domain'
import { useUploads } from '@/lib/useUploads'
import {
  addComment, deleteComment, deleteDraft, driveStatus, fetchAttachment, getTask, removeAttachment, type AttachmentRow, type HistoryRow,
} from '@/api/tasks'
import { useUi } from '@/stores/ui'
import { useWorkflow } from '@/stores/workflow'
import type { ActionBtn } from '@/api/workflow'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'

const props = defineProps<{ taskId: string; mode?: 'drawer' | 'page' }>()
const emit = defineEmits<{ close: [] }>()
const store = useUi() // thông báo nổi
const auth = useAuth()
const people = usePeople()
const router = useRouter()
const qc = useQueryClient()

const id = computed(() => props.taskId.toUpperCase())
const { data, isPending, error, refetch } = useQuery({
  queryKey: ['task', id],
  queryFn: () => getTask(id.value),
  staleTime: 10_000,
})
const task = computed(() => data.value?.task)
const perms = computed(() => data.value?.perms)
const tab = ref<'content' | 'comments' | 'files' | 'history'>('content')
watch(id, () => (tab.value = 'content'))
const reload = () => {
  qc.invalidateQueries({ queryKey: ['task', id.value] })
  qc.invalidateQueries({ queryKey: ['tasks'] })
}

const days = computed(() => (task.value ? daysLeft(task.value) : null))
const alert = computed(() => data.value?.alert ?? null)
const name = (uid: string | null) => people.displayName(uid) || (uid ? 'Người dùng' : '—')

/** Dòng thời gian theo bước: giờ làm việc từng chặng (cộng dồn khi chuyển trạng thái – Tuần 4). */
const phases = computed(() => {
  const t = task.value
  if (!t) return []
  return [
    { label: 'Chờ Team Lead', hours: Number(t.lead_wait_hours) || 0, color: 'var(--st-PENDING_APPROVAL)' },
    { label: 'DEV thực hiện', hours: Number(t.dev_hours) || 0, color: 'var(--st-IN_PROGRESS)' },
    { label: 'BA test', hours: Number(t.ba_test_hours) || 0, color: 'var(--st-READY_TEST)' },
  ]
})
const totalHours = computed(() => phases.value.reduce((s, p) => s + p.hours, 0))

/* ---------- Bình luận ---------- */
const comments = computed(() => [...(data.value?.comments ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)))
const draft = ref('')
const canMention = computed(() => (task.value ? people.rows.filter((p) => p.id !== auth.profile?.id && canSeeTask(task.value!, p)) : []))
const mention = computed(() => mentionQuery(draft.value))
const mentionList = computed(() =>
  mention.value === null ? [] : canMention.value.filter((p) => normalize(p.name || p.email).includes(normalize(mention.value!.trim()))).slice(0, 6),
)
const box = ref<HTMLTextAreaElement | null>(null)
function pickMention(n: string) {
  draft.value = applyMention(draft.value, n)
  box.value?.focus()
}
const sendM = useMutation({
  mutationFn: () => addComment(id.value, draft.value.trim(), extractMentions(draft.value, canMention.value.map((p) => ({ id: p.id, name: p.name || p.email })))),
  onSuccess: () => {
    draft.value = ''
    reload()
  },
  onError: (e: Error) => store.toast(e.message, 'error'),
})
function send() {
  if (draft.value.trim() && !sendM.isPending.value) sendM.mutate()
}
const delCommentM = useMutation({
  mutationFn: (cid: number) => deleteComment(cid),
  onSuccess: () => {
    store.toast('Đã xóa bình luận')
    reload()
  },
  onError: (e: Error) => store.toast(e.message, 'error'),
})
function delComment(cid: number) {
  if (confirm('Xóa bình luận này?')) delCommentM.mutate(cid)
}
const commentHtml = (body: string, mentions: string[]) => renderComment(body, mentions.map((m) => people.displayName(m)).filter(Boolean))

/* ---------- File đính kèm ---------- */
const files = computed(() => data.value?.attachments ?? [])
const drive = useQuery({ queryKey: ['drive-status'], queryFn: driveStatus, staleTime: 60_000 })
const uploads = useUploads()
const dragOver = ref(false)
async function addFiles(list: FileList | File[]) {
  if (!perms.value?.attach) return store.toast('Bạn không đính kèm được file vào task này ở trạng thái hiện tại.', 'error')
  if (!drive.data.value?.connected) return store.toast('Team Lead chưa kết nối Google Drive nên chưa đính kèm file được.', 'error')
  tab.value = 'files'
  const errs = await uploads.add(list)
  errs.forEach((e) => store.toast(e, 'error'))
  const failed = await uploads.uploadAll(id.value)
  reload()
  if (!failed) uploads.clearDone()
}
function onPaste(e: ClipboardEvent) {
  const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
  if (imgs.length && perms.value?.attach) {
    e.preventDefault()
    addFiles(imgs)
  }
}
onBeforeUnmount(() => uploads.dispose())

async function openFile(a: AttachmentRow, download = false) {
  if (!a.has_file && a.external_url) return window.open(a.external_url, '_blank', 'noopener')
  try {
    const blob = await fetchAttachment(a.id)
    const url = URL.createObjectURL(blob)
    if (download || !(a.mime?.startsWith('image/') || a.mime === 'application/pdf' || a.mime === 'text/plain')) {
      const link = document.createElement('a')
      link.href = url
      link.download = a.name
      link.click()
    } else {
      window.open(url, '_blank', 'noopener')
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    store.toast((e as Error).message, 'error')
  }
}
const removeFileM = useMutation({
  mutationFn: (fid: number) => removeAttachment(fid),
  onSuccess: () => {
    store.toast('Đã gỡ file khỏi task')
    reload()
  },
  onError: (e: Error) => store.toast(e.message, 'error'),
})
function removeFile(a: AttachmentRow) {
  if (confirm(`Gỡ file "${a.name}" khỏi task?`)) removeFileM.mutate(a.id)
}

/* ---------- Lịch sử ---------- */
const FIELD: Record<string, string> = {
  title: 'Tiêu đề', description: 'Tình huống phát sinh', expectation: 'Mong muốn', type: 'Loại', module: 'Phân hệ', unit_codes: 'Đơn vị',
  priority: 'Ưu tiên', menu_path: 'Đường dẫn menu', rpt_code: 'RPT code', due_date: 'Hạn', labels: 'Nhãn', assignee: 'DEV', template_id: 'Mẫu phiếu',
}
function histText(h: HistoryRow) {
  if (h.field === '_created') return 'tạo task'
  if (h.field === '_attach') return `đính kèm file "${h.new_value}"`
  if (h.field === '_detach') return `gỡ file "${h.old_value}"`
  if (h.field === '_deleted') return 'xóa nháp'
  return ''
}
function histVal(h: HistoryRow, v: string | null) {
  if (!v) return '(trống)'
  if (h.field === 'type') return TYPE_LABEL[v as keyof typeof TYPE_LABEL] ?? v
  if (h.field === 'priority') return PRIORITY_LABEL[v as keyof typeof PRIORITY_LABEL] ?? v
  if (h.field === 'assignee') return name(v)
  if (h.field === 'due_date') return fmtDate(v)
  if (h.field === 'unit_codes') return v.split(', ').map((c) => UNIT_BY_CODE[c]?.short ?? c).join(', ')
  return v.length > 140 ? v.slice(0, 140) + '…' : v
}
const longField = (f: string) => f === 'description' || f === 'expectation'
const logs = computed(() => [...(data.value?.status_log ?? [])].sort((a, b) => b.at.localeCompare(a.at)))

/* ---------- Thao tác ---------- */
function copyLink() {
  navigator.clipboard.writeText(`${location.origin}/tasks/${id.value}`).then(() => store.toast('Đã sao chép link task'))
}
const delDraftM = useMutation({
  mutationFn: () => deleteDraft(id.value),
  onSuccess: () => {
    store.toast(`Đã xóa nháp ${id.value}`)
    qc.invalidateQueries({ queryKey: ['tasks'] })
    if (props.mode === 'drawer') emit('close')
    else router.push('/tasks')
  },
  onError: (e: Error) => store.toast(e.message, 'error'),
})
function delDraft() {
  if (confirm(`Xóa nháp ${id.value}? Nháp đã xóa không khôi phục được trên web.`)) delDraftM.mutate()
}
/* ---------- Chuyển bước (Tuần 4) ---------- */
const wf = useWorkflow()
const actions = computed(() => data.value?.actions ?? [])
const waiting = computed(() => {
  const w = data.value?.waiting
  if (!w || !task.value || task.value.status === 'DONE') return null
  const who = w.who === 'LEAD' ? 'Team Lead' : w.who === auth.profile?.id ? 'Bạn' : name(w.who)
  return { who, what: w.what, me: w.who === auth.profile?.id || (w.who === 'LEAD' && auth.profile?.role === 'LEAD') }
})
const ageText = computed(() => {
  const h = Number(data.value?.age_hours ?? 0)
  return h > 0 && task.value && !['DRAFT', 'DONE'].includes(task.value.status) ? fmtHours(h) : ''
})
/** Nút chính = bước "đi tiếp" đầu tiên (không phải bước trả về). */
const primaryTo = computed(() => actions.value.find((a) => !a.danger)?.to)
/** Lý do trả về đang áp dụng: Không duyệt → return_reason; Kiểm tra chưa OK / Team Lead trả DEV → bình luận Trả về mới nhất. */
const returnNote = computed(() => {
  const t = task.value
  if (!t) return ''
  if (t.status === 'NEED_INFO') return t.return_reason
  if (t.status === 'TEST_FAIL') return returnComment.value?.body ?? ''
  return ''
})
const returnComment = computed(() =>
  task.value?.status === 'TEST_FAIL' ? [...comments.value].reverse().find((c) => c.kind === 'RETURN') : undefined,
)
/** File gắn với một ghi chú / lý do chuyển bước (ảnh kết quả test). */
const filesOf = (commentId?: number) => (commentId ? files.value.filter((a) => a.comment_id === commentId) : [])
function doAction(a: ActionBtn) {
  const t = task.value!
  wf.start({ id: t.id, title: t.title, status: t.status, version: t.version, priority: t.priority, assignee: t.assignee, due_date: t.due_date, rpt_code: t.rpt_code, menu_path: t.menu_path }, a)
}
</script>

<template>
  <div v-if="isPending" class="flex h-full items-center justify-center p-10 text-muted"><Loader2 class="mr-2 size-5 animate-spin" />Đang tải {{ id }}…</div>
  <div v-else-if="error || !task" class="space-y-3 p-10 text-center">
    <p class="text-muted">{{ error?.message ?? `Không tìm thấy task ${id} hoặc bạn không có quyền xem.` }}</p>
    <div class="flex justify-center gap-2">
      <UiButton v-if="error" size="sm" @click="refetch()"><RotateCw />Thử lại</UiButton>
      <UiButton v-if="mode === 'drawer'" size="sm" variant="ghost" @click="emit('close')">Đóng</UiButton>
    </div>
  </div>
  <div
    v-else
    class="relative flex h-full flex-col"
    @paste="onPaste"
    @dragover.prevent="perms?.attach && (dragOver = true)"
    @dragleave.self="dragOver = false"
    @drop.prevent="dragOver = false; addFiles($event.dataTransfer?.files ?? [])"
  >
    <div v-if="dragOver" class="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-brand-500 bg-brand-50/90 text-brand-800 dark:bg-brand-950/90 dark:text-brand-200">
      <span class="flex items-center gap-2 font-semibold"><ImagePlus class="size-5" />Thả file để đính kèm vào {{ task.id }}</span>
    </div>
    <!-- Đầu trang -->
    <div class="border-b border-line px-5 pt-4 pb-3 sm:px-6">
      <div class="flex flex-wrap items-center gap-2 text-[13px]">
        <span class="font-mono font-semibold text-brand-700 dark:text-brand-300">{{ task.id }}</span>
        <StatusBadge :status="task.status" full />
        <span v-if="task.legacy_ref === 'LOADTEST'" class="rounded bg-surface-2 px-1.5 text-[11px] font-medium text-muted">Dữ liệu test</span>
        <span v-if="alert" class="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800 dark:bg-orange-950 dark:text-orange-300"><Flame class="size-3.5" />{{ alert }}</span>
        <div class="ml-auto flex items-center gap-1">
          <RouterLink v-if="perms?.edit" :to="`/tasks/${task.id}/sua`" class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Sửa task"><Pencil class="size-4" /></RouterLink>
          <button v-if="perms?.delete" class="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950" title="Xóa nháp" @click="delDraft"><Trash2 class="size-4" /></button>
          <button class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Sao chép link" @click="copyLink"><Link2 class="size-4" /></button>
          <RouterLink v-if="mode === 'drawer'" :to="`/tasks/${task.id}`" class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Mở trang riêng"><ExternalLink class="size-4" /></RouterLink>
          <button v-if="mode === 'drawer'" class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Đóng (Esc)" @click="emit('close')"><X class="size-5" /></button>
        </div>
      </div>
      <h2 class="mt-2 text-lg leading-snug font-semibold sm:text-xl">{{ task.title }}</h2>
    </div>

    <div class="grid min-h-0 flex-1 overflow-y-auto scroll-thin lg:grid-cols-[1fr_340px] lg:overflow-hidden">
      <!-- Cột trái -->
      <div class="order-2 min-w-0 lg:order-1 lg:overflow-y-auto lg:scroll-thin">
        <div class="sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-line bg-surface px-5 sm:px-6">
          <button
            v-for="[k, label, icon, n] in ([['content', 'Nội dung', FileText, 0], ['comments', 'Bình luận', MessageSquare, comments.length], ['files', 'File', Paperclip, files.length], ['history', 'Lịch sử', History, logs.length + (data?.history.length ?? 0)]] as const)"
            :key="k"
            class="-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium"
            :class="tab === k ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-ink'"
            @click="tab = k"
          >
            <component :is="icon" class="size-4" />{{ label }}
            <span v-if="n" class="rounded-full bg-surface-2 px-1.5 text-[11px]">{{ n }}</span>
          </button>
        </div>

        <!-- Nội dung -->
        <div v-if="tab === 'content'" class="space-y-5 px-5 py-5 sm:px-6">
          <div v-if="returnNote" class="flex gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            <AlertTriangle class="mt-0.5 size-4 shrink-0" />
            <div class="min-w-0">
              <b>{{ task.status === 'TEST_FAIL' ? 'Kiểm tra chưa OK:' : 'Lý do trả về:' }}</b> {{ returnNote }}
              <div v-if="filesOf(returnComment?.id).length" class="mt-2 flex flex-wrap gap-2">
                <button v-for="a in filesOf(returnComment?.id)" :key="a.id" class="size-16 overflow-hidden rounded-md border border-red-200 dark:border-red-900" :title="`Mở ${a.name}`" @click="openFile(a)"><AttachmentThumb :id="a.id" :mime="a.mime" :has-file="a.has_file" /></button>
              </div>
            </div>
          </div>
          <section>
            <h3 class="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">Tình huống phát sinh</h3>
            <p class="leading-relaxed whitespace-pre-line">{{ task.description || '—' }}</p>
          </section>
          <section>
            <h3 class="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">Mong muốn</h3>
            <p class="leading-relaxed whitespace-pre-line">{{ task.expectation || '—' }}</p>
          </section>
          <section v-if="task.menu_path || task.rpt_code" class="grid gap-3 rounded-lg bg-surface-2 px-4 py-3 sm:grid-cols-2">
            <div><div class="text-xs text-muted">Đường dẫn menu</div><div class="font-medium">{{ task.menu_path || '—' }}</div></div>
            <div><div class="text-xs text-muted">Mẫu phiếu / RPT code</div><div class="font-mono font-medium break-all">{{ task.rpt_code || '—' }}</div></div>
          </section>
          <section v-if="data?.parent || data?.children.length" class="text-[13px]">
            <h3 class="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">Task liên quan</h3>
            <ul class="space-y-1">
              <li v-for="r in [...(data?.parent ? [{ ...data.parent, rel: 'Task cha' }] : []), ...(data?.children ?? []).map((c) => ({ ...c, rel: 'Task con' }))]" :key="r.id" class="flex items-center gap-2">
                <span class="w-16 text-xs text-muted">{{ r.rel }}</span>
                <RouterLink :to="{ query: { task: r.id } }" class="font-mono text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">{{ r.id }}</RouterLink>
                <span class="truncate">{{ r.title }}</span><StatusBadge :status="r.status" size="sm" class="ml-auto shrink-0" />
              </li>
            </ul>
          </section>
          <button v-if="files.length" class="inline-flex items-center gap-1.5 text-[13px] text-brand-700 hover:underline dark:text-brand-300" @click="tab = 'files'"><Paperclip class="size-4" />{{ files.length }} file đính kèm</button>
        </div>

        <!-- Bình luận -->
        <div v-else-if="tab === 'comments'" class="px-5 py-4 sm:px-6">
          <ul class="space-y-4">
            <li v-for="c in comments" :key="c.id" class="group flex gap-3">
              <UserAvatar :id="c.author" size="md" />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline gap-2 text-[13px]">
                  <b>{{ name(c.author) }}</b><span class="text-xs text-muted" :title="fmtDateTime(c.created_at)">{{ timeAgo(c.created_at) }}</span>
                  <span v-if="c.kind === 'RETURN'" class="rounded bg-red-100 px-1.5 text-[11px] font-medium text-red-800 dark:bg-red-950 dark:text-red-300">Trả về</span>
                  <span v-else-if="c.kind === 'NOTE'" class="rounded bg-surface-2 px-1.5 text-[11px] font-medium text-muted">Ghi chú chuyển bước</span>
                  <button v-if="c.can_remove" class="ml-auto text-xs text-muted opacity-60 group-hover:opacity-100 hover:text-red-600 focus:opacity-100" @click="delComment(c.id)">Xóa</button>
                </div>
                <p class="mt-1 leading-relaxed break-words whitespace-pre-line" v-html="commentHtml(c.body, c.mentions)"></p>
                <div v-if="filesOf(c.id).length" class="mt-2 flex flex-wrap gap-2">
                  <button v-for="a in filesOf(c.id)" :key="a.id" class="size-16 overflow-hidden rounded-md border border-line" :title="`Mở ${a.name}`" @click="openFile(a)"><AttachmentThumb :id="a.id" :mime="a.mime" :has-file="a.has_file" /></button>
                </div>
              </div>
            </li>
            <li v-if="!comments.length" class="py-6 text-center text-muted">Chưa có bình luận.</li>
          </ul>
          <div v-if="perms?.comment" class="relative mt-5 flex gap-3">
            <UserAvatar :id="auth.profile?.id" size="md" />
            <div class="flex-1">
              <textarea ref="box" v-model="draft" rows="3" maxlength="5000" class="input" placeholder="Viết bình luận… gõ @ để nhắc tên" @keydown.ctrl.enter="send" @keydown.meta.enter="send"></textarea>
              <div v-if="mentionList.length" class="card absolute z-10 mt-1 w-64 p-1 shadow-lg">
                <button v-for="p in mentionList" :key="p.id" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2" @mousedown.prevent @click="pickMention(p.name || p.email)">
                  <UserAvatar :id="p.id" size="xs" with-name /><span class="ml-auto text-[11px] text-muted">{{ p.role === 'LEAD' ? 'Lead' : p.role }}</span>
                </button>
              </div>
              <div class="mt-2 flex items-center justify-between">
                <span class="text-xs text-muted">Ctrl+Enter để gửi · chỉ nhắc được người xem được task này</span>
                <UiButton size="sm" variant="primary" :disabled="!draft.trim() || sendM.isPending.value" @click="send"><Loader2 v-if="sendM.isPending.value" class="animate-spin" /><Send v-else />Gửi</UiButton>
              </div>
            </div>
          </div>
        </div>

        <!-- File -->
        <div v-else-if="tab === 'files'" class="space-y-4 px-5 py-4 sm:px-6">
          <template v-if="perms?.attach">
            <div v-if="drive.data.value && !drive.data.value.connected" class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Chưa đính kèm được file: Team Lead cần kết nối Google Drive ở <RouterLink to="/cai-dat?tab=drive" class="font-medium underline">Cài đặt → Lưu file</RouterLink>.
            </div>
            <label
              v-else
              class="flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border-2 border-dashed border-line px-4 py-5 text-center text-[13px] text-muted hover:border-brand-300"
            >
              <ImagePlus class="size-6" />
              <span><b class="text-ink">Kéo thả file</b>, bấm để chọn, hoặc <b class="text-ink">dán ảnh Ctrl+V</b></span>
              <span class="text-xs">Ảnh, PDF, Word, Excel, TXT · tối đa 10 MB · ảnh tự nén trước khi tải lên</span>
              <input type="file" multiple class="hidden" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" @change="addFiles(($event.target as HTMLInputElement).files ?? []); ($event.target as HTMLInputElement).value = ''" />
            </label>
            <div class="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
              <ShieldAlert class="size-4 shrink-0" />Che họ tên, mã bệnh nhân, CCCD trên ảnh chụp trước khi đính kèm.
            </div>
          </template>

          <ul v-if="uploads.items.value.length" class="space-y-2">
            <li v-for="u in uploads.items.value" :key="u.key" class="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
              <img v-if="u.preview" :src="u.preview" class="size-10 rounded object-cover" alt="" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-[13px] font-medium">{{ u.name }} <span class="font-normal text-muted">· {{ fmtSize(u.size) }}</span></div>
                <div v-if="u.state === 'error'" class="text-xs text-red-600">{{ u.error }}</div>
                <div v-else class="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"><div class="h-full bg-brand-600 transition-[width]" :style="{ width: (u.state === 'done' ? 100 : u.pct) + '%' }"></div></div>
              </div>
              <button v-if="u.state === 'error'" class="text-xs text-brand-700 hover:underline dark:text-brand-300" @click="uploads.uploadAll(id).then(() => reload())">Thử lại</button>
              <button v-if="u.state !== 'uploading'" class="rounded p-1 text-muted hover:text-ink" title="Bỏ" @click="uploads.remove(u.key)"><X class="size-4" /></button>
            </li>
          </ul>

          <div v-if="files.length" class="grid gap-2 sm:grid-cols-2">
            <div v-for="a in files" :key="a.id" class="group flex items-center gap-3 rounded-lg border border-line px-2.5 py-2">
              <button class="size-12 shrink-0 overflow-hidden rounded-md" :title="`Mở ${a.name}`" @click="openFile(a)"><AttachmentThumb :id="a.id" :mime="a.mime" :has-file="a.has_file" /></button>
              <div class="min-w-0 flex-1">
                <button class="block max-w-full truncate text-left text-[13px] font-medium hover:underline" @click="openFile(a)">{{ a.name }}</button>
                <div class="truncate text-xs text-muted">{{ fmtSize(a.size_bytes) }}<template v-if="a.size_bytes"> · </template>{{ name(a.by) }} · {{ timeAgo(a.at) }}</div>
              </div>
              <button v-if="a.has_file" class="rounded p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-ink" title="Tải về" @click="openFile(a, true)"><Download class="size-4" /></button>
              <button v-if="a.can_remove" class="rounded p-1 text-muted opacity-0 group-hover:opacity-100 hover:text-red-600" title="Gỡ file" @click="removeFile(a)"><Trash2 class="size-4" /></button>
            </div>
          </div>
          <p v-else-if="!uploads.items.value.length" class="py-6 text-center text-muted">Chưa có file đính kèm.</p>
        </div>

        <!-- Lịch sử -->
        <div v-else class="px-5 py-4 sm:px-6">
          <ol class="relative ml-2 border-l border-line">
            <li v-for="l in logs" :key="l.id" class="relative pb-5 pl-5">
              <span class="absolute top-1 -left-[5px] size-2.5 rounded-full ring-4 ring-surface" :style="{ backgroundColor: `var(--st-${l.to})` }"></span>
              <div class="flex flex-wrap items-center gap-1.5 text-[13px]">
                <b>{{ name(l.by) }}</b>
                <template v-if="l.from"><span class="text-muted">chuyển</span><StatusBadge :status="l.from" size="sm" /><span class="text-muted">→</span></template>
                <span v-else class="text-muted">tạo task</span>
                <StatusBadge :status="l.to" size="sm" />
              </div>
              <div class="mt-0.5 text-xs text-muted">{{ fmtDateTime(l.at) }}<template v-if="l.from && l.hours"> · ở trạng thái trước {{ fmtHours(Number(l.hours)) }} làm việc</template></div>
              <p v-if="l.note === 'LEAD_RETURN'" class="mt-1 text-[13px] text-muted">Team Lead không xác nhận, trả về DEV</p>
              <p v-else-if="l.note" class="mt-1 text-[13px] italic">“{{ l.note }}”</p>
            </li>
          </ol>
          <div v-if="data?.history.length" class="mt-2 border-t border-line pt-4">
            <h4 class="mb-2 text-xs font-semibold text-muted uppercase">Sửa thông tin, file</h4>
            <ul class="space-y-2">
              <li v-for="h in data.history" :key="h.id" class="text-[13px]">
                <b>{{ name(h.by) }}</b>{{ ' ' }}
                <template v-if="histText(h)">{{ histText(h) }}</template>
                <template v-else-if="longField(h.field)">sửa <b>{{ FIELD[h.field] }}</b></template>
                <template v-else>đổi <b>{{ FIELD[h.field] ?? h.field }}</b>: <s class="text-muted">{{ histVal(h, h.old_value) }}</s> → {{ histVal(h, h.new_value) }}</template>
                <span class="text-xs text-muted"> · {{ fmtDateTime(h.at) }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- Cột phải -->
      <aside class="order-1 space-y-5 border-b border-line bg-canvas/50 px-5 py-4 lg:order-2 lg:overflow-y-auto lg:border-b-0 lg:border-l lg:scroll-thin">
        <div v-if="waiting || actions.length" class="space-y-3 rounded-lg border px-3 py-3" :class="waiting?.me ? 'border-brand-300 bg-brand-50/60 dark:border-brand-800 dark:bg-brand-950/40' : 'border-line bg-surface'">
          <p v-if="waiting" class="text-[13px] leading-snug">
            <span class="text-muted">Đang chờ</span> <b>{{ waiting.who }}</b> {{ waiting.what }}
            <span v-if="ageText" class="block text-xs text-muted">Ở bước này {{ ageText }} làm việc</span>
          </p>
          <div v-if="actions.length" class="flex flex-wrap gap-2">
            <UiButton
              v-for="a in actions"
              :key="a.to"
              size="sm"
              :variant="a.danger ? 'outline' : a.to === primaryTo ? 'primary' : 'secondary'"
              :class="a.danger ? 'text-red-700 dark:text-red-400' : ''"
              :disabled="wf.busy"
              @click="doAction(a)"
            >{{ a.label }}</UiButton>
          </div>
        </div>
        <div v-else-if="task.status === 'DONE'" class="rounded-lg border border-line px-3 py-2.5 text-[13px]">
          <b>Hoàn thành</b><span v-if="task.confirmed_at" class="text-muted"> · {{ fmtDateTime(task.confirmed_at) }}<template v-if="task.confirmed_by"> · {{ name(task.confirmed_by) }} xác nhận</template></span>
        </div>

        <dl class="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2.5 text-[13px]">
          <dt class="text-muted">Loại</dt><dd>{{ TYPE_LABEL[task.type] ?? task.type }}</dd>
          <dt class="text-muted">Phân hệ</dt><dd>{{ task.module ?? '—' }}</dd>
          <dt class="text-muted">Đơn vị</dt>
          <dd class="flex flex-wrap gap-1">
            <span v-for="u in task.unit_codes" :key="u" class="rounded bg-surface-2 px-1.5 py-0.5 text-xs" :title="UNIT_BY_CODE[u]?.name">{{ UNIT_BY_CODE[u]?.short ?? u }}</span>
            <span v-if="!task.unit_codes.length">—</span>
          </dd>
          <dt class="text-muted">Ưu tiên</dt><dd><PriorityTag :priority="task.priority" /></dd>
          <dt class="text-muted">Hạn</dt>
          <dd class="flex items-center gap-1.5">
            <CalendarClock class="size-4 text-muted" />{{ fmtDate(task.due_date) }}
            <span v-if="days !== null && task.status !== 'DONE'" class="rounded px-1.5 text-xs font-medium" :class="days < 0 ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : days <= 1 ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300' : 'bg-surface-2 text-muted'">
              {{ days < 0 ? `quá ${-days} ngày` : days === 0 ? 'hôm nay' : `còn ${days} ngày` }}
            </span>
          </dd>
          <dt class="text-muted">Người tạo</dt><dd><UserAvatar :id="task.reporter" with-name /></dd>
          <dt class="text-muted">DEV</dt><dd><UserAvatar :id="task.assignee" with-name /></dd>
          <dt class="text-muted">BA test</dt><dd><UserAvatar :id="task.tester" with-name /></dd>
          <dt class="text-muted">Duyệt</dt><dd>{{ task.approval_mode === 'SELF' ? 'BA tự duyệt' : task.approval_mode === 'LEAD' ? 'Team Lead' : '—' }}</dd>
          <template v-if="task.return_count || task.reopen_count"><dt class="text-muted">Bị trả về</dt><dd class="font-medium text-red-700 dark:text-red-400"><template v-if="task.return_count">{{ task.return_count }} lần khi duyệt</template><template v-if="task.return_count && task.reopen_count"> · </template><template v-if="task.reopen_count">{{ task.reopen_count }} lần khi test</template></dd></template>
          <template v-if="task.labels.length"><dt class="text-muted">Nhãn</dt><dd class="flex flex-wrap gap-1"><span v-for="l in task.labels" :key="l" class="rounded-full border border-line px-2 text-xs">{{ l }}</span></dd></template>
          <dt class="text-muted">Tạo lúc</dt><dd>{{ fmtDateTime(task.created_at) }}</dd>
          <dt class="text-muted">Cập nhật</dt><dd>{{ timeAgo(task.updated_at) }}</dd>
        </dl>

        <div>
          <h4 class="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase"><Clock3 class="size-3.5" />Thời gian theo bước (giờ làm việc)</h4>
          <div class="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-surface-2">
            <div v-for="p in phases" :key="p.label" :style="{ width: totalHours ? (p.hours / totalHours) * 100 + '%' : '0', backgroundColor: p.color }"></div>
          </div>
          <ul class="mt-2.5 space-y-1.5 text-[13px]">
            <li v-for="p in phases" :key="p.label" class="flex items-center gap-2">
              <span class="size-2.5 rounded-sm" :style="{ backgroundColor: p.color }"></span>{{ p.label }}
              <span class="ml-auto font-medium tabular-nums">{{ fmtHours(p.hours) }}</span>
            </li>
            <li class="flex items-center gap-2 border-t border-line pt-1.5 font-semibold">Tổng<span class="ml-auto tabular-nums">{{ fmtHours(totalHours) }}</span></li>
          </ul>
          <p class="mt-2 text-xs text-muted">Chỉ tính 07:30–11:30, 13:30–17:00, thứ 2–6, trừ ngày lễ. Hiện tại: {{ STATUS_BY_CODE[task.status].short }}.</p>
        </div>
      </aside>
    </div>
  </div>
</template>
