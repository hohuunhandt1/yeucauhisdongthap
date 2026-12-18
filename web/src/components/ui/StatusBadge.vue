<script setup lang="ts">
import { STATUS_BY_CODE, type StatusCode } from '@/lib/domain'

withDefaults(defineProps<{ status: StatusCode; full?: boolean; size?: "sm" | "md" }>(), { size: "md" })
</script>

<template>
  <span
    class="inline-flex max-w-full items-center gap-1.5 rounded-full font-medium whitespace-nowrap"
    :class="size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs'"
    :style="{
      color: `var(--st-${status}-fg)`,
      backgroundColor: `color-mix(in srgb, var(--st-${status}) 14%, transparent)`,
    }"
    :title="STATUS_BY_CODE[status].name"
  >
    <span class="size-1.5 shrink-0 rounded-full" :style="{ backgroundColor: `var(--st-${status})` }"></span>
    <span class="truncate">{{ full ? STATUS_BY_CODE[status].name : STATUS_BY_CODE[status].short }}</span>
  </span>
</template>
