<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ArrowDown, ArrowUp, Bookmark, BookmarkPlus, ChevronLeft, ChevronRight, Columns3, Download, Flame, Search, X } from 'lucide-vue-next'
import FilterChip from '@/components/ui/FilterChip.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { PRIORITIES, STATUSES, TASK_MODULES, TASK_TYPES, TYPE_LABEL, UNITS, UNIT_BY_CODE, normalize } from '@/lib/domain'
import { fmtDate, fmtHours, timeAgo } from '@/lib/format'
import { useProto } from '@/stores/proto'
import type { Task } from '@/mock/data'

const store = useProto()
const route = useRoute()
const router = useRouter()

const f = reactive<Record<string, string[]>>({ status: [], type: [], module: [], unit: [], priority: [], assignee: [], due: [] })
const q = ref('')
const activeSaved = ref<string | null>(null)

const COLS = [
  ['status', 'Trạng thái'], ['type', 'Loại'], ['module', 'Phân hệ'], ['unit', 'Đơn vị'], ['priority', 'Ưu tiên'],
  ['assignee', 'DEV'], ['tester', 'BA test'], ['reporter', 'Người tạo'], ['due', 'Hạn'], ['devHours', 'Giờ DEV'], ['updated', 'Cập nhật'],
] as const
type Col = (typeof COLS)[number][0]
const cols = ref<Col[]>(JSON.parse(localStorage.getItem('list.cols') || 'null') ?? ['status', 'type', 'unit', 'priority', 'assignee', 'due', 'updated'])
watch(cols, (v) => localStorage.setItem('list.cols', JSON.stringify(v)), { deep: true })
const show = (c: Col) => cols.value.includes(c)

const sortKey = ref<string>('updated')
const sortDir = ref<1 | -1>(-1)
function sortBy(k: string) {
  if (sortKey.value === k) sortDir.value = sortDir.value === 1 ? -1 : 1
  else {
    sortKey.value = k
    sortDir.value = k === 'updated' ? -1 : 1
  }
}
const prioRank = Object.fromEntries(PRIORITIES.map(([k], i) => [k, i]))
const statusRank = Object.fromEntries(STATUSES.map((s) => [s.code, s.order]))
const sortVal = (t: Task): string | number => {
  switch (sortKey.value) {
    case 'id': return t.id
    case 'title': return normalize(t.title)
    case 'status': return statusRank[t.status]
    case 'priority': return prioRank[t.priority]
    case 'due': return t.dueDate ?? '9999'
    case 'devHours': return t.devHours
    default: return t.updatedAt
  }
}

const filtered = computed(() => {
  const n = normalize(q.value.trim())
  return store.visibleTasks
    .filter((t) => !n || normalize(`${t.id} ${t.title} ${t.rptCode} ${t.menuPath}`).includes(n) || t.unitCodes.some((u) => UNIT_BY_CODE[u]?.aliases.some((a) => normalize(a).includes(n))))
    .filter((t) => !f.status.length || f.status.includes(t.status))
    .filter((t) => !f.type.length || f.type.includes(t.type))
    .filter((t) => !f.module.length || f.module.includes(t.module))
    .filter((t) => !f.unit.length || t.unitCodes.some((u) => f.unit.includes(u)))
    .filter((t) => !f.priority.length || f.priority.includes(t.priority))
    .filter((t) => !f.assignee.length || f.assignee.includes(t.assignee ?? ''))
    .filter((t) => !f.due.length || (f.due.includes('overdue') && store.isOverdue(t)) || (f.due.includes('soon') && store.isDueSoon(t)) || (f.due.includes('alert') && !!store.threshold(t)))
    .sort((a, b) => {
      const x = sortVal(a), y = sortVal(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sortDir.value
    })
})

const PAGE = 20
const page = ref(1)
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / PAGE)))
const rows = computed(() => filtered.value.slice((page.value - 1) * PAGE, page.value * PAGE))
watch([filtered], () => (page.value = Math.min(page.value, pages.value)))
watch([q, () => JSON.stringify(f)], () => (page.value = 1))

