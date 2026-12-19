<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import { AlertOctagon, CheckCircle2, Download, Flame, FolderOpen, Info, Loader2, PlusCircle, Printer } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { STATUS_BY_CODE, TASK_TYPES, UNITS, UNIT_BY_CODE } from '@/lib/domain'
import { fmtDate, fmtHours } from '@/lib/format'
import { monthLabel, reportDashboard, reportTime, type Stats } from '@/api/reports'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'
import { useUi } from '@/stores/ui'
import { searchTasks } from '@/api/tasks'
import { baSheet, devSheet, download, overviewSheet, taskSheet, type ExportTask } from '@/lib/excel'

/** Dashboard: Tổng quan (task đang mở, theo người / đơn vị, vượt ngưỡng, quá hạn) và Thời gian xử lý theo tháng. */
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const isDev = computed(() => auth.profile?.role === 'DEV')
const tab = ref(route.query.tab === 'thoi-gian' ? 'thoi-gian' : 'tong-quan')
watch(tab, (v) => router.replace({ query: { ...route.query, tab: v === 'tong-quan' ? undefined : v } }))

/* ---------- Tổng quan ---------- */
const unit = ref('')
const dash = useQuery({
  queryKey: computed(() => ['report-dashboard', unit.value]),
  queryFn: () => reportDashboard({ unit: unit.value || undefined }),
  staleTime: 60_000,
})
const d = computed(() => dash.data.value)
const monthText = computed(() => (d.value ? monthLabel(d.value.month).toLowerCase() : 'tháng này'))
const unitQ = computed(() => (unit.value ? { unit: unit.value } : {}))
const kpis = computed(() => {
  const t = d.value?.totals
  if (!t) return []
  return [
    { label: 'Đang mở', value: t.open, icon: FolderOpen, tone: 'IN_PROGRESS', to: { path: '/tasks', query: { quick: 'open', ...unitQ.value } }, hint: t.legacy ? `${t.legacy} task chuyển từ Excel` : 'Chưa hoàn thành' },
    { label: 'Hoàn thành', value: t.done_month, icon: CheckCircle2, tone: 'DONE', to: { path: '/tasks', query: { status: 'DONE', ...unitQ.value } }, hint: monthText.value },
    { label: 'Tạo mới', value: t.created_month, icon: PlusCircle, tone: 'TODO', to: { path: '/tasks', query: { sort: 'created_desc', ...unitQ.value } }, hint: monthText.value },
    { label: 'Quá hạn', value: t.overdue, icon: AlertOctagon, tone: 'NEED_INFO', to: { path: '/tasks', query: { quick: 'overdue', ...unitQ.value } }, hint: 'Quá hạn hoàn thành' },
    { label: 'Vượt ngưỡng', value: t.alerts, icon: Flame, tone: 'TEST_FAIL', to: { path: '/tasks', query: { quick: 'threshold', ...unitQ.value } }, hint: 'Chưa nhận việc / chưa test quá lâu' },
  ]
})
const byStatus = computed(() => (d.value?.by_status ?? []).map((s) => ({ ...s, label: s.code === 'DONE' ? `Hoàn thành (${monthText.value})` : STATUS_BY_CODE[s.code].short })))
const maxStatus = computed(() => Math.max(1, ...byStatus.value.map((x) => x.count)))
const byUnit = computed(() => (d.value?.by_unit ?? []).filter((u) => u.open).slice(0, 10))
const maxUnit = computed(() => Math.max(1, ...byUnit.value.map((x) => x.open)))
const unitName = (c: string) => UNIT_BY_CODE[c]?.short ?? c
const printPage = () => window.print()

