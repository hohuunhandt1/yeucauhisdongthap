<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'reka-ui'
import { ChevronsLeft, LogOut, MessageSquarePlus, Menu, Moon, Plus, Search, Settings, Sun, UserRound, X } from 'lucide-vue-next'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import UiToaster from '@/components/ui/UiToaster.vue'
import TaskDetail from './TaskDetail.vue'
import CommandPalette from './CommandPalette.vue'
import TransitionDialog from './TransitionDialog.vue'
import NotificationBell from './NotificationBell.vue'
import FeedbackDialog from './FeedbackDialog.vue'
import { loadUnits } from '@/api/admin'
import { useQuery } from '@tanstack/vue-query'
import { myWork } from '@/api/workflow'
import { useWorkflow } from '@/stores/workflow'
import { supabase } from '@/lib/supabase'
import { NAV } from './nav'
import { ROLE_LABELS } from '@/lib/domain'
import { isDark, toggleTheme } from '@/lib/theme'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'

const auth = useAuth()
usePeople().load()
let leaving = false // tự bấm Đăng xuất: không báo "phiên đã kết thúc"
async function logout() {
  leaving = true
  await auth.signOut()
  await router.replace('/dang-nhap')
}
const route = useRoute()
const router = useRouter()
const collapsed = ref(localStorage.getItem('sidebar') === 'mini')
const mobileNav = ref(false)
const palette = ref(false)
// Phiên kết thúc khi đang mở app (đăng xuất ở máy khác, hết hạn): về trang đăng nhập.
watch(() => auth.signedIn, (v, old) => {
  if (old && !v && !leaving) {
    auth.notice = 'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.'
    router.replace({ path: '/dang-nhap', query: { next: route.fullPath } })
  }
})
watch(collapsed, (v) => localStorage.setItem('sidebar', v ? 'mini' : 'full'))
watch(() => route.path, () => (mobileNav.value = false))

/** Nhãn vai trò ở góc dưới thanh bên: mỗi vai trò một màu, luôn kèm chữ. */
const roleChip = computed(() => ({
  LEAD: 'bg-amber-300 text-amber-950',
  BA: 'bg-sky-300 text-sky-950',
  DEV: 'bg-violet-300 text-violet-950',
})[auth.profile?.role ?? 'BA'])
const roleShort = computed(() => ({ LEAD: 'TL', BA: 'BA', DEV: 'DEV' })[auth.profile?.role ?? 'BA'])

const nav = computed(() => NAV.filter((n) => !n.leadOnly || auth.profile?.role === 'LEAD'))

/** Số trên menu: việc đang chờ mình; Hàng chờ Team Lead = chờ duyệt + chờ xác nhận. */
const work = useQuery({ queryKey: ['my-work'], queryFn: myWork, staleTime: 30_000, refetchInterval: 120_000 })
function badge(to: string) {
  const c = work.data.value?.counts
  if (!c) return 0
  if (to === '/') return c.waiting
  if (to === '/hang-cho') return c.my_approval + c.my_confirm
  return 0
}

/** Realtime: task nào đổi (người khác chuyển bước, sửa) thì các danh sách đang mở tự tải lại (gom 0,8 giây). */
const wf = useWorkflow()
let rtTimer: ReturnType<typeof setTimeout> | undefined
const channel = supabase
  ?.channel('tasks-live')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
    clearTimeout(rtTimer)
    rtTimer = setTimeout(() => wf.refresh(), 800)
  })
  .subscribe()
onBeforeUnmount(() => {
  clearTimeout(rtTimer)
  if (channel) supabase?.removeChannel(channel)
})

/** Ngăn kéo chi tiết task: mở khi URL có ?task=DTP-xxxx (giữ nguyên trang danh sách/board phía sau). */
const drawerId = computed(() => (typeof route.query.task === 'string' ? route.query.task : ''))
const drawerOpen = computed({
  get: () => !!drawerId.value,
  set: (v) => {
    if (!v) {
      const q = { ...route.query }
      delete q.task
      router.replace({ query: q })
    }
  },
})

function onKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    palette.value = true
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
/** Đơn vị lấy từ CSDL (Team Lead thêm / sửa ở Cài đặt → Đơn vị). Lỗi thì dùng danh sách có sẵn. */
onMounted(() => { loadUnits().catch(() => {}) })
const feedback = ref(false)
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="flex min-h-dvh">
    <!-- Thanh bên (máy tính) / menu trượt (điện thoại) -->
    <div v-if="mobileNav" class="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" @click="mobileNav = false"></div>
    <aside
      class="fixed inset-y-0 left-0 z-30 flex flex-col bg-brand-950 text-brand-100 transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0"
      :class="[collapsed ? 'lg:w-[68px]' : 'lg:w-60', mobileNav ? 'w-64 translate-x-0' : 'w-64 -translate-x-full']"
    >
      <div class="flex h-14 items-center gap-2.5 px-4">
        <img src="/favicon.svg" alt="" class="size-8 shrink-0 rounded-lg" />
        <div v-if="!collapsed || mobileNav" class="min-w-0 leading-tight">
          <div class="truncate text-[13px] font-semibold text-white">Quản lý yêu cầu HIS</div>
          <div class="text-[11px] text-brand-300">Đồng Tháp</div>
        </div>
        <button class="ml-auto rounded-md p-1 hover:bg-white/10 lg:hidden" aria-label="Đóng menu" @click="mobileNav = false"><X class="size-5" /></button>
      </div>
      <div class="px-3 pb-2">
        <RouterLink
          to="/tasks/moi"
          class="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-brand-600 text-[13px] font-semibold text-white hover:bg-brand-500"
          :title="collapsed ? 'Tạo yêu cầu' : undefined"
          ><Plus class="size-4" /><span v-if="!collapsed || mobileNav">Tạo yêu cầu</span></RouterLink
        >
      </div>
      <nav class="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
        <RouterLink
          v-for="n in nav"
          :key="n.to"
          :to="n.to"
          class="flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium transition-colors"
          :class="(n.to === '/' ? route.path === '/' : route.path.startsWith(n.to)) ? 'bg-white/12 text-white' : 'text-brand-200 hover:bg-white/6 hover:text-white'"
          :title="collapsed ? n.label : undefined"
        >
          <component :is="n.icon" class="size-[18px] shrink-0" />
          <span v-if="!collapsed || mobileNav" class="flex-1 truncate">{{ n.label }}</span>
          <span v-if="badge(n.to) && (!collapsed || mobileNav)" class="rounded-full bg-brand-500 px-1.5 text-[11px] leading-[18px] font-semibold text-white tabular-nums">{{ badge(n.to) }}</span>
        </RouterLink>
      </nav>
      <button
        class="mx-3 mb-1 flex h-9 items-center gap-3 rounded-lg px-2.5 text-[13px] font-medium text-brand-200 hover:bg-white/6 hover:text-white"
        :title="collapsed ? 'Góp ý / báo lỗi' : undefined"
        @click="feedback = true"
      >
        <MessageSquarePlus class="size-[18px] shrink-0" /><span v-if="!collapsed || mobileNav" class="flex-1 truncate text-left">Góp ý / báo lỗi</span>
      </button>
      <!-- Tài khoản đang đăng nhập: luôn thấy mình đang là Team Lead / BA / DEV -->
      <div class="mx-3 border-t border-white/10"></div>
      <RouterLink
        v-if="auth.profile"
        to="/cai-dat"
        class="mx-3 mt-1 flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-white/6"
        :class="collapsed && !mobileNav ? 'justify-center' : ''"
        :title="`${auth.profile.name || auth.profile.email} · ${ROLE_LABELS[auth.profile.role]}`"
      >
        <span class="relative shrink-0">
          <UserAvatar :name="auth.profile.name || auth.profile.email" size="md" />
          <span v-if="collapsed && !mobileNav" class="absolute -right-1.5 -bottom-1 rounded px-1 text-[9px] leading-[14px] font-bold ring-2 ring-brand-950" :class="roleChip">{{ roleShort }}</span>
        </span>
        <span v-if="!collapsed || mobileNav" class="min-w-0 flex-1 leading-tight">
          <span class="block truncate text-[13px] font-semibold text-white">{{ auth.profile.name || auth.profile.email }}</span>
          <span class="mt-1 inline-block rounded px-1.5 text-[11px] leading-[18px] font-semibold" :class="roleChip">{{ ROLE_LABELS[auth.profile.role] }}</span>
        </span>
      </RouterLink>
      <button class="mx-3 mb-3 hidden h-9 items-center gap-3 rounded-lg px-2.5 text-[13px] text-brand-300 hover:bg-white/6 lg:flex" @click="collapsed = !collapsed">
        <ChevronsLeft class="size-[18px] transition-transform" :class="collapsed && 'rotate-180'" /><span v-if="!collapsed">Thu gọn</span>
      </button>
      <FeedbackDialog v-model:open="feedback" />
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <!-- Thanh trên -->
      <header class="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-line bg-surface/90 px-3 backdrop-blur sm:px-5">
        <button class="rounded-md p-1.5 hover:bg-surface-2 lg:hidden" aria-label="Mở menu" @click="mobileNav = true"><Menu class="size-5" /></button>
        <button
          class="flex h-9 min-w-0 items-center gap-2 rounded-lg border border-line bg-canvas px-3 text-[13px] text-muted hover:border-brand-300 sm:w-80"
          @click="palette = true"
        >
          <Search class="size-4 shrink-0" /><span class="hidden truncate sm:inline">Tìm task, mã DTP, trang…</span>
          <kbd class="ml-auto hidden rounded border border-line bg-surface px-1.5 text-[11px] sm:inline">Ctrl K</kbd>
        </button>

        <div class="ml-auto flex items-center gap-1 sm:gap-2">
          <UiButton variant="ghost" size="icon" :title="isDark ? 'Giao diện sáng' : 'Giao diện tối'" @click="toggleTheme"><Sun v-if="isDark" /><Moon v-else /></UiButton>

          <NotificationBell />

          <DropdownMenuRoot>
            <DropdownMenuTrigger class="rounded-full" aria-label="Tài khoản"><UserAvatar :name="auth.profile?.name || auth.profile?.email" size="md" /></DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent align="end" :side-offset="8" class="card z-50 w-64 p-1.5 shadow-xl">
                <DropdownMenuLabel class="px-2.5 py-2">
                  <div class="font-semibold">{{ auth.profile?.name }}</div>
                  <div class="text-xs text-muted">{{ auth.profile?.email }} · {{ auth.profile ? ROLE_LABELS[auth.profile.role] : '' }}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator class="my-1 h-px bg-line" />
                <DropdownMenuItem class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-surface-2" @select="router.push('/cai-dat')"><UserRound class="size-4" />Cài đặt của tôi</DropdownMenuItem>
                <DropdownMenuItem class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-[13px] outline-none data-highlighted:bg-surface-2" @select="router.push('/cai-dat?tab=bao-mat')"><Settings class="size-4" />Bảo mật &amp; mật khẩu</DropdownMenuItem>
                <DropdownMenuSeparator class="my-1 h-px bg-line" />
                <DropdownMenuItem class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-[13px] text-red-700 outline-none data-highlighted:bg-red-50 dark:text-red-400 dark:data-highlighted:bg-red-950" @select="logout"><LogOut class="size-4" />Đăng xuất</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </div>
      </header>

      <main class="min-w-0 flex-1">
        <RouterView />
      </main>
    </div>

    <UiModal v-model:open="drawerOpen" side="right">
      <template v-if="drawerId">
        <TaskDetail :task-id="drawerId" mode="drawer" @close="drawerOpen = false" />
      </template>
    </UiModal>
    <CommandPalette v-model:open="palette" />
    <TransitionDialog />
    <UiToaster />
  </div>
</template>
