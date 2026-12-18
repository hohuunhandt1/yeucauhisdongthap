<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { CalendarClock, Flame, MessageSquare, Search } from 'lucide-vue-next'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import FilterChip from '@/components/ui/FilterChip.vue'
import { STATUSES, UNITS, UNIT_BY_CODE, normalize, type StatusCode } from '@/lib/domain'
import { fmtDate } from '@/lib/format'
import { useProto } from '@/stores/proto'
import type { Task } from '@/mock/data'

const store = useProto()
const route = useRoute()
const router = useRouter()
const q = ref('')
const units = ref<string[]>([])
const groupBy = ref<'none' | 'assignee' | 'tester' | 'unit'>('none')
const hideOldDone = ref(true)
const compact = ref(false)

const DONE_DAYS = 14
const tasks = computed(() => {
  const n = normalize(q.value.trim())
  const cutoff = Date.now() - DONE_DAYS * 86400_000
  return store.visibleTasks
    .filter((t) => !hideOldDone.value || t.status !== 'DONE' || Date.parse(t.updatedAt) >= cutoff)
    .filter((t) => !n || normalize(t.id + ' ' + t.title).includes(n))
    .filter((t) => !units.value.length || t.unitCodes.some((u) => units.value.includes(u)))
})

/** Swimlane: nhóm theo DEV / BA test / đơn vị. */
const lanes = computed(() => {
  if (groupBy.value === 'none') return [{ key: 'all', label: '', tasks: tasks.value }]
  const map = new Map<string, Task[]>()
  for (const t of tasks.value) {
    const keys = groupBy.value === 'unit' ? t.unitCodes : [(groupBy.value === 'assignee' ? t.assignee : t.tester) ?? '']
    for (const k of keys) map.set(k, [...(map.get(k) ?? []), t])
  }
  return [...map.entries()]
    .map(([k, ts]) => ({
      key: k,
      label: groupBy.value === 'unit' ? (UNIT_BY_CODE[k]?.short ?? k) : (store.person(k)?.name ?? 'Chưa giao'),
      tasks: ts,
    }))
    .sort((a, b) => b.tasks.length - a.tasks.length)
})
const collapsedLanes = ref<string[]>([])

