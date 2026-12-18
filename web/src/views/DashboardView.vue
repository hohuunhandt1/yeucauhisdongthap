<script setup lang="ts">
import { computed, ref } from 'vue'
import { Download, Table2 } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import FilterChip from '@/components/ui/FilterChip.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { STATUSES, TASK_TYPES, UNITS, UNIT_BY_CODE } from '@/lib/domain'
import { fmtHours } from '@/lib/format'
import { useProto } from '@/stores/proto'

const store = useProto()
const units = ref<string[]>([])
const types = ref<string[]>([])
const months = computed(() => {
  const out: { value: string; label: string }[] = []
  const d = new Date()
  for (let i = 0; i < 6; i++) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push({ value: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, label: `Tháng ${m.getMonth() + 1}/${m.getFullYear()}` })
  }
  return out
})
const month = ref<string[]>([])
const showTable = ref(false)

const base = computed(() =>
  store.visibleTasks
    .filter((t) => !units.value.length || t.unitCodes.some((u) => units.value.includes(u)))
    .filter((t) => !types.value.length || types.value.includes(t.type)),
)
const inMonth = (iso: string | null) => !month.value.length || (!!iso && month.value.includes(iso.slice(0, 7)))
const done = computed(() => base.value.filter((t) => t.status === 'DONE' && inMonth(t.confirmedAt)))
const open = computed(() => base.value.filter((t) => t.status !== 'DONE'))
const median = (a: number[]) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0)
const kpis = computed(() => [
  { label: 'Đang mở', value: String(open.value.length), sub: `${open.value.filter((t) => store.isOverdue(t)).length} quá hạn` },
  { label: 'Hoàn thành', value: String(done.value.length), sub: month.value.length ? 'trong tháng đã chọn' : 'tất cả thời gian' },
  { label: 'Giờ DEV trung vị', value: fmtHours(Math.round(median(done.value.map((t) => t.devHours)) * 10) / 10), sub: 'giờ làm việc / task' },
  { label: 'Giờ BA test trung vị', value: fmtHours(Math.round(median(done.value.map((t) => t.baTestHours)) * 10) / 10), sub: 'giờ làm việc / task' },
  { label: 'Đạt ngay lần đầu', value: done.value.length ? `${Math.round((done.value.filter((t) => !t.returnCount).length / done.value.length) * 100)}%` : '—', sub: 'không bị trả lỗi' },
])

