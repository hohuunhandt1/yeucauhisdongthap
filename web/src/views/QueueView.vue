<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import { CheckCheck, Flame, Inbox, Loader2, MessageSquareWarning } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { TYPE_LABEL, UNIT_BY_CODE, type StatusCode } from '@/lib/domain'
import { fmtDate, timeAgo } from '@/lib/format'
import { actionOf } from '@/lib/workflow'
import { searchTasks, type TaskRow } from '@/api/tasks'
import { transitionBulk } from '@/api/workflow'
import { useWorkflow } from '@/stores/workflow'
import { useUi } from '@/stores/ui'

/** Hàng chờ Team Lead: task chờ duyệt và task BA đã test OK chờ xác nhận (xác nhận được nhiều task một lần). */
const route = useRoute()
const router = useRouter()
const wf = useWorkflow()
const ui = useUi()

const TABS = [
  { key: 'duyet', quick: 'myApproval', label: 'Chờ duyệt', status: 'PENDING_APPROVAL' as StatusCode },
  { key: 'xac-nhan', quick: 'myConfirm', label: 'Chờ xác nhận hoàn thành', status: 'TEST_OK' as StatusCode },
] as const
const tab = computed(() => TABS.find((t) => t.key === route.query.tab) ?? TABS[0])
const setTab = (k: string) => router.replace({ query: { ...route.query, tab: k } })

const q = (quick: string) => ({ quick, sort: 'created_asc', page_size: 100 })
const approval = useQuery({ queryKey: ['queue', 'myApproval'], queryFn: () => searchTasks(q('myApproval')), staleTime: 15_000 })
const confirm = useQuery({ queryKey: ['queue', 'myConfirm'], queryFn: () => searchTasks(q('myConfirm')), staleTime: 15_000 })
const current = computed(() => (tab.value.quick === 'myApproval' ? approval : confirm))
const rows = computed(() => current.value.data.value?.items ?? [])
const count = (k: string) => (k === 'myApproval' ? approval.data.value?.total : confirm.data.value?.total) ?? 0

