<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Info, Mail, TriangleAlert } from 'lucide-vue-next'
import AuthLayout from './AuthLayout.vue'
import GoogleButton from './GoogleButton.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { EMAIL_RE, GENERIC_OTP_SENT, GENERIC_RESET_SENT, safeNext, urlAuthError } from '@/lib/auth-rules'
import { supabaseConfigured } from '@/lib/supabase'
import { useAuth } from '@/stores/auth'

const auth = useAuth()
const route = useRoute()
const router = useRouter()

const mode = ref<'otp' | 'password' | 'forgot'>('otp')
const step = ref<'email' | 'code'>('email')
const email = ref(localStorage.getItem('lastEmail') ?? '')
const password = ref('')
const code = ref(['', '', '', '', '', ''])
const boxes = ref<HTMLInputElement[]>([])
const busy = ref(false)
const error = ref('')
const info = ref('')
const resetSent = ref(false)
const cooldown = ref(0)
let timer: number | undefined

const emailOk = computed(() => EMAIL_RE.test(email.value.trim()))
const next = computed(() => safeNext(route.query.next))

onMounted(() => {
  const urlErr = urlAuthError(window.location.href)
  if (urlErr) {
    error.value = urlErr
    history.replaceState(null, '', window.location.pathname + (route.query.next ? `?next=${encodeURIComponent(next.value)}` : ''))
  }
  if (auth.notice) {
    info.value = auth.notice
    auth.notice = ''
  }
})
onBeforeUnmount(() => clearInterval(timer))

function startCooldown() {
  cooldown.value = 60
  clearInterval(timer)
  timer = window.setInterval(() => {
    if (--cooldown.value <= 0) clearInterval(timer)
  }, 1000)
}
function switchMode(m: typeof mode.value) {
  mode.value = m
  step.value = 'email'
  error.value = ''
  info.value = ''
  resetSent.value = false
}

