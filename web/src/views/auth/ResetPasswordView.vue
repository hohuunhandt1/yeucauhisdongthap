<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { CheckCircle2 } from 'lucide-vue-next'
import AuthLayout from './AuthLayout.vue'
import UiButton from '@/components/ui/UiButton.vue'

const router = useRouter()
const pw = ref('')
const pw2 = ref('')
const done = ref(false)
const rules = computed(() => [
  ['Ít nhất 8 ký tự', pw.value.length >= 8],
  ['Có chữ cái', /[a-zA-Z]/.test(pw.value)],
  ['Có chữ số', /\d/.test(pw.value)],
  ['Hai lần nhập khớp nhau', !!pw.value && pw.value === pw2.value],
] as const)
const ok = computed(() => rules.value.every(([, v]) => v))
</script>

<template>
  <AuthLayout>
    <template v-if="!done">
      <h1 class="text-2xl font-bold">Đặt mật khẩu mới</h1>
      <p class="mt-2 text-muted">Cho tài khoản hong.ba@test.local</p>
      <form class="mt-6 space-y-4" @submit.prevent="ok && (done = true)">
        <label class="block"><span class="field-label">Mật khẩu mới</span><input v-model="pw" type="password" class="input h-11" autocomplete="new-password" /></label>
        <label class="block"><span class="field-label">Nhập lại</span><input v-model="pw2" type="password" class="input h-11" autocomplete="new-password" /></label>
        <ul class="space-y-1 text-[13px]">
          <li v-for="[l, v] in rules" :key="l" class="flex items-center gap-2" :class="v ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted'"><CheckCircle2 class="size-4" />{{ l }}</li>
        </ul>
        <UiButton type="submit" variant="primary" size="lg" class="w-full" :disabled="!ok">Lưu mật khẩu</UiButton>
      </form>
    </template>
    <div v-else class="text-center">
      <CheckCircle2 class="mx-auto size-12 text-emerald-600" />
      <h1 class="mt-4 text-2xl font-bold">Đã đặt mật khẩu mới</h1>
      <p class="mt-2 text-muted">Các phiên đăng nhập cũ trên thiết bị khác đã được đăng xuất.</p>
      <UiButton variant="primary" size="lg" class="mt-6 w-full" @click="router.push('/dang-nhap')">Về trang đăng nhập</UiButton>
    </div>
  </AuthLayout>
</template>