const byStatus = computed(() => STATUSES.filter((s) => s.code !== 'DONE').map((s) => ({ code: s.code, label: s.short, n: open.value.filter((t) => t.status === s.code).length })))
const maxStatus = computed(() => Math.max(1, ...byStatus.value.map((x) => x.n)))
const byUnit = computed(() =>
  UNITS.map((u) => ({ label: u.short, n: open.value.filter((t) => t.unitCodes.includes(u.code)).length }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8),
)
const maxUnit = computed(() => Math.max(1, ...byUnit.value.map((x) => x.n)))

/** Theo tháng: số yêu cầu tạo mới và số hoàn thành (2 chuỗi, cùng một trục). */
const monthly = computed(() =>
  [...months.value].reverse().map((m) => ({
    label: m.label.replace('Tháng ', 'T'),
    created: base.value.filter((t) => t.createdAt.startsWith(m.value)).length,
    done: base.value.filter((t) => t.confirmedAt?.startsWith(m.value)).length,
  })),
)
const maxMonthly = computed(() => Math.max(1, ...monthly.value.flatMap((m) => [m.created, m.done])))
const hover = ref<string | null>(null)

const devTable = computed(() =>
  store.activePeople('DEV').map((p) => {
    const mine = done.value.filter((t) => t.assignee === p.id)
    return {
      id: p.id,
      n: mine.length,
      open: open.value.filter((t) => t.assignee === p.id).length,
      avg: avg(mine.map((t) => t.devHours)),
      med: median(mine.map((t) => t.devHours)),
      firstPass: mine.length ? Math.round((mine.filter((t) => !t.returnCount).length / mine.length) * 100) : null,
    }
  }),
)
</script>

<template>
  <div class="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
    <div class="flex flex-wrap items-center gap-2">
      <h1 class="mr-2 text-xl font-semibold">Dashboard</h1>
      <FilterChip v-model="month" label="Tháng" :options="months" />
      <FilterChip v-model="units" label="Đơn vị" :options="UNITS.map((u) => ({ value: u.code, label: u.short }))" />
      <FilterChip v-model="types" label="Loại" :options="TASK_TYPES.map(([v, l]) => ({ value: v, label: l }))" />
      <div class="ml-auto flex gap-2">
        <UiButton size="sm" @click="showTable = !showTable"><Table2 />{{ showTable ? 'Ẩn bảng số' : 'Xem dạng bảng' }}</UiButton>
        <UiButton size="sm" @click="store.toast('Bản mẫu: Tuần 5 xuất báo cáo tháng ra Excel', 'info')"><Download />Xuất Excel</UiButton>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <div v-for="k in kpis" :key="k.label" class="card p-4">
        <div class="text-[13px] text-muted">{{ k.label }}</div>
        <div class="mt-1.5 text-2xl font-bold tabular-nums">{{ k.value }}</div>
        <div class="mt-0.5 text-xs text-muted">{{ k.sub }}</div>
      </div>
    </div>

    <div class="grid gap-5 lg:grid-cols-2">
      <section class="card p-5">
        <h2 class="font-semibold">Task đang mở theo trạng thái</h2>
        <p class="mb-4 text-xs text-muted">Màu theo trạng thái, giống nhãn trong toàn app</p>
        <div class="space-y-2">
          <div v-for="s in byStatus" :key="s.code" class="group grid grid-cols-[110px_1fr_32px] items-center gap-3 text-[13px]" :title="`${s.label}: ${s.n} task`">
            <span class="truncate text-muted">{{ s.label }}</span>
            <div class="h-5 rounded-r bg-surface-2/60">
              <div class="h-full rounded-r transition-all group-hover:brightness-110" :style="{ width: (s.n / maxStatus) * 100 + '%', backgroundColor: `var(--st-${s.code})` }"></div>
            </div>
            <span class="text-right font-medium tabular-nums">{{ s.n }}</span>
          </div>
        </div>
      </section>

      <section class="card p-5">
        <h2 class="font-semibold">Đơn vị có nhiều task đang mở nhất</h2>
        <p class="mb-4 text-xs text-muted">8 đơn vị đứng đầu</p>
        <div class="space-y-2">
          <div v-for="u in byUnit" :key="u.label" class="group grid grid-cols-[130px_1fr_32px] items-center gap-3 text-[13px]" :title="`${u.label}: ${u.n} task`">
            <span class="truncate text-muted">{{ u.label }}</span>
            <div class="h-5 rounded-r bg-surface-2/60"><div class="h-full rounded-r bg-brand-600 transition-all group-hover:bg-brand-500" :style="{ width: (u.n / maxUnit) * 100 + '%' }"></div></div>
            <span class="text-right font-medium tabular-nums">{{ u.n }}</span>
          </div>
        </div>
      </section>

      <section class="card p-5 lg:col-span-2">
        <div class="flex flex-wrap items-center gap-4">
          <h2 class="font-semibold">Yêu cầu mới và hoàn thành theo tháng</h2>
          <div class="ml-auto flex gap-4 text-xs text-muted">
            <span class="inline-flex items-center gap-1.5"><span class="size-2.5 rounded-sm" style="background: var(--viz-1)"></span>Tạo mới</span>
            <span class="inline-flex items-center gap-1.5"><span class="size-2.5 rounded-sm" style="background: var(--viz-2)"></span>Hoàn thành</span>
          </div>
        </div>
        <div class="relative mt-5 flex h-52 items-end gap-3 border-b border-line sm:gap-6">
          <div v-for="m in monthly" :key="m.label" class="relative flex h-full flex-1 items-end justify-center gap-[2px]" @mouseenter="hover = m.label" @mouseleave="hover = null">
            <div class="w-full max-w-7 rounded-t" style="background: var(--viz-1)" :style="{ height: (m.created / maxMonthly) * 100 + '%' }"></div>
            <div class="w-full max-w-7 rounded-t" style="background: var(--viz-2)" :style="{ height: (m.done / maxMonthly) * 100 + '%' }"></div>
            <div v-if="hover === m.label" class="card absolute bottom-full z-10 mb-2 px-3 py-2 text-xs whitespace-nowrap shadow-lg">
              <b>{{ m.label }}</b><br />Tạo mới: <b>{{ m.created }}</b><br />Hoàn thành: <b>{{ m.done }}</b>
            </div>
          </div>
        </div>
        <div class="mt-1.5 flex gap-3 text-center text-xs text-muted sm:gap-6"><span v-for="m in monthly" :key="m.label" class="flex-1">{{ m.label }}</span></div>
        <table v-if="showTable" class="mt-4 w-full text-[13px]">
          <thead class="text-left text-xs text-muted"><tr><th class="py-1">Tháng</th><th>Tạo mới</th><th>Hoàn thành</th></tr></thead>
          <tbody><tr v-for="m in monthly" :key="m.label" class="border-t border-line"><td class="py-1">{{ m.label }}</td><td>{{ m.created }}</td><td>{{ m.done }}</td></tr></tbody>
        </table>
      </section>

      <section class="card overflow-hidden lg:col-span-2">
        <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">Thời gian DEV (task đã hoàn thành)</h2></div>
        <div class="overflow-x-auto">
          <table class="w-full text-[13px]">
            <thead class="bg-surface-2/60 text-left text-xs text-muted">
              <tr><th class="px-5 py-2.5 font-medium">DEV</th><th class="px-3 font-medium">Đang làm</th><th class="px-3 font-medium">Hoàn thành</th><th class="px-3 font-medium">TB giờ</th><th class="px-3 font-medium">Trung vị</th><th class="px-3 font-medium">Đạt lần đầu</th></tr>
            </thead>
            <tbody class="divide-y divide-line">
              <tr v-for="r in devTable" :key="r.id">
                <td class="px-5 py-2.5"><UserAvatar :id="r.id" with-name /></td>
                <td class="px-3 tabular-nums">{{ r.open }}</td>
                <td class="px-3 tabular-nums">{{ r.n }}</td>
                <td class="px-3 tabular-nums">{{ fmtHours(Math.round(r.avg * 10) / 10) }}</td>
                <td class="px-3 tabular-nums">{{ fmtHours(Math.round(r.med * 10) / 10) }}</td>
                <td class="px-3">
                  <span v-if="r.firstPass !== null" class="inline-flex items-center gap-2"><span class="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2"><span class="block h-full bg-emerald-600" :style="{ width: r.firstPass + '%' }"></span></span>{{ r.firstPass }}%</span>
                  <span v-else class="text-muted">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
    <p class="text-xs text-muted">Số liệu là dữ liệu giả của bản mẫu. Đơn vị: {{ units.map((u) => UNIT_BY_CODE[u]?.short).join(', ') || 'tất cả' }}.</p>
  </div>
</template>

