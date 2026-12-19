<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useQuery } from '@tanstack/vue-query'
import { AlertOctagon, ArrowRight, ClipboardCheck, Flame, Hourglass, Loader2, MessageSquare, RotateCcw, RotateCw, Stamp } from 'lucide-vue-next'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { ROLE_LABELS, UNIT_BY_CODE } from '@/lib/domain'
import { fmtDate, fmtHours, timeAgo } from '@/lib/format'
import { isDueSoon, isOverdue } from '@/lib/task-flags'
import { myWork, type MyWork, type WaitingItem } from '@/api/workflow'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'

/** Việc của tôi: số đếm theo vai trò, task đang chờ mình (quá hạn / vượt ngưỡng lên đầu), hoạt động gần đây. */
const auth = useAuth()
const people = usePeople()
const route = useRoute()
const router = useRouter()
const work = useQuery({ queryKey: ['my-work'], queryFn: myWork, staleTime: 30_000, refetchInterval: 120_000 })
const role = computed(() => auth.profile?.role ?? 'BA')

interface Card {
  key: keyof MyWork['counts']
  label: string
  icon: unknown
  tone: string
  to: string
  hint: string
}
/** Thẻ đếm: bấm để mở đúng danh sách (Hàng chờ / Danh sách task với lọc nhanh). */
const cards = computed<Card[]>(() => {
  const base: Card[] = [
    { key: 'waiting', label: 'Đang chờ tôi', icon: Hourglass, tone: 'IN_PROGRESS', to: '#cho-toi', hint: 'Việc tới lượt bạn xử lý' },
  ]
  if (role.value === 'LEAD')
    base.push(
      { key: 'my_approval', label: 'Chờ tôi duyệt', icon: Stamp, tone: 'PENDING_APPROVAL', to: '/hang-cho?tab=duyet', hint: 'Duyệt hoặc trả về' },
      { key: 'my_confirm', label: 'Chờ tôi xác nhận', icon: ClipboardCheck, tone: 'TEST_OK', to: '/hang-cho?tab=xac-nhan', hint: 'BA đã test OK' },
    )
  else
    base.push({
      key: 'returned', label: 'Bị trả về', icon: RotateCcw, tone: 'TEST_FAIL',
      to: role.value === 'DEV' ? '/tasks?quick=myFix' : '/tasks?quick=needInfo',
      hint: role.value === 'DEV' ? 'BA test chưa OK, cần nhận fix' : 'Team Lead cần bổ sung thông tin',
    })
  base.push(
    { key: 'overdue', label: 'Quá hạn', icon: AlertOctagon, tone: 'NEED_INFO', to: '/tasks?quick=overdue', hint: role.value === 'LEAD' ? 'Toàn nhóm' : 'Task của tôi' },
    { key: 'threshold', label: 'Vượt ngưỡng', icon: Flame, tone: 'DRAFT', to: '/tasks?quick=threshold', hint: 'Chưa nhận việc > 3 ngày, chưa test > 1 ngày' },
  )
  return base
})
function go(c: Card) {
  if (c.to.startsWith('#')) document.getElementById(c.to.slice(1))?.scrollIntoView({ behavior: 'smooth' })
  else router.push(c.to)
}

const waiting = computed(() => work.data.value?.waiting ?? [])
const activity = computed(() => work.data.value?.activity ?? [])
const open = (id: string) => router.replace({ query: { ...route.query, task: id } })
const units = (t: WaitingItem) => t.unit_codes.map((u) => UNIT_BY_CODE[u]?.short ?? u).join(', ')
const firstName = computed(() => (auth.profile?.name || auth.profile?.email || '').trim().split(/\s+/).at(-1))
const hello = computed(() => {
  const h = new Date().getHours()
  return h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
})
</script>

