<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import UiButton from '@/components/ui/UiButton.vue'
import { listConfig, saveConfig } from '@/api/admin'
import { timeAgo } from '@/lib/format'
import { usePeople } from '@/stores/people'
import { useUi } from '@/stores/ui'

/** Cấu hình chung: lưu thật vào bảng config; máy chủ kiểm tra từng mục (giờ làm việc, ngưỡng, SLA…). */
const ui = useUi()
const people = usePeople()
const qc = useQueryClient()
const q = useQuery({ queryKey: ['config'], queryFn: listConfig, staleTime: 60_000 })

/** Các mục sửa được trên web, theo nhóm. */
const GROUPS: { title: string; items: { key: string; label: string; kind?: 'num' | 'text' | 'yn'; min?: number; max?: number; hint?: string }[] }[] = [
  { title: 'Thời gian làm việc', items: [
    { key: 'WORK_HOURS', label: 'Giờ hành chính', kind: 'text', hint: 'VD: 07:30-11:30,13:30-17:00' },
    { key: 'WORK_DAYS', label: 'Ngày làm việc (1 = Thứ 2 … 7 = Chủ nhật)', kind: 'text', hint: 'VD: 1,2,3,4,5' },
  ] },
  { title: 'Ngưỡng và hạn', items: [
    { key: 'THRESHOLD_DEV_PICKUP_DAYS', label: 'Cảnh báo DEV chưa nhận việc sau (ngày làm việc)', kind: 'num', min: 1 },
    { key: 'THRESHOLD_BA_TEST_DAYS', label: 'Cảnh báo BA chưa test sau (ngày làm việc)', kind: 'num', min: 1 },
    { key: 'SLA_DAYS', label: 'Hạn theo ưu tiên (ngày làm việc)', kind: 'text', hint: 'URGENT:1,HIGH:3,MEDIUM:5,LOW:10' },
    { key: 'DUE_SOON_DAYS', label: 'Nhắc "sắp đến hạn" khi còn (ngày)', kind: 'num', min: 0 },
  ] },
  { title: 'Thông báo', items: [
    { key: 'DIGEST_HOUR', label: 'Giờ gửi email tổng hợp hằng ngày (0–23)', kind: 'num', min: 0, max: 23 },
    { key: 'NOTIFY_THRESHOLD_EMAIL', label: 'Gửi email ngay khi task vượt ngưỡng (mỗi lần vượt chỉ nhắc 1 lần)', kind: 'yn' },
  ] },
  { title: 'Khác', items: [
    { key: 'BOARD_DONE_DAYS', label: 'Board chỉ hiện task Hoàn thành trong (ngày)', kind: 'num', min: 1 },
    { key: 'INVITE_DAYS', label: 'Lời mời còn hiệu lực (ngày)', kind: 'num', min: 1 },
    { key: 'NOTIFY_KEEP_DAYS', label: 'Giữ lịch sử gửi thông báo (ngày)', kind: 'num', min: 1 },
    { key: 'LOG_KEEP_DAYS', label: 'Giữ nhật ký lỗi (ngày)', kind: 'num', min: 1 },
    { key: 'BACKUP_KEEP', label: 'Số bản sao lưu giữ lại', kind: 'num', min: 1 },
  ] },
]
const KEYS = GROUPS.flatMap((g) => g.items.map((i) => i.key))
const form = reactive<Record<string, string>>({})
const orig = computed(() => Object.fromEntries((q.data.value ?? []).map((r) => [r.key, r.value])))
watch(orig, (o) => { for (const k of KEYS) form[k] = o[k] ?? '' }, { immediate: true })
const changed = computed(() => KEYS.filter((k) => String(form[k] ?? '').trim() !== (orig.value[k] ?? '')))
const lastEdit = computed(() => (q.data.value ?? []).filter((r) => KEYS.includes(r.key) && r.updated_by).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0])

const busy = ref(false)
async function save() {
  if (!changed.value.length) return ui.toast('Chưa có gì thay đổi', 'info')
  busy.value = true
  try {
    await saveConfig(Object.fromEntries(changed.value.map((k) => [k, String(form[k]).trim()])))
    ui.toast('Đã lưu cấu hình')
    await qc.invalidateQueries({ queryKey: ['config'] })
  } catch (e) {
    ui.toast((e as Error).message, 'error')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="card space-y-6 p-6">
    <div>
      <h2 class="font-semibold">Cấu hình chung</h2>
      <p class="mt-1 text-[13px] text-muted">
        Thay đổi áp dụng ngay cho các bước chuyển, cảnh báo và thông báo từ lúc lưu.
        <template v-if="lastEdit"> Sửa gần nhất: {{ people.displayName(lastEdit.updated_by) || 'Team Lead' }}, {{ timeAgo(lastEdit.updated_at) }}.</template>
      </p>
    </div>
    <div v-for="g in GROUPS" :key="g.title">
      <h3 class="mb-2 text-[13px] font-semibold text-muted">{{ g.title }}</h3>
      <div class="grid gap-4 sm:grid-cols-2">
        <template v-for="i in g.items" :key="i.key">
          <label v-if="i.kind === 'yn'" class="flex items-center gap-2 text-[13px] sm:col-span-2">
            <input type="checkbox" class="accent-brand-600" :checked="form[i.key] === 'Y'" @change="form[i.key] = ($event.target as HTMLInputElement).checked ? 'Y' : 'N'" />{{ i.label }}
          </label>
          <label v-else>
            <span class="field-label">{{ i.label }}<span v-if="changed.includes(i.key)" class="ml-1 text-amber-600">•</span></span>
            <input v-if="i.kind === 'num'" v-model="form[i.key]" type="number" :min="i.min" :max="i.max" class="input" />
            <input v-else v-model="form[i.key]" class="input font-mono" :placeholder="i.hint" />
          </label>
        </template>
      </div>
    </div>
    <div class="flex items-center gap-3">
      <UiButton variant="primary" :disabled="busy || !changed.length" @click="save">{{ busy ? 'Đang lưu…' : `Lưu cấu hình${changed.length ? ` (${changed.length} mục)` : ''}` }}</UiButton>
      <UiButton v-if="changed.length" variant="ghost" @click="Object.assign(form, orig)">Hoàn tác</UiButton>
    </div>
  </section>
</template>
