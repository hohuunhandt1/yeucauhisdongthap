<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { RefreshCw } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { adminUsage } from '@/api/admin'
import { timeAgo } from '@/lib/format'

/** Hạn mức (gói miễn phí Supabase, Gmail) và nhật ký lỗi / thao tác quản trị gần đây. */
const q = useQuery({ queryKey: ['admin-usage'], queryFn: adminUsage, staleTime: 30_000 })
const u = computed(() => q.data.value)
const mb = (b: number) => (b / 1024 / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' MB'
const pct = (a: number, b: number) => Math.min(100, Math.round((a / Math.max(1, b)) * 100))
const level = ref<'ALL' | 'ERROR' | 'INFO'>('ALL')
const logs = computed(() => (u.value?.logs ?? []).filter((l) => level.value === 'ALL' || (level.value === 'ERROR' ? l.level !== 'INFO' : l.level === 'INFO')))
const bar = (p: number) => (p >= 90 ? 'bg-red-600' : p >= 70 ? 'bg-amber-500' : 'bg-brand-600')
</script>

<template>
  <div class="space-y-5">
    <section class="card p-6">
      <div class="mb-4 flex items-center">
        <div><h2 class="font-semibold">Hạn mức</h2><p class="text-xs text-muted">Gói miễn phí Supabase: CSDL 500 MB. Gmail: khoảng 500 người nhận / ngày.</p></div>
        <UiButton size="sm" variant="ghost" class="ml-auto" :disabled="q.isFetching.value" @click="q.refetch()"><RefreshCw :class="q.isFetching.value && 'animate-spin'" />Tải lại</UiButton>
      </div>
      <p v-if="q.error.value" class="text-[13px] text-red-700">{{ (q.error.value as Error).message }}</p>
      <div v-if="u" class="grid gap-5 sm:grid-cols-2">
        <div>
          <div class="flex justify-between text-[13px]"><span>Dung lượng CSDL</span><b class="tabular-nums">{{ mb(u.db_bytes) }} / {{ mb(u.db_limit_bytes) }}</b></div>
          <div class="mt-1.5 h-2 rounded-full bg-surface-2"><div class="h-full rounded-full" :class="bar(pct(u.db_bytes, u.db_limit_bytes))" :style="{ width: pct(u.db_bytes, u.db_limit_bytes) + '%' }"></div></div>
        </div>
        <div>
          <div class="flex justify-between text-[13px]"><span>Email đã gửi hôm nay</span><b class="tabular-nums">{{ u.email_today }} / {{ u.email_day_limit }}</b></div>
          <div class="mt-1.5 h-2 rounded-full bg-surface-2"><div class="h-full rounded-full" :class="bar(pct(u.email_today, u.email_day_limit))" :style="{ width: pct(u.email_today, u.email_day_limit) + '%' }"></div></div>
        </div>
        <dl class="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:col-span-2 sm:grid-cols-4">
          <div><dt class="text-muted">Task</dt><dd class="font-semibold tabular-nums">{{ u.tasks.toLocaleString('vi-VN') }}<span v-if="u.tasks_legacy" class="font-normal text-muted"> ({{ u.tasks_legacy.toLocaleString('vi-VN') }} từ Excel)</span></dd></div>
          <div><dt class="text-muted">File đính kèm (Google Drive)</dt><dd class="font-semibold tabular-nums">{{ u.attachments }} · {{ mb(u.attachment_bytes) }}</dd></div>
          <div><dt class="text-muted">Thành viên hoạt động</dt><dd class="font-semibold tabular-nums">{{ u.users_active }}</dd></div>
          <div><dt class="text-muted">Telegram hôm nay</dt><dd class="font-semibold tabular-nums">{{ u.telegram_today }}</dd></div>
          <div><dt class="text-muted">Chờ gửi</dt><dd class="font-semibold tabular-nums">{{ u.queue_pending }}</dd></div>
          <div><dt class="text-muted">Gửi lỗi (đã thử 3 lần)</dt><dd class="font-semibold tabular-nums" :class="{ 'text-red-700 dark:text-red-400': u.queue_failed > 0 }">{{ u.queue_failed }}</dd></div>
          <div><dt class="text-muted">Lỗi 24 giờ qua</dt><dd class="font-semibold tabular-nums" :class="{ 'text-red-700 dark:text-red-400': u.errors_24h > 0 }">{{ u.errors_24h }}</dd></div>
          <div><dt class="text-muted">Góp ý mới</dt><dd class="font-semibold tabular-nums"><RouterLink to="/gop-y" class="hover:underline">{{ u.feedback_new }}</RouterLink></dd></div>
        </dl>
      </div>
    </section>

    <section v-if="u?.failed.length" class="card overflow-hidden">
      <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">Thông báo gửi không được</h2></div>
      <ul class="divide-y divide-line text-[13px]">
        <li v-for="f in u.failed" :key="f.id" class="px-5 py-2.5"><b>{{ f.channel }}</b> · {{ f.event }} · {{ f.task_id }} · {{ f.to }} <span class="text-muted">· {{ timeAgo(f.at) }}</span><div class="text-red-700 dark:text-red-400">{{ f.error }}</div></li>
      </ul>
    </section>

    <section class="card overflow-hidden">
      <div class="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3.5">
        <h2 class="mr-2 font-semibold">Nhật ký gần đây</h2>
        <button v-for="[k, l] in [['ALL', 'Tất cả'], ['ERROR', 'Lỗi'], ['INFO', 'Thao tác quản trị']] as const" :key="k" class="rounded-md px-2.5 py-1 text-[13px]" :class="level === k ? 'bg-brand-600 text-white' : 'text-muted hover:bg-surface-2'" @click="level = k">{{ l }}</button>
      </div>
      <ul class="max-h-[50vh] divide-y divide-line overflow-y-auto text-[13px]">
        <li v-for="l in logs" :key="l.id" class="flex gap-3 px-5 py-2.5">
          <span class="mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold" :class="l.level === 'INFO' ? 'bg-surface-2 text-muted' : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'">{{ l.level === 'INFO' ? 'QT' : 'LỖI' }}</span>
          <div class="min-w-0 flex-1">
            <div class="break-words">{{ l.message }}</div>
            <div class="mt-0.5 flex items-center gap-2 text-xs text-muted"><span class="font-mono">{{ l.action }}</span><UserAvatar v-if="l.user" :id="l.user" size="xs" with-name /><span>{{ timeAgo(l.at) }}</span></div>
          </div>
        </li>
        <li v-if="!logs.length" class="px-5 py-8 text-center text-muted">{{ q.isPending.value ? 'Đang tải…' : 'Không có mục nào.' }}</li>
      </ul>
    </section>
  </div>
</template>