const anyFilter = computed(() => q.value || Object.values(f).some((v) => v.length))
function clearAll() {
  q.value = ''
  Object.keys(f).forEach((k) => (f[k] = []))
  activeSaved.value = null
}
function applySaved(id: string) {
  const s = store.savedFilters.find((x) => x.id === id)!
  clearAll()
  Object.entries(s.query).forEach(([k, v]) => (f[k] = [...v]))
  activeSaved.value = id
}
const saveName = ref('')
function saveCurrent() {
  if (!saveName.value.trim()) return
  const query = Object.fromEntries(Object.entries(f).filter(([, v]) => v.length).map(([k, v]) => [k, [...v]]))
  store.savedFilters.push({ id: `f${Date.now()}`, name: saveName.value.trim(), query, shared: false })
  store.toast(`Đã lưu bộ lọc "${saveName.value.trim()}"`)
  saveName.value = ''
}

const selected = ref<string[]>([])
const allOnPage = computed(() => rows.value.length > 0 && rows.value.every((r) => selected.value.includes(r.id)))
function toggleAll() {
  selected.value = allOnPage.value ? selected.value.filter((id) => !rows.value.some((r) => r.id === id)) : [...new Set([...selected.value, ...rows.value.map((r) => r.id)])]
}
const bulkConfirmable = computed(() => store.me.role === 'LEAD' ? selected.value.filter((id) => store.taskById(id)?.status === 'TEST_OK') : [])
function bulkConfirm() {
  const ids = [...bulkConfirmable.value]
  ids.forEach((id) => store.transition(id, 'DONE'))
  selected.value = []
}
function open(t: Task) {
  router.push({ query: { ...route.query, task: t.id } })
}

const opt = {
  status: STATUSES.map((s) => ({ value: s.code, label: s.name })),
  type: TASK_TYPES.map(([v, l]) => ({ value: v, label: l })),
  module: TASK_MODULES.map((m) => ({ value: m, label: m })),
  unit: UNITS.map((u) => ({ value: u.code, label: u.short })),
  priority: PRIORITIES.map(([v, l]) => ({ value: v, label: l })),
  assignee: computed(() => store.activePeople('DEV').map((p) => ({ value: p.id, label: p.name }))),
  due: [{ value: 'overdue', label: 'Quá hạn' }, { value: 'soon', label: 'Sắp đến hạn' }, { value: 'alert', label: 'Vượt ngưỡng' }],
}
</script>

