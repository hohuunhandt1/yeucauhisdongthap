<script setup lang="ts">
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { X } from 'lucide-vue-next'

/** Hộp thoại giữa màn hình (side="right": ngăn kéo bên phải). */
const open = defineModel<boolean>('open', { required: true })
withDefaults(defineProps<{ title?: string; description?: string; side?: 'center' | 'right'; width?: string }>(), {
  side: 'center',
  width: 'max-w-lg',
})
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px] data-[state=open]:animate-[fade_.15s]" />
      <DialogContent
        :aria-describedby="description ? undefined : undefined"
        :class="[
          'fixed z-50 flex flex-col bg-surface text-ink shadow-2xl focus:outline-none',
          side === 'center'
            ? ['top-1/2 left-1/2 max-h-[90vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line', width]
            : ['inset-y-0 right-0 w-full border-l border-line sm:w-[min(1080px,92vw)] data-[state=open]:animate-[slidein_.2s_ease-out]'],
        ]"
      >
        <div v-if="title" class="flex items-start gap-3 border-b border-line px-5 py-4">
          <div class="min-w-0 flex-1">
            <DialogTitle class="text-base font-semibold">{{ title }}</DialogTitle>
            <DialogDescription v-if="description" class="mt-0.5 text-[13px] text-muted">{{ description }}</DialogDescription>
          </div>
          <DialogClose class="-m-1 rounded-md p-1 text-muted hover:bg-surface-2" aria-label="Đóng"><X class="size-5" /></DialogClose>
        </div>
        <DialogTitle v-else class="sr-only">Chi tiết</DialogTitle>
        <div class="min-h-0 flex-1 overflow-y-auto scroll-thin"><slot /></div>
        <div v-if="$slots.footer" class="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3"><slot name="footer" /></div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style>
@keyframes fade {
  from { opacity: 0; }
}
@keyframes slidein {
  from { transform: translateX(40px); opacity: 0; }
}
</style>
