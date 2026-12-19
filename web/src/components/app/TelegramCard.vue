<script setup lang="ts">
// Kết nối Telegram (Cài đặt → Thông báo): web tạo mã dùng 1 lần, mở t.me/<bot>?start=<mã>; người dùng bấm Start,
// webhook ghép chat vào tài khoản. Team Lead thiết lập bot lần đầu (sau khi dán TELEGRAM_BOT_TOKEN vào Supabase).
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Send } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { telegramBotName, telegramLink, telegramSetup, telegramTest, telegramUnlink } from '@/api/notifications'

const auth = useAuth()
const ui = useUi()
const bot = ref<string | null>(null)
const busy = ref(false)
const waiting = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

const connected = computed(() => !!auth.profile?.telegram_chat_id)
const enabled = computed(() => !!auth.profile?.notify_telegram)

onMounted(async () => { bot.value = await telegramBotName().catch(() => '') })
onBeforeUnmount(() => clearInterval(timer))

async function run(fn: () => Promise<unknown>, ok?: string) {
  busy.value = true
  try { await fn(); if (ok) ui.toast(ok, 'ok') } catch (e) { ui.toast((e as Error).message, 'error') } finally { busy.value = false }
}

const setup = () => run(async () => { bot.value = (await telegramSetup()).bot }, 'Đã thiết lập bot Telegram')

function connect() {
  run(async () => {
    const r = await telegramLink()
    window.open(r.url, '_blank', 'noopener')
    waiting.value = true
    let n = 0
    clearInterval(timer)
    timer = setInterval(async () => {
      n++
      await auth.loadProfile()
      if (connected.value || n >= 60) {
        clearInterval(timer)
        waiting.value = false
        if (connected.value) ui.toast('Đã kết nối Telegram', 'ok')
      }
    }, 3000)
  })
}

const test = () => run(() => telegramTest(), 'Đã gửi tin thử, hãy xem Telegram')
const unlink = () => run(async () => { await telegramUnlink(); await auth.loadProfile() }, 'Đã hủy kết nối Telegram')
const toggle = () => run(async () => {
  const err = await auth.updateMe({ notify_telegram: !enabled.value })
  if (err) throw new Error(err)
})
</script>

<template>
  <div class="flex items-start gap-3 rounded-lg border p-4" :class="connected && enabled ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-900/30' : 'border-line'">
    <Send class="mt-0.5 size-4 shrink-0" />
    <div class="min-w-0 flex-1 space-y-2">
      <div>
        <b>Telegram</b>
        <span v-if="bot === null" class="block text-[13px] text-muted">Đang tải…</span>
        <span v-else-if="!bot" class="block text-[13px] text-muted">Team Lead chưa thiết lập bot.</span>
        <span v-else-if="connected" class="block text-[13px] text-muted">Đã kết nối với @{{ bot }}{{ enabled ? '' : ' (đang tắt)' }}</span>
        <span v-else-if="waiting" class="block text-[13px] text-muted">Bấm <b>Start</b> trong Telegram vừa mở; trang này tự cập nhật.</span>
        <span v-else class="block text-[13px] text-muted">Nhận thông báo qua bot @{{ bot }}.</span>
      </div>
      <div class="flex flex-wrap gap-2">
        <UiButton v-if="!bot && auth.isLead" size="sm" variant="outline" :disabled="busy" @click="setup">Thiết lập bot</UiButton>
        <UiButton v-if="bot && !connected" size="sm" variant="primary" :disabled="busy || waiting" @click="connect">Kết nối Telegram</UiButton>
        <template v-if="bot && connected">
          <UiButton size="sm" variant="outline" :disabled="busy" @click="toggle">{{ enabled ? 'Tạm tắt' : 'Bật lại' }}</UiButton>
          <UiButton size="sm" variant="outline" :disabled="busy || !enabled" @click="test">Gửi thử</UiButton>
          <UiButton size="sm" variant="ghost" :disabled="busy" @click="unlink">Hủy kết nối</UiButton>
        </template>
        <UiButton v-if="bot && auth.isLead" size="sm" variant="ghost" :disabled="busy" title="Đăng ký lại webhook (khi đổi token bot)" @click="setup">Thiết lập lại</UiButton>
      </div>
    </div>
  </div>
</template>
