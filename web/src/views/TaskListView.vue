<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import {
  AlertCircle, Bookmark, BookmarkPlus, ChevronLeft, ChevronRight, Columns3, Download, Flame, Loader2, Pencil, Plus, Search, Trash2, X,
} from 'lucide-vue-next'
import FilterChip from '@/components/ui/FilterChip.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import { PRIORITIES, STATUSES, TASK_MODULES, TASK_TYPES, TYPE_LABEL, UNITS, UNIT_BY_CODE } from '@/lib/domain'
import { fmtDate, timeAgo } from '@/lib/format'
import {
  LEAD_ONLY_QUICK, QUICK, SORTS, filtersFromQuery, filtersToQuery, hasFilter, savedQueryOf, searchPayload,
  type ListFilters, type ListKey,
} from '@/lib/task-query'
import { isDueSoon, isOverdue } from '@/lib/task-flags'
import { createFilter, listFilters, removeFilter, searchTasks, updateFilter, type SavedFilter, type TaskRow } from '@/api/tasks'
import { useUi } from '@/stores/ui'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'
import { download, taskSheet, type ExportTask } from '@/lib/excel'

const PAGE_SIZE = 50
const store = useUi() // thông báo nổi (toast)
const auth = useAuth()
const people = usePeople()
const route = useRoute()
const router = useRouter()
const qc = useQueryClient()
const isLead = computed(() => auth.profile?.role === 'LEAD')

/* ---------- Bộ lọc nằm trên URL ---------- */
const filters = computed(() => filtersFromQuery(route.query))
function setFilters(patch: Partial<ListFilters>, keepPage = false) {
  const next = { ...filters.value, ...patch, lists: { ...filters.value.lists, ...(patch.lists ?? {}) } }
  if (!keepPage) next.page = 1
  router.replace({ query: filtersToQuery(next, route.query) })
}
const setList = (k: ListKey, v: string[]) => setFilters({ lists: { ...filters.value.lists, [k]: v } })

// Ô tìm: chờ 300 ms sau khi ngừng gõ mới tìm
const text = ref(filters.value.text)
let timer: ReturnType<typeof setTimeout> | undefined
watch(text, (v) => {
  clearTimeout(timer)
  timer = setTimeout(() => v.trim() !== filters.value.text && setFilters({ text: v }), 300)
})
watch(() => filters.value.text, (v) => v !== text.value.trim() && (text.value = v))

/* ---------- Dữ liệu ---------- */
const payload = computed(() => searchPayload(filters.value, PAGE_SIZE))
const { data, isFetching, isPending, error, refetch } = useQuery({
  queryKey: ['tasks', payload],
  queryFn: () => searchTasks(payload.value),
  placeholderData: keepPreviousData,
  staleTime: 15_000,
})
const rows = computed<TaskRow[]>(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)
const pages = computed(() => Math.max(1, Math.ceil(total.value / PAGE_SIZE)))
const page = computed(() => data.value?.page ?? filters.value.page)

/* ---------- Cột ---------- */
const COLS = [
  ['status', 'Trạng thái'], ['type', 'Loại'], ['module', 'Phân hệ'], ['unit', 'Đơn vị'], ['priority', 'Ưu tiên'],
  ['assignee', 'DEV'], ['tester', 'BA test'], ['reporter', 'Người tạo'], ['due', 'Hạn'], ['created', 'Ngày tạo'], ['updated', 'Cập nhật'],
] as const
type Col = (typeof COLS)[number][0]
const cols = ref<Col[]>(JSON.parse(localStorage.getItem('list.cols.v2') || 'null') ?? ['status', 'type', 'unit', 'priority', 'assignee', 'due', 'updated'])
watch(cols, (v) => localStorage.setItem('list.cols.v2', JSON.stringify(v)), { deep: true })
const show = (c: Col) => cols.value.includes(c)

/* ---------- Xuất Excel: đúng bộ lọc đang xem (mọi trang, tối đa 20.000 dòng), các cột đang hiện + nội dung, giờ từng chặng ---------- */
const exporting = ref(false)
async function exportExcel() {
  if (exporting.value) return
  exporting.value = true
  try {
    await people.load()
    const res = await searchTasks({ ...searchPayload(filters.value, 50), page: 1, export: true })
    if (!res.total) return store.toast('Không có task nào để xuất.', 'info')
    const d = new Date()
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
    await download([taskSheet(res.items as unknown as ExportTask[], cols.value, (id) => people.displayName(id))], `Danh sach task ${stamp}`)
    store.toast(`Đã xuất ${res.total.toLocaleString('vi-VN')} task ra Excel.`)
  } catch (e) {
    store.toast((e as Error).message || 'Xuất Excel không thành công.', 'error')
  } finally {
    exporting.value = false
  }
}

