<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  AlertTriangle, CalendarClock, Clock3, ExternalLink, Flame, Link2, MessageSquare, Paperclip, Pencil, Send, X, History,
  FileText, Image as ImageIcon,
} from 'lucide-vue-next'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { STATUS_BY_CODE, TYPE_LABEL, UNIT_BY_CODE } from '@/lib/domain'
import { canEdit } from '@/lib/workflow'
import { fmtDate, fmtDateTime, fmtHours, timeAgo } from '@/lib/format'
import { useProto } from '@/stores/proto'

const props = defineProps<{ taskId: string; mode?: 'drawer' | 'page' }>()
const emit = defineEmits<{ close: [] }>()
const store = useProto()
const task = computed(() => store.taskById(props.taskId))
const tab = ref<'content' | 'comments' | 'history'>('content')
watch(() => props.taskId, () => (tab.value = 'content'))

const comments = computed(() => store.db.comments.filter((c) => c.taskId === props.taskId).sort((a, b) => a.at.localeCompare(b.at)))
const logs = computed(() => store.db.statusLog.filter((l) => l.taskId === props.taskId).sort((a, b) => a.at.localeCompare(b.at)))
const history = computed(() => store.db.history.filter((h) => h.taskId === props.taskId))
const actions = computed(() => (task.value ? store.transitionsFor(task.value) : []))
const editable = computed(() => (task.value ? canEdit(task.value, store.actor) : false))
const days = computed(() => (task.value ? store.daysLeft(task.value) : null))
const alert = computed(() => (task.value ? store.threshold(task.value) : null))

/** Dòng thời gian theo bước: cộng giờ làm việc từng chặng. */
const phases = computed(() => {
  const t = task.value
  if (!t) return []
  return [
    { label: 'Chờ Team Lead', hours: t.leadWaitHours, color: 'var(--st-PENDING_APPROVAL)' },
    { label: 'DEV thực hiện', hours: t.devHours, color: 'var(--st-IN_PROGRESS)' },
    { label: 'BA test', hours: t.baTestHours, color: 'var(--st-READY_TEST)' },
  ]
})
const totalHours = computed(() => phases.value.reduce((s, p) => s + p.hours, 0))

const draft = ref('')
const mention = computed(() => /@([\p{L}\s]{0,20})$/u.exec(draft.value)?.[1] ?? null)
const mentionList = computed(() =>
  mention.value === null ? [] : store.activePeople().filter((p) => p.name.toLowerCase().includes(mention.value!.trim().toLowerCase())).slice(0, 5),
)
function pickMention(name: string) {
  draft.value = draft.value.replace(/@([\p{L}\s]{0,20})$/u, `@${name} `)
}
function send() {
  if (!draft.value.trim()) return
  store.addComment(props.taskId, draft.value.trim())
  draft.value = ''
  store.toast('Đã gửi bình luận')
}
function actionVariant(to: string, req: boolean) {
  if (req) return 'danger'
  if (to === 'DONE' || to === 'TEST_OK') return 'success'
  return 'primary'
}
function renderBody(s: string) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(/@([\p{L}]+(?:\s[\p{L}]+){0,3})/gu, '<b class="text-brand-700 dark:text-brand-300">@$1</b>')
}
const fakeFiles = computed(() =>
  task.value && Number(task.value.id.slice(-1)) % 3 === 0
    ? [
        { name: 'anh-loi-phieu-in.png', size: '284 KB', img: true },
        { name: 'mau-phieu-moi.pdf', size: '1,2 MB', img: false },
      ]
    : [],
)
</script>

