<script setup lang="ts">
import { ChevronsUp, ChevronUp, Equal, ChevronDown } from 'lucide-vue-next'
import { PRIORITY_LABEL, type Priority } from '@/lib/domain'

defineProps<{ priority: Priority; iconOnly?: boolean }>()
const icon = { URGENT: ChevronsUp, HIGH: ChevronUp, MEDIUM: Equal, LOW: ChevronDown }
const color = {
  URGENT: 'text-red-600 dark:text-red-400',
  HIGH: 'text-orange-600 dark:text-orange-400',
  MEDIUM: 'text-slate-500 dark:text-slate-400',
  LOW: 'text-sky-600 dark:text-sky-400',
}
</script>

<template>
  <span class="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap" :class="color[priority]" :title="PRIORITY_LABEL[priority]">
    <component :is="icon[priority]" class="size-4" />
    <span v-if="!iconOnly">{{ PRIORITY_LABEL[priority] }}</span>
  </span>
</template>