/* ---------- Kéo thả: chỉ thả được vào cột có bước chuyển hợp lệ ---------- */
const dragging = ref<Task | null>(null)
const over = ref<string | null>(null)
const allowed = computed(() => new Set(dragging.value ? store.transitionsFor(dragging.value).map((t) => t.to) : []))
function onDragStart(e: DragEvent, t: Task) {
  dragging.value = t
  e.dataTransfer?.setData('text/plain', t.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function onDrop(status: StatusCode) {
  const t = dragging.value
  dragging.value = null
  over.value = null
  if (!t || t.status === status) return
  if (!allowed.value.has(status) && !store.transitionsFor(t).some((x) => x.to === status)) {
    store.toast('Không chuyển được: bước này không có trong quy trình hoặc bạn không có quyền', 'error')
    return
  }
  store.requestTransition(t.id, status)
}
function colState(code: StatusCode) {
  if (!dragging.value) return ''
  if (code === dragging.value.status) return ''
  return allowed.value.has(code) ? 'ring-2 ring-brand-400 ring-inset bg-brand-50/60 dark:bg-brand-900/40' : 'opacity-35'
}
/** Cột giai đoạn duyệt chỉ hiện khi người xem có task ở đó (BA/DEV không thấy Nháp/Chờ duyệt của người khác). */
const columns = computed(() => STATUSES.filter((s) => s.category !== 'APPROVAL' || store.me.role === 'LEAD' || tasks.value.some((t) => t.status === s.code)))
const open = (t: Task) => router.push({ query: { ...route.query, task: t.id } })
const commentCount = (id: string) => store.db.comments.filter((c) => c.taskId === id).length
</script>

<template>
  <div class="flex h-[calc(100dvh-3.5rem)] flex-col">
    <div class="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3 sm:px-6">
      <h1 class="mr-2 text-xl font-semibold">Board</h1>
      <div class="relative w-full sm:w-60">
        <Search class="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
        <input v-model="q" class="input h-8 pl-8" placeholder="Lọc nhanh…" />
      </div>
      <FilterChip v-model="units" label="Đơn vị" :options="UNITS.map((u) => ({ value: u.code, label: u.short }))" />
      <label class="flex h-8 items-center gap-2 rounded-full border border-line px-3 text-[13px]">
        Nhóm theo
        <select v-model="groupBy" class="bg-transparent font-medium outline-none">
          <option value="none">Không nhóm</option>
          <option value="assignee">DEV</option>
          <option value="tester">BA test</option>
          <option value="unit">Đơn vị</option>
        </select>
      </label>
      <label class="flex items-center gap-1.5 text-[13px]"><input v-model="hideOldDone" type="checkbox" class="accent-brand-600" />Chỉ hiện Hoàn thành {{ DONE_DAYS }} ngày gần nhất</label>
      <label class="flex items-center gap-1.5 text-[13px]"><input v-model="compact" type="checkbox" class="accent-brand-600" />Thẻ gọn</label>
      <span class="ml-auto hidden text-xs text-muted lg:block">Kéo thẻ sang cột khác để chuyển trạng thái · cột mờ = không được chuyển</span>
    </div>

    <div class="min-h-0 flex-1 overflow-auto scroll-thin">
      <div class="min-w-max p-4 sm:px-6">
        <div v-for="lane in lanes" :key="lane.key" class="mb-4">
          <button v-if="lane.label" class="mb-2 flex items-center gap-2 text-[13px] font-semibold" @click="collapsedLanes = collapsedLanes.includes(lane.key) ? collapsedLanes.filter((x) => x !== lane.key) : [...collapsedLanes, lane.key]">
            <span class="text-muted">{{ collapsedLanes.includes(lane.key) ? '▸' : '▾' }}</span>
            <UserAvatar v-if="groupBy !== 'unit'" :id="lane.key" size="xs" />{{ lane.label }}
            <span class="rounded-full bg-surface-2 px-2 text-xs font-medium text-muted">{{ lane.tasks.length }}</span>
          </button>
          <div v-if="!collapsedLanes.includes(lane.key)" class="flex gap-3">
            <section
              v-for="s in columns"
              :key="s.code"
              class="flex w-[270px] shrink-0 flex-col rounded-xl bg-surface-2/70 transition"
              :class="[colState(s.code), over === s.code + lane.key && allowed.has(s.code) && 'ring-brand-600!']"
              @dragover.prevent="over = s.code + lane.key"
              @dragleave="over = null"
              @drop.prevent="onDrop(s.code)"
            >
              <header class="flex items-center gap-2 px-3 pt-3 pb-2">
                <span class="size-2.5 rounded-full" :style="{ backgroundColor: `var(--st-${s.code})` }"></span>
                <span class="truncate text-[13px] font-semibold" :title="s.name">{{ s.short }}</span>
                <span
                  class="ml-auto rounded-full px-2 text-xs font-medium"
                  :class="s.wip && lane.tasks.filter((t) => t.status === s.code).length > s.wip ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-surface text-muted'"
                  :title="s.wip ? `Giới hạn WIP: ${s.wip}` : undefined"
                  >{{ lane.tasks.filter((t) => t.status === s.code).length }}<template v-if="s.wip">/{{ s.wip }}</template></span
                >
              </header>
              <div class="flex min-h-24 flex-col gap-2 px-2 pb-2">
                <article
                  v-for="t in lane.tasks.filter((x) => x.status === s.code)"
                  :key="t.id"
                  draggable="true"
                  class="card cursor-grab p-3 transition hover:border-brand-300 hover:shadow-md active:cursor-grabbing"
                  :class="[dragging?.id === t.id && 'opacity-40', route.query.task === t.id && 'ring-2 ring-brand-500']"
                  @dragstart="onDragStart($event, t)"
                  @dragend="dragging = null; over = null"
                  @click="open(t)"
                >
                  <div class="flex items-center gap-1.5">
                    <span class="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
                    <Flame v-if="store.threshold(t)" class="size-3.5 text-orange-600" />
                    <PriorityTag :priority="t.priority" icon-only class="ml-auto" />
                  </div>
                  <p class="mt-1 text-[13px] leading-snug font-medium" :class="compact ? 'line-clamp-1' : 'line-clamp-3'">{{ t.title }}</p>
                  <div v-if="!compact" class="mt-2 flex flex-wrap gap-1">
                    <span v-for="u in t.unitCodes" :key="u" class="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">{{ UNIT_BY_CODE[u]?.short }}</span>
                  </div>
                  <div class="mt-2 flex items-center gap-2 text-[11px] text-muted">
                    <span v-if="t.dueDate && t.status !== 'DONE'" class="inline-flex items-center gap-1" :class="store.isOverdue(t) ? 'font-semibold text-red-700 dark:text-red-400' : store.isDueSoon(t) ? 'text-amber-700 dark:text-amber-400' : ''">
                      <CalendarClock class="size-3.5" />{{ fmtDate(t.dueDate).slice(0, 5) }}
                    </span>
                    <span v-if="commentCount(t.id)" class="inline-flex items-center gap-1"><MessageSquare class="size-3.5" />{{ commentCount(t.id) }}</span>
                    <span v-if="t.returnCount" class="rounded bg-red-100 px-1 font-medium text-red-800 dark:bg-red-950 dark:text-red-300" title="Số lần trả lỗi">↺{{ t.returnCount }}</span>
                    <UserAvatar :id="t.assignee ?? t.reporter" size="xs" class="ml-auto" />
                  </div>
                </article>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
