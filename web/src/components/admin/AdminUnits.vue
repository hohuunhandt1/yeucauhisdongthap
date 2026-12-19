<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { Pencil, Plus, Search, Trash2 } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import { deleteUnit, loadUnits, saveUnit, type UnitRow } from '@/api/admin'
import { normalize } from '@/lib/domain'
import { useUi } from '@/stores/ui'

/** Quản trị đơn vị: thêm / sửa / ngừng dùng; xóa hẳn chỉ khi chưa có task nào dùng. */
const ui = useUi()
const qc = useQueryClient()
const q = useQuery({ queryKey: ['admin-units'], queryFn: loadUnits, staleTime: 60_000 })
const filter = ref('')
const showInactive = ref(false)
const rows = computed(() =>
  (q.data.value ?? []).filter((u) => (showInactive.value || u.active)
    && (!filter.value || normalize(`${u.code} ${u.full_name} ${u.short_name} ${u.aliases.join(' ')}`).includes(normalize(filter.value)))),
)
const inactiveCount = computed(() => (q.data.value ?? []).filter((u) => !u.active).length)

const open = ref(false)
const busy = ref(false)
const form = reactive({ is_new: true, code: '', full_name: '', short_name: '', aliases: '', area: '', active: true })
function edit(u?: UnitRow) {
  Object.assign(form, u
    ? { is_new: false, code: u.code, full_name: u.full_name, short_name: u.short_name, aliases: u.aliases.join('; '), area: u.area ?? '', active: u.active }
    : { is_new: true, code: '', full_name: '', short_name: '', aliases: '', area: '', active: true })
  open.value = true
}
async function refresh() {
  await qc.invalidateQueries({ queryKey: ['admin-units'] })
}
async function save() {
  busy.value = true
  try {
    await saveUnit({ ...form, code: form.code.trim().toUpperCase(), aliases: form.aliases.split(/[;\n]/).map((x) => x.trim()).filter(Boolean) })
    ui.toast(form.is_new ? 'Đã thêm đơn vị' : 'Đã lưu đơn vị')
    open.value = false
    await refresh()
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    busy.value = false
  }
}
async function remove(u: UnitRow) {
  if (!confirm(`Xóa hẳn đơn vị ${u.short_name} (${u.code})? Chỉ xóa được khi chưa có task nào dùng; nếu đã có task, hãy chọn "Ngừng dùng".`)) return
  try {
    await deleteUnit(u.code)
    ui.toast('Đã xóa đơn vị')
    await refresh()
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  }
}
</script>

<template>
  <section class="card overflow-hidden">
    <div class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3.5">
      <h2 class="mr-2 font-semibold">Đơn vị ({{ rows.length }})</h2>
      <label class="relative"><Search class="absolute top-2 left-2.5 size-4 text-muted" /><input v-model="filter" class="input h-8 w-52 pl-8" placeholder="Tìm mã, tên, bí danh…" /></label>
      <label v-if="inactiveCount" class="flex items-center gap-1.5 text-[13px] text-muted"><input v-model="showInactive" type="checkbox" class="accent-brand-600" />Hiện {{ inactiveCount }} đơn vị ngừng dùng</label>
      <UiButton size="sm" variant="primary" class="ml-auto" @click="edit()"><Plus />Thêm</UiButton>
    </div>
    <div class="max-h-[65vh] overflow-auto">
      <table class="w-full text-[13px]">
        <thead class="sticky top-0 bg-surface-2 text-left text-xs text-muted"><tr><th class="px-5 py-2.5 font-medium">Mã</th><th class="px-3 font-medium">Tên đầy đủ</th><th class="px-3 font-medium">Tên ngắn</th><th class="px-3 font-medium">Cách viết khác (bí danh)</th><th class="w-20 px-3"></th></tr></thead>
        <tbody class="divide-y divide-line">
          <tr v-for="u in rows" :key="u.code" :class="!u.active && 'text-muted'">
            <td class="px-5 py-2 font-mono text-xs">{{ u.code }}</td>
            <td class="px-3">{{ u.full_name }}<span v-if="!u.active" class="ml-2 rounded bg-surface-2 px-1.5 py-0.5 text-[11px]">Ngừng dùng</span></td>
            <td class="px-3">{{ u.short_name }}</td>
            <td class="px-3 text-muted">{{ u.aliases.join('; ') || '—' }}</td>
            <td class="px-3 text-right whitespace-nowrap">
              <UiButton size="icon" variant="ghost" :title="`Sửa ${u.short_name}`" @click="edit(u)"><Pencil /></UiButton>
              <UiButton size="icon" variant="ghost" :title="`Xóa ${u.short_name}`" @click="remove(u)"><Trash2 /></UiButton>
            </td>
          </tr>
          <tr v-if="!rows.length"><td colspan="5" class="px-5 py-8 text-center text-muted">{{ q.isPending.value ? 'Đang tải…' : 'Không có đơn vị phù hợp.' }}</td></tr>
        </tbody>
      </table>
    </div>
    <UiModal v-model:open="open" :title="form.is_new ? 'Thêm đơn vị' : `Sửa đơn vị ${form.code}`" description="Bí danh là các cách viết khác của tên đơn vị (dùng khi tìm kiếm và khi nhập dữ liệu từ Excel).">
      <form id="unit-form" class="grid gap-3 px-5 py-4" @submit.prevent="save">
        <label><span class="field-label">Mã</span><input v-model="form.code" class="input font-mono uppercase" :disabled="!form.is_new" maxlength="20" placeholder="VD: TTYT_CL3" required /></label>
        <label><span class="field-label">Tên đầy đủ</span><input v-model="form.full_name" class="input" maxlength="200" required /></label>
        <label><span class="field-label">Tên ngắn (hiện trên danh sách)</span><input v-model="form.short_name" class="input" maxlength="60" placeholder="Để trống = tên đầy đủ" /></label>
        <label><span class="field-label">Bí danh (cách nhau bằng dấu ;)</span><textarea v-model="form.aliases" rows="2" class="input" /></label>
        <label v-if="!form.is_new" class="flex items-center gap-2 text-[13px]"><input v-model="form.active" type="checkbox" class="accent-brand-600" />Đang dùng (bỏ chọn = ngừng dùng: không chọn được khi tạo task mới, task cũ vẫn giữ)</label>
      </form>
      <template #footer><UiButton @click="open = false">Hủy</UiButton><UiButton type="submit" form="unit-form" variant="primary" :disabled="busy">{{ busy ? 'Đang lưu…' : 'Lưu' }}</UiButton></template>
    </UiModal>
  </section>
</template>
