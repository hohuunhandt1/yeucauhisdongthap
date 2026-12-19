<script setup lang="ts">
import { computed } from 'vue'
import { initials } from '@/lib/format'
import { useProto } from '@/stores/proto'
import { colorOf, usePeople } from '@/stores/people'

/** id: người thật (uuid, bảng profiles) hoặc người trong dữ liệu mẫu; name: hiện theo tên, màu suy ra từ tên. */
const props = withDefaults(defineProps<{ id?: string | null; name?: string | null; size?: 'xs' | 'sm' | 'md' | 'lg'; withName?: boolean }>(), { size: 'sm' })
const store = useProto()
const people = usePeople()
const PALETTE = ['#0072BC', '#0e7490', '#7c3aed', '#be185d', '#b45309', '#15803d', '#4338ca', '#9f1239']
const p = computed(() => {
  if (props.name) {
    let h = 0
    for (const ch of props.name) h = (h * 31 + ch.codePointAt(0)!) >>> 0
    return { name: props.name, color: PALETTE[h % PALETTE.length] }
  }
  const real = people.get(props.id)
  if (real) return { name: real.name || real.email, color: colorOf(real.id) }
  return store.person(props.id)
})
const sz = { xs: 'size-5 text-[9px]', sm: 'size-6 text-[10px]', md: 'size-8 text-xs', lg: 'size-11 text-sm' }
</script>

<template>
  <span class="inline-flex min-w-0 items-center gap-2">
    <span
      v-if="p"
      class="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2 ring-surface"
      :class="sz[size]"
      :style="{ backgroundColor: p.color }"
      :title="p.name"
      >{{ initials(p.name) }}</span
    >
    <span v-else class="inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-line text-muted" :class="sz[size]">?</span>
    <span v-if="withName" class="truncate" :class="!p && 'text-muted'">{{ p?.name ?? 'Chưa giao' }}</span>
  </span>
</template>
