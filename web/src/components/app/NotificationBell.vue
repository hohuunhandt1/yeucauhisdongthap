<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Bell, CheckCheck, Settings } from 'lucide-vue-next'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { EVENT_TONE, markRead, myNotifications, type NotificationItem } from '@/api/notifications'
import { supabase } from '@/lib/supabase'
import { timeAgo } from '@/lib/format'
import { useAuth } from '@/stores/auth'

/** Chuông thông báo: 30 thông báo gần nhất, số chưa đọc, cập nhật tức thì qua Realtime. */
const auth = useAuth()
const route = useRoute()
const router = useRouter()
const qc = useQueryClient()
const open = ref(false)
const uid = computed(() => auth.profile?.id ?? '')

const q = useQuery({
  queryKey: computed(() => ['notifications', uid.value]),
  queryFn: () => myNotifications(30),
  enabled: computed(() => !!uid.value),
  staleTime: 30_000,
  refetchInterval: 300_000, // dự phòng khi mất kết nối Realtime
})
const unread = computed(() => q.data.value?.unread ?? 0)
const items = computed(() => q.data.value?.items ?? [])
const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] })

// Realtime: thông báo mới của mình (RLS chỉ gửi dòng của mình) → tải lại chuông.
let channel: ReturnType<NonNullable<typeof supabase>['channel']> | undefined
watch(uid, (id) => {
  if (channel) supabase?.removeChannel(channel)
  channel = undefined
  if (!id || !supabase) return
  channel = supabase
    .channel(`notif-${id}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${id}` }, () => refresh())
    .subscribe()
}, { immediate: true })
onBeforeUnmount(() => { if (channel) supabase?.removeChannel(channel) })

async function openItem(n: NotificationItem) {
  open.value = false
  if (!n.read) markRead(n.id).then(refresh).catch(() => {})
  if (n.task_id) router.push({ query: { ...route.query, task: n.task_id } })
  else if (n.event === 'FEEDBACK') router.push('/gop-y')
}
async function readAll() {
  await markRead().catch(() => {})
  refresh()
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger class="relative inline-flex size-9 items-center justify-center rounded-lg hover:bg-surface-2" :aria-label="unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'">
      <Bell class="size-[18px]" />
      <span v-if="unread" class="absolute right-1 top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white">{{ unread > 99 ? '99+' : unread }}</span>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent align="end" :side-offset="8" class="card z-50 flex max-h-[min(560px,80vh)] w-[min(400px,calc(100vw-1rem))] flex-col shadow-xl">
        <div class="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <b>Thông báo</b>
          <span v-if="unread" class="text-xs text-muted">{{ unread }} chưa đọc</span>
          <button v-if="unread" class="ml-auto inline-flex items-center gap-1 text-xs text-brand-700 hover:underline dark:text-brand-300" @click="readAll"><CheckCheck class="size-3.5" />Đọc hết</button>
          <RouterLink to="/cai-dat?tab=thong-bao" :class="unread ? '' : 'ml-auto'" class="text-muted hover:text-ink" title="Cài đặt thông báo" @click="open = false"><Settings class="size-4" /></RouterLink>
        </div>
        <ul class="flex-1 divide-y divide-line overflow-y-auto">
          <li v-for="n in items" :key="n.id">
            <button class="flex w-full gap-3 px-4 py-3 text-left text-[13px] hover:bg-surface-2/60" :class="!n.read && 'bg-brand-50/60 dark:bg-brand-950/30'" @click="openItem(n)">
              <UserAvatar v-if="n.actor" :id="n.actor" />
              <span v-else class="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted"><Bell class="size-3.5" /></span>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5">
                  <span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: `var(--st-${EVENT_TONE[n.event] ?? 'TODO'})` }"></span>
                  <span class="truncate" :class="!n.read && 'font-semibold'">{{ n.text }}</span>
                </div>
                <div class="mt-0.5 truncate"><span class="font-mono text-xs text-brand-700 dark:text-brand-300">{{ n.task_id }}</span> {{ n.title }}</div>
                <div v-if="n.body" class="mt-0.5 line-clamp-2 text-muted">“{{ n.body }}”</div>
                <div class="mt-1 text-xs text-muted">{{ timeAgo(n.created_at) }}</div>
              </div>
            </button>
          </li>
          <li v-if="!items.length" class="px-4 py-10 text-center text-[13px] text-muted">
            {{ q.isPending.value ? 'Đang tải…' : 'Chưa có thông báo. Bạn sẽ được báo khi được giao task, bị trả lại, có task chờ test, được nhắc tên…' }}
          </li>
        </ul>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