/* ---------- Xuất Excel báo cáo tháng: Tổng quan (hiện tại), DEV, BA + Team Lead, task tạo trong tháng ---------- */
const people = usePeople()
const ui = useUi()
const exporting = ref(false)
async function exportMonth() {
  if (exporting.value) return
  exporting.value = true
  try {
    await people.load()
    const m = month.value
    const name = (id: string | null) => people.displayName(id)
    const [ov, tr] = await Promise.all([
      reportDashboard({ unit: tUnit.value || undefined }),
      reportTime({ month: m || undefined, unit: tUnit.value || undefined, type: tType.value || undefined }),
    ])
    const q: Record<string, unknown> = { export: true, sort: 'created_asc' }
    if (m) {
      const [y, mo] = m.split('-').map(Number)
      q.from = `${m}-01`
      q.to = `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`
    }
    if (tUnit.value) q.unit = [tUnit.value]
    if (tType.value) q.type = [tType.value]
    const tasks = await searchTasks(q)
    const period = m ? monthLabel(m) : 'Tất cả thời gian'
    const list = taskSheet(tasks.items as unknown as ExportTask[], ['status', 'type', 'unit', 'priority', 'reporter', 'assignee', 'tester', 'due', 'created'], name)
    list.sheet = m ? 'Task tạo trong tháng' : 'Tất cả task'
    await download(
      [overviewSheet(ov, `Tổng quan hiện tại (${new Date().toLocaleDateString('vi-VN')})${tUnit.value ? ' – ' + unitName(tUnit.value) : ''}`, name), devSheet(tr, name), ...(isDev.value ? [] : [baSheet(tr, name)]), list],
      `Bao cao ${m || 'tat ca'}${tUnit.value ? ' ' + tUnit.value : ''}`,
    )
    ui.toast(`Đã xuất báo cáo ${period.toLowerCase()}.`)
  } catch (e) {
    ui.toast((e as Error).message || 'Xuất Excel không thành công.', 'error')
  } finally {
    exporting.value = false
  }
}
const openTask = (id: string) => router.push({ query: { ...route.query, task: id } })

/* ---------- Thời gian xử lý ---------- */
const now = new Date()
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const tUnit = ref('')
const tType = ref('')
const time = useQuery({
  queryKey: computed(() => ['report-time', month.value, tUnit.value, tType.value]),
  queryFn: () => reportTime({ month: month.value || undefined, unit: tUnit.value || undefined, type: tType.value || undefined }),
  enabled: computed(() => tab.value === 'thoi-gian'),
  staleTime: 60_000,
})
const r = computed(() => time.data.value)
const monthOptions = computed(() => {
  const set = new Set(r.value?.months ?? [])
  set.add(month.value || '')
  return [...set].filter(Boolean).sort().reverse()
})
const h = (x: number | null | undefined) => (x === null || x === undefined ? '—' : fmtHours(Number(x)))
const statTitle = (s: Stats) => (s.n ? `${s.n} lượt · trung bình ${h(s.avg)} · trung vị ${h(s.median)} · lâu nhất ${h(s.max)}` : 'Chưa có lượt nào')
const pct = (x: number | null) => (x === null ? '—' : `${Number(x).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`)
</script>

