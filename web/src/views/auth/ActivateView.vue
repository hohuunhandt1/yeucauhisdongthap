<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { CheckCircle2, KeyRound, Mail, TriangleAlert } from 'lucide-vue-next'
import AuthLayout from './AuthLayout.vue'
import GoogleButton from './GoogleButton.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { passwordOk, passwordRules, urlAuthError } from '@/lib/auth-rules'
import { ROLE_LABELS } from '@/lib/domain'
import { useAuth } from '@/stores/auth'

/**
 * Nhận lời mời: link trong email đưa tới đây đã kèm phiên đăng nhập.
 * Bước 1 xác nhận tên → bước 2 chọn cách đăng nhập về sau → activate_me() → vào app.
 */
const auth = useAuth()
const router = useRouter()
const step = ref(1)
const name = ref('')
const choice = ref<'password' | 'google' | 'otp'>('password')
const pw = ref('')
const pw2 = ref('')
const busy = ref(false)
const error = ref('')
const linkError = ref('')
const rules = computed(() => passwordRules(pw.value, pw2.value))

onMounted(async () => {
  linkError.value = urlAuthError(window.location.href)
  if (linkError.value) history.replaceState(null, '', '/kich-hoat')
  await auth.init()
  if (auth.profile?.status === 'ACTIVE') return router.replace('/')
  name.value = auth.profile?.name ?? ''
})

async function finish() {
  if (busy.value) return
  error.value = ''
  if (choice.value === 'password' && !passwordOk(pw.value, pw2.value)) return (error.value = 'Mật khẩu chưa đạt yêu cầu bên dưới.')
  busy.value = true
  try {
    // Kích hoạt trước: nếu bước đặt mật khẩu / liên kết Google lỗi, tài khoản vẫn dùng được bằng OTP.
    const err = await auth.activate(name.value)
    if (err) return (error.value = err)
    if (choice.value === 'password') {
      const e2 = await auth.setPassword(pw.value)
      if (e2) error.value = `Đã kích hoạt, nhưng chưa đặt được mật khẩu: ${e2} Bạn có thể đặt lại trong Cài đặt → Bảo mật.`
    } else if (choice.value === 'google') {
      const e3 = await auth.linkGoogle('/cai-dat?tab=bao-mat')
      if (!e3) return // trình duyệt chuyển sang Google
      error.value = `Đã kích hoạt, nhưng chưa liên kết được Google: ${e3}`
    }
    if (!error.value) await router.replace('/cai-dat?tab=thong-bao&moi=1')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthLayout>
    <!-- Chưa có phiên: link hết hạn hoặc mở trên máy khác -->
    <template v-if="auth.ready && !auth.signedIn">
      <TriangleAlert class="size-10 text-amber-500" />
      <h1 class="mt-4 text-2xl font-bold">Chưa kích hoạt được</h1>
      <p class="mt-2 text-muted">{{ linkError || 'Link kích hoạt đã hết hạn hoặc đã được dùng.' }}</p>
      <p class="mt-4 text-[13px]">Lời mời vẫn còn hiệu lực trong <b>7 ngày</b>: vào trang đăng nhập, nhập email được mời để nhận mã 6 số (hoặc bấm Đăng nhập bằng Google nếu là Gmail).</p>
      <UiButton variant="primary" size="lg" class="mt-6 w-full" @click="router.push('/dang-nhap')">Tới trang đăng nhập</UiButton>
    </template>

    <template v-else-if="auth.profile">
      <div class="mb-6 flex gap-1.5"><span v-for="i in 2" :key="i" class="h-1 flex-1 rounded-full" :class="i <= step ? 'bg-brand-600' : 'bg-surface-2'"></span></div>
      <div v-if="error" role="alert" class="mb-5 flex gap-2 rounded-lg bg-red-50 p-3 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200">
        <TriangleAlert class="mt-0.5 size-4 shrink-0" /><span>{{ error }}</span>
      </div>

      <template v-if="step === 1">
        <h1 class="text-2xl font-bold">Kích hoạt tài khoản</h1>
        <p class="mt-2 text-muted">Team Lead mời bạn tham gia với vai trò <b class="text-ink">{{ ROLE_LABELS[auth.profile.role] }}</b>.</p>
        <form class="mt-6 space-y-4" @submit.prevent="name.trim() && (step = 2)">
          <label class="block"><span class="field-label">Email</span><input :value="auth.profile.email" class="input h-11" disabled /></label>
          <label class="block"><span class="field-label">Họ tên hiển thị</span><input v-model="name" class="input h-11" maxlength="100" autocomplete="name" /></label>
          <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!name.trim()">Tiếp tục</UiButton>
        </form>
      </template>

      <template v-else>
        <h1 class="text-2xl font-bold">Lần sau bạn muốn đăng nhập bằng?</h1>
        <p class="mt-2 text-muted">Đổi được bất cứ lúc nào trong Cài đặt → Bảo mật.</p>
        <div class="mt-5 space-y-2">
          <label v-for="[k, icon, t, d] in ([['password', KeyRound, 'Đặt mật khẩu ngay', 'Đăng nhập nhanh bằng email + mật khẩu'], ['google', null, 'Liên kết Google', 'Chỉ dùng được nếu email được mời là Gmail'], ['otp', Mail, 'Bỏ qua, dùng mã OTP', 'Mỗi lần đăng nhập nhận mã 6 số qua email']] as const)" :key="k" class="flex cursor-pointer gap-3 rounded-xl border-2 p-3.5" :class="choice === k ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-900/30' : 'border-line'">
            <input v-model="choice" type="radio" :value="k" class="mt-1 accent-brand-600" />
            <div><b class="flex items-center gap-1.5"><component :is="icon" v-if="icon" class="size-4" />{{ t }}</b><span class="text-[13px] text-muted">{{ d }}</span></div>
          </label>
        </div>
        <div v-if="choice === 'password'" class="mt-4 space-y-3">
          <input v-model="pw" type="password" class="input h-11" placeholder="Mật khẩu mới" autocomplete="new-password" aria-label="Mật khẩu mới" />
          <input v-model="pw2" type="password" class="input h-11" placeholder="Nhập lại mật khẩu" autocomplete="new-password" aria-label="Nhập lại mật khẩu" />
          <ul class="space-y-1 text-[13px]">
            <li v-for="[l, v] in rules" :key="l" class="flex items-center gap-2" :class="v ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted'"><CheckCircle2 class="size-4" />{{ l }}</li>
          </ul>
        </div>
        <div class="mt-5 space-y-2">
          <GoogleButton v-if="choice === 'google'" :disabled="busy" @click="finish">Liên kết Google và vào app</GoogleButton>
          <UiButton v-else variant="primary" size="lg" class="w-full" :disabled="busy" @click="finish">{{ busy ? 'Đang kích hoạt…' : 'Hoàn tất và vào app' }}</UiButton>
          <button class="w-full py-2 text-[13px] text-muted hover:text-ink" @click="step = 1">Quay lại</button>
        </div>
      </template>
    </template>

    <p v-else class="text-muted">Đang tải…</p>
  </AuthLayout>
</template>
