<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { DialogContent, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { CornerDownLeft, FileText, Search } from 'lucide-vue-next'
import StatusBadge from '@/components/ui/StatusBadge.vue'
import { normalize } from '@/lib/domain'
import { useAuth } from '@/stores/auth'
import { searchTasks, type TaskRow } from '@/api/tasks'
import { NAV } from './nav'

/** Bảng lệnh Ctrl+K: gõ mã DTP-0012 / một phần tiêu đề để mở task (tìm trên dữ liệu thật), hoặc tên trang để chuyển trang. */
const open = defineModel<boolean>('open', { required: true })
const auth = useAuth()
const router = useRouter()
const q = ref('')
const idx = ref(0)
watch(open, (v) => {
  if (v) {
    q.value = ''
    idx.value = 0
    runSearch()
  }
})

// Tìm task trên máy chủ: chờ 250 ms sau khi ngừng gõ; bỏ kết quả cũ nếu đã gõ tiếp.
const found = ref<TaskRow[]>([])
const searching = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let ticket = 0
function runSearch() {
  clearTimeout(timer)
  const my = ++ticket
  timer = setTimeout(async () => {
    searching.value = true
    try {
      // Gõ số trơn (467) thì hiểu là mã task DTP-0467.
      const text = /^\d{1,6}$/.test(q.value.trim()) ? `DTP-${q.value.trim()}` : q.value.trim()
      const r = await searchTasks({ ...(text ? { text } : {}), sort: 'updated_desc', page_size: text ? 8 : 5 })
      if (my === ticket) found.value = r.items
    } catch {
      if (my === ticket) found.value = []
    } finally {
      if (my === ticket) searching.value = false
    }
  }, 250)
}
watch(q, runSearch)

type Item = { kind: 'page'; label: string; to: string; icon: unknown } | { kind: 'task'; id: string; label: string; status: import('@/lib/domain').StatusCode }
const items = computed<Item[]>(() => {
  const n = normalize(q.value.trim())
  const num = /^(dtp-?)?0*(\d+)$/i.exec(q.value.trim())?.[2]
  const pages: Item[] = NAV.filter((p) => !p.leadOnly || auth.profile?.role === 'LEAD')
    .filter((p) => !n || normalize(p.label).includes(n))
    .map((p) => ({ kind: 'page', label: p.label, to: p.to, icon: p.icon }))
  pages.push(...(!n || normalize('tạo yêu cầu mới').includes(n) ? [{ kind: 'page' as const, label: 'Tạo yêu cầu mới', to: '/tasks/moi', icon: FileText }] : []))
  const tasks: Item[] = found.value.map((t) => ({ kind: 'task', id: t.id, label: t.title, status: t.status }))
  return num ? [...tasks, ...pages] : [...pages, ...tasks]
})
watch(items, () => (idx.value = 0))

function go(it: Item | undefined) {
  if (!it) return
  open.value = false
  if (it.kind === 'page') router.push(it.to)
  else if (router.currentRoute.value.path.startsWith('/tasks')) router.push({ query: { ...router.currentRoute.value.query, task: it.id } })
  else router.push({ path: '/tasks', query: { task: it.id } })
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') idx.value = Math.min(idx.value + 1, items.value.length - 1)
  else if (e.key === 'ArrowUp') idx.value = Math.max(idx.value - 1, 0)
  else if (e.key === 'Enter') go(items.value[idx.value])
  else return
  e.preventDefault()
}
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="fixed inset-0 z-40 bg-slate-950/40" />
      <DialogContent class="card fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden shadow-2xl" @keydown="onKey">
        <DialogTitle class="sr-only">Bảng lệnh</DialogTitle>
        <div class="flex items-center gap-2 border-b border-line px-4">
          <Search class="size-4 text-muted" />
          <input v-model="q" autofocus class="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted" placeholder="Gõ mã task (DTP-0012), tiêu đề hoặc tên trang…" />
          <kbd class="rounded border border-line px-1.5 text-[11px] text-muted">Esc</kbd>
        </div>
        <ul class="max-h-[50vh] overflow-y-auto p-1.5 scroll-thin">
          <li v-for="(it, i) in items" :key="it.kind + (it.kind === 'task' ? it.id : it.to)">
            <button
              class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left"
              :class="i === idx ? 'bg-brand-50 text-brand-900 dark:bg-brand-900 dark:text-white' : ''"
              @mouseenter="idx = i"
              @click="go(it)"
            >
              <template v-if="it.kind === 'page'">
                <component :is="it.icon" class="size-4 text-muted" /><span class="flex-1">{{ it.label }}</span>
                <span class="text-xs text-muted">Trang</span>
              </template>
              <template v-else>
                <span class="w-[72px] shrink-0 font-mono text-[13px] font-semibold text-brand-700 dark:text-brand-300">{{ it.id }}</span>
                <span class="min-w-0 flex-1 truncate">{{ it.label }}</span>
                <StatusBadge :status="it.status" size="sm" />
              </template>
              <CornerDownLeft v-if="i === idx" class="size-3.5 text-muted" />
            </button>
          </li>
          <li v-if="!items.length" class="px-3 py-6 text-center text-muted">{{ searching ? 'Đang tìm…' : 'Không tìm thấy' }}</li>
        </ul>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
