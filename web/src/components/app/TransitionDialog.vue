<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import { ArrowRight, Loader2 } from 'lucide-vue-next'
import UiModal from '@/components/ui/UiModal.vue'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { PRIORITIES, SLA_DAYS, type Priority } from '@/lib/domain'
import { addWorkDays } from '@/lib/worktime'
import { fmtDate } from '@/lib/format'
import { usePeople } from '@/stores/people'
import { useWorkflow } from '@/stores/workflow'

/** Hộp thoại chuyển bước: lý do (bước bắt buộc), DEV / ưu tiên / hạn khi duyệt, RPT + đường dẫn khi DEV xong. */
const wf = useWorkflow()
const people = usePeople()
const open = computed({
  get: () => wf.pending !== null,
  set: (v) => {
    if (!v && !wf.busy) wf.pending = null
  },
})
const task = computed(() => wf.pending?.task)
const action = computed(() => wf.pending?.action)
const has = (f: string) => action.value?.fields.includes(f as never) ?? false

const form = reactive({ comment: '', assignee: '', priority: 'MEDIUM' as Priority, due_date: '', rpt_code: '', menu_path: '' })
watch(
  () => wf.pending,
  (p) => {
    if (!p) return
    people.load()
    Object.assign(form, {
      comment: '',
      assignee: p.task.assignee ?? '',
      priority: p.task.priority,
      due_date: p.task.due_date ?? '',
      rpt_code: p.task.rpt_code ?? '',
      menu_path: p.task.menu_path ?? '',
    })
  },
)

/** Hạn để trống: máy chủ tự tính theo SLA của mức ưu tiên (số ngày làm việc). */
const slaDue = computed(() => addWorkDays(new Date(), SLA_DAYS[form.priority]))
const commentOk = computed(() => !action.value?.require_comment || form.comment.trim().length >= 5)
const missing = computed(() => {
  const m: string[] = []
  if (has('assignee') && !form.assignee) m.push('DEV thực hiện')
  if (has('rpt_code') && !form.rpt_code.trim()) m.push('Tên report / RPT')
  if (has('menu_path') && !form.menu_path.trim()) m.push('Đường dẫn chức năng')
  if (!commentOk.value) m.push('lý do (ít nhất 5 ký tự)')
  return m
})

function submit() {
  if (missing.value.length || wf.busy) return
  wf.submit({ ...form, due_date: form.due_date || null })
}
</script>

<template>
  <UiModal v-model:open="open" :title="action?.label" :description="task ? `${task.id} · ${task.title}` : ''">
    <form v-if="task && action" id="transition-form" class="space-y-4 px-5 py-4" @submit.prevent="submit">
      <div class="flex items-center gap-2">
        <StatusBadge :status="task.status" />
        <ArrowRight class="size-4 text-muted" />
        <StatusBadge :status="action.to" />
      </div>

      <div v-if="has('assignee') || has('priority')" class="grid gap-3 sm:grid-cols-2">
        <label v-if="has('assignee')">
          <span class="field-label">DEV thực hiện <span class="text-red-600">*</span></span>
          <select v-model="form.assignee" class="input" required>
            <option value="" disabled>Chọn DEV…</option>
            <option v-for="p in people.active('DEV')" :key="p.id" :value="p.id">{{ p.name || p.email }}</option>
          </select>
        </label>
        <label v-if="has('priority')">
          <span class="field-label">Ưu tiên</span>
          <select v-model="form.priority" class="input">
            <option v-for="[code, label] in PRIORITIES" :key="code" :value="code">{{ label }}</option>
          </select>
        </label>
      </div>
      <label v-if="has('due_date')" class="block">
        <span class="field-label">Hạn hoàn thành</span>
        <input v-model="form.due_date" type="date" class="input" />
        <span v-if="!form.due_date" class="mt-1 block text-xs text-muted">
          Để trống: tự tính {{ SLA_DAYS[form.priority] }} ngày làm việc theo mức ưu tiên → <b class="text-ink">{{ fmtDate(slaDue) }}</b>
        </span>
      </label>
      <p v-if="has('assignee')" class="text-xs text-muted">BA test mặc định là người tạo yêu cầu.</p>

      <template v-if="has('rpt_code') || has('menu_path')">
        <label v-if="has('rpt_code')" class="block">
          <span class="field-label">Tên report / RPT code <span class="text-red-600">*</span></span>
          <input v-model="form.rpt_code" class="input font-mono" maxlength="300" placeholder="VD: RPT_PHIEU_LINH_THUOC" />
        </label>
        <label v-if="has('menu_path')" class="block">
          <span class="field-label">Đường dẫn chức năng trên HIS <span class="text-red-600">*</span></span>
          <input v-model="form.menu_path" class="input" maxlength="500" placeholder="VD: Nội trú > Phiếu lĩnh > In" />
        </label>
        <p class="text-xs text-muted">BA dựa vào 2 thông tin này để test trên site chính.</p>
      </template>

      <label class="block">
        <span class="field-label">
          {{ action.require_comment ? 'Lý do' : 'Ghi chú (không bắt buộc)' }}
          <span v-if="action.require_comment" class="text-red-600">*</span>
        </span>
        <textarea
          v-model="form.comment"
          rows="3"
          maxlength="5000"
          class="input"
          :placeholder="action.require_comment ? 'Ghi rõ cần sửa / bổ sung gì để người nhận làm tiếp được…' : 'Ghi chú lưu vào bình luận của task'"
        ></textarea>
      </label>
      <p v-if="missing.length" class="text-xs text-muted">Còn thiếu: {{ missing.join(', ') }}.</p>
    </form>
    <template #footer>
      <UiButton :disabled="wf.busy" @click="open = false">Hủy</UiButton>
      <UiButton type="submit" form="transition-form" :variant="action?.danger ? 'danger' : 'primary'" :disabled="missing.length > 0 || wf.busy">
        <Loader2 v-if="wf.busy" class="animate-spin" />{{ action?.label }}
      </UiButton>
    </template>
  </UiModal>
</template>