async function run(fn: () => Promise<string>) {
  busy.value = true
  error.value = ''
  try {
    return await fn()
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
async function done() {
  localStorage.setItem('lastEmail', email.value.trim())
  await router.replace(next.value)
}

async function sendOtp() {
  if (!emailOk.value || busy.value) return
  const err = await run(() => auth.sendOtp(email.value))
  if (err) return (error.value = err)
  info.value = GENERIC_OTP_SENT
  code.value = ['', '', '', '', '', '']
  step.value = 'code'
  startCooldown()
  await nextTick()
  boxes.value[0]?.focus()
}
function onCode(i: number, e: Event) {
  const v = (e.target as HTMLInputElement).value.replace(/\D/g, '')
  if (v.length > 1) {
    v.slice(0, 6).split('').forEach((d, k) => (code.value[k] = d))
    boxes.value[Math.min(5, v.length)]?.focus()
  } else {
    code.value[i] = v
    ;(e.target as HTMLInputElement).value = v
    if (v && i < 5) boxes.value[i + 1]?.focus()
  }
  if (code.value.every((d) => d)) verify()
}
function onBack(i: number, e: KeyboardEvent) {
  if (e.key === 'Backspace' && !code.value[i] && i > 0) boxes.value[i - 1]?.focus()
}
async function verify() {
  if (busy.value) return
  const err = await run(() => auth.verifyOtp(email.value, code.value.join('')))
  if (err) {
    error.value = err
    code.value = ['', '', '', '', '', '']
    await nextTick()
    boxes.value[0]?.focus()
    return
  }
  await done()
}
async function signInPassword() {
  if (!emailOk.value || !password.value || busy.value) return
  const err = await run(() => auth.signInPassword(email.value, password.value))
  if (err) return (error.value = err)
  await done()
}
async function google() {
  const err = await run(() => auth.signInGoogle(next.value))
  if (err) error.value = err
}
async function sendReset() {
  if (!emailOk.value || busy.value) return
  const err = await run(() => auth.sendReset(email.value))
  if (err) return (error.value = err)
  resetSent.value = true
}
</script>

<template>
  <AuthLayout>
    <div v-if="!supabaseConfigured" class="rounded-xl bg-amber-50 p-4 text-[13px] text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      Web chưa được cấu hình kết nối CSDL. Hãy báo Team Lead.
    </div>

    <!-- Thông báo chung -->
    <div v-if="error" role="alert" class="mb-5 flex gap-2 rounded-lg bg-red-50 p-3 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200">
      <TriangleAlert class="mt-0.5 size-4 shrink-0" /><span>{{ error }}</span>
    </div>
    <div v-else-if="info && mode !== 'otp'" class="mb-5 flex gap-2 rounded-lg bg-brand-50 p-3 text-[13px] text-brand-900 dark:bg-brand-900 dark:text-brand-100">
      <Info class="mt-0.5 size-4 shrink-0" /><span>{{ info }}</span>
    </div>

    <!-- Quên mật khẩu -->
    <template v-if="mode === 'forgot'">
      <button class="mb-6 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink" @click="switchMode('password')"><ArrowLeft class="size-4" />Quay lại</button>
      <h1 class="text-3xl font-bold">Quên mật khẩu</h1>
      <template v-if="!resetSent">
        <p class="mt-2 text-muted">Nhập email đã được mời. Chúng tôi gửi link đặt lại mật khẩu (hiệu lực 15 phút).</p>
        <form class="mt-6 space-y-4" @submit.prevent="sendReset">
          <label class="block"><span class="field-label">Email</span><input v-model="email" type="email" class="input h-12 text-base" placeholder="ten@gmail.com" autocomplete="email" /></label>
          <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!emailOk || busy">{{ busy ? 'Đang gửi…' : 'Gửi link đặt lại' }}</UiButton>
        </form>
        <p class="mt-4 text-[13px] text-muted">Hoặc đăng nhập bằng <button class="text-brand-700 hover:underline dark:text-brand-300" @click="switchMode('otp')">mã qua email</button>, rồi đặt mật khẩu mới trong Cài đặt → Bảo mật.</p>
      </template>
      <div v-else class="mt-6 rounded-xl bg-brand-50 p-5 text-[13px] text-brand-900 dark:bg-brand-900 dark:text-brand-100">
        <Mail class="mb-2 size-6" />{{ GENERIC_RESET_SENT }}
      </div>
    </template>

    <template v-else>
      <h1 class="text-center text-3xl font-bold">Đăng nhập</h1>
      <p class="mt-2 text-center text-muted">Chỉ tài khoản được Team Lead mời mới đăng nhập được.</p>
      <div v-if="info && mode === 'otp' && step === 'email'" class="mt-4 flex gap-2 rounded-lg bg-brand-50 p-3 text-[13px] text-brand-900 dark:bg-brand-900 dark:text-brand-100">
        <Info class="mt-0.5 size-4 shrink-0" /><span>{{ info }}</span>
      </div>

      <!-- Cách chính: Google -->
      <div class="mt-8">
        <GoogleButton big :disabled="busy" @click="google">Tiếp tục với Google</GoogleButton>
        <p class="mt-2.5 text-center text-xs text-muted">Chọn đúng Gmail đã được mời. Google sẽ hỏi bạn chọn tài khoản.</p>
      </div>

      <div class="my-7 flex items-center gap-3 text-xs text-muted"><span class="h-px flex-1 bg-line"></span>hoặc dùng email<span class="h-px flex-1 bg-line"></span></div>

      <div class="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1">
        <button v-for="[k, l] in ([['otp', 'Mã qua email'], ['password', 'Mật khẩu']] as const)" :key="k" class="rounded-md py-2 text-[13px] font-medium" :class="mode === k ? 'bg-surface shadow-sm' : 'text-muted'" @click="switchMode(k)">{{ l }}</button>
      </div>

      <!-- OTP -->
      <form v-if="mode === 'otp' && step === 'email'" class="mt-4 space-y-4" @submit.prevent="sendOtp">
        <label class="block"><span class="field-label">Email</span><input v-model="email" type="email" class="input h-12 text-base" placeholder="ten@gmail.com" autocomplete="email" /></label>
        <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!emailOk || busy">{{ busy ? 'Đang gửi…' : 'Gửi mã đăng nhập' }}</UiButton>
      </form>
      <div v-else-if="mode === 'otp'" class="mt-5">
        <p class="text-[13px]">Nhập mã 6 số gửi tới <b>{{ email }}</b> (hiệu lực 15 phút).</p>
        <p class="mt-1 text-xs text-muted">{{ GENERIC_OTP_SENT }}</p>
        <div class="mt-4 flex justify-between gap-2">
          <input
            v-for="(_, i) in code"
            :key="i"
            :ref="(el) => (boxes[i] = el as HTMLInputElement)"
            :value="code[i]"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            class="input h-14 w-0 min-w-0 flex-1 px-0 text-center text-2xl font-semibold"
            :aria-label="`Số thứ ${i + 1}`"
            :disabled="busy"
            @input="onCode(i, $event)"
            @keydown="onBack(i, $event)"
          />
        </div>
        <p v-if="busy" class="mt-3 text-[13px] text-muted">Đang kiểm tra mã…</p>
        <div class="mt-4 flex justify-between text-[13px]">
          <button class="text-muted hover:text-ink" @click="step = 'email'; error = ''">Đổi email</button>
          <button class="text-brand-700 hover:underline disabled:text-muted disabled:no-underline dark:text-brand-300" :disabled="cooldown > 0 || busy" @click="sendOtp">
            {{ cooldown > 0 ? `Gửi lại mã (${cooldown} giây)` : 'Gửi lại mã' }}
          </button>
        </div>
      </div>

      <!-- Mật khẩu -->
      <form v-else class="mt-4 space-y-4" @submit.prevent="signInPassword">
        <label class="block"><span class="field-label">Email</span><input v-model="email" type="email" class="input h-12 text-base" autocomplete="email" /></label>
        <label class="block">
          <span class="field-label">Mật khẩu</span>
          <input v-model="password" type="password" class="input h-12 text-base" autocomplete="current-password" />
        </label>
        <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!emailOk || !password || busy">{{ busy ? 'Đang đăng nhập…' : 'Đăng nhập' }}</UiButton>
        <p class="text-center text-[13px]"><button type="button" class="text-brand-700 hover:underline dark:text-brand-300" @click="switchMode('forgot')">Quên mật khẩu?</button></p>
      </form>

    </template>
  </AuthLayout>
</template>
