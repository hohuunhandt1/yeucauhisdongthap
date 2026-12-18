<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { KeyRound, Mail } from 'lucide-vue-next'
import AuthLayout from './AuthLayout.vue'
import GoogleButton from './GoogleButton.vue'
import UiButton from '@/components/ui/UiButton.vue'

/** Trang nhận lời mời: xác nhận tên → chọn cách đăng nhập về sau. */
const router = useRouter()
const step = ref(1)
const name = ref('Phạm Ngọc Anh')
const choice = ref<'password' | 'google' | 'otp'>('password')
const pw = ref('')
const pw2 = ref('')
</script>

<template>
  <AuthLayout>
    <div class="mb-6 flex gap-1.5"><span v-for="i in 2" :key="i" class="h-1 flex-1 rounded-full" :class="i <= step ? 'bg-brand-600' : 'bg-surface-2'"></span></div>
    <template v-if="step === 1">
      <h1 class="text-2xl font-bold">Kích hoạt tài khoản</h1>
      <p class="mt-2 text-muted">Trần Minh Khoa (Team Lead) mời bạn tham gia với vai trò <b class="text-ink">BA</b>.</p>
      <div class="mt-6 space-y-4">
        <label class="block"><span class="field-label">Email</span><input value="anh.ba@test.local" class="input h-11" disabled /></label>
        <label class="block"><span class="field-label">Họ tên hiển thị</span><input v-model="name" class="input h-11" /></label>
        <UiButton variant="primary" size="lg" class="w-full" @click="step = 2">Tiếp tục</UiButton>
      </div>
    </template>
    <template v-else>
      <h1 class="text-2xl font-bold">Lần sau bạn muốn đăng nhập bằng?</h1>
      <p class="mt-2 text-muted">Đổi được bất cứ lúc nào trong Cài đặt → Bảo mật.</p>
      <div class="mt-5 space-y-2">
        <label v-for="[k, icon, t, d] in ([['password', KeyRound, 'Đặt mật khẩu ngay', 'Đăng nhập nhanh bằng email + mật khẩu'], ['google', null, 'Liên kết Google', 'Bấm một nút, dùng Gmail đang đăng nhập'], ['otp', Mail, 'Bỏ qua, dùng mã OTP', 'Mỗi lần đăng nhập nhận mã 6 số qua email']] as const)" :key="k" class="flex cursor-pointer gap-3 rounded-xl border-2 p-3.5" :class="choice === k ? 'border-brand-600 bg-brand-50/50 dark:bg-brand-900/30' : 'border-line'">
          <input v-model="choice" type="radio" :value="k" class="mt-1 accent-brand-600" />
          <div><b class="flex items-center gap-1.5"><component :is="icon" v-if="icon" class="size-4" />{{ t }}</b><span class="text-[13px] text-muted">{{ d }}</span></div>
        </label>
      </div>
      <div v-if="choice === 'password'" class="mt-4 space-y-3">
        <input v-model="pw" type="password" class="input h-11" placeholder="Mật khẩu (≥ 8 ký tự, có chữ và số)" autocomplete="new-password" />
        <input v-model="pw2" type="password" class="input h-11" placeholder="Nhập lại mật khẩu" autocomplete="new-password" />
      </div>
      <div class="mt-5">
        <GoogleButton v-if="choice === 'google'" @click="router.push('/cai-dat?tab=thong-bao')">Liên kết Google và vào app</GoogleButton>
        <UiButton v-else variant="primary" size="lg" class="w-full" @click="router.push('/cai-dat?tab=thong-bao')">Hoàn tất và vào app</UiButton>
      </div>
    </template>
  </AuthLayout>
</template>