<template>
  <div class="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
    <div>
      <h1 class="text-xl font-semibold sm:text-2xl">{{ hello }}, {{ firstName }}</h1>
      <p class="mt-1 text-muted">Vai trò <b class="text-ink">{{ ROLE_LABELS[role] }}</b>. Đây là những việc đang chờ bạn xử lý.</p>
    </div>

    <div v-if="work.error.value" class="card flex flex-col items-center gap-3 px-4 py-10 text-center text-muted">
      {{ work.error.value.message }}<UiButton size="sm" @click="work.refetch()"><RotateCw />Thử lại</UiButton>
    </div>

    <template v-else>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <button
          v-for="c in cards"
          :key="c.key"
          class="card group relative overflow-hidden p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md"
          @click="go(c)"
        >
          <span class="absolute inset-x-0 top-0 h-1" :style="{ backgroundColor: `var(--st-${c.tone})` }"></span>
          <div class="flex items-center justify-between gap-2">
            <span class="text-[13px] font-medium text-muted">{{ c.label }}</span>
            <component :is="c.icon" class="size-5 shrink-0" :style="{ color: `var(--st-${c.tone})` }" />
          </div>
          <div class="mt-2 text-3xl font-bold tabular-nums">
            <Loader2 v-if="work.isPending.value" class="size-6 animate-spin text-muted" />
            <template v-else>{{ work.data.value?.counts[c.key] ?? 0 }}</template>
          </div>
          <div class="mt-1 truncate text-xs text-muted" :title="c.hint">{{ c.hint }}</div>
        </button>
      </div>

      <div class="grid gap-6 xl:grid-cols-[1fr_360px]">
        <section id="cho-toi" class="card overflow-hidden">
          <div class="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h2 class="font-semibold">Đang chờ tôi <span class="ml-1 text-muted">({{ work.data.value?.counts.waiting ?? 0 }})</span></h2>
            <RouterLink to="/tasks?quick=open" class="text-[13px] text-brand-700 hover:underline dark:text-brand-300">Mở danh sách</RouterLink>
          </div>
          <div v-if="work.isPending.value" class="space-y-2 p-4"><div v-for="i in 4" :key="i" class="h-14 animate-pulse rounded-lg bg-surface-2"></div></div>
          <ul v-else class="divide-y divide-line">
            <li v-for="t in waiting" :key="t.id">
              <button class="flex w-full gap-3 px-5 py-3 text-left hover:bg-surface-2" :class="route.query.task === t.id && 'bg-brand-50 dark:bg-brand-900/50'" @click="open(t.id)">
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                    <span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ t.id }}</span>
                    <StatusBadge :status="t.status" size="sm" />
                    <PriorityTag :priority="t.priority" />
                    <span v-if="t.alert" class="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 dark:text-orange-400"><Flame class="size-3" />{{ t.alert }}</span>
                  </div>
                  <div class="mt-1 truncate font-medium">{{ t.title }}</div>
                  <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span class="font-medium text-ink">→ {{ t.what }}</span>
                    <span v-if="units(t)" class="truncate">{{ units(t) }}</span>
                    <span v-if="t.age_hours">ở bước này {{ fmtHours(Number(t.age_hours)) }}</span>
                    <span v-if="t.comments" class="inline-flex items-center gap-1"><MessageSquare class="size-3" />{{ t.comments }}</span>
                  </div>
                </div>
                <div class="shrink-0 text-right text-xs">
                  <div v-if="t.due_date" :class="isOverdue(t) ? 'font-semibold text-red-700 dark:text-red-400' : isDueSoon(t) ? 'text-amber-700 dark:text-amber-400' : 'text-muted'">
                    Hạn {{ fmtDate(t.due_date) }}
                  </div>
                  <UserAvatar :id="t.assignee ?? t.reporter" size="xs" class="mt-1 ml-auto" />
                </div>
              </button>
            </li>
            <li v-if="!waiting.length" class="px-5 py-12 text-center text-muted">Không còn việc nào đang chờ bạn.</li>
          </ul>
          <p v-if="(work.data.value?.counts.waiting ?? 0) > waiting.length" class="border-t border-line px-5 py-2.5 text-xs text-muted">
            Đang hiện {{ waiting.length }} việc gấp nhất.
          </p>
        </section>

        <section class="card overflow-hidden">
          <div class="border-b border-line px-5 py-3.5"><h2 class="font-semibold">Hoạt động gần đây</h2></div>
          <ul class="divide-y divide-line">
            <li v-for="(l, i) in activity" :key="i">
              <button class="flex w-full gap-3 px-5 py-3 text-left hover:bg-surface-2" @click="open(l.task_id)">
                <UserAvatar :id="l.by" size="md" />
                <div class="min-w-0 text-[13px]">
                  <div class="truncate"><b>{{ people.displayName(l.by) || 'Người dùng' }}</b> <span class="font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ l.task_id }}</span></div>
                  <div class="truncate text-xs text-muted">{{ l.title }}</div>
                  <div class="mt-1 flex flex-wrap items-center gap-1.5">
                    <StatusBadge :status="l.from" size="sm" /><ArrowRight class="size-3 text-muted" /><StatusBadge :status="l.to" size="sm" />
                    <span class="text-xs text-muted">{{ timeAgo(l.at) }}</span>
                  </div>
                </div>
              </button>
            </li>
            <li v-if="!work.isPending.value && !activity.length" class="px-5 py-10 text-center text-muted">Chưa có hoạt động.</li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>
