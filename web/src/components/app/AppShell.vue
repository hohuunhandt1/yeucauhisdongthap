<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator,
  DropdownMenuTrigger, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger,
} from 'reka-ui'
import { Bell, ChevronsLeft, LogOut, Menu, Moon, Plus, Search, Settings, Sun, UserRound, X, FlaskConical } from 'lucide-vue-next'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import UiToaster from '@/components/ui/UiToaster.vue'
import TaskDetail from './TaskDetail.vue'
import ProtoTaskDetail from './ProtoTaskDetail.vue'
import TransitionDialog from './TransitionDialog.vue'
import CommandPalette from './CommandPalette.vue'
import { NAV } from './nav'
import { ROLE_LABELS, type Role } from '@/lib/domain'
import { isDark, toggleTheme } from '@/lib/theme'
import { timeAgo } from '@/lib/format'
import { useProto } from '@/stores/proto'
import { useAuth } from '@/stores/auth'
import { usePeople } from '@/stores/people'

const store = useProto()
const auth = useAuth()
/** Công tắc đổi vai trò giả chỉ còn khi chạy trên máy phát triển. */
const devSwitcher = import.meta.env.DEV
usePeople().load()
// Board, Hàng chờ, Trang chủ, Báo cáo còn dùng dữ liệu mẫu (Tuần 4–5): xem theo đúng vai trò thật của người đăng nhập.
watch(() => auth.profile?.role, (r) => r && store.me.role !== r && store.switchRole(r), { immediate: true })
/** Trang Danh sách / Tạo / Sửa / Chi tiết task đã dùng dữ liệu thật (Tuần 3). */
const realPage = computed(() => route.path.startsWith('/tasks'))
const showMockBanner = computed(() => !route.path.startsWith('/cai-dat') && !realPage.value)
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

const nav = computed(() => NAV.filter((n) => !n.leadOnly || store.me.role === 'LEAD'))
const leadQueue = computed(() => store.visibleTasks.filter((t) => t.status === 'PENDING_APPROVAL' || t.status === 'TEST_OK').length)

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
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

function openNotif(taskId: string, id: string) {
  const n = store.db.notifications.find((x) => x.id === id)
  if (n) n.read = true
  router.push({ query: { ...route.query, task: taskId } })
}
const roles: Role[] = ['LEAD', 'BA', 'DEV']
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
          <span v-if="n.to === '/hang-cho' && leadQueue && (!collapsed || mobileNav)" class="rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-amber-950">{{ leadQueue }}</span>
        </RouterLink>
      </nav>
      <button class="mx-3 mb-3 hidden h-9 items-center gap-3 rounded-lg px-2.5 text-[13px] text-brand-300 hover:bg-white/6 lg:flex" @click="collapsed = !collapsed">
        <ChevronsLeft class="size-[18px] transition-transform" :class="collapsed && 'rotate-180'" /><span v-if="!collapsed">Thu gọn</span>
      </button>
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
          <!-- Chỉ có trong bản mẫu: xem giao diện theo vai trò -->
          <div v-if="devSwitcher" class="flex items-center gap-1 rounded-lg border border-dashed border-amber-400 bg-amber-50 p-0.5 dark:bg-amber-950/40" title="Chỉ trên máy phát triển: đổi vai trò dữ liệu mẫu">
            <FlaskConical class="ml-1.5 hidden size-4 text-amber-700 sm:block dark:text-amber-400" />
            <button
              v-for="r in roles"
              :key="r"
              class="rounded-md px-2 py-1 text-xs font-semibold"
              :class="store.me.role === r ? 'bg-amber-500 text-white' : 'text-amber-900 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/50'"
              @click="store.switchRole(r)"
            >
              {{ r === 'LEAD' ? 'Lead' : r }}
            </button>
          </div>

          <UiButton variant="ghost" size="icon" :title="isDark ? 'Giao diện sáng' : 'Giao diện tối'" @click="toggleTheme"><Sun v-if="isDark" /><Moon v-else /></UiButton>

          <PopoverRoot>
            <PopoverTrigger class="relative inline-flex size-9 items-center justify-center rounded-lg hover:bg-surface-2" aria-label="Thông báo">
              <Bell class="size-[18px]" />
              <span v-if="store.unread" class="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{{ store.unread }}</span>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent align="end" :side-offset="8" class="card z-50 w-[min(380px,calc(100vw-1rem))] shadow-xl">
                <div class="flex items-center justify-between border-b border-line px-4 py-2.5">
                  <b>Thông báo</b>
                  <button class="text-xs text-brand-700 hover:underline dark:text-brand-300" @click="store.markAllRead()">Đánh dấu đã đọc</button>
                </div>
                <ul class="max-h-96 overflow-y-auto scroll-thin">
                  <li v-for="n in store.myNotifications.slice(0, 15)" :key="n.id">
                    <button class="flex w-full gap-3 px-4 py-2.5 text-left hover:bg-surface-2" @click="openNotif(n.taskId, n.id)">
                      <span class="mt-1.5 size-2 shrink-0 rounded-full" :class="n.read ? 'bg-transparent' : 'bg-brand-600'"></span>
                      <span class="min-w-0 flex-1">
                        <span class="block text-[13px]" :class="!n.read && 'font-medium'">{{ n.text }}</span>
                        <span class="text-xs text-muted">{{ timeAgo(n.at) }}</span>
                      </span>
                    </button>
                  </li>
                  <li v-if="!store.myNotifications.length" class="px-4 py-8 text-center text-muted">Không có thông báo</li>
                </ul>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>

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

      <div v-if="showMockBanner" class="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
        <b>Dữ liệu mẫu:</b> trang này còn dùng dữ liệu giả để xem giao diện (dữ liệu thật có ở Tuần 4–5). Task thật xem ở <RouterLink to="/tasks" class="font-semibold underline">Danh sách task</RouterLink>.
      </div>
      <main class="min-w-0 flex-1">
        <RouterView :key="store.me.id" />
      </main>
    </div>

    <UiModal v-model:open="drawerOpen" side="right">
      <template v-if="drawerId">
        <TaskDetail v-if="realPage" :task-id="drawerId" mode="drawer" @close="drawerOpen = false" />
        <ProtoTaskDetail v-else :task-id="drawerId" mode="drawer" @close="drawerOpen = false" />
      </template>
    </UiModal>
    <TransitionDialog />
    <CommandPalette v-model:open="palette" />
    <UiToaster />
  </div>
</template>
