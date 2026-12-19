<script setup lang="ts">
import { ref } from 'vue'
import { Plus, Trash2 } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import FilterChip from '@/components/ui/FilterChip.vue'
import { PRIORITIES, STATUSES } from '@/lib/domain'
import { useUi } from '@/stores/ui'

const store = useUi()
const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const chip = ref<string[]>(['a'])
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
    <div>
      <h1 class="text-xl font-semibold">Bộ thiết kế</h1>
      <p class="mt-1 text-muted">Màu, chữ và các thành phần dùng chung cho toàn app. Bật/tắt chế độ tối ở thanh trên để xem cả hai.</p>
    </div>

    <section class="card p-6">
      <h2 class="font-semibold">Màu chính: xanh VNPT</h2>
      <p class="mt-1 text-[13px] text-muted">Màu gốc <code class="font-mono">#0072BC</code> (sắc độ 600) — sẽ chỉnh theo file logo chính thức.</p>
      <div class="mt-4 grid grid-cols-6 gap-2 sm:grid-cols-11">
        <div v-for="s in shades" :key="s" class="text-center text-[11px] text-muted">
          <div class="mb-1 h-12 rounded-lg ring-1 ring-black/5" :style="{ backgroundColor: `var(--color-brand-${s})` }"></div>{{ s }}
        </div>
      </div>
    </section>

    <section class="card p-6">
      <h2 class="font-semibold">9 trạng thái</h2>
      <p class="mt-1 text-[13px] text-muted">Giữ ý nghĩa bản cũ: vàng = chờ duyệt, đỏ/cam = trả về, xanh dương = đang làm, xanh ngọc = chờ test, xanh lá = OK/hoàn thành. Chữ đạt tương phản WCAG AA trên cả nền sáng và tối.</p>
      <div class="mt-4 grid gap-2 sm:grid-cols-3">
        <div v-for="s in STATUSES" :key="s.code" class="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
          <span class="size-6 rounded-md" :style="{ backgroundColor: `var(--st-${s.code})` }"></span>
          <div class="min-w-0"><StatusBadge :status="s.code" /><div class="mt-0.5 truncate text-[11px] text-muted">{{ s.order }}. {{ s.name }}</div></div>
        </div>
      </div>
    </section>

    <div class="grid gap-6 lg:grid-cols-2">
      <section class="card space-y-3 p-6">
        <h2 class="font-semibold">Chữ: Be Vietnam Pro</h2>
        <p class="text-2xl font-semibold">Tiêu đề trang 24</p>
        <p class="text-lg font-semibold">Tiêu đề khối 18</p>
        <p class="text-sm">Nội dung 14 — Phiếu in Giấy ra viện thiếu mã ICD bệnh kèm theo.</p>
        <p class="text-[13px] text-muted">Chữ phụ 13 — Trung tâm Y tế khu vực Lấp Vò, Hồng Ngự, Tháp Mười.</p>
        <p class="font-mono text-[13px] font-semibold text-brand-700 dark:text-brand-300">DTP-0123 · RPT_456</p>
      </section>
      <section class="card space-y-4 p-6">
        <h2 class="font-semibold">Nút</h2>
        <div class="flex flex-wrap gap-2">
          <UiButton variant="primary"><Plus />Chính</UiButton>
          <UiButton>Phụ</UiButton>
          <UiButton variant="outline">Viền</UiButton>
          <UiButton variant="ghost">Nhẹ</UiButton>
          <UiButton variant="success">Kiểm tra OK</UiButton>
          <UiButton variant="danger"><Trash2 />Trả về</UiButton>
          <UiButton variant="primary" disabled>Đang tắt</UiButton>
        </div>
        <div class="flex flex-wrap gap-2"><UiButton size="sm" variant="primary">Nhỏ</UiButton><UiButton variant="primary">Vừa</UiButton><UiButton size="lg" variant="primary">Lớn</UiButton></div>
        <h2 class="pt-2 font-semibold">Ưu tiên, người, bộ lọc</h2>
        <div class="flex flex-wrap items-center gap-4">
          <PriorityTag v-for="[p] in PRIORITIES" :key="p" :priority="p" />
        </div>
        <div class="flex flex-wrap items-center gap-4"><UserAvatar name="Nguyễn Văn A" with-name /><UserAvatar name="Trần Thị B" with-name /><UserAvatar :id="null" with-name /></div>
        <FilterChip v-model="chip" label="Bộ lọc" :options="[{ value: 'a', label: 'Đang chọn' }, { value: 'b', label: 'Lựa chọn khác' }]" />
      </section>
    </div>

    <section class="card p-6">
      <h2 class="font-semibold">Ô nhập</h2>
      <div class="mt-4 grid gap-4 sm:grid-cols-3">
        <label><span class="field-label">Ô chữ</span><input class="input" placeholder="Gợi ý nhập…" /></label>
        <label><span class="field-label">Danh sách chọn</span><select class="input"><option>Phiếu in</option><option>Báo cáo</option></select></label>
        <label><span class="field-label">Đang tắt</span><input class="input" value="Không sửa được" disabled /></label>
      </div>
      <div class="mt-4 flex gap-2"><UiButton @click="store.toast('Thông báo nổi: đã lưu')">Thử thông báo nổi</UiButton><UiButton @click="store.toast('Thông báo lỗi', 'error')">Thử báo lỗi</UiButton></div>
    </section>
  </div>
</template>