<template>
  <div v-if="!task" class="p-10 text-center text-muted">Không tìm thấy task {{ taskId }} hoặc bạn không có quyền xem.</div>
  <div v-else class="flex h-full flex-col">
    <!-- Đầu trang -->
    <div class="border-b border-line px-5 pt-4 pb-3 sm:px-6">
      <div class="flex items-center gap-2 text-[13px]">
        <span class="font-mono font-semibold text-brand-700 dark:text-brand-300">{{ task.id }}</span>
        <StatusBadge :status="task.status" full />
        <span v-if="alert" class="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800 dark:bg-orange-950 dark:text-orange-300"><Flame class="size-3.5" />{{ alert }}</span>
        <div class="ml-auto flex items-center gap-1">
          <RouterLink v-if="editable" :to="`/tasks/${task.id}/sua`" class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Sửa task"><Pencil class="size-4" /></RouterLink>
          <button class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Sao chép link" @click="store.toast('Đã sao chép link task')"><Link2 class="size-4" /></button>
          <RouterLink v-if="mode === 'drawer'" :to="`/tasks/${task.id}`" class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Mở trang riêng"><ExternalLink class="size-4" /></RouterLink>
          <button v-if="mode === 'drawer'" class="rounded-md p-1.5 text-muted hover:bg-surface-2" title="Đóng (Esc)" @click="emit('close')"><X class="size-5" /></button>
        </div>
      </div>
      <h2 class="mt-2 text-lg leading-snug font-semibold sm:text-xl">{{ task.title }}</h2>
    </div>

    <div class="grid min-h-0 flex-1 overflow-y-auto scroll-thin lg:grid-cols-[1fr_340px] lg:overflow-hidden">
      <!-- Cột trái -->
      <div class="order-2 min-w-0 lg:order-1 lg:overflow-y-auto lg:scroll-thin">
        <div class="sticky top-0 z-10 flex gap-1 border-b border-line bg-surface px-5 sm:px-6">
          <button
            v-for="[k, label, icon, n] in ([['content', 'Nội dung', FileText, 0], ['comments', 'Bình luận', MessageSquare, comments.length], ['history', 'Lịch sử', History, logs.length + history.length]] as const)"
            :key="k"
            class="-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium"
            :class="tab === k ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-ink'"
            @click="tab = k"
          >
            <component :is="icon" class="size-4" />{{ label }}
            <span v-if="n" class="rounded-full bg-surface-2 px-1.5 text-[11px]">{{ n }}</span>
          </button>
        </div>

        <div v-if="tab === 'content'" class="space-y-5 px-5 py-5 sm:px-6">
          <div v-if="task.returnReason && ['NEED_INFO', 'TEST_FAIL'].includes(task.status)" class="flex gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            <AlertTriangle class="mt-0.5 size-4 shrink-0" />
            <div><b>Lý do trả về:</b> {{ task.returnReason }}</div>
          </div>
          <section>
            <h3 class="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">Tình huống phát sinh</h3>
            <p class="leading-relaxed">{{ task.situation }}</p>
          </section>
          <section>
            <h3 class="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">Mong muốn</h3>
            <p class="leading-relaxed">{{ task.expectation }}</p>
          </section>
          <section v-if="task.menuPath || task.rptCode" class="grid gap-3 rounded-lg bg-surface-2 px-4 py-3 sm:grid-cols-2">
            <div><div class="text-xs text-muted">Đường dẫn menu</div><div class="font-medium">{{ task.menuPath || '—' }}</div></div>
            <div><div class="text-xs text-muted">Mẫu phiếu / RPT code</div><div class="font-mono font-medium">{{ task.rptCode || '—' }}</div></div>
          </section>
          <section>
            <h3 class="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase"><Paperclip class="size-3.5" />Đính kèm</h3>
            <div v-if="fakeFiles.length" class="grid gap-2 sm:grid-cols-2">
              <div v-for="f in fakeFiles" :key="f.name" class="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                <span class="flex size-9 items-center justify-center rounded-md bg-surface-2 text-muted"><component :is="f.img ? ImageIcon : FileText" class="size-4" /></span>
                <div class="min-w-0"><div class="truncate text-[13px] font-medium">{{ f.name }}</div><div class="text-xs text-muted">{{ f.size }}</div></div>
              </div>
            </div>
            <div class="mt-2 rounded-lg border border-dashed border-line px-4 py-4 text-center text-[13px] text-muted">Kéo thả file vào đây hoặc dán ảnh (Ctrl+V) · tối đa 5 MB · che thông tin bệnh nhân trước khi tải lên</div>
          </section>
        </div>

        <div v-else-if="tab === 'comments'" class="px-5 py-4 sm:px-6">
          <ul class="space-y-4">
            <li v-for="c in comments" :key="c.id" class="flex gap-3">
              <UserAvatar :id="c.author" size="md" />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline gap-2 text-[13px]">
                  <b>{{ store.person(c.author)?.name }}</b><span class="text-xs text-muted">{{ timeAgo(c.at) }}</span>
                  <span v-if="c.kind === 'RETURN'" class="rounded bg-red-100 px-1.5 text-[11px] font-medium text-red-800 dark:bg-red-950 dark:text-red-300">Trả về</span>
                </div>
                <p class="mt-1 leading-relaxed" v-html="renderBody(c.body)"></p>
              </div>
            </li>
            <li v-if="!comments.length" class="py-6 text-center text-muted">Chưa có bình luận.</li>
          </ul>
          <div class="relative mt-5 flex gap-3">
            <UserAvatar :id="store.me.id" size="md" />
            <div class="flex-1">
              <textarea v-model="draft" rows="2" class="input" placeholder="Viết bình luận… gõ @ để nhắc tên" @keydown.ctrl.enter="send"></textarea>
              <div v-if="mentionList.length" class="card absolute z-10 mt-1 w-60 p-1 shadow-lg">
                <button v-for="p in mentionList" :key="p.id" class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2" @click="pickMention(p.name)">
                  <UserAvatar :id="p.id" size="xs" with-name />
                </button>
              </div>
              <div class="mt-2 flex items-center justify-between">
                <span class="text-xs text-muted">Ctrl+Enter để gửi</span>
                <UiButton size="sm" variant="primary" :disabled="!draft.trim()" @click="send"><Send />Gửi</UiButton>
              </div>
            </div>
          </div>
        </div>

        <div v-else class="px-5 py-4 sm:px-6">
          <ol class="relative ml-2 border-l border-line">
            <li v-for="l in [...logs].reverse()" :key="l.id" class="relative pb-5 pl-5">
              <span class="absolute top-1 -left-[5px] size-2.5 rounded-full ring-4 ring-surface" :style="{ backgroundColor: `var(--st-${l.to})` }"></span>
              <div class="flex flex-wrap items-center gap-1.5 text-[13px]">
                <b>{{ store.person(l.by)?.name }}</b>
                <template v-if="l.from"><span class="text-muted">chuyển</span><StatusBadge :status="l.from" size="sm" /><span class="text-muted">→</span></template>
                <span v-else class="text-muted">tạo task</span>
                <StatusBadge :status="l.to" size="sm" />
              </div>
              <div class="mt-0.5 text-xs text-muted">{{ fmtDateTime(l.at) }}<template v-if="l.from"> · ở trạng thái trước {{ fmtHours(l.hoursInFrom) }} làm việc</template></div>
              <p v-if="l.note" class="mt-1 text-[13px] italic">“{{ l.note }}”</p>
            </li>
          </ol>
          <div v-if="history.length" class="mt-2 border-t border-line pt-4">
            <h4 class="mb-2 text-xs font-semibold text-muted uppercase">Sửa thông tin</h4>
            <div v-for="h in history" :key="h.id" class="text-[13px]">
              <b>{{ store.person(h.by)?.name }}</b> đổi <b>{{ h.field }}</b>: <s class="text-muted">{{ h.oldValue }}</s> → {{ h.newValue }}
              <span class="text-xs text-muted">· {{ fmtDateTime(h.at) }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Cột phải -->
      <aside class="order-1 space-y-5 border-b border-line bg-canvas/50 px-5 py-4 lg:order-2 lg:overflow-y-auto lg:border-b-0 lg:border-l lg:scroll-thin">
        <div v-if="actions.length" class="flex flex-wrap gap-2">
          <UiButton
            v-for="a in actions"
            :key="a.to"
            :variant="actionVariant(a.to, a.requireComment)"
            class="flex-1"
            @click="store.requestTransition(task.id, a.to)"
            >{{ a.label }}</UiButton
          >
        </div>
        <p v-else-if="task.status !== 'DONE'" class="rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-muted">
          Đang chờ {{ ({ DRAFT: 'người tạo gửi duyệt', PENDING_APPROVAL: 'Team Lead duyệt', NEED_INFO: 'người tạo bổ sung', TODO: 'DEV nhận việc', IN_PROGRESS: 'DEV hoàn thành', READY_TEST: 'BA test', TEST_FAIL: 'DEV nhận fix', TEST_OK: 'Team Lead xác nhận', DONE: '' } as const)[task.status] }}.
        </p>

        <dl class="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2.5 text-[13px]">
          <dt class="text-muted">Loại</dt><dd>{{ TYPE_LABEL[task.type] }}</dd>
          <dt class="text-muted">Phân hệ</dt><dd>{{ task.module }}</dd>
          <dt class="text-muted">Đơn vị</dt>
          <dd class="flex flex-wrap gap-1"><span v-for="u in task.unitCodes" :key="u" class="rounded bg-surface-2 px-1.5 py-0.5 text-xs" :title="UNIT_BY_CODE[u]?.name">{{ UNIT_BY_CODE[u]?.short }}</span></dd>
          <dt class="text-muted">Ưu tiên</dt><dd><PriorityTag :priority="task.priority" /></dd>
          <dt class="text-muted">Hạn</dt>
          <dd class="flex items-center gap-1.5">
            <CalendarClock class="size-4 text-muted" />{{ fmtDate(task.dueDate) }}
            <span v-if="days !== null && task.status !== 'DONE'" class="rounded px-1.5 text-xs font-medium" :class="days < 0 ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : days <= 1 ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300' : 'bg-surface-2 text-muted'">
              {{ days < 0 ? `quá ${-days} ngày` : days === 0 ? 'hôm nay' : `còn ${days} ngày` }}
            </span>
          </dd>
          <dt class="text-muted">Người tạo</dt><dd><UserAvatar :id="task.reporter" with-name /></dd>
          <dt class="text-muted">DEV</dt><dd><UserAvatar :id="task.assignee" with-name /></dd>
          <dt class="text-muted">BA test</dt><dd><UserAvatar :id="task.tester" with-name /></dd>
          <dt class="text-muted">Duyệt</dt><dd>{{ task.approvalMode === 'SELF' ? 'BA tự duyệt' : task.approvalMode === 'LEAD' ? 'Team Lead' : '—' }}</dd>
          <template v-if="task.returnCount"><dt class="text-muted">Số lần trả lỗi</dt><dd class="font-medium text-red-700 dark:text-red-400">{{ task.returnCount }}</dd></template>
          <template v-if="task.labels.length"><dt class="text-muted">Nhãn</dt><dd class="flex flex-wrap gap-1"><span v-for="l in task.labels" :key="l" class="rounded-full border border-line px-2 text-xs">{{ l }}</span></dd></template>
          <dt class="text-muted">Tạo lúc</dt><dd>{{ fmtDateTime(task.createdAt) }}</dd>
        </dl>

        <div>
          <h4 class="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase"><Clock3 class="size-3.5" />Thời gian theo bước (giờ làm việc)</h4>
          <div class="flex h-2.5 overflow-hidden rounded-full bg-surface-2">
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