/* Chọn nhiều để xác nhận một lần (chỉ tab Chờ xác nhận). */
const picked = ref<Set<string>>(new Set())
watch([tab, rows], () => (picked.value = new Set([...picked.value].filter((id) => rows.value.some((r) => r.id === id)))))
const allPicked = computed(() => rows.value.length > 0 && rows.value.every((r) => picked.value.has(r.id)))
function togglePick(id: string) {
  const s = new Set(picked.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  picked.value = s
}
const toggleAll = () => (picked.value = allPicked.value ? new Set() : new Set(rows.value.map((r) => r.id)))

const bulkBusy = ref(false)
async function confirmPicked() {
  const items = rows.value.filter((r) => picked.value.has(r.id)).map((r) => ({ id: r.id, version: r.version }))
  if (!items.length || !window.confirm(`Xác nhận hoàn thành ${items.length} task?`)) return
  bulkBusy.value = true
  try {
    const r = await transitionBulk(items, 'DONE')
    if (r.ok.length) ui.toast(`Đã xác nhận hoàn thành ${r.ok.length} task`)
    for (const f of r.failed) ui.toast(`${f.id}: ${f.message}`, 'error')
    picked.value = new Set()
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    bulkBusy.value = false
    wf.refresh()
  }
}

function act(t: TaskRow, to: StatusCode) {
  const a = actionOf(t.status, to)
  if (a) wf.start({ id: t.id, title: t.title, status: t.status, version: t.version, priority: t.priority, assignee: t.assignee, due_date: t.due_date, rpt_code: t.rpt_code, menu_path: t.menu_path }, a)
}
const open = (t: TaskRow) => router.replace({ query: { ...route.query, task: t.id } })
const units = (t: TaskRow) => t.unit_codes.map((u) => UNIT_BY_CODE[u]?.short ?? u).join(', ')
</script>

<template>
  <div class="mx-auto max-w-6xl px-4 py-5 sm:px-6">
    <div class="mb-4 flex flex-wrap items-end gap-3">
      <div>
        <h1 class="text-xl font-semibold">Hàng chờ Team Lead</h1>
        <p class="text-[13px] text-muted">Yêu cầu chờ duyệt và task BA đã test OK chờ xác nhận. Task cũ nhất ở trên.</p>
      </div>
    </div>

    <div class="mb-3 flex gap-1 overflow-x-auto border-b border-line">
      <button
        v-for="t in TABS"
        :key="t.key"
        class="-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-medium"
        :class="tab.key === t.key ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-ink'"
        @click="setTab(t.key)"
      >
        {{ t.label }}
        <span class="rounded-full px-1.5 text-[11px] tabular-nums" :class="count(t.quick) ? 'bg-brand-600 text-white' : 'bg-surface-2'">{{ count(t.quick) }}</span>
      </button>
    </div>

    <div v-if="tab.quick === 'myConfirm' && rows.length" class="mb-3 flex flex-wrap items-center gap-3 text-[13px]">
      <label class="inline-flex items-center gap-2"><input type="checkbox" class="size-4 accent-brand-600" :checked="allPicked" @change="toggleAll" />Chọn tất cả</label>
      <UiButton size="sm" variant="primary" :disabled="!picked.size || bulkBusy" @click="confirmPicked">
        <Loader2 v-if="bulkBusy" class="animate-spin" /><CheckCheck v-else />Xác nhận hoàn thành {{ picked.size ? `(${picked.size})` : '' }}
      </UiButton>
      <span class="text-xs text-muted">Task nào không xác nhận được (ví dụ còn task con đang mở) sẽ báo riêng.</span>
    </div>

    <div v-if="current.isPending.value" class="space-y-2">
      <div v-for="i in 5" :key="i" class="h-20 animate-pulse rounded-xl bg-surface-2"></div>
    </div>
    <p v-else-if="current.error.value" class="rounded-xl border border-line px-4 py-10 text-center text-muted">{{ current.error.value.message }}</p>
    <div v-else-if="!rows.length" class="rounded-xl border border-dashed border-line px-4 py-14 text-center text-muted">
      <Inbox class="mx-auto mb-2 size-8" />
      {{ tab.quick === 'myApproval' ? 'Không có yêu cầu nào chờ duyệt.' : 'Không có task nào chờ xác nhận.' }}
    </div>

    <ul v-else class="space-y-2">
      <li
        v-for="t in rows"
        :key="t.id"
        class="card flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center"
        :class="route.query.task === t.id && 'ring-2 ring-brand-300'"
      >
        <input
          v-if="tab.quick === 'myConfirm'"
          type="checkbox"
          class="size-4 shrink-0 accent-brand-600 max-sm:hidden"
          :checked="picked.has(t.id)"
          :aria-label="`Chọn ${t.id}`"
          @change="togglePick(t.id)"
        />
        <button class="min-w-0 flex-1 text-left" @click="open(t)">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
            <span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
            <PriorityTag :priority="t.priority" />
            <span class="text-muted">{{ TYPE_LABEL[t.type] ?? t.type }}</span>
            <span v-if="units(t)" class="truncate text-muted">· {{ units(t) }}</span>
            <span v-if="t.return_count + t.reopen_count" class="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 text-[11px] font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
              <MessageSquareWarning class="size-3" />trả về {{ t.return_count + t.reopen_count }} lần
            </span>
            <span v-if="t.alert" class="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 dark:text-orange-400"><Flame class="size-3" />{{ t.alert }}</span>
            <span v-if="t.is_test" class="rounded bg-surface-2 px-1.5 text-[10px] font-medium text-muted">Dữ liệu test</span>
          </div>
          <div class="mt-1 truncate font-medium">{{ t.title }}</div>
          <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
            <span class="inline-flex items-center gap-1">Người tạo <UserAvatar :id="t.reporter" size="xs" with-name /></span>
            <span v-if="t.assignee" class="inline-flex items-center gap-1">DEV <UserAvatar :id="t.assignee" size="xs" with-name /></span>
            <span v-if="t.due_date">Hạn {{ fmtDate(t.due_date) }}</span>
            <span>cập nhật {{ timeAgo(t.updated_at) }}</span>
          </div>
        </button>
        <div class="flex shrink-0 flex-wrap gap-2">
          <template v-if="t.status === 'PENDING_APPROVAL'">
            <UiButton size="sm" variant="outline" class="text-red-700 dark:text-red-400" :disabled="wf.busy" @click="act(t, 'NEED_INFO')">Không duyệt</UiButton>
            <UiButton size="sm" variant="primary" :disabled="wf.busy" @click="act(t, 'TODO')">Duyệt</UiButton>
          </template>
          <template v-else-if="t.status === 'TEST_OK'">
            <UiButton size="sm" variant="outline" class="text-red-700 dark:text-red-400" :disabled="wf.busy" @click="act(t, 'TEST_FAIL')">Trả về DEV</UiButton>
            <UiButton size="sm" variant="primary" :disabled="wf.busy" @click="act(t, 'DONE')">Xác nhận</UiButton>
          </template>
        </div>
      </li>
    </ul>
    <p v-if="(current.data.value?.total ?? 0) > rows.length" class="mt-3 text-center text-xs text-muted">
      Đang hiện {{ rows.length }}/{{ current.data.value?.total }} task cũ nhất – xử lý xong sẽ hiện tiếp.
    </p>
  </div>
</template>