/* ---------- Bộ lọc đã lưu ---------- */
const saved = useQuery({ queryKey: ['filters'], queryFn: listFilters, staleTime: 60_000 })
// So khớp không phụ thuộc thứ tự khóa (CSDL lưu jsonb theo thứ tự riêng).
const keyOf = (q: Record<string, string>) => JSON.stringify(Object.entries(q).sort(([a], [b]) => a.localeCompare(b)))
const currentKey = computed(() => keyOf(savedQueryOf(filters.value)))
const activeSaved = computed(() => saved.data.value?.find((s) => keyOf(s.json_query) === currentKey.value)?.id ?? null)
function applySaved(s: SavedFilter) {
  if (activeSaved.value === s.id) return clearAll()
  const keep = typeof route.query.task === 'string' ? { task: route.query.task } : {}
  router.replace({ query: { ...s.json_query, ...keep } })
}
const saveName = ref('')
const saveShared = ref(false)
const saveOpen = ref(false)
const createM = useMutation({
  mutationFn: () => createFilter(auth.profile!.id, saveName.value.trim(), savedQueryOf(filters.value), isLead.value && saveShared.value),
  onSuccess: (f) => {
    store.toast(`Đã lưu bộ lọc "${f.name}"`)
    saveName.value = ''
    saveShared.value = false
    saveOpen.value = false
    qc.invalidateQueries({ queryKey: ['filters'] })
  },
  onError: (e: Error) => store.toast(e.message, 'error'),
})
const removeM = useMutation({
  mutationFn: (id: number) => removeFilter(id),
  onSuccess: () => qc.invalidateQueries({ queryKey: ['filters'] }),
  onError: (e: Error) => store.toast(e.message, 'error'),
})
function delSaved(s: SavedFilter) {
  if (confirm(`Xóa bộ lọc "${s.name}"?`)) removeM.mutate(s.id)
}
const canDelSaved = (s: SavedFilter) => s.owner === auth.profile?.id || isLead.value

/* Đổi tên bộ lọc (chỉ người tạo); Team Lead bật / tắt chia sẻ. */
const editing = ref<SavedFilter | null>(null)
const editName = ref('')
const editShared = ref(false)
const editOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
function startEdit(s: SavedFilter) {
  editing.value = s
  editName.value = s.name
  editShared.value = s.shared
}
const updateM = useMutation({
  mutationFn: () => updateFilter(editing.value!.id, { name: editName.value.trim(), ...(isLead.value ? { shared: editShared.value } : {}) }),
  onSuccess: (f) => {
    store.toast(`Đã lưu bộ lọc "${f.name}"`)
    editing.value = null
    qc.invalidateQueries({ queryKey: ['filters'] })
  },
  onError: (e: Error) => store.toast(e.message, 'error'),
})

function clearAll() {
  text.value = ''
  const keep = typeof route.query.task === 'string' ? { task: route.query.task } : {}
  router.replace({ query: keep })
}

