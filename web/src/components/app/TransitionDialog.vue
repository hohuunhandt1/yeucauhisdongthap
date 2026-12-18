<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { SLA_DAYS, PRIORITY_LABEL } from '@/lib/domain'
import { addWorkDays } from '@/lib/worktime'
import { fmtDate } from '@/lib/format'
import { useProto } from '@/stores/proto'

/** Hộp thoại chuyển trạng thái: nhập lý do (bước bắt buộc) hoặc chọn DEV / BA test khi duyệt. */
const store = useProto()
const open = computed({
  get: () => store.pending !== null,
  set: (v) => {
    if (!v) store.pending = null
  },
})
const task = computed(() => (store.pending ? store.taskById(store.pending.taskId) : undefined))
const tr = computed(() => (task.value && store.pending ? store.transitionsFor(task.value).find((x) => x.to === store.pending!.to) : undefined))
const note = ref('')
const assignee = ref('')
const tester = ref('')
const isApprove = computed(() => store.pending?.to === 'TODO')

watch(
  () => store.pending,
  () => {
    note.value = ''
    assignee.value = task.value?.assignee ?? ''
    tester.value = task.value?.tester ?? (store.person(task.value?.reporter)?.role === 'BA' ? task.value!.reporter : '')
  },
)

const due = computed(() => (task.value ? addWorkDays(new Date(), SLA_DAYS[task.value.priority]) : ''))
const valid = computed(() => (tr.value?.requireComment ? note.value.trim().length >= 5 : true) && (!isApprove.value || !!assignee.value))

function submit() {
  if (!store.pending || !valid.value) return
  const ok = store.transition(store.pending.taskId, store.pending.to, {
    note: note.value,
    assignee: assignee.value || undefined,
    tester: tester.value || undefined,
  })
  if (ok) store.pending = null
}
</script>

<template>
  <UiModal v-model:open="open" :title="tr?.label" :description="task ? `${task.id} · ${task.title}` : ''">
    <div v-if="task && tr" class="space-y-4 px-5 py-4">
      <div class="flex items-center gap-2">
        <StatusBadge :status="tr.from" />
        <ArrowRight class="size-4 text-muted" />
        <StatusBadge :status="tr.to" />
      </div>

      <template v-if="isApprove">
        <div class="grid gap-3 sm:grid-cols-2">
          <label>
            <span class="field-label">DEV thực hiện <span class="text-red-600">*</span></span>
            <select v-model="assignee" class="input">
              <option value="" disabled>Chọn DEV…</option>
              <option v-for="p in store.activePeople('DEV')" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </label>
          <label>
            <span class="field-label">BA test</span>
            <select v-model="tester" class="input">
              <option value="">Người tạo yêu cầu</option>
              <option v-for="p in store.activePeople('BA')" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </label>
        </div>
        <p class="rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-muted">
          Ưu tiên <b class="text-ink">{{ PRIORITY_LABEL[task.priority] }}</b> → hạn tự tính
          <b class="text-ink">{{ SLA_DAYS[task.priority] }} ngày làm việc</b>: <b class="text-ink">{{ fmtDate(due) }}</b>
        </p>
      </template>

      <label class="block">
        <span class="field-label">
          {{ tr.requireComment ? 'Lý do' : 'Ghi chú (không bắt buộc)' }}
          <span v-if="tr.requireComment" class="text-red-600">*</span>
        </span>
        <textarea
          v-model="note"
          rows="3"
          class="input"
          :placeholder="tr.requireComment ? 'Ghi rõ cần sửa / bổ sung gì để người nhận làm tiếp được…' : ''"
        ></textarea>
      </label>
    </div>
    <template #footer>
      <UiButton @click="open = false">Hủy</UiButton>
      <UiButton :variant="tr?.requireComment ? 'danger' : 'primary'" :disabled="!valid" @click="submit">{{ tr?.label }}</UiButton>
    </template>
  </UiModal>
</template>
