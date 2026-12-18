<script setup lang="ts">
import { CheckCircle2, AlertCircle, Info } from 'lucide-vue-next'
import { useProto } from '@/stores/proto'

const store = useProto()
const icon = { ok: CheckCircle2, error: AlertCircle, info: Info }
const tone = { ok: 'text-emerald-600', error: 'text-red-600', info: 'text-brand-600' }
</script>

<template>
  <div class="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
    <TransitionGroup
      enter-from-class="translate-y-2 opacity-0"
      enter-active-class="transition duration-200"
      leave-to-class="opacity-0"
      leave-active-class="transition duration-200"
    >
      <div v-for="t in store.toasts" :key="t.id" class="card pointer-events-auto flex items-start gap-2.5 px-4 py-3 shadow-lg">
        <component :is="icon[t.tone]" class="mt-0.5 size-4 shrink-0" :class="tone[t.tone]" />
        <span class="text-[13px]">{{ t.text }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>
