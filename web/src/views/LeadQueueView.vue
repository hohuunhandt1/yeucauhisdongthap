<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Check, CheckCheck, Eye, Lock, Undo2 } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { TYPE_LABEL, UNIT_BY_CODE } from '@/lib/domain'
import { fmtDate, fmtHours, timeAgo } from '@/lib/format'
import { useProto } from '@/stores/proto'

const store = useProto()
const tab = ref<'approve' | 'confirm' | 'risk'>('approve')
const lists = computed(() => ({
  approve: store.visibleTasks.filter((t) => t.status === 'PENDING_APPROVAL').sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? '')),
  confirm: store.visibleTasks.filter((t) => t.status === 'TEST_OK').sort((a, b) => (a.testOkAt ?? '').localeCompare(b.testOkAt ?? '')),
  risk: store.visibleTasks.filter((t) => t.status === 'TEST_FAIL' || t.status === 'NEED_INFO' || store.isOverdue(t) || store.threshold(t)),
}))
const TABS = [
  ['approve', 'Chờ duyệt'],
  ['confirm', 'Chờ xác nhận hoàn thành'],
  ['risk', 'Bị trả về / quá hạn'],
] as const

const selected = ref<string[]>([])
const allSel = computed(() => lists.value.confirm.length > 0 && lists.value.confirm.every((t) => selected.value.includes(t.id)))
function toggleAll() {
  selected.value = allSel.value ? [] : lists.value.confirm.map((t) => t.id)
}
function bulkConfirm() {
  const n = selected.value.length
  selected.value.forEach((id) => store.transition(id, 'DONE'))
  selected.value = []
  store.toast(`Đã xác nhận hoàn thành ${n} task`)
}
const why = (id: string) => {
  const t = store.taskById(id)!
  if (t.status === 'TEST_FAIL') return `Trả lỗi lần ${t.returnCount}`
  if (t.status === 'NEED_INFO') return 'Chờ người tạo bổ sung'
  if (store.isOverdue(t)) return `Quá hạn ${-(store.daysLeft(t) ?? 0)} ngày`
  return store.threshold(t) ?? ''
}
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-6">
    <div v-if="store.me.role !== 'LEAD'" class="card flex flex-col items-center gap-3 p-12 text-center">
      <Lock class="size-8 text-muted" />
      <p>Trang này chỉ dành cho Team Lead. Bấm <b>Lead</b> ở thanh trên để xem bản mẫu.</p>
    </div>
    <template v-else>
      <h1 class="text-xl font-semibold">Hàng chờ Team Lead</h1>
      <div class="flex gap-1 overflow-x-auto border-b border-line">
        <button
          v-for="[k, l] in TABS"
          :key="k"
          class="-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[13px] font-medium whitespace-nowrap"
          :class="tab === k ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-muted hover:text-ink'"
          @click="tab = k"
        >
          {{ l }}<span class="rounded-full px-2 text-xs" :class="tab === k ? 'bg-brand-600 text-white' : 'bg-surface-2'">{{ lists[k].length }}</span>
        </button>
      </div>

      <!-- Chờ duyệt -->
      <div v-if="tab === 'approve'" class="space-y-3">
        <article v-for="t in lists.approve" :key="t.id" class="card p-4 sm:p-5">
          <div class="flex flex-wrap items-start gap-3">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span class="font-mono font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
                <span>{{ TYPE_LABEL[t.type] }} · {{ t.module }}</span>
                <PriorityTag :priority="t.priority" />
              </div>
              <h3 class="mt-1 font-semibold">{{ t.title }}</h3>
              <p class="mt-1 line-clamp-2 text-[13px] text-muted">{{ t.situation }}</p>
              <div class="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                <UserAvatar :id="t.reporter" size="xs" with-name />
                <span>{{ t.unitCodes.map((u) => UNIT_BY_CODE[u]?.short).join(', ') }}</span>
                <span>gửi {{ timeAgo(t.submittedAt ?? t.createdAt) }}</span>
              </div>
            </div>
            <div class="flex w-full gap-2 sm:w-auto">
              <RouterLink :to="{ query: { task: t.id } }" class="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium hover:bg-surface-2"><Eye class="size-4" />Xem</RouterLink>
              <UiButton variant="danger" class="flex-1 sm:flex-none" @click="store.requestTransition(t.id, 'NEED_INFO')"><Undo2 />Không duyệt</UiButton>
              <UiButton variant="primary" class="flex-1 sm:flex-none" @click="store.requestTransition(t.id, 'TODO')"><Check />Duyệt</UiButton>
            </div>
          </div>
        </article>
        <div v-if="!lists.approve.length" class="card p-12 text-center text-muted">Không còn yêu cầu nào chờ duyệt.</div>
      </div>

      <!-- Chờ xác nhận -->
      <div v-else-if="tab === 'confirm'" class="card overflow-hidden">
        <div class="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
          <label class="flex items-center gap-2 text-[13px]"><input type="checkbox" class="accent-brand-600" :checked="allSel" @change="toggleAll" />Chọn tất cả</label>
          <UiButton size="sm" variant="success" class="ml-auto" :disabled="!selected.length" @click="bulkConfirm"><CheckCheck />Xác nhận hoàn thành ({{ selected.length }})</UiButton>
        </div>
        <div class="divide-y divide-line">
          <div v-for="t in lists.confirm" :key="t.id" class="flex items-center gap-3 px-4 py-3">
            <input v-model="selected" type="checkbox" :value="t.id" class="accent-brand-600" />
            <RouterLink :to="{ query: { task: t.id } }" class="min-w-0 flex-1">
              <div class="flex items-center gap-2"><span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span><span class="truncate font-medium">{{ t.title }}</span></div>
              <div class="mt-1 flex flex-wrap gap-3 text-xs text-muted">
                <span>DEV: {{ store.person(t.assignee)?.name }} · {{ fmtHours(t.devHours) }}</span>
                <span>Test: {{ store.person(t.tester)?.name }} · {{ fmtHours(t.baTestHours) }}</span>
                <span v-if="t.returnCount" class="text-red-700 dark:text-red-400">trả lỗi {{ t.returnCount }} lần</span>
                <span>OK {{ timeAgo(t.testOkAt ?? t.updatedAt) }}</span>
              </div>
            </RouterLink>
            <UiButton size="sm" variant="ghost" class="hidden sm:inline-flex" @click="store.requestTransition(t.id, 'TEST_FAIL')">Trả về DEV</UiButton>
            <UiButton size="sm" variant="success" @click="store.transition(t.id, 'DONE')">Xác nhận</UiButton>
          </div>
          <div v-if="!lists.confirm.length" class="p-12 text-center text-muted">Không có task chờ xác nhận.</div>
        </div>
      </div>

      <!-- Rủi ro -->
      <div v-else class="card divide-y divide-line overflow-hidden">
        <RouterLink v-for="t in lists.risk" :key="t.id" :to="{ query: { task: t.id } }" class="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2"><span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span><span class="truncate font-medium">{{ t.title }}</span></div>
            <div class="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted"><StatusBadge :status="t.status" size="sm" /><span class="font-medium text-red-700 dark:text-red-400">{{ why(t.id) }}</span><span>Hạn {{ fmtDate(t.dueDate) }}</span></div>
          </div>
          <UserAvatar :id="t.assignee ?? t.reporter" with-name class="hidden sm:inline-flex" />
        </RouterLink>
      </div>
    </template>
  </div>
</template>
