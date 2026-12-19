<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useQueryClient } from '@tanstack/vue-query'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import { FEEDBACK_KINDS, addFeedback, type FeedbackKind } from '@/api/admin'
import { useUi } from '@/stores/ui'

/** Góp ý / báo lỗi: tự kèm trang đang xem và task đang mở (FeedbackService). */
const open = defineModel<boolean>('open', { required: true })
const route = useRoute()
const ui = useUi()
const qc = useQueryClient()
const taskId = computed(() => (typeof route.query.task === 'string' ? route.query.task : typeof route.params.id === 'string' ? route.params.id : ''))
const form = reactive({ kind: 'BUG' as FeedbackKind, body: '', withTask: true })
const busy = ref(false)
watch(open, (v) => { if (v) Object.assign(form, { kind: 'BUG', body: '', withTask: true }) })
const PLACEHOLDER: Record<FeedbackKind, string> = {
  BUG: 'Bạn đã làm gì, mong đợi gì, và thấy lỗi gì? (VD: bấm Lưu ở form tạo yêu cầu thì báo lỗi …)',
  IDEA: 'Bạn muốn web có thêm hoặc sửa điều gì?',
  QUESTION: 'Bạn cần hỏi cách dùng chức năng nào?',
}
async function send() {
  if (form.body.trim().length < 5) return ui.toast('Hãy mô tả rõ hơn (ít nhất 5 ký tự)', 'error')
  busy.value = true
  try {
    const id = await addFeedback({
      kind: form.kind,
      body: form.body.trim(),
      page: route.fullPath,
      task_id: form.withTask && taskId.value ? taskId.value : null,
      client_info: `${navigator.userAgent} · ${window.innerWidth}x${window.innerHeight}`,
    })
    ui.toast(`Đã gửi #${id}. Team Lead sẽ trả lời ở trang Góp ý, bạn sẽ nhận thông báo.`)
    open.value = false
    qc.invalidateQueries({ queryKey: ['feedback'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <UiModal v-model:open="open" title="Góp ý / báo lỗi" description="Gửi tới Team Lead. Đừng ghi thông tin bệnh nhân (họ tên, mã bệnh nhân…) vào nội dung.">
    <form id="feedback-form" class="space-y-3 px-5 py-4" @submit.prevent="send">
      <div class="flex gap-1 rounded-lg border border-line p-0.5 text-[13px]">
        <button v-for="[k, l] in FEEDBACK_KINDS" :key="k" type="button" class="flex-1 rounded-md px-3 py-1.5 font-medium" :class="form.kind === k ? 'bg-brand-600 text-white' : 'text-muted hover:text-ink'" @click="form.kind = k">{{ l }}</button>
      </div>
      <textarea v-model="form.body" rows="5" maxlength="5000" class="input" :placeholder="PLACEHOLDER[form.kind]" autofocus />
      <div class="space-y-1 text-xs text-muted">
        <div>Tự kèm trang đang xem: <span class="font-mono">{{ route.path }}</span></div>
        <label v-if="taskId" class="flex items-center gap-1.5"><input v-model="form.withTask" type="checkbox" class="accent-brand-600" />Kèm task đang mở <span class="font-mono">{{ taskId }}</span></label>
        <div><RouterLink to="/gop-y" class="text-brand-700 hover:underline dark:text-brand-300" @click="open = false">Xem góp ý đã gửi và câu trả lời</RouterLink></div>
      </div>
    </form>
    <template #footer><UiButton @click="open = false">Hủy</UiButton><UiButton type="submit" form="feedback-form" variant="primary" :disabled="busy">{{ busy ? 'Đang gửi…' : 'Gửi' }}</UiButton></template>
  </UiModal>
</template>
