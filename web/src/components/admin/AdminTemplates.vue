<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { Pencil, Plus, Trash2 } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import { deleteTemplate, listTemplates, saveTemplate, type TemplateRow } from '@/api/admin'
import { TASK_MODULES, TASK_TYPES, TYPE_LABEL, UNITS, UNIT_BY_CODE, type TaskType } from '@/lib/domain'
import { useUi } from '@/stores/ui'

/** Mẫu phiếu / RPT code: chọn mẫu khi tạo yêu cầu sẽ điền sẵn loại, phân hệ, RPT code, đơn vị. */
const ui = useUi()
const qc = useQueryClient()
const q = useQuery({ queryKey: ['templates'], queryFn: listTemplates, staleTime: 60_000 })
const open = ref(false)
const busy = ref(false)
const form = reactive({ id: null as number | null, name: '', type: '', module: '', rpt_code: '', units_applied: [] as string[], note: '' })
function edit(t?: TemplateRow) {
  Object.assign(form, t
    ? { id: t.id, name: t.name, type: t.type ?? '', module: t.module ?? '', rpt_code: t.rpt_code ?? '', units_applied: [...t.units_applied], note: t.note ?? '' }
    : { id: null, name: '', type: '', module: '', rpt_code: '', units_applied: [], note: '' })
  open.value = true
}
async function save() {
  busy.value = true
  try {
    await saveTemplate({ ...form, id: form.id ?? undefined, type: form.type || null, module: form.module || null })
    ui.toast('Đã lưu mẫu')
    open.value = false
    await qc.invalidateQueries({ queryKey: ['templates'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    busy.value = false
  }
}
async function remove(t: TemplateRow) {
  if (!confirm(`Xóa mẫu "${t.name}"? Task đã tạo từ mẫu không bị ảnh hưởng.`)) return
  try {
    await deleteTemplate(t.id)
    ui.toast('Đã xóa mẫu')
    await qc.invalidateQueries({ queryKey: ['templates'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  }
}
const unitNames = (c: string[]) => c.map((x) => UNIT_BY_CODE[x]?.short ?? x).join(', ')
</script>

<template>
  <section class="card overflow-hidden">
    <div class="flex items-center border-b border-line px-5 py-3.5">
      <div><h2 class="font-semibold">Mẫu phiếu / RPT code ({{ q.data.value?.length ?? 0 }})</h2><p class="text-xs text-muted">Chọn mẫu ở màn hình tạo yêu cầu sẽ điền sẵn loại, phân hệ, RPT code và đơn vị.</p></div>
      <UiButton size="sm" variant="primary" class="ml-auto" @click="edit()"><Plus />Thêm</UiButton>
    </div>
    <div class="max-h-[65vh] overflow-auto">
      <table class="w-full text-[13px]">
        <thead class="sticky top-0 bg-surface-2 text-left text-xs text-muted"><tr><th class="px-5 py-2.5 font-medium">Tên mẫu</th><th class="px-3 font-medium">Loại</th><th class="px-3 font-medium">Phân hệ</th><th class="px-3 font-medium">RPT code</th><th class="px-3 font-medium">Đơn vị</th><th class="w-20 px-3"></th></tr></thead>
        <tbody class="divide-y divide-line">
          <tr v-for="t in q.data.value ?? []" :key="t.id">
            <td class="px-5 py-2"><div class="font-medium">{{ t.name }}</div><div v-if="t.note" class="text-xs text-muted">{{ t.note }}</div></td>
            <td class="px-3">{{ t.type ? TYPE_LABEL[t.type as TaskType] ?? t.type : '—' }}</td>
            <td class="px-3">{{ t.module ?? '—' }}</td>
            <td class="px-3 font-mono text-xs">{{ t.rpt_code ?? '—' }}</td>
            <td class="max-w-56 truncate px-3 text-muted" :title="unitNames(t.units_applied)">{{ unitNames(t.units_applied) || 'Mọi đơn vị' }}</td>
            <td class="px-3 text-right whitespace-nowrap">
              <UiButton size="icon" variant="ghost" :title="`Sửa ${t.name}`" @click="edit(t)"><Pencil /></UiButton>
              <UiButton size="icon" variant="ghost" :title="`Xóa ${t.name}`" @click="remove(t)"><Trash2 /></UiButton>
            </td>
          </tr>
          <tr v-if="!q.data.value?.length"><td colspan="6" class="px-5 py-8 text-center text-muted">{{ q.isPending.value ? 'Đang tải…' : 'Chưa có mẫu nào.' }}</td></tr>
        </tbody>
      </table>
    </div>
    <UiModal v-model:open="open" :title="form.id ? 'Sửa mẫu' : 'Thêm mẫu'" width="max-w-xl">
      <form id="tpl-form" class="grid gap-3 px-5 py-4 sm:grid-cols-2" @submit.prevent="save">
        <label class="sm:col-span-2"><span class="field-label">Tên mẫu</span><input v-model="form.name" class="input" maxlength="200" required placeholder="VD: Phiếu lĩnh thuốc nội trú" /></label>
        <label><span class="field-label">Loại</span><select v-model="form.type" class="input"><option value="">(không chọn)</option><option v-for="[v, l] in TASK_TYPES" :key="v" :value="v">{{ l }}</option></select></label>
        <label><span class="field-label">Phân hệ</span><select v-model="form.module" class="input"><option value="">(không chọn)</option><option v-for="m in TASK_MODULES" :key="m" :value="m">{{ m }}</option></select></label>
        <label class="sm:col-span-2"><span class="field-label">RPT code</span><input v-model="form.rpt_code" class="input font-mono" maxlength="100" /></label>
        <label class="sm:col-span-2"><span class="field-label">Đơn vị áp dụng (giữ Ctrl để chọn nhiều; để trống = mọi đơn vị)</span>
          <select v-model="form.units_applied" multiple class="input h-32"><option v-for="u in UNITS" :key="u.code" :value="u.code">{{ u.short }}</option></select>
        </label>
        <label class="sm:col-span-2"><span class="field-label">Ghi chú</span><input v-model="form.note" class="input" maxlength="1000" /></label>
      </form>
      <template #footer><UiButton @click="open = false">Hủy</UiButton><UiButton type="submit" form="tpl-form" variant="primary" :disabled="busy">{{ busy ? 'Đang lưu…' : 'Lưu' }}</UiButton></template>
    </UiModal>
  </section>
</template>
