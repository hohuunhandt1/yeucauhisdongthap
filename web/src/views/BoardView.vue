<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import { CalendarClock, Flame, Loader2, RotateCw, Search } from 'lucide-vue-next'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import FilterChip from '@/components/ui/FilterChip.vue'
import { STATUSES, UNITS, UNIT_BY_CODE, normalize, type StatusCode } from '@/lib/domain'
import { fmtDate } from '@/lib/format'
import { isDueSoon, isOverdue } from '@/lib/task-flags'
import { boardTasks, type BoardItem } from '@/api/workflow'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'
import { useUi } from '@/stores/ui'
import { useWorkflow } from '@/stores/workflow'

/** Board Kanban: 9 cột trạng thái, kéo thẻ sang cột có bước chuyển hợp lệ (máy chủ trả sẵn nút từng thẻ). */
const route = useRoute()
const router = useRouter()
const auth = useAuth()
const people = usePeople()
const ui = useUi()
const wf = useWorkflow()

const q = ref('')
const units = ref<string[]>([])
const mine = ref(false)
const groupBy = ref<'none' | 'assignee' | 'tester' | 'unit'>('none')
const compact = ref(localStorage.getItem('board-compact') === '1')
const toggleCompact = () => localStorage.setItem('board-compact', (compact.value = !compact.value) ? '1' : '0')

const board = useQuery({
  queryKey: ['board', units, mine],
  queryFn: () => boardTasks({ unit: units.value.length === 1 ? units.value[0] : '', mine: mine.value }),
  staleTime: 15_000,
})
const tasks = computed(() => {
  const n = normalize(q.value.trim())
  return (board.data.value?.items ?? [])
    .filter((t) => !n || normalize(`${t.id} ${t.title}`).includes(n))
    .filter((t) => units.value.length < 2 || t.unit_codes.some((u) => units.value.includes(u)))
})

/** Nhóm theo DEV / BA test / đơn vị (swimlane). */
const lanes = computed(() => {
  if (groupBy.value === 'none') return [{ key: 'all', label: '', tasks: tasks.value }]
  const map = new Map<string, BoardItem[]>()
  for (const t of tasks.value) {
    const keys = groupBy.value === 'unit' ? (t.unit_codes.length ? t.unit_codes : ['']) : [(groupBy.value === 'assignee' ? t.assignee : t.tester) ?? '']
    for (const k of keys) map.set(k, [...(map.get(k) ?? []), t])
  }
  return [...map.entries()]
    .map(([k, ts]) => ({
      key: k,
      label: groupBy.value === 'unit' ? (UNIT_BY_CODE[k]?.short ?? (k || 'Chưa có đơn vị')) : people.displayName(k) || 'Chưa giao',
      tasks: ts,
    }))
    .sort((a, b) => b.tasks.length - a.tasks.length)
})
const collapsedLanes = ref<string[]>([])
const toggleLane = (k: string) => (collapsedLanes.value = collapsedLanes.value.includes(k) ? collapsedLanes.value.filter((x) => x !== k) : [...collapsedLanes.value, k])

/** Cột giai đoạn duyệt chỉ hiện với Team Lead hoặc khi người xem có task ở đó. */
const columns = computed(() => STATUSES.filter((s) => s.category !== 'APPROVAL' || auth.profile?.role === 'LEAD' || tasks.value.some((t) => t.status === s.code)))
const inCol = (list: BoardItem[], code: StatusCode) => list.filter((t) => t.status === code)
const total = (code: StatusCode) => tasks.value.filter((t) => t.status === code).length