<template>
  <div class="mx-auto max-w-[1600px] space-y-4 px-4 py-6 sm:px-6">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="text-xl font-semibold">Danh sách task</h1>
      <span class="text-muted">{{ filtered.length }} task</span>
      <div class="ml-auto flex items-center gap-2">
        <UiButton size="sm" @click="store.toast('Bản mẫu: Tuần 5 sẽ xuất Excel đúng các cột đang hiện', 'info')"><Download />Xuất Excel</UiButton>
        <PopoverRoot>
          <PopoverTrigger as-child><UiButton size="sm"><Columns3 />Cột</UiButton></PopoverTrigger>
          <PopoverPortal>
            <PopoverContent align="end" :side-offset="6" class="card z-50 w-52 p-1.5 shadow-xl">
              <label v-for="[k, l] in COLS" :key="k" class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
                <input v-model="cols" type="checkbox" :value="k" class="accent-brand-600" />{{ l }}
              </label>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
    </div>

    <!-- Bộ lọc đã lưu -->
    <div class="flex flex-wrap items-center gap-2">
      <Bookmark class="size-4 text-muted" />
      <button
        v-for="s in store.savedFilters"
        :key="s.id"
        class="h-7 rounded-md px-2.5 text-[13px] font-medium"
        :class="activeSaved === s.id ? 'bg-brand-600 text-white' : 'bg-surface-2 hover:bg-brand-50 dark:hover:bg-brand-900'"
        @click="activeSaved === s.id ? clearAll() : applySaved(s.id)"
      >
        {{ s.name }}<span v-if="s.shared" class="ml-1 opacity-70">· chung</span>
      </button>
      <PopoverRoot v-if="anyFilter">
        <PopoverTrigger class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13px] text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900"><BookmarkPlus class="size-4" />Lưu bộ lọc này</PopoverTrigger>
        <PopoverPortal>
          <PopoverContent :side-offset="6" class="card z-50 w-64 space-y-2 p-3 shadow-xl">
            <input v-model="saveName" class="input" placeholder="Tên bộ lọc" @keydown.enter="saveCurrent" />
            <UiButton size="sm" variant="primary" class="w-full" @click="saveCurrent">Lưu</UiButton>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-72">
        <Search class="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
        <input v-model="q" class="input h-8 pl-8" placeholder="Tìm mã, tiêu đề, RPT, đơn vị (không cần dấu)" />
      </div>
      <FilterChip v-model="f.status" label="Trạng thái" :options="opt.status" />
      <FilterChip v-model="f.type" label="Loại" :options="opt.type" />
      <FilterChip v-model="f.unit" label="Đơn vị" :options="opt.unit" />
      <FilterChip v-model="f.module" label="Phân hệ" :options="opt.module" />
      <FilterChip v-model="f.priority" label="Ưu tiên" :options="opt.priority" />
      <FilterChip v-model="f.assignee" label="DEV" :options="opt.assignee.value" />
      <FilterChip v-model="f.due" label="Hạn" :options="opt.due" />
      <button v-if="anyFilter" class="inline-flex h-8 items-center gap-1 px-2 text-[13px] text-muted hover:text-ink" @click="clearAll"><X class="size-3.5" />Xóa lọc</button>
    </div>

    <!-- Thanh thao tác hàng loạt -->
    <div v-if="selected.length" class="flex flex-wrap items-center gap-3 rounded-lg bg-brand-600 px-4 py-2 text-white">
      <b>Đã chọn {{ selected.length }}</b>
      <UiButton v-if="store.me.role === 'LEAD'" size="sm" variant="success" :disabled="!bulkConfirmable.length" @click="bulkConfirm">Xác nhận hoàn thành ({{ bulkConfirmable.length }})</UiButton>
      <UiButton size="sm" variant="ghost" class="text-white hover:bg-white/15" @click="store.toast('Bản mẫu: xuất các dòng đã chọn', 'info')"><Download />Xuất</UiButton>
      <button class="ml-auto text-[13px] underline" @click="selected = []">Bỏ chọn</button>
    </div>

    <!-- Bảng (máy tính) -->
    <div class="card hidden overflow-x-auto md:block">
      <table class="w-full text-[13px]">
        <thead class="border-b border-line bg-surface-2/60 text-left text-xs text-muted">
          <tr>
            <th class="w-10 px-3 py-2.5"><input type="checkbox" class="accent-brand-600" :checked="allOnPage" @change="toggleAll" /></th>
            <th v-for="[k, l] in ([['id', 'Mã'], ['title', 'Tiêu đề']] as const)" :key="k" class="cursor-pointer px-3 py-2.5 font-medium select-none hover:text-ink" @click="sortBy(k)">
              <span class="inline-flex items-center gap-1">{{ l }}<component :is="sortDir === 1 ? ArrowUp : ArrowDown" v-if="sortKey === k" class="size-3.5" /></span>
            </th>
            <template v-for="[k, l] in COLS" :key="k">
              <th v-if="show(k)" class="px-3 py-2.5 font-medium whitespace-nowrap select-none" :class="['status', 'priority', 'due', 'devHours', 'updated'].includes(k) && 'cursor-pointer hover:text-ink'" @click="['status', 'priority', 'due', 'devHours', 'updated'].includes(k) && sortBy(k)">
                <span class="inline-flex items-center gap-1">{{ l }}<component :is="sortDir === 1 ? ArrowUp : ArrowDown" v-if="sortKey === k" class="size-3.5" /></span>
              </th>
            </template>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr
            v-for="t in rows"
            :key="t.id"
            class="cursor-pointer hover:bg-surface-2"
            :class="[selected.includes(t.id) && 'bg-brand-50/70 dark:bg-brand-900/40', route.query.task === t.id && 'bg-brand-50 dark:bg-brand-900/60']"
            @click="open(t)"
          >
            <td class="px-3 py-2.5" @click.stop><input v-model="selected" type="checkbox" :value="t.id" class="accent-brand-600" /></td>
            <td class="px-3 py-2.5 font-mono text-xs font-semibold whitespace-nowrap text-brand-700 dark:text-brand-300">{{ t.id }}</td>
            <td class="max-w-[420px] min-w-[260px] px-3 py-2.5">
              <div class="flex items-center gap-1.5">
                <Flame v-if="store.threshold(t)" class="size-3.5 shrink-0 text-orange-600" :title="store.threshold(t) ?? ''" />
                <span class="truncate font-medium">{{ t.title }}</span>
              </div>
            </td>
            <td v-if="show('status')" class="px-3 py-2.5"><StatusBadge :status="t.status" size="sm" /></td>
            <td v-if="show('type')" class="px-3 py-2.5 whitespace-nowrap">{{ TYPE_LABEL[t.type] }}</td>
            <td v-if="show('module')" class="px-3 py-2.5 whitespace-nowrap">{{ t.module }}</td>
            <td v-if="show('unit')" class="px-3 py-2.5 whitespace-nowrap">{{ UNIT_BY_CODE[t.unitCodes[0]]?.short }}<span v-if="t.unitCodes.length > 1" class="text-muted"> +{{ t.unitCodes.length - 1 }}</span></td>
            <td v-if="show('priority')" class="px-3 py-2.5"><PriorityTag :priority="t.priority" /></td>
            <td v-if="show('assignee')" class="px-3 py-2.5"><UserAvatar :id="t.assignee" with-name /></td>
            <td v-if="show('tester')" class="px-3 py-2.5"><UserAvatar :id="t.tester" with-name /></td>
            <td v-if="show('reporter')" class="px-3 py-2.5"><UserAvatar :id="t.reporter" with-name /></td>
            <td v-if="show('due')" class="px-3 py-2.5 whitespace-nowrap" :class="store.isOverdue(t) ? 'font-semibold text-red-700 dark:text-red-400' : store.isDueSoon(t) ? 'text-amber-700 dark:text-amber-400' : ''">{{ fmtDate(t.dueDate) }}</td>
            <td v-if="show('devHours')" class="px-3 py-2.5 whitespace-nowrap tabular-nums">{{ fmtHours(t.devHours) }}</td>
            <td v-if="show('updated')" class="px-3 py-2.5 whitespace-nowrap text-muted">{{ timeAgo(t.updatedAt) }}</td>
          </tr>
          <tr v-if="!rows.length"><td :colspan="3 + cols.length" class="px-3 py-14 text-center text-muted">Không có task phù hợp bộ lọc.</td></tr>
        </tbody>
      </table>
    </div>

    <!-- Thẻ (điện thoại) -->
    <div class="space-y-2 md:hidden">
      <button v-for="t in rows" :key="t.id" class="card block w-full p-3.5 text-left" @click="open(t)">
        <div class="flex items-center gap-2">
          <span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
          <StatusBadge :status="t.status" size="sm" />
          <PriorityTag :priority="t.priority" icon-only class="ml-auto" />
        </div>
        <div class="mt-1.5 font-medium">{{ t.title }}</div>
        <div class="mt-2 flex items-center gap-2 text-xs text-muted">
          <span>{{ t.unitCodes.map((u) => UNIT_BY_CODE[u]?.short).join(', ') }}</span>
          <span v-if="t.dueDate" :class="store.isOverdue(t) && 'font-semibold text-red-700'">· Hạn {{ fmtDate(t.dueDate) }}</span>
          <UserAvatar :id="t.assignee" size="xs" class="ml-auto" />
        </div>
      </button>
    </div>

    <div class="flex items-center justify-between text-[13px] text-muted">
      <span>Trang {{ page }}/{{ pages }} · {{ PAGE }} dòng mỗi trang</span>
      <div class="flex gap-1">
        <UiButton size="icon" :disabled="page <= 1" aria-label="Trang trước" @click="page--"><ChevronLeft /></UiButton>
        <UiButton size="icon" :disabled="page >= pages" aria-label="Trang sau" @click="page++"><ChevronRight /></UiButton>
      </div>
    </div>
  </div>
</template>
