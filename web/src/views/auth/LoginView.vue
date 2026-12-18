<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, Mail } from 'lucide-vue-next'
import AuthLayout from './AuthLayout.vue'
import GoogleButton from './GoogleButton.vue'
import UiButton from '@/components/ui/UiButton.vue'

/** Bản mẫu: không gọi Supabase; bấm nút là vào app. Tuần 2 nối Supabase Auth thật. */
const router = useRouter()
const mode = ref<'otp' | 'password' | 'forgot'>('otp')
const step = ref<'email' | 'code'>('email')
const email = ref('')
const password = ref('')
const code = ref(['', '', '', '', '', ''])
const boxes = ref<HTMLInputElement[]>([])
const sent = ref(false)
const emailOk = computed(() => /^\S+@\S+\.\S+$/.test(email.value))

async function sendOtp() {
  if (!emailOk.value) return
  step.value = 'code'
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
    if (v && i < 5) boxes.value[i + 1]?.focus()
  }
  if (code.value.every((d) => d)) enter()
}
function onBack(i: number, e: KeyboardEvent) {
  if (e.key === 'Backspace' && !code.value[i] && i > 0) boxes.value[i - 1]?.focus()
}
function enter() {
  router.push('/')
}
</script>

<template>
  <AuthLayout>
    <!-- Quên mật khẩu -->
    <template v-if="mode === 'forgot'">
      <button class="mb-6 inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink" @click="mode = 'password'; sent = false"><ArrowLeft class="size-4" />Quay lại</button>
      <h1 class="text-2xl font-bold">Quên mật khẩu</h1>
      <template v-if="!sent">
        <p class="mt-2 text-muted">Nhập email đã được mời. Chúng tôi gửi link đặt lại mật khẩu (hiệu lực 1 giờ).</p>
        <form class="mt-6 space-y-4" @submit.prevent="sent = true">
          <label class="block"><span class="field-label">Email</span><input v-model="email" type="email" class="input h-11" placeholder="ten@gmail.com" autocomplete="email" /></label>
          <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!emailOk">Gửi link đặt lại</UiButton>
        </form>
      </template>
      <div v-else class="mt-6 rounded-xl bg-brand-50 p-5 text-[13px] text-brand-900 dark:bg-brand-900 dark:text-brand-100">
        <Mail class="mb-2 size-6" />
        Nếu <b>{{ email }}</b> là thành viên, một email đặt lại mật khẩu đã được gửi. Kiểm tra cả thư mục Spam.
        <RouterLink to="/dat-lai-mat-khau" class="mt-3 block font-medium underline">(Bản mẫu) Mở trang đặt mật khẩu mới</RouterLink>
      </div>
    </template>

    <template v-else>
      <h1 class="text-2xl font-bold">Đăng nhập</h1>
      <p class="mt-2 text-muted">Chỉ tài khoản được Team Lead mời mới đăng nhập được.</p>

      <div class="mt-6 grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1">
        <button v-for="[k, l] in ([['otp', 'Mã qua email'], ['password', 'Mật khẩu']] as const)" :key="k" class="rounded-md py-2 text-[13px] font-medium" :class="mode === k ? 'bg-surface shadow-sm' : 'text-muted'" @click="mode = k; step = 'email'">{{ l }}</button>
      </div>

      <!-- OTP -->
      <form v-if="mode === 'otp' && step === 'email'" class="mt-5 space-y-4" @submit.prevent="sendOtp">
        <label class="block"><span class="field-label">Email</span><input v-model="email" type="email" class="input h-11" placeholder="ten@gmail.com" autocomplete="email" /></label>
        <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!emailOk">Gửi mã đăng nhập</UiButton>
      </form>
      <div v-else-if="mode === 'otp'" class="mt-5">
        <p class="text-[13px]">Nhập mã 6 số vừa gửi tới <b>{{ email }}</b> (hiệu lực 10 phút).</p>
        <div class="mt-4 flex justify-between gap-2">
          <input
            v-for="(_, i) in code"
            :key="i"
            :ref="(el) => (boxes[i] = el as HTMLInputElement)"
            :value="code[i]"
            inputmode="numeric"
            maxlength="6"
            class="input h-13 w-12 text-center text-xl font-semibold"
            :aria-label="`Số thứ ${i + 1}`"
            @input="onCode(i, $event)"
            @keydown="onBack(i, $event)"
          />
        </div>
        <p class="mt-3 text-xs text-muted">Bản mẫu: gõ 6 số bất kỳ để vào.</p>
        <div class="mt-4 flex justify-between text-[13px]">
          <button class="text-muted hover:text-ink" @click="step = 'email'">Đổi email</button>
          <button class="text-brand-700 hover:underline dark:text-brand-300">Gửi lại mã (59 giây)</button>
        </div>
      </div>

      <!-- Mật khẩu -->
      <form v-else class="mt-5 space-y-4" @submit.prevent="enter">
        <label class="block"><span class="field-label">Email</span><input v-model="email" type="email" class="input h-11" autocomplete="email" /></label>
        <label class="block">
          <span class="field-label flex justify-between">Mật khẩu <button type="button" class="font-normal text-brand-700 hover:underline dark:text-brand-300" @click="mode = 'forgot'">Quên mật khẩu?</button></span>
          <input v-model="password" type="password" class="input h-11" autocomplete="current-password" />
        </label>
        <UiButton type="submit" variant="primary" size="lg" class="w-full">Đăng nhập</UiButton>
      </form>

      <div class="my-6 flex items-center gap-3 text-xs text-muted"><span class="h-px flex-1 bg-line"></span>hoặc<span class="h-px flex-1 bg-line"></span></div>
      <GoogleButton @click="enter" />
      <p class="mt-3 text-center text-xs text-muted">Gmail phải trùng email được mời.</p>
    </template>
  </AuthLayout>
</template>
