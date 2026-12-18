<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { appEnv, supabaseConfigured } from '@/lib/supabase'

/**
 * Trang Tuần 0: xác nhận web đã build/deploy được và kiểm tra kết nối Supabase.
 * Sẽ được thay bằng trang đăng nhập ở Tuần 2.
 */
type Check = 'idle' | 'checking' | 'ok' | 'fail'
const supabaseCheck = ref<Check>(supabaseConfigured ? 'checking' : 'idle')
const supabaseError = ref('')
const dark = ref(document.documentElement.classList.contains('dark'))

async function checkSupabase() {
  if (!supabaseConfigured) return
  supabaseCheck.value = 'checking'
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    })
    supabaseCheck.value = res.ok ? 'ok' : 'fail'
    if (!res.ok) supabaseError.value = `HTTP ${res.status}`
  } catch (e) {
    supabaseCheck.value = 'fail'
    supabaseError.value = e instanceof Error ? e.message : String(e)
  }
}

function toggleTheme() {
  dark.value = !dark.value
  document.documentElement.classList.toggle('dark', dark.value)
  localStorage.setItem('theme', dark.value ? 'dark' : 'light')
}

onMounted(checkSupabase)

const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
const statuses = [
  ['Nháp', 'bg-st-draft'],
  ['Chờ Team Lead duyệt', 'bg-st-pending'],
  ['Cần bổ sung thông tin', 'bg-st-needinfo'],
  ['Đã duyệt – chờ DEV', 'bg-st-todo'],
  ['Đang thực hiện', 'bg-st-inprogress'],
  ['Chờ BA test', 'bg-st-readytest'],
  ['Kiểm tra chưa OK', 'bg-st-testfail'],
  ['Kiểm tra OK – chờ xác nhận', 'bg-st-testok'],
  ['Hoàn thành', 'bg-st-done'],
]
const shadeClass: Record<number, string> = {
  50: 'bg-brand-50', 100: 'bg-brand-100', 200: 'bg-brand-200', 300: 'bg-brand-300', 400: 'bg-brand-400',
  500: 'bg-brand-500', 600: 'bg-brand-600', 700: 'bg-brand-700', 800: 'bg-brand-800', 900: 'bg-brand-900',
  950: 'bg-brand-950',
}
</script>

<template>
  <div class="min-h-screen">
    <header class="bg-brand-600 text-white">
      <div class="mx-auto flex max-w-4xl items-center gap-3 px-6 py-4">
        <img src="/favicon.svg" alt="" class="h-8 w-8 rounded-md ring-2 ring-white/40" />
        <div class="flex-1">
          <h1 class="text-lg font-semibold leading-tight">Quản lý yêu cầu HIS – Đồng Tháp</h1>
          <p class="text-sm text-brand-100">Phiên bản web mới · đang dựng (Tuần 0)</p>
        </div>
        <span class="rounded-full bg-white/15 px-3 py-1 text-xs font-medium uppercase tracking-wide">{{ appEnv }}</span>
        <button
          class="rounded-md px-3 py-1.5 text-sm font-medium hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          @click="toggleTheme"
        >
          {{ dark ? 'Giao diện sáng' : 'Giao diện tối' }}
        </button>
      </div>
    </header>

    <main class="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <section class="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-brand-800 dark:bg-brand-900">
        <h2 class="mb-4 text-base font-semibold">Tình trạng thiết lập</h2>
        <ul class="space-y-3 text-sm">
          <li class="flex items-center gap-3">
            <span class="h-2.5 w-2.5 rounded-full bg-st-testok"></span>
            Web build và chạy được
          </li>
          <li class="flex items-center gap-3">
            <span
              class="h-2.5 w-2.5 rounded-full"
              :class="{
                'bg-st-draft': supabaseCheck === 'idle',
                'bg-st-pending animate-pulse': supabaseCheck === 'checking',
                'bg-st-testok': supabaseCheck === 'ok',
                'bg-st-testfail': supabaseCheck === 'fail',
              }"
            ></span>
            <span v-if="supabaseCheck === 'idle'">Chưa cấu hình Supabase (thiếu <code>VITE_SUPABASE_URL</code> / <code>VITE_SUPABASE_ANON_KEY</code>)</span>
            <span v-else-if="supabaseCheck === 'checking'">Đang kiểm tra kết nối Supabase…</span>
            <span v-else-if="supabaseCheck === 'ok'">Kết nối Supabase thành công</span>
            <span v-else>Không kết nối được Supabase: {{ supabaseError }}</span>
          </li>
        </ul>
      </section>

      <section class="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-brand-800 dark:bg-brand-900">
        <h2 class="mb-1 text-base font-semibold">Màu chủ đạo (tạm thời)</h2>
        <p class="mb-4 text-sm text-slate-500 dark:text-slate-400">Xanh nước biển theo logo VNPT; mã chính xác chốt ở Tuần 1.</p>
        <div class="grid grid-cols-11 gap-1.5">
          <div v-for="s in shades" :key="s" class="text-center text-[11px] text-slate-500 dark:text-slate-400">
            <div class="mb-1 h-10 rounded-md ring-1 ring-black/5" :class="shadeClass[s]"></div>
            {{ s }}
          </div>
        </div>
        <h3 class="mt-6 mb-3 text-sm font-semibold">9 trạng thái</h3>
        <div class="flex flex-wrap gap-2">
          <span
            v-for="[name, cls] in statuses"
            :key="name"
            class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium dark:bg-brand-800"
          >
            <span class="h-2 w-2 rounded-full" :class="cls"></span>{{ name }}
          </span>
        </div>
      </section>
    </main>
  </div>
</template>