function open(t: TaskRow) {
  router.push({ query: { ...route.query, task: t.id } })
}
function goPage(p: number) {
  setFilters({ page: p }, true)
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

const quickOptions = computed(() => QUICK.filter(([k]) => isLead.value || !LEAD_ONLY_QUICK.includes(k)))
const opt = computed(() => ({
  status: STATUSES.map((s) => ({ value: s.code, label: s.name })),
  type: TASK_TYPES.map(([v, l]) => ({ value: v, label: l })),
  module: TASK_MODULES.map((m) => ({ value: m, label: m })),
  unit: UNITS.map((u) => ({ value: u.code, label: u.short })),
  priority: PRIORITIES.map(([v, l]) => ({ value: v, label: l })),
  assignee: [{ value: 'none', label: 'Chưa giao' }, ...people.rows.filter((p) => p.role === 'DEV').map((p) => ({ value: p.id, label: p.name || p.email }))],
  reporter: people.rows.filter((p) => p.role !== 'DEV' || p.status === 'ACTIVE').map((p) => ({ value: p.id, label: p.name || p.email })),
}))
</script>

<template>
  <div class="mx-auto max-w-[1600px] space-y-4 px-4 py-6 sm:px-6">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="text-xl font-semibold">Danh sách task</h1>
      <span class="text-muted">{{ isPending ? 'Đang tải…' : `${total.toLocaleString('vi-VN')} task` }}</span>
      <Loader2 v-if="isFetching && !isPending" class="size-4 animate-spin text-muted" />
      <div class="ml-auto flex items-center gap-2">
        <UiButton size="sm" variant="primary" @click="router.push('/tasks/moi')"><Plus />Tạo yêu cầu</UiButton>
        <UiButton size="sm" :disabled="exporting" title="Xuất mọi task đúng bộ lọc đang xem, các cột đang hiện kèm nội dung và giờ từng bước" @click="exportExcel"><Loader2 v-if="exporting" class="animate-spin" /><Download v-else />Xuất Excel</UiButton>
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
      <span v-for="s in saved.data.value ?? []" :key="s.id" class="group inline-flex items-center">
        <button
          class="h-7 rounded-md px-2.5 text-[13px] font-medium"
          :class="activeSaved === s.id ? 'bg-brand-600 text-white' : 'bg-surface-2 hover:bg-brand-50 dark:hover:bg-brand-900'"
          @click="applySaved(s)"
        >
          {{ s.name }}<span v-if="s.shared" class="ml-1 opacity-70">· chung</span>
        </button>
        <button v-if="s.owner === auth.profile?.id" class="ml-0.5 inline-flex rounded p-1 text-muted opacity-60 hover:text-ink hover:opacity-100" :title="`Đổi tên bộ lọc ${s.name}`" :aria-label="`Đổi tên bộ lọc ${s.name}`" @click="startEdit(s)"><Pencil class="size-3.5" /></button>
        <button v-if="canDelSaved(s)" class="inline-flex rounded p-1 text-muted opacity-60 hover:text-red-600 hover:opacity-100" :title="`Xóa bộ lọc ${s.name}`" :aria-label="`Xóa bộ lọc ${s.name}`" @click="delSaved(s)"><Trash2 class="size-3.5" /></button>
      </span>
      <span v-if="!saved.data.value?.length && !hasFilter(filters)" class="text-[13px] text-muted">Chọn bộ lọc rồi bấm "Lưu bộ lọc này" để dùng lại lần sau.</span>
      <PopoverRoot v-if="hasFilter(filters)" v-model:open="saveOpen">
        <PopoverTrigger class="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[13px] text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900"><BookmarkPlus class="size-4" />Lưu bộ lọc này</PopoverTrigger>
        <PopoverPortal>
          <PopoverContent :side-offset="6" class="card z-50 w-64 space-y-2 p-3 shadow-xl">
            <input v-model="saveName" class="input" maxlength="60" placeholder="Tên bộ lọc" @keydown.enter="saveName.trim() && createM.mutate()" />
            <label v-if="isLead" class="flex items-center gap-2 text-[13px]"><input v-model="saveShared" type="checkbox" class="accent-brand-600" />Chia sẻ cho cả nhóm</label>
            <UiButton size="sm" variant="primary" class="w-full" :disabled="!saveName.trim() || createM.isPending.value" @click="createM.mutate()">Lưu</UiButton>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
      <UiModal v-model:open="editOpen" title="Sửa bộ lọc" width="max-w-sm">
        <div class="space-y-3 px-5 py-4">
          <label class="block text-[13px]">Tên bộ lọc<input v-model="editName" class="input mt-1" maxlength="60" @keydown.enter="editName.trim() && updateM.mutate()" /></label>
          <label v-if="isLead" class="flex items-center gap-2 text-[13px]"><input v-model="editShared" type="checkbox" class="accent-brand-600" />Chia sẻ cho cả nhóm</label>
        </div>
        <template #footer><UiButton @click="editing = null">Hủy</UiButton><UiButton variant="primary" :disabled="!editName.trim() || updateM.isPending.value" @click="updateM.mutate()">Lưu</UiButton></template>
      </UiModal>
    </div>

    <!-- Lọc nhanh -->
    <div class="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scroll-thin">
      <button
        v-for="[k, l] in quickOptions"
        :key="k"
        class="h-7 shrink-0 rounded-full border px-3 text-[13px] whitespace-nowrap"
        :class="filters.quick === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-surface hover:bg-surface-2'"
        @click="setFilters({ quick: filters.quick === k ? '' : k })"
      >
        {{ l }}
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <div class="relative w-full sm:w-80">
        <Search class="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
        <input v-model="text" class="input h-8 pl-8" placeholder="Tìm mã, tiêu đề, nội dung, RPT (không cần dấu)" />
      </div>
      <FilterChip :model-value="filters.lists.status" label="Trạng thái" :options="opt.status" @update:model-value="setList('status', $event)" />
      <FilterChip :model-value="filters.lists.type" label="Loại" :options="opt.type" @update:model-value="setList('type', $event)" />
      <FilterChip :model-value="filters.lists.unit" label="Đơn vị" :options="opt.unit" @update:model-value="setList('unit', $event)" />
      <FilterChip :model-value="filters.lists.module" label="Phân hệ" :options="opt.module" @update:model-value="setList('module', $event)" />
      <FilterChip :model-value="filters.lists.priority" label="Ưu tiên" :options="opt.priority" @update:model-value="setList('priority', $event)" />
      <FilterChip :model-value="filters.lists.assignee" label="DEV" :options="opt.assignee" @update:model-value="setList('assignee', $event)" />
      <FilterChip :model-value="filters.lists.reporter" label="Người tạo" :options="opt.reporter" @update:model-value="setList('reporter', $event)" />
      <PopoverRoot>
        <PopoverTrigger
          class="inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] whitespace-nowrap"
          :class="filters.from || filters.to ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-900 dark:text-brand-100' : 'border-line bg-surface hover:bg-surface-2'"
        >
          Ngày tạo<template v-if="filters.from || filters.to">: <b class="font-medium">{{ filters.from ? fmtDate(filters.from) : '…' }} – {{ filters.to ? fmtDate(filters.to) : '…' }}</b></template>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent :side-offset="6" class="card z-50 w-64 space-y-2 p-3 shadow-xl">
            <label class="block text-[13px]">Từ ngày<input type="date" class="input mt-1" :value="filters.from" @change="setFilters({ from: ($event.target as HTMLInputElement).value })" /></label>
            <label class="block text-[13px]">Đến ngày<input type="date" class="input mt-1" :value="filters.to" @change="setFilters({ to: ($event.target as HTMLInputElement).value })" /></label>
            <button v-if="filters.from || filters.to" class="text-[13px] text-muted hover:text-ink" @click="setFilters({ from: '', to: '' })">Bỏ lọc ngày</button>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
      <select class="input h-8 w-auto rounded-full py-0 text-[13px]" :value="filters.sort" aria-label="Sắp xếp" @change="setFilters({ sort: ($event.target as HTMLSelectElement).value as ListFilters['sort'] })">
        <option v-for="[k, l] in SORTS" :key="k" :value="k">{{ l }}</option>
      </select>
      <button v-if="hasFilter(filters)" class="inline-flex h-8 items-center gap-1 px-2 text-[13px] text-muted hover:text-ink" @click="clearAll"><X class="size-3.5" />Xóa lọc</button>
    </div>

    <div v-if="error" class="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
      <AlertCircle class="size-4 shrink-0" />{{ error.message }}
      <button class="ml-auto font-medium underline" @click="refetch()">Thử lại</button>
    </div>

    <!-- Bảng (máy tính) -->
    <div class="card hidden overflow-x-auto md:block" :class="isFetching && !isPending && 'opacity-70 transition-opacity'">
      <table class="w-full text-[13px]">
        <thead class="border-b border-line bg-surface-2/60 text-left text-xs text-muted">
          <tr>
            <th class="px-3 py-2.5 font-medium">Mã</th>
            <th class="px-3 py-2.5 font-medium">Tiêu đề</th>
            <template v-for="[k, l] in COLS" :key="k">
              <th v-if="show(k)" class="px-3 py-2.5 font-medium whitespace-nowrap">{{ l }}</th>
            </template>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <template v-if="isPending">
            <tr v-for="i in 8" :key="i"><td :colspan="2 + cols.length" class="px-3 py-3"><div class="h-4 animate-pulse rounded bg-surface-2"></div></td></tr>
          </template>
          <tr
            v-for="t in rows"
            :key="t.id"
            class="cursor-pointer hover:bg-surface-2"
            :class="route.query.task === t.id && 'bg-brand-50 dark:bg-brand-900/60'"
            @click="open(t)"
          >
            <td class="px-3 py-2.5 font-mono text-xs font-semibold whitespace-nowrap text-brand-700 dark:text-brand-300">{{ t.id }}</td>
            <td class="max-w-[440px] min-w-[260px] px-3 py-2.5">
              <div class="flex items-center gap-1.5">
                <Flame v-if="t.alert" class="size-3.5 shrink-0 text-orange-600" :title="t.alert" />
                <span class="truncate font-medium">{{ t.title }}</span>
                <span v-if="t.is_test" class="shrink-0 rounded bg-surface-2 px-1.5 text-[10px] font-medium text-muted" title="Dữ liệu test, sẽ xóa trước khi chạy chính thức">Dữ liệu test</span>
              </div>
            </td>
            <td v-if="show('status')" class="px-3 py-2.5"><StatusBadge :status="t.status" size="sm" /></td>
            <td v-if="show('type')" class="px-3 py-2.5 whitespace-nowrap">{{ TYPE_LABEL[t.type] ?? t.type }}</td>
            <td v-if="show('module')" class="px-3 py-2.5 whitespace-nowrap">{{ t.module ?? '—' }}</td>
            <td v-if="show('unit')" class="px-3 py-2.5 whitespace-nowrap">{{ UNIT_BY_CODE[t.unit_codes[0]]?.short ?? '—' }}<span v-if="t.unit_codes.length > 1" class="text-muted"> +{{ t.unit_codes.length - 1 }}</span></td>
            <td v-if="show('priority')" class="px-3 py-2.5"><PriorityTag :priority="t.priority" /></td>
            <td v-if="show('assignee')" class="px-3 py-2.5"><UserAvatar :id="t.assignee" with-name /></td>
            <td v-if="show('tester')" class="px-3 py-2.5"><UserAvatar :id="t.tester" with-name /></td>
            <td v-if="show('reporter')" class="px-3 py-2.5"><UserAvatar :id="t.reporter" with-name /></td>
            <td v-if="show('due')" class="px-3 py-2.5 whitespace-nowrap" :class="isOverdue(t) ? 'font-semibold text-red-700 dark:text-red-400' : isDueSoon(t) ? 'text-amber-700 dark:text-amber-400' : ''">{{ fmtDate(t.due_date) }}</td>
            <td v-if="show('created')" class="px-3 py-2.5 whitespace-nowrap text-muted">{{ fmtDate(t.created_at) }}</td>
            <td v-if="show('updated')" class="px-3 py-2.5 whitespace-nowrap text-muted">{{ timeAgo(t.updated_at) }}</td>
          </tr>
          <tr v-if="!isPending && !rows.length">
            <td :colspan="2 + cols.length" class="px-3 py-14 text-center text-muted">
              {{ hasFilter(filters) ? 'Không có task phù hợp bộ lọc.' : 'Chưa có task nào. Bấm "Tạo yêu cầu" để tạo task đầu tiên.' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Thẻ (điện thoại) -->
    <div class="space-y-2 md:hidden">
      <div v-if="isPending" class="card h-24 animate-pulse"></div>
      <button v-for="t in rows" :key="t.id" class="card block w-full p-3.5 text-left" @click="open(t)">
        <div class="flex items-center gap-2">
          <span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
          <StatusBadge :status="t.status" size="sm" />
          <PriorityTag :priority="t.priority" icon-only class="ml-auto" />
        </div>
        <div class="mt-1.5 font-medium">{{ t.title }}</div>
        <div class="mt-2 flex items-center gap-2 text-xs text-muted">
          <span class="truncate">{{ t.unit_codes.map((u) => UNIT_BY_CODE[u]?.short ?? u).join(', ') }}</span>
          <span v-if="t.due_date" class="shrink-0" :class="isOverdue(t) && 'font-semibold text-red-700'">· Hạn {{ fmtDate(t.due_date) }}</span>
          <UserAvatar :id="t.assignee" size="xs" class="ml-auto" />
        </div>
      </button>
      <p v-if="!isPending && !rows.length" class="py-10 text-center text-muted">Không có task phù hợp.</p>
    </div>

    <div class="flex items-center justify-between text-[13px] text-muted">
      <span>Trang {{ page }}/{{ pages }} · {{ PAGE_SIZE }} dòng mỗi trang</span>
      <div class="flex gap-1">
        <UiButton size="icon" :disabled="page <= 1" aria-label="Trang trước" @click="goPage(page - 1)"><ChevronLeft /></UiButton>
        <UiButton size="icon" :disabled="page >= pages" aria-label="Trang sau" @click="goPage(page + 1)"><ChevronRight /></UiButton>
      </div>
    </div>
  </div>
</template>
