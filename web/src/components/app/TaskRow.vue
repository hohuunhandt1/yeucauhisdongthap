<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { CalendarClock, Flame, MessageSquare } from 'lucide-vue-next'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import PriorityTag from '@/components/ui/PriorityTag.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { UNIT_BY_CODE } from '@/lib/domain'
import { fmtDate } from '@/lib/format'
import { useProto } from '@/stores/proto'
import type { Task } from '@/mock/data'

/** Một dòng task gọn (dùng ở trang chủ, hàng chờ). */
const props = defineProps<{ task: Task; hint?: string }>()
const store = useProto()
const days = computed(() => store.daysLeft(props.task))
const alert = computed(() => store.threshold(props.task))
const nComments = computed(() => store.db.comments.filter((c) => c.taskId === props.task.id).length)
</script>

<template>
  <RouterLink :to="{ query: { task: task.id } }" class="group flex items-center gap-3 px-4 py-3 hover:bg-surface-2 sm:px-5">
    <PriorityTag :priority="task.priority" icon-only />
    <div class="min-w-0 flex-1">
      <div class="line-clamp-2 font-medium group-hover:text-brand-700 dark:group-hover:text-brand-300">
        <span class="mr-1.5 font-mono text-xs font-semibold text-brand-700 dark:text-brand-300">{{ task.id }}</span>{{ task.title }}
      </div>
      <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <StatusBadge :status="task.status" size="sm" />
        <span>{{ task.unitCodes.map((u) => UNIT_BY_CODE[u]?.short).join(', ') }}</span>
        <span v-if="hint" class="font-medium text-ink">{{ hint }}</span>
        <span v-if="alert" class="inline-flex items-center gap-1 font-medium text-orange-700 dark:text-orange-400"><Flame class="size-3.5" />{{ alert }}</span>
        <span v-if="nComments" class="inline-flex items-center gap-1"><MessageSquare class="size-3.5" />{{ nComments }}</span>
      </div>
    </div>
    <div class="hidden shrink-0 text-right text-xs sm:block">
      <div
        v-if="task.dueDate && task.status !== 'DONE'"
        class="inline-flex items-center gap-1"
        :class="days !== null && days < 0 ? 'font-semibold text-red-700 dark:text-red-400' : days !== null && days <= 1 ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-muted'"
      >
        <CalendarClock class="size-3.5" />{{ days !== null && days < 0 ? `Quá ${-days} ngày` : fmtDate(task.dueDate) }}
      </div>
    </div>
    <UserAvatar :id="task.assignee ?? task.reporter" />
  </RouterLink>
</template>
