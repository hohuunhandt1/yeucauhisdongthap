<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { AlertOctagon, ClipboardCheck, FilePen, Hammer, Inbox, ListTodo, RotateCcw, Stamp, TestTube2 } from 'lucide-vue-next'
import TaskRow from '@/components/app/TaskRow.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { PRIORITIES, ROLE_LABELS } from '@/lib/domain'
import { timeAgo } from '@/lib/format'
import { useProto } from '@/stores/proto'
import type { Task } from '@/mock/data'

const store = useProto()
const me = computed(() => store.me)
const all = computed(() => store.visibleTasks)
const mine = (t: Task) => t.reporter === me.value.id || t.assignee === me.value.id || t.tester === me.value.id

interface Card {
  key: string
  label: string
  icon: unknown
  tone: string
  tasks: Task[]
  hint: string
}

/** Thẻ đếm theo vai trò: mỗi thẻ là một nhóm việc người này cần làm. */
const cards = computed<Card[]>(() => {
  const t = all.value
  const overdue = t.filter((x) => store.isOverdue(x) && (me.value.role === 'LEAD' || mine(x)))
  if (me.value.role === 'LEAD')
    return [
      { key: 'approve', label: 'Chờ tôi duyệt', icon: Stamp, tone: 'PENDING_APPROVAL', tasks: t.filter((x) => x.status === 'PENDING_APPROVAL'), hint: 'Duyệt hoặc trả về' },
      { key: 'confirm', label: 'Chờ tôi xác nhận', icon: ClipboardCheck, tone: 'TEST_OK', tasks: t.filter((x) => x.status === 'TEST_OK'), hint: 'BA đã test OK' },
      { key: 'fail', label: 'Bị trả lỗi', icon: RotateCcw, tone: 'TEST_FAIL', tasks: t.filter((x) => x.status === 'TEST_FAIL'), hint: 'Chờ DEV nhận fix' },
      { key: 'overdue', label: 'Quá hạn', icon: AlertOctagon, tone: 'NEED_INFO', tasks: overdue, hint: '' },
      { key: 'alert', label: 'Vượt ngưỡng', icon: Inbox, tone: 'DRAFT', tasks: t.filter((x) => store.threshold(x)), hint: '' },
    ]
  if (me.value.role === 'BA')
    return [
      { key: 'test', label: 'Chờ tôi test', icon: TestTube2, tone: 'READY_TEST', tasks: t.filter((x) => x.status === 'READY_TEST' && (x.tester === me.value.id || (!x.tester && x.reporter === me.value.id))), hint: 'DEV đã upcode' },
      { key: 'info', label: 'Cần tôi bổ sung', icon: FilePen, tone: 'NEED_INFO', tasks: t.filter((x) => x.status === 'NEED_INFO' && x.reporter === me.value.id), hint: 'Team Lead trả về' },
      { key: 'draft', label: 'Nháp của tôi', icon: ListTodo, tone: 'DRAFT', tasks: t.filter((x) => x.status === 'DRAFT' && x.reporter === me.value.id), hint: 'Chưa gửi duyệt' },
      { key: 'wait', label: 'Tôi đang chờ duyệt', icon: Stamp, tone: 'PENDING_APPROVAL', tasks: t.filter((x) => x.status === 'PENDING_APPROVAL' && x.reporter === me.value.id), hint: '' },
      { key: 'overdue', label: 'Quá hạn', icon: AlertOctagon, tone: 'TEST_FAIL', tasks: overdue, hint: '' },
    ]
  return [
    { key: 'new', label: 'Việc mới giao', icon: Inbox, tone: 'TODO', tasks: t.filter((x) => x.status === 'TODO' && x.assignee === me.value.id), hint: 'Bấm "Thực hiện" để nhận' },
    { key: 'doing', label: 'Đang làm', icon: Hammer, tone: 'IN_PROGRESS', tasks: t.filter((x) => x.status === 'IN_PROGRESS' && x.assignee === me.value.id), hint: '' },
    { key: 'fail', label: 'Bị trả lỗi', icon: RotateCcw, tone: 'TEST_FAIL', tasks: t.filter((x) => x.status === 'TEST_FAIL' && x.assignee === me.value.id), hint: 'Cần nhận fix' },
    { key: 'testing', label: 'Đang chờ test', icon: TestTube2, tone: 'READY_TEST', tasks: t.filter((x) => x.status === 'READY_TEST' && x.assignee === me.value.id), hint: '' },
    { key: 'overdue', label: 'Quá hạn', icon: AlertOctagon, tone: 'NEED_INFO', tasks: overdue, hint: '' },
  ]
})

