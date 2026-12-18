<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'
import { ChevronLeft } from 'lucide-vue-next'
import TaskDetail from '@/components/app/TaskDetail.vue'

const route = useRoute()
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 py-4 sm:px-6">
    <RouterLink to="/tasks" class="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink"><ChevronLeft class="size-4" />Danh sách task</RouterLink>
    <div class="card overflow-hidden lg:h-[calc(100dvh-8rem)]">
      <TaskDetail :task-id="String(route.params.id)" mode="page" />
    </div>
  </div>
</template>
