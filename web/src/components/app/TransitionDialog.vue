<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ArrowRight, ImagePlus, Loader2, ShieldAlert, Trash2 } from 'lucide-vue-next'
import { useQuery } from '@tanstack/vue-query'
import UiModal from '@/components/ui/UiModal.vue'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { PRIORITIES, SLA_DAYS, type Priority } from '@/lib/domain'
import { addWorkDays } from '@/lib/worktime'
import { fmtDate } from '@/lib/format'
import { usePeople } from '@/stores/people'
import { useWorkflow } from '@/stores/workflow'
import { useUi } from '@/stores/ui'
import { useUploads } from '@/lib/useUploads'
import { driveStatus } from '@/api/tasks'
import { allowsFiles, linkAttachments } from '@/api/workflow'

/** Hộp thoại chuyển bước: lý do (bước bắt buộc), DEV / ưu tiên / hạn khi duyệt, RPT + đường dẫn khi DEV xong. */
const wf = useWorkflow()
const people = usePeople()
const open = computed({
  get: () => wf.pending !== null,
  set: (v) => {
    if (!v && !wf.busy && !sending.value) wf.pending = null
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
    uploads.dispose()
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

/* ---------- Ảnh / file kết quả test (không bắt buộc) ---------- */
const ui = useUi()
const uploads = useUploads()
const withFiles = computed(() => !!action.value && allowsFiles(action.value))
const drive = useQuery({ queryKey: ['drive-status'], queryFn: driveStatus, staleTime: 60_000, enabled: withFiles })
const canAttach = computed(() => !!drive.data.value?.connected)
const dragOver = ref(false)
const sending = ref(false)
async function addFiles(list: FileList | File[]) {
  if (!canAttach.value) return ui.toast('Team Lead chưa kết nối Google Drive nên chưa đính kèm file được.', 'error')
  const errs = await uploads.add(list)
  errs.forEach((e) => ui.toast(e, 'error'))
}
function onPaste(e: ClipboardEvent) {
  if (!withFiles.value) return
  const imgs = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
  if (imgs.length) {
    e.preventDefault()
    addFiles(imgs)
  }
}
onBeforeUnmount(() => uploads.dispose())
const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** Tải file lên trước (lỗi thì dừng, chưa chuyển bước), chuyển bước, rồi gắn file vào ghi chú của bước đó. */
async function submit() {
  if (missing.value.length || wf.busy || sending.value) return
  const taskId = task.value!.id
  sending.value = true
  try {
    if (uploads.items.value.length) {
      const failed = await uploads.uploadAll(taskId)
      if (failed) return ui.toast(`${failed} file chưa tải lên được – bấm gửi lại để thử lại, hoặc bỏ file đó.`, 'error')
    }
    const ids = uploads.items.value.map((x) => x.id).filter((x): x is number => !!x)
    const comment = form.comment.trim() || (ids.length ? 'Ảnh / file kết quả test đính kèm.' : '')
    const ok = await wf.submit({ ...form, comment, due_date: form.due_date || null })
    if (ok && ids.length) {
      await linkAttachments(taskId, ids).catch((e) => ui.toast((e as Error).message, 'error'))
      wf.refresh()
    }
    if (ok) uploads.dispose()
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <UiModal v-model:open="open" :title="action?.label" :description="task ? `${task.id} · ${task.title}` : ''">
    <form v-if="task && action" id="transition-form" class="space-y-4 px-5 py-4" @submit.prevent="submit" @paste="onPaste">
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
      <div v-if="withFiles">
        <span class="field-label">{{ action.to === 'NEED_INFO' ? 'Ảnh / file minh họa' : 'Ảnh / file kết quả test' }} (không bắt buộc)</span>
        <label
          v-if="canAttach"
          class="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed px-3 py-3 text-[13px] transition"
          :class="dragOver ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/40' : 'border-line text-muted hover:border-brand-300'"
          @dragover.prevent="dragOver = true"
          @dragleave="dragOver = false"
          @drop.prevent="dragOver = false; addFiles($event.dataTransfer?.files ?? [])"
        >
          <ImagePlus class="size-5 shrink-0" />
          <span><b class="text-ink">Chọn file</b>, kéo thả, hoặc <b class="text-ink">dán ảnh Ctrl+V</b> · ảnh, PDF, Word, Excel · tối đa 10 MB</span>
          <input type="file" multiple class="hidden" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt" @change="addFiles(($event.target as HTMLInputElement).files ?? []); ($event.target as HTMLInputElement).value = ''" />
        </label>
        <p v-else class="text-xs text-muted">Team Lead chưa kết nối Google Drive nên chưa đính kèm file được.</p>
        <p v-if="uploads.items.value.length" class="mt-1.5 flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300"><ShieldAlert class="size-3.5 shrink-0" />Che họ tên, mã bệnh nhân, CCCD trên ảnh trước khi gửi.</p>
        <div v-if="uploads.items.value.length" class="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
          <div v-for="f in uploads.items.value" :key="f.key" class="group relative overflow-hidden rounded-lg border border-line">
            <img v-if="f.preview" :src="f.preview" class="h-16 w-full object-cover" alt="" />
            <div v-else class="flex h-16 items-center justify-center bg-surface-2 text-xs text-muted">{{ f.name.split('.').pop()?.toUpperCase() }}</div>
            <div class="truncate px-1.5 py-0.5 text-[11px]" :title="f.name">{{ fmtSize(f.size) }}</div>
            <div v-if="f.state === 'uploading'" class="absolute inset-x-0 bottom-0 h-1 bg-brand-600" :style="{ width: f.pct + '%' }"></div>
            <div v-if="f.state === 'error'" class="px-1.5 pb-1 text-[11px] text-red-600">Lỗi tải lên</div>
            <button v-if="f.state !== 'uploading' && !sending" type="button" class="absolute top-1 right-1 rounded-md bg-black/60 p-1 text-white" aria-label="Bỏ file" @click="uploads.remove(f.key)"><Trash2 class="size-3.5" /></button>
          </div>
        </div>
      </div>
      <p v-if="missing.length" class="text-xs text-muted">Còn thiếu: {{ missing.join(', ') }}.</p>
    </form>
    <template #footer>
      <UiButton :disabled="wf.busy || sending" @click="open = false">Hủy</UiButton>
      <UiButton type="submit" form="transition-form" :variant="action?.danger ? 'danger' : 'primary'" :disabled="missing.length > 0 || wf.busy || sending">
        <Loader2 v-if="wf.busy || sending" class="animate-spin" />{{ action?.label }}
      </UiButton>
    </template>
  </UiModal>
</template>
