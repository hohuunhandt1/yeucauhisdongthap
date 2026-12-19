<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { FileSpreadsheet, FileText, Image as ImageIcon, Loader2 } from 'lucide-vue-next'
import { fetchAttachment } from '@/api/tasks'

/** Ô xem trước 1 file đính kèm: ảnh thì tải về (qua máy chủ, có kiểm tra quyền) để hiện ảnh nhỏ. */
const props = defineProps<{ id: number; mime: string | null; hasFile: boolean }>()
const url = ref<string | null>(null)
const loading = ref(false)
const isImage = () => !!props.mime?.startsWith('image/')

watch(
  () => props.id,
  async () => {
    if (!props.hasFile || !isImage()) return
    loading.value = true
    try {
      const blob = await fetchAttachment(props.id)
      url.value = URL.createObjectURL(blob)
    } catch {
      url.value = null
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => url.value && URL.revokeObjectURL(url.value))
</script>

<template>
  <img v-if="url" :src="url" alt="" class="size-full object-cover" />
  <span v-else class="flex size-full items-center justify-center bg-surface-2 text-muted">
    <Loader2 v-if="loading" class="size-4 animate-spin" />
    <ImageIcon v-else-if="isImage()" class="size-5" />
    <FileSpreadsheet v-else-if="mime?.includes('sheet') || mime?.includes('excel')" class="size-5" />
    <FileText v-else class="size-5" />
  </span>
</template>