/* ---------- Kéo thả ---------- */
const dragging = ref<BoardItem | null>(null)
const over = ref<string | null>(null)
const allowed = computed(() => new Set(dragging.value?.actions.map((a) => a.to) ?? []))
function onDragStart(e: DragEvent, t: BoardItem) {
  dragging.value = t
  e.dataTransfer?.setData('text/plain', t.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
function onDragEnd() {
  dragging.value = null
  over.value = null
}
function onDrop(status: StatusCode) {
  const t = dragging.value
  onDragEnd()
  if (!t || t.status === status) return
  const a = t.actions.find((x) => x.to === status)
  if (!a) return ui.toast('Không chuyển được: bước này không có trong quy trình hoặc bạn không có quyền.', 'error')
  const wip = STATUSES.find((s) => s.code === status)?.wip
  if (wip && total(status) >= wip && !window.confirm(`Cột "${STATUSES.find((s) => s.code === status)!.short}" đã có ${total(status)} task (giới hạn ${wip}). Vẫn chuyển?`)) return
  wf.start({ id: t.id, title: t.title, status: t.status, version: t.version, priority: t.priority, assignee: t.assignee, due_date: t.due_date }, a)
}
function colState(code: StatusCode) {
  if (!dragging.value || code === dragging.value.status) return ''
  return allowed.value.has(code) ? 'ring-2 ring-brand-400 ring-inset bg-brand-50/60 dark:bg-brand-900/40' : 'opacity-35'
}
const open = (t: BoardItem) => router.replace({ query: { ...route.query, task: t.id } })
</script>

<template>
  <div class="flex h-[calc(100dvh-3.5rem)] flex-col">
    <div class="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-3 sm:px-6">
      <h1 class="mr-2 text-xl font-semibold">Board</h1>
      <div class="relative w-full sm:w-60">
        <Search class="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
        <input v-model="q" class="input h-8 pl-8" placeholder="Lọc theo mã, tiêu đề…" />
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
      <label class="flex items-center gap-1.5 text-[13px]"><input v-model="mine" type="checkbox" class="accent-brand-600" />Chỉ task của tôi</label>
      <label class="flex items-center gap-1.5 text-[13px]"><input :checked="compact" type="checkbox" class="accent-brand-600" @change="toggleCompact" />Thẻ gọn</label>
      <span class="ml-auto hidden text-xs text-muted xl:block">
        Kéo thẻ sang cột khác để chuyển bước · cột mờ = không chuyển được · Hoàn thành: {{ board.data.value?.done_days ?? 14 }} ngày gần nhất
      </span>
    </div>

    <div v-if="board.isPending.value" class="flex flex-1 items-center justify-center text-muted"><Loader2 class="mr-2 size-5 animate-spin" />Đang tải Board…</div>
    <div v-else-if="board.error.value" class="flex flex-1 flex-col items-center justify-center gap-3 text-muted">
      {{ board.error.value.message }}<UiButton size="sm" @click="board.refetch()"><RotateCw />Thử lại</UiButton>
    </div>
    <div v-else class="min-h-0 flex-1 overflow-auto scroll-thin">
      <div class="min-w-max p-4 sm:px-6">
        <p v-if="!tasks.length" class="mb-3 text-[13px] text-muted">Không có task nào phù hợp.</p>
        <div v-for="lane in lanes" :key="lane.key" class="mb-4">
          <button v-if="lane.label" class="mb-2 flex items-center gap-2 text-[13px] font-semibold" @click="toggleLane(lane.key)">
            <span class="text-muted">{{ collapsedLanes.includes(lane.key) ? '▸' : '▾' }}</span>
            <UserAvatar v-if="groupBy !== 'unit' && lane.key" :id="lane.key" size="xs" />{{ lane.label }}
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
                  class="ml-auto rounded-full px-2 text-xs font-medium tabular-nums"
                  :class="s.wip && total(s.code) > s.wip ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : 'bg-surface text-muted'"
                  :title="s.wip ? `Giới hạn đang làm cùng lúc: ${s.wip}` : undefined"
                  >{{ inCol(lane.tasks, s.code).length }}<template v-if="s.wip && groupBy === 'none'">/{{ s.wip }}</template></span
                >
              </header>
              <div class="flex min-h-24 flex-col gap-2 px-2 pb-2">
                <article
                  v-for="t in inCol(lane.tasks, s.code)"
                  :key="t.id"
                  :draggable="t.actions.length > 0"
                  class="card p-3 transition hover:border-brand-300 hover:shadow-md"
                  :class="[t.actions.length ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer', dragging?.id === t.id && 'opacity-40', route.query.task === t.id && 'ring-2 ring-brand-500']"
                  @dragstart="onDragStart($event, t)"
                  @dragend="onDragEnd"
                  @click="open(t)"
                >
                  <div class="flex items-center gap-1.5">
                    <span class="font-mono text-[11px] font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
                    <span v-if="t.alert" class="inline-flex items-center gap-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-400" :title="t.alert"><Flame class="size-3.5" />{{ compact ? '' : t.alert }}</span>
                    <span v-if="t.is_test" class="rounded bg-surface-2 px-1 text-[10px] text-muted" title="Dữ liệu test">test</span>
                    <PriorityTag :priority="t.priority" icon-only class="ml-auto" />
                  </div>
                  <p class="mt-1 text-[13px] leading-snug font-medium" :class="compact ? 'line-clamp-1' : 'line-clamp-3'">{{ t.title }}</p>
                  <div v-if="!compact && t.unit_codes.length" class="mt-2 flex flex-wrap gap-1">
                    <span v-for="u in t.unit_codes" :key="u" class="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-muted">{{ UNIT_BY_CODE[u]?.short ?? u }}</span>
                  </div>
                  <div class="mt-2 flex items-center gap-2 text-[11px] text-muted">
                    <span
                      v-if="t.due_date && t.status !== 'DONE'"
                      class="inline-flex items-center gap-1"
                      :class="isOverdue(t) ? 'font-semibold text-red-700 dark:text-red-400' : isDueSoon(t) ? 'text-amber-700 dark:text-amber-400' : ''"
                    ><CalendarClock class="size-3.5" />{{ fmtDate(t.due_date).slice(0, 5) }}</span>
                    <span v-if="t.return_count + t.reopen_count" class="rounded bg-red-100 px-1 font-medium text-red-800 dark:bg-red-950 dark:text-red-300" title="Số lần bị trả về">↺{{ t.return_count + t.reopen_count }}</span>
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