const active = ref<string | null>(null)
const prioRank = Object.fromEntries(PRIORITIES.map(([k], i) => [k, i]))
/** Việc ưu tiên: gộp các thẻ "cần làm" (trừ thẻ chỉ để theo dõi), sắp theo quá hạn → ưu tiên → hạn. */
const focus = computed(() => {
  const src = active.value ? cards.value.find((c) => c.key === active.value)!.tasks : cards.value.filter((c) => !['wait', 'testing', 'alert'].includes(c.key)).flatMap((c) => c.tasks)
  const uniq = [...new Map(src.map((x) => [x.id, x])).values()]
  return uniq.sort((a, b) => Number(store.isOverdue(b)) - Number(store.isOverdue(a)) || prioRank[a.priority] - prioRank[b.priority] || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'))
})

const activity = computed(() => {
  const ids = new Set(all.value.map((t) => t.id))
  return store.db.statusLog.filter((l) => ids.has(l.taskId) && l.from).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12)
})
const hello = computed(() => {
  const h = new Date().getHours()
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
})
</script>

<template>
  <div class="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
    <div>
      <h1 class="text-xl font-semibold sm:text-2xl">{{ hello }}, {{ me.name.split(' ').at(-1) }}</h1>
      <p class="mt-1 text-muted">Bạn đang xem với vai trò <b class="text-ink">{{ ROLE_LABELS[me.role] }}</b>. Đây là những việc cần bạn xử lý hôm nay.</p>
    </div>

    <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      <button
        v-for="c in cards"
        :key="c.key"
        class="card group relative overflow-hidden p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md"
        :class="active === c.key && 'ring-2 ring-brand-500'"
        @click="active = active === c.key ? null : c.key"
      >
        <span class="absolute inset-x-0 top-0 h-1" :style="{ backgroundColor: `var(--st-${c.tone})` }"></span>
        <div class="flex items-center justify-between">
          <span class="text-[13px] font-medium text-muted">{{ c.label }}</span>
          <component :is="c.icon" class="size-5" :style="{ color: `var(--st-${c.tone})` }" />
        </div>
        <div class="mt-2 text-3xl font-bold tabular-nums">{{ c.tasks.length }}</div>
        <div v-if="c.hint" class="mt-1 truncate text-xs text-muted">{{ c.hint }}</div>
      </button>
    </div>

    <div class="grid gap-6 xl:grid-cols-[1fr_360px]">
      <section class="card overflow-hidden">
        <div class="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 class="font-semibold">{{ active ? cards.find((c) => c.key === active)?.label : 'Việc ưu tiên của tôi' }} <span class="ml-1 text-muted">({{ focus.length }})</span></h2>
          <button v-if="active" class="text-[13px] text-brand-700 hover:underline dark:text-brand-300" @click="active = null">Xem tất cả</button>
          <RouterLink v-else to="/tasks" class="text-[13px] text-brand-700 hover:underline dark:text-brand-300">Mở danh sách</RouterLink>
        </div>
        <div class="divide-y divide-line">
          <TaskRow v-for="t in focus.slice(0, 12)" :key="t.id" :task="t" />
          <div v-if="!focus.length" class="px-5 py-12 text-center text-muted">🎉 Không còn việc nào cần bạn xử lý.</div>
        </div>
      </section>

      <section class="card overflow-hidden">
        <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">Hoạt động gần đây của team</h2></div>
        <ul class="divide-y divide-line">
          <li v-for="l in activity" :key="l.id">
            <RouterLink :to="{ query: { task: l.taskId } }" class="flex gap-3 px-5 py-3 hover:bg-surface-2">
              <UserAvatar :id="l.by" size="md" />
              <div class="min-w-0 text-[13px]">
                <div><b>{{ store.person(l.by)?.name }}</b> <span class="text-muted">chuyển</span> <span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ l.taskId }}</span></div>
                <div class="mt-1 flex items-center gap-1.5"><StatusBadge :status="l.to" size="sm" /><span class="text-xs text-muted">{{ timeAgo(l.at) }}</span></div>
              </div>
            </RouterLink>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
