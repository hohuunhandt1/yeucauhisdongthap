<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { Plus, Trash2 } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import { deleteHoliday, listHolidays, parseHolidayLines, saveHolidays, type Holiday } from '@/api/admin'
import { fmtDate } from '@/lib/format'
import { useUi } from '@/stores/ui'

/** Ngày lễ: nhập nhanh nhiều dòng, xem theo năm, xóa. Không tính giờ làm việc và hạn vào các ngày này. */
const props = defineProps<{ canEdit: boolean }>()
const ui = useUi()
const qc = useQueryClient()
const q = useQuery({ queryKey: ['holidays'], queryFn: listHolidays, staleTime: 60_000 })
const thisYear = new Date().getFullYear()
const year = ref(thisYear)
const years = computed(() => [...new Set([thisYear, thisYear + 1, ...(q.data.value ?? []).map((h) => +h.date.slice(0, 4))])].sort())
const rows = computed(() => (q.data.value ?? []).filter((h) => +h.date.slice(0, 4) === year.value))
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
const weekday = (d: string) => WD[new Date(`${d}T00:00:00`).getDay()]

const text = ref('')
const busy = ref(false)
const parsed = computed(() => parseHolidayLines(text.value))
async function add() {
  const { items, bad } = parsed.value
  if (bad.length) return ui.toast(`Không đọc được dòng: ${bad[0]}`, 'error')
  if (!items.length) return ui.toast('Hãy nhập ít nhất 1 ngày', 'error')
  busy.value = true
  try {
    const n = await saveHolidays(items)
    ui.toast(`Đã lưu ${n} ngày nghỉ`)
    text.value = ''
    year.value = +items[0].date.slice(0, 4)
    await qc.invalidateQueries({ queryKey: ['holidays'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    busy.value = false
  }
}
async function remove(h: Holiday) {
  if (!confirm(`Xóa ngày nghỉ ${fmtDate(h.date)} – ${h.name}?`)) return
  try {
    await deleteHoliday(h.date)
    ui.toast('Đã xóa ngày nghỉ')
    await qc.invalidateQueries({ queryKey: ['holidays'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  }
}
</script>

<template>
  <section class="card space-y-5 p-6">
    <div>
      <h2 class="font-semibold">Ngày nghỉ lễ</h2>
      <p class="mt-1 text-[13px] text-muted">Không tính giờ làm việc và hạn xử lý vào những ngày này. Áp dụng cho các bước chuyển từ lúc lưu; số giờ đã tính trước đó giữ nguyên.</p>
    </div>
    <div v-if="props.canEdit" class="space-y-2">
      <label><span class="field-label">Thêm nhanh (mỗi dòng 1 ngày hoặc 1 khoảng ngày)</span>
        <textarea v-model="text" rows="4" class="input font-mono text-[13px]" placeholder="01/01/2027 Tết Dương lịch&#10;05/02/2027 - 11/02/2027 Tết Nguyên đán&#10;30/04/2027 Ngày Giải phóng" />
      </label>
      <div class="flex flex-wrap items-center gap-3 text-[13px]">
        <UiButton variant="primary" size="sm" :disabled="busy || !parsed.items.length" @click="add"><Plus />Lưu {{ parsed.items.length || '' }} ngày</UiButton>
        <span v-if="parsed.bad.length" class="text-red-700 dark:text-red-400">Không đọc được {{ parsed.bad.length }} dòng (dạng dd/mm/yyyy Tên)</span>
        <span v-else class="text-muted">Ngày đã có sẽ được đổi tên.</span>
      </div>
    </div>
    <div>
      <div class="mb-2 flex flex-wrap gap-1">
        <button v-for="y in years" :key="y" class="rounded-md px-2.5 py-1 text-[13px]" :class="y === year ? 'bg-brand-600 text-white' : 'text-muted hover:bg-surface-2'" @click="year = y">{{ y }}</button>
      </div>
      <ul class="divide-y divide-line rounded-lg border border-line">
        <li v-for="h in rows" :key="h.date" class="flex items-center gap-4 px-4 py-2 text-[13px]">
          <span class="w-8 text-muted">{{ weekday(h.date) }}</span>
          <span class="w-24 font-medium tabular-nums">{{ fmtDate(h.date) }}</span>
          <span class="flex-1">{{ h.name }}</span>
          <UiButton v-if="props.canEdit" size="icon" variant="ghost" :title="`Xóa ${fmtDate(h.date)}`" @click="remove(h)"><Trash2 /></UiButton>
        </li>
        <li v-if="!rows.length" class="px-4 py-6 text-center text-[13px] text-muted">{{ q.isPending.value ? 'Đang tải…' : `Chưa có ngày nghỉ nào trong năm ${year}.` }}</li>
      </ul>
    </div>
  </section>
</template>
