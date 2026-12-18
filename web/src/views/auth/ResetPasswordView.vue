<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { CheckCircle2, TriangleAlert } from 'lucide-vue-next'
import AuthLayout from './AuthLayout.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { passwordOk, passwordRules, urlAuthError } from '@/lib/auth-rules'
import { useAuth } from '@/stores/auth'

/** Mở từ link "Đặt lại mật khẩu" trong email: link kèm phiên tạm để đặt mật khẩu mới. */
const auth = useAuth()
const router = useRouter()
const pw = ref('')
const pw2 = ref('')
const done = ref(false)
const busy = ref(false)
const error = ref('')
const linkError = ref('')
const rules = computed(() => passwordRules(pw.value, pw2.value))
const ok = computed(() => passwordOk(pw.value, pw2.value))

onMounted(async () => {
  linkError.value = urlAuthError(window.location.href)
  if (linkError.value) history.replaceState(null, '', '/dat-lai-mat-khau')
  await auth.init()
})

async function save() {
  if (!ok.value || busy.value) return
  busy.value = true
  error.value = await auth.setPassword(pw.value)
  if (!error.value) {
    await auth.signOut('others') // đăng xuất các thiết bị khác
    done.value = true
  }
  busy.value = false
}
</script>

<template>
  <AuthLayout>
    <template v-if="auth.ready && !auth.signedIn">
      <TriangleAlert class="size-10 text-amber-500" />
      <h1 class="mt-4 text-2xl font-bold">Link đã hết hạn</h1>
      <p class="mt-2 text-muted">{{ linkError || 'Link đặt lại mật khẩu đã hết hạn (15 phút) hoặc đã được dùng.' }}</p>
      <UiButton variant="primary" size="lg" class="mt-6 w-full" @click="router.push('/dang-nhap')">Về trang đăng nhập để gửi lại</UiButton>
    </template>

    <template v-else-if="!done">
      <h1 class="text-2xl font-bold">Đặt mật khẩu mới</h1>
      <p class="mt-2 text-muted">Cho tài khoản {{ auth.session?.user.email }}</p>
      <div v-if="error" role="alert" class="mt-4 flex gap-2 rounded-lg bg-red-50 p-3 text-[13px] text-red-800 dark:bg-red-950/60 dark:text-red-200">
        <TriangleAlert class="mt-0.5 size-4 shrink-0" /><span>{{ error }}</span>
      </div>
      <form class="mt-6 space-y-4" @submit.prevent="save">
        <label class="block"><span class="field-label">Mật khẩu mới</span><input v-model="pw" type="password" class="input h-11" autocomplete="new-password" /></label>
        <label class="block"><span class="field-label">Nhập lại</span><input v-model="pw2" type="password" class="input h-11" autocomplete="new-password" /></label>
        <ul class="space-y-1 text-[13px]">
          <li v-for="[l, v] in rules" :key="l" class="flex items-center gap-2" :class="v ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted'"><CheckCircle2 class="size-4" />{{ l }}</li>
        </ul>
        <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!ok || busy">{{ busy ? 'Đang lưu…' : 'Lưu mật khẩu' }}</UiButton>
      </form>
    </template>

    <div v-else class="text-center">
      <CheckCircle2 class="mx-auto size-12 text-emerald-600" />
      <h1 class="mt-4 text-2xl font-bold">Đã đặt mật khẩu mới</h1>
      <p class="mt-2 text-muted">Các phiên đăng nhập trên thiết bị khác đã được đăng xuất.</p>
      <UiButton variant="primary" size="lg" class="mt-6 w-full" @click="router.push('/')">Vào app</UiButton>
    </div>
  </AuthLayout>
</template>
