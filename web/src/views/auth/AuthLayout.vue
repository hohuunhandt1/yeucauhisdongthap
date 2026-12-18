<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>

<template>
  <div class="grid min-h-dvh lg:grid-cols-[1fr_520px]">
    <div class="relative hidden overflow-hidden bg-brand-700 lg:block">
      <div class="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,#1b84d0_0,transparent_45%),radial-gradient(circle_at_80%_90%,#082a46_0,transparent_55%)]"></div>
      <div class="relative flex h-full flex-col justify-between p-12 text-white">
        <div class="flex items-center gap-3"><img src="/favicon.svg" alt="" class="size-10 rounded-xl ring-2 ring-white/30" /><span class="font-semibold">Quản lý yêu cầu HIS – Đồng Tháp</span></div>
        <div>
          <h1 class="max-w-md text-3xl leading-tight font-bold">Theo dõi mọi yêu cầu HIS, từ lúc đơn vị báo đến khi hoàn thành.</h1>
          <ul class="mt-6 space-y-2 text-brand-100">
            <li>• Việc của tôi lên đầu, theo đúng vai trò</li>
            <li>• Duyệt, giao việc, test, xác nhận trên một màn hình</li>
            <li>• Tính giờ làm việc thực tế cho từng bước</li>
          </ul>
        </div>
        <p class="text-xs text-brand-200">Nhóm HIS L2 · Đồng Tháp</p>
      </div>
    </div>
    <div class="flex flex-col justify-center bg-surface px-6 py-10 sm:px-12">
      <div class="mx-auto w-full max-w-sm">
        <div class="mb-8 flex items-center gap-3 lg:hidden"><img src="/favicon.svg" alt="" class="size-10 rounded-xl" /><span class="font-semibold">Quản lý yêu cầu HIS – Đồng Tháp</span></div>
        <slot />
        <p class="mt-10 text-center text-xs text-muted">Bản mẫu giao diện · <RouterLink to="/" class="underline">vào thẳng app</RouterLink></p>
      </div>
    </div>
  </div>
</template>