<template>
  <div class="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 print:max-w-none print:p-0">
    <div class="flex flex-wrap items-center gap-3">
      <h1 class="mr-2 text-xl font-semibold">Dashboard</h1>
      <div class="flex rounded-lg border border-line p-0.5 text-[13px] print:hidden">
        <button v-for="[k, l] in [['tong-quan', 'Tổng quan'], ['thoi-gian', 'Thời gian xử lý']]" :key="k" class="rounded-md px-3 py-1.5 font-medium" :class="tab === k ? 'bg-brand-600 text-white' : 'text-muted hover:text-ink'" @click="tab = k">{{ l }}</button>
      </div>
      <div class="ml-auto flex gap-2 print:hidden">
        <UiButton size="sm" title="In hoặc lưu PDF (khổ A4 ngang)" @click="printPage"><Printer />In / PDF</UiButton>
        <UiButton size="sm" :disabled="exporting" title="Báo cáo theo tháng / đơn vị / loại đang chọn ở tab Thời gian xử lý: Tổng quan, DEV, BA + Team Lead, task tạo trong tháng" @click="exportMonth"><Loader2 v-if="exporting" class="animate-spin" /><Download v-else />Xuất Excel báo cáo</UiButton>
      </div>
    </div>

    <!-- ================= Tổng quan ================= -->
    <template v-if="tab === 'tong-quan'">
      <div class="flex flex-wrap items-center gap-2 text-[13px]">
        <select v-model="unit" class="input h-8 w-56 print:hidden" aria-label="Lọc theo đơn vị">
          <option value="">Tất cả đơn vị</option>
          <option v-for="u in UNITS" :key="u.code" :value="u.code">{{ u.short }}</option>
        </select>
        <span v-if="isDev" class="text-muted">Số liệu task bạn thực hiện hoặc bạn tạo.</span>
        <Loader2 v-if="dash.isFetching.value" class="size-4 animate-spin text-muted" />
      </div>
      <p v-if="dash.error.value" class="card p-4 text-[13px] text-red-700">{{ (dash.error.value as Error).message }}</p>

      <div v-if="d" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <RouterLink v-for="k in kpis" :key="k.label" :to="k.to" class="card group p-4 transition hover:border-brand-300">
          <div class="flex items-center justify-between text-[13px] text-muted">{{ k.label }}<component :is="k.icon" class="size-4" :style="{ color: `var(--st-${k.tone})` }" /></div>
          <div class="mt-1.5 text-2xl font-bold tabular-nums">{{ k.value.toLocaleString('vi-VN') }}</div>
          <div class="mt-0.5 truncate text-xs text-muted">{{ k.hint }}</div>
        </RouterLink>
      </div>

      <div v-if="d" class="grid gap-5 lg:grid-cols-2">
        <section class="card p-5">
          <h2 class="font-semibold">Task theo trạng thái</h2>
          <p class="mb-4 text-xs text-muted">Bấm một dòng để mở danh sách task ở trạng thái đó</p>
          <div class="space-y-1.5">
            <RouterLink v-for="s in byStatus" :key="s.code" :to="{ path: '/tasks', query: { status: s.code, ...unitQ } }" class="group grid grid-cols-[150px_1fr_44px] items-center gap-3 rounded px-1 py-0.5 text-[13px] hover:bg-surface-2/60" :title="`${s.label}: ${s.count} task`">
              <span class="truncate text-muted group-hover:text-ink">{{ s.label }}</span>
              <span class="h-4"><span class="block h-full rounded-r" :style="{ width: Math.max(s.count ? 1.5 : 0, (s.count / maxStatus) * 100) + '%', backgroundColor: `var(--st-${s.code})` }"></span></span>
              <span class="text-right font-medium tabular-nums">{{ s.count }}</span>
            </RouterLink>
          </div>
        </section>

        <section class="card p-5">
          <h2 class="font-semibold">Đơn vị có nhiều task đang mở nhất</h2>
          <p class="mb-4 text-xs text-muted">10 đơn vị đứng đầu · cột phải: hoàn thành {{ monthText }}</p>
          <div v-if="byUnit.length" class="space-y-1.5">
            <RouterLink v-for="u in byUnit" :key="u.unit" :to="{ path: '/tasks', query: { quick: 'open', unit: u.unit } }" class="group grid grid-cols-[130px_1fr_36px_36px] items-center gap-3 rounded px-1 py-0.5 text-[13px] hover:bg-surface-2/60" :title="`${unitName(u.unit)}: ${u.open} đang mở, ${u.done_month} hoàn thành ${monthText}`">
              <span class="truncate text-muted group-hover:text-ink">{{ unitName(u.unit) }}</span>
              <span class="h-4"><span class="block h-full rounded-r bg-brand-600" :style="{ width: (u.open / maxUnit) * 100 + '%' }"></span></span>
              <span class="text-right font-medium tabular-nums">{{ u.open }}</span>
              <span class="text-right text-muted tabular-nums">{{ u.done_month }}</span>
            </RouterLink>
          </div>
          <p v-else class="py-8 text-center text-[13px] text-muted">Không có task đang mở.</p>
        </section>

        <section class="card overflow-hidden lg:col-span-2">
          <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">Theo DEV</h2><p class="text-xs text-muted">Task đang mở theo bước, hoàn thành {{ monthText }}, vượt ngưỡng nhận việc, quá hạn</p></div>
          <div class="overflow-x-auto">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/60 text-left text-xs text-muted">
                <tr><th class="px-5 py-2.5 font-medium">DEV</th><th class="px-3 text-right font-medium">Chờ nhận</th><th class="px-3 text-right font-medium">Đang làm</th><th class="px-3 text-right font-medium">Đang test</th><th class="px-3 text-right font-medium">Chờ xác nhận</th><th class="px-3 text-right font-medium">Tổng mở</th><th class="px-3 text-right font-medium">Hoàn thành</th><th class="px-3 text-right font-medium">Vượt ngưỡng</th><th class="px-3 pr-5 text-right font-medium">Quá hạn</th></tr>
              </thead>
              <tbody class="divide-y divide-line tabular-nums">
                <tr v-for="x in d.by_dev" :key="x.user" class="cursor-pointer hover:bg-surface-2/40" @click="router.push({ path: '/tasks', query: { quick: 'open', assignee: x.user } })">
                  <td class="px-5 py-2.5"><UserAvatar :id="x.user" with-name /></td>
                  <td class="px-3 text-right">{{ x.todo }}</td><td class="px-3 text-right">{{ x.in_progress }}</td><td class="px-3 text-right">{{ x.testing }}</td><td class="px-3 text-right">{{ x.verify }}</td>
                  <td class="px-3 text-right font-semibold">{{ x.open }}</td><td class="px-3 text-right">{{ x.done_month }}</td>
                  <td class="px-3 text-right" :class="{ 'font-semibold text-red-700 dark:text-red-400': x.alerts > 0 }">{{ x.alerts }}</td>
                  <td class="px-3 pr-5 text-right" :class="{ 'font-semibold text-red-700 dark:text-red-400': x.overdue > 0 }">{{ x.overdue }}</td>
                </tr>
                <tr v-if="!d.by_dev.length"><td colspan="9" class="px-5 py-6 text-center text-muted">Chưa có task giao cho DEV.</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="!isDev" class="card overflow-hidden lg:col-span-2">
          <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">Theo BA (người tạo yêu cầu)</h2></div>
          <div class="overflow-x-auto">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/60 text-left text-xs text-muted">
                <tr><th class="px-5 py-2.5 font-medium">BA</th><th class="px-3 text-right font-medium">Nháp / chờ duyệt</th><th class="px-3 text-right font-medium">DEV đang làm</th><th class="px-3 text-right font-medium">Chờ test</th><th class="px-3 text-right font-medium">Tổng mở</th><th class="px-3 text-right font-medium">Tạo {{ monthText }}</th><th class="px-3 pr-5 text-right font-medium">Hoàn thành</th></tr>
              </thead>
              <tbody class="divide-y divide-line tabular-nums">
                <tr v-for="x in d.by_ba" :key="x.user" class="cursor-pointer hover:bg-surface-2/40" @click="router.push({ path: '/tasks', query: { quick: 'open', reporter: x.user } })">
                  <td class="px-5 py-2.5"><UserAvatar :id="x.user" with-name /></td>
                  <td class="px-3 text-right">{{ x.approval }}</td><td class="px-3 text-right">{{ x.in_dev }}</td><td class="px-3 text-right">{{ x.wait_test }}</td>
                  <td class="px-3 text-right font-semibold">{{ x.open }}</td><td class="px-3 text-right">{{ x.created_month }}</td><td class="px-3 pr-5 text-right">{{ x.done_month }}</td>
                </tr>
                <tr v-if="!d.by_ba.length"><td colspan="7" class="px-5 py-6 text-center text-muted">Chưa có dữ liệu.</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-for="[title, list, empty] in [['Vượt ngưỡng thời gian', d.alerts, 'Không có task vượt ngưỡng.'], ['Quá hạn hoàn thành', d.overdue, 'Không có task quá hạn.']] as const" :key="title" class="card overflow-hidden">
          <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">{{ title }} <span class="text-muted">({{ list.length }}{{ list.length === 50 ? '+' : '' }})</span></h2></div>
          <ul class="max-h-96 divide-y divide-line overflow-y-auto text-[13px]">
            <li v-for="t in list" :key="t.id">
              <button class="flex w-full items-start gap-3 px-5 py-2.5 text-left hover:bg-surface-2/40" @click="openTask(t.id)">
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2"><span class="font-mono text-xs text-brand-700 dark:text-brand-300">{{ t.id }}</span><StatusBadge :status="t.status" /></div>
                  <div class="mt-0.5 truncate font-medium">{{ t.title }}</div>
                </div>
                <div class="shrink-0 text-right text-xs">
                  <div v-if="t.alert" class="font-semibold text-red-700 dark:text-red-400">{{ t.alert }}</div>
                  <div v-if="t.age_hours" class="text-muted">ở bước này {{ fmtHours(Number(t.age_hours)) }}</div>
                  <div v-if="t.due_date" class="text-muted">hạn {{ fmtDate(t.due_date) }}</div>
                </div>
              </button>
            </li>
            <li v-if="!list.length" class="px-5 py-6 text-center text-muted">{{ empty }}</li>
          </ul>
        </section>
      </div>
    </template>

    <!-- ================= Thời gian xử lý ================= -->
    <template v-else>
      <div class="flex flex-wrap items-center gap-2 text-[13px] print:hidden">
        <select v-model="month" class="input h-8 w-44" aria-label="Tháng">
          <option value="">Tất cả thời gian</option>
          <option v-for="m in monthOptions" :key="m" :value="m">{{ monthLabel(m) }}</option>
        </select>
        <select v-model="tUnit" class="input h-8 w-48" aria-label="Đơn vị">
          <option value="">Tất cả đơn vị</option>
          <option v-for="u in UNITS" :key="u.code" :value="u.code">{{ u.short }}</option>
        </select>
        <select v-model="tType" class="input h-8 w-40" aria-label="Loại">
          <option value="">Tất cả loại</option>
          <option v-for="[v, l] in TASK_TYPES" :key="v" :value="v">{{ l }}</option>
        </select>
        <Loader2 v-if="time.isFetching.value" class="size-4 animate-spin text-muted" />
      </div>
      <p class="hidden text-[13px] print:block">{{ month ? monthLabel(month) : 'Tất cả thời gian' }}{{ tUnit ? ' · ' + unitName(tUnit) : '' }}</p>
      <p v-if="time.error.value" class="card p-4 text-[13px] text-red-700">{{ (time.error.value as Error).message }}</p>

      <template v-if="r">
        <section class="card overflow-hidden">
          <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">DEV</h2><p class="text-xs text-muted">Giờ làm việc (07:30–11:30, 13:30–17:00, thứ 2–6, trừ ngày lễ). Ô thời gian: trung bình · trung vị; rê chuột để xem số lượt và lâu nhất.</p></div>
          <div class="overflow-x-auto">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/60 text-left text-xs text-muted">
                <tr><th class="px-5 py-2.5 font-medium">DEV</th><th class="px-3 text-right font-medium">Nhận</th><th class="px-3 text-right font-medium">Xong</th><th class="px-3 text-right font-medium">Đang giữ</th><th class="px-3 font-medium">Chờ nhận việc</th><th class="px-3 font-medium">Thực hiện (lần đầu)</th><th class="px-3 font-medium">Sửa lỗi / task</th><th class="px-3 text-right font-medium">Đạt lần đầu</th><th class="px-3 text-right font-medium">Vòng sửa TB</th><th class="px-3 pr-5 font-medium">Giữ lâu nhất</th></tr>
              </thead>
              <tbody class="divide-y divide-line tabular-nums">
                <tr v-for="x in r.dev" :key="x.user">
                  <td class="px-5 py-2.5"><UserAvatar :id="x.user" with-name /></td>
                  <td class="px-3 text-right">{{ x.received }}</td><td class="px-3 text-right">{{ x.done }}</td><td class="px-3 text-right">{{ x.open_now }}</td>
                  <td class="px-3 whitespace-nowrap" :title="statTitle(x.pickup)">{{ h(x.pickup.avg) }} · {{ h(x.pickup.median) }}</td>
                  <td class="px-3 whitespace-nowrap" :title="statTitle(x.implement)">{{ h(x.implement.avg) }} · {{ h(x.implement.median) }}</td>
                  <td class="px-3 whitespace-nowrap" :title="statTitle(x.fix)">{{ h(x.fix.avg) }} · {{ h(x.fix.median) }}</td>
                  <td class="px-3 text-right" :title="`${x.tested} lượt test OK`">{{ pct(x.first_pass_rate) }}</td>
                  <td class="px-3 text-right">{{ x.avg_rounds ?? '—' }}</td>
                  <td class="max-w-64 px-3 pr-5">
                    <button v-if="x.holding" class="block max-w-full truncate text-left hover:underline" :title="x.holding.title" @click="openTask(x.holding.id)"><span class="font-mono text-xs text-brand-700 dark:text-brand-300">{{ x.holding.id }}</span> · {{ fmtHours(Number(x.holding.hours)) }}</button>
                    <span v-else class="text-muted">—</span>
                  </td>
                </tr>
                <tr v-if="!r.dev.length"><td colspan="10" class="px-5 py-6 text-center text-muted">Chưa có dữ liệu trong khoảng này.</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="!isDev" class="card overflow-hidden">
          <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">BA</h2></div>
          <div class="overflow-x-auto">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/60 text-left text-xs text-muted">
                <tr><th class="px-5 py-2.5 font-medium">BA</th><th class="px-3 text-right font-medium">Tạo</th><th class="px-3 text-right font-medium">Tự duyệt</th><th class="px-3 text-right font-medium">Gửi Team Lead</th><th class="px-3 text-right font-medium">Bị trả về</th><th class="px-3 font-medium">Thời gian test</th><th class="px-3 font-medium">Thời gian bổ sung</th><th class="px-3 pr-5 text-right font-medium">Đang chờ test</th></tr>
              </thead>
              <tbody class="divide-y divide-line tabular-nums">
                <tr v-for="x in r.ba" :key="x.user">
                  <td class="px-5 py-2.5"><UserAvatar :id="x.user" with-name /></td>
                  <td class="px-3 text-right">{{ x.created }}</td>
                  <td class="px-3 text-right">{{ x.self }} <span class="text-xs text-muted">({{ pct(x.self_rate) }})</span></td>
                  <td class="px-3 text-right">{{ x.to_lead }}</td>
                  <td class="px-3 text-right">{{ x.returned }} <span class="text-xs text-muted">({{ pct(x.return_rate) }})</span></td>
                  <td class="px-3 whitespace-nowrap" :title="statTitle(x.test)">{{ h(x.test.avg) }} · {{ h(x.test.median) }}</td>
                  <td class="px-3 whitespace-nowrap" :title="statTitle(x.need_info)">{{ h(x.need_info.avg) }} · {{ h(x.need_info.median) }}</td>
                  <td class="px-3 pr-5 text-right">{{ x.waiting_test }}</td>
                </tr>
                <tr v-if="!r.ba.length"><td colspan="8" class="px-5 py-6 text-center text-muted">Chưa có dữ liệu trong khoảng này.</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="r.lead" class="grid gap-3 sm:grid-cols-2">
          <div v-for="[label, s] in [['Team Lead duyệt yêu cầu', r.lead.approve], ['Team Lead xác nhận hoàn thành', r.lead.confirm]] as const" :key="label" class="card p-4">
            <div class="text-[13px] text-muted">{{ label }}</div>
            <div class="mt-1.5 text-xl font-bold tabular-nums">{{ h(s.avg) }} <span class="text-sm font-normal text-muted">trung bình</span></div>
            <div class="mt-0.5 text-xs text-muted">{{ s.n }} lượt · trung vị {{ h(s.median) }} · lâu nhất {{ h(s.max) }}</div>
          </div>
        </section>

        <p class="flex gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />
          <span>Cách tính (giống bản cũ): "Chờ nhận việc" từ lúc được giao tới lúc bấm Thực hiện; "Thực hiện" là lượt làm đầu tiên; "Sửa lỗi" cộng các lượt làm lại và thời gian chờ nhận fix của mỗi task; "Đạt lần đầu" là tỷ lệ lượt test OK chưa từng bị chưa OK trước đó. Lọc theo tháng tính theo thời điểm kết thúc mỗi bước; "Đang giữ", "Giữ lâu nhất", "Đang chờ test" luôn là hiện tại. Task chuyển từ Excel không có dữ liệu từng bước nên không tính.</span>
        </p>
      </template>
    </template>
  </div>
</template>
