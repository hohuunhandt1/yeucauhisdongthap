<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { Construction, List, Plus } from 'lucide-vue-next'
import { useAuth } from '@/stores/auth'

/** Trang chưa làm xong: chưa có dữ liệu thật thì không hiện gì giả, chỉ báo tuần sẽ có. */
const route = useRoute()
const auth = useAuth()
const title = computed(() => String(route.meta.title ?? ''))
const week = computed(() => String(route.meta.week ?? ''))
const about = computed(() => String(route.meta.about ?? ''))
const hello = computed(() => {
  const h = new Date().getHours()
  return h < 11 ? 'Chào buổi sáng' : h < 13 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối'
})
const name = computed(() => auth.profile?.name?.trim().split(/\s+/).pop() ?? '')
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 py-8 sm:px-6">
    <h1 v-if="route.path === '/'" class="text-xl font-semibold">{{ hello }}<template v-if="name">, {{ name }}</template></h1>
    <h1 v-else class="text-xl font-semibold">{{ title }}</h1>

    <div class="card mt-5 flex flex-col items-center px-6 py-12 text-center">
      <span class="flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-brand-950 dark:text-brand-300"><Construction class="size-6" /></span>
      <h2 class="mt-4 font-semibold">Trang "{{ title }}" có ở {{ week }}</h2>
      <p class="mt-1.5 max-w-md text-[13px] text-muted">{{ about }}</p>
      <div class="mt-6 flex flex-wrap justify-center gap-2">
        <RouterLink to="/tasks" class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-[13px] font-medium hover:bg-surface-2"><List class="size-4" />Danh sách task</RouterLink>
        <RouterLink to="/tasks/moi" class="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 text-[13px] font-semibold text-white hover:bg-brand-500"><Plus class="size-4" />Tạo yêu cầu</RouterLink>
      </div>
    </div>
  </div>
</template>
