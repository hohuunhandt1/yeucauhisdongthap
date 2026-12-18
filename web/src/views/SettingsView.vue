<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Bell, Building2, CalendarDays, Check, KeyRound, LogOut, Mail, Monitor, Moon, Palette, Plus, Send, ShieldCheck, SlidersHorizontal, Sun, User, Users } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { NOTIFY_EVENTS, ROLE_LABELS, UNITS, type Role } from '@/lib/domain'
import { setTheme, themePref } from '@/lib/theme'
import { fmtDate, timeAgo } from '@/lib/format'
import { SAMPLE_HOLIDAYS } from '@/mock/data'
import { useProto } from '@/stores/proto'

const store = useProto()
const route = useRoute()
const router = useRouter()
const lead = computed(() => store.me.role === 'LEAD')
const TABS = computed(() => [
  { k: 'ho-so', label: 'Hồ sơ', icon: User },
  { k: 'thong-bao', label: 'Thông báo', icon: Bell },
  { k: 'giao-dien', label: 'Giao diện', icon: Palette },
  { k: 'bao-mat', label: 'Bảo mật', icon: ShieldCheck },
  ...(lead.value
    ? [
        { k: 'thanh-vien', label: 'Thành viên', icon: Users },
        { k: 'don-vi', label: 'Đơn vị', icon: Building2 },
        { k: 'ngay-le', label: 'Ngày lễ', icon: CalendarDays },
        { k: 'cau-hinh', label: 'Cấu hình', icon: SlidersHorizontal },
      ]
    : []),
])
const tab = ref(String(route.query.tab ?? 'ho-so'))
watch(tab, (v) => router.replace({ query: { tab: v } }))
watch(() => route.query.tab, (v) => v && (tab.value = String(v)))

const profile = reactive({ name: store.me.name })
const notif = reactive({ email: true, telegram: false, instant: true, digest: '08:00', events: NOTIFY_EVENTS.map(([k]) => k as string) })

/* Bảo mật */
const methods = computed(() => store.me.loginMethods)
const hasPassword = computed(() => methods.value.includes('password'))
const pw = reactive({ current: '', next: '', confirm: '' })
const pwErr = computed(() => {
  if (!pw.next) return ''
  if (pw.next.length < 8 || !/[a-zA-Z]/.test(pw.next) || !/\d/.test(pw.next)) return 'Tối thiểu 8 ký tự, có cả chữ và số'
  if (pw.confirm && pw.confirm !== pw.next) return 'Nhập lại chưa khớp'
  return ''
})
function savePw() {
  if (pwErr.value || !pw.next || pw.next !== pw.confirm || (hasPassword.value && !pw.current)) return
  if (!hasPassword.value) store.me.loginMethods.push('password')
  store.toast(hasPassword.value ? 'Đã đổi mật khẩu' : 'Đã đặt mật khẩu, lần sau có thể đăng nhập bằng email + mật khẩu')
  Object.assign(pw, { current: '', next: '', confirm: '' })
}
function toggleGoogle() {
  const m = store.me.loginMethods
  if (m.includes('google')) {
    if (m.length === 1) return store.toast('Không thể hủy cách đăng nhập cuối cùng còn lại', 'error')
    m.splice(m.indexOf('google'), 1)
    store.toast('Đã hủy liên kết Google')
  } else {
    m.push('google')
    store.toast('Đã liên kết tài khoản Google ' + store.me.email)
  }
}

/* Thành viên */
const invite = ref(false)
const inv = reactive({ email: '', name: '', role: 'BA' as Role })
function sendInvite() {
  if (!/^\S+@\S+\.\S+$/.test(inv.email) || !inv.name) return store.toast('Nhập đủ email và họ tên', 'error')
  store.people.push({ id: `u${Date.now()}`, name: inv.name, email: inv.email, role: inv.role, status: 'INVITED', canSelfApprove: false, loginMethods: [], lastLogin: null, color: '#64748b' })
  store.toast(`Đã gửi lời mời tới ${inv.email}`)
  invite.value = false
  Object.assign(inv, { email: '', name: '', role: 'BA' })
}
const METHOD_LABEL = { otp: 'OTP', password: 'Mật khẩu', google: 'Google' }
const statusTone = { ACTIVE: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300', INVITED: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300', LOCKED: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' }
const statusLabel = { ACTIVE: 'Đang hoạt động', INVITED: 'Đã mời', LOCKED: 'Đã khóa' }

const config = reactive({ workHours: '07:30-11:30,13:30-17:00', workDays: '1,2,3,4,5', devDays: 3, baDays: 1, sla: 'URGENT:1,HIGH:3,MEDIUM:5,LOW:10', dueSoon: 1, digest: 8, maxMb: 5, notifyThreshold: true })
const holidays = ref([...SAMPLE_HOLIDAYS])
const newHoliday = reactive({ date: '', name: '' })
</script>

<template>
  <div class="mx-auto max-w-6xl px-4 py-6 sm:px-6">
    <h1 class="mb-5 text-xl font-semibold">Cài đặt</h1>
    <div class="grid gap-6 md:grid-cols-[210px_1fr]">
      <nav class="flex gap-1 overflow-x-auto md:flex-col">
        <template v-for="(t, i) in TABS" :key="t.k">
          <div v-if="lead && i === 4" class="mt-3 mb-1 hidden px-3 text-[11px] font-semibold tracking-wide text-muted uppercase md:block">Quản trị (Team Lead)</div>
          <button class="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium whitespace-nowrap" :class="tab === t.k ? 'bg-brand-50 text-brand-800 dark:bg-brand-900 dark:text-white' : 'text-muted hover:bg-surface-2 hover:text-ink'" @click="tab = t.k">
            <component :is="t.icon" class="size-4" />{{ t.label }}
          </button>
        </template>
      </nav>

      <div class="min-w-0 space-y-5">
        <!-- Hồ sơ -->
        <section v-if="tab === 'ho-so'" class="card space-y-5 p-6">
          <div class="flex items-center gap-4">
            <UserAvatar :id="store.me.id" size="lg" />
            <div><div class="font-semibold">{{ store.me.name }}</div><div class="text-[13px] text-muted">{{ store.me.email }} · {{ ROLE_LABELS[store.me.role] }}</div></div>
          </div>
          <div class="grid max-w-xl gap-4 sm:grid-cols-2">
            <label><span class="field-label">Họ tên</span><input v-model="profile.name" class="input" /></label>
            <label><span class="field-label">Email</span><input :value="store.me.email" class="input" disabled /></label>
          </div>
          <p class="text-xs text-muted">Vai trò và quyền tự duyệt do Team Lead đặt.</p>
          <UiButton variant="primary" @click="store.toast('Đã lưu hồ sơ')">Lưu</UiButton>
        </section>

        <!-- Thông báo -->
        <section v-else-if="tab === 'thong-bao'" class="card space-y-6 p-6">
          <div>
            <h2 class="font-semibold">Kênh nhận thông báo</h2>
            <div class="mt-3 grid gap-3 sm:grid-cols-2">
              <label class="flex cursor-pointer items-start gap-3 rounded-lg border p-4" :class="notif.email ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-900/30' : 'border-line'">
                <input v-model="notif.email" type="checkbox" class="mt-1 accent-brand-600" />
                <span><b class="flex items-center gap-1.5"><Mail class="size-4" />Email</b><span class="text-[13px] text-muted">{{ store.me.email }}</span></span>
              </label>
              <label class="flex cursor-pointer items-start gap-3 rounded-lg border p-4" :class="notif.telegram ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-900/30' : 'border-line'">
                <input v-model="notif.telegram" type="checkbox" class="mt-1 accent-brand-600" />
                <span><b class="flex items-center gap-1.5"><Send class="size-4" />Telegram</b><span class="text-[13px] text-muted">{{ notif.telegram ? 'Mở bot và bấm Start để liên kết' : 'Chưa liên kết' }}</span></span>
              </label>
            </div>
          </div>
          <div class="grid max-w-xl gap-4 sm:grid-cols-2">
            <label class="flex items-center gap-2 text-[13px]"><input v-model="notif.instant" type="checkbox" class="accent-brand-600" />Gửi email ngay khi có sự kiện</label>
            <label class="flex items-center gap-2 text-[13px]">Email tổng hợp mỗi ngày lúc <input v-model="notif.digest" type="time" class="input h-8 w-28" /></label>
          </div>
          <div>
            <h2 class="font-semibold">Sự kiện muốn nhận</h2>
            <div class="mt-3 divide-y divide-line rounded-lg border border-line">
              <label v-for="[k, l, who] in NOTIFY_EVENTS" :key="k" class="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-[13px]">
                <input v-model="notif.events" type="checkbox" :value="k" class="accent-brand-600" />
                <span class="flex-1">{{ l }}</span><span class="text-xs text-muted">{{ who }}</span>
              </label>
            </div>
          </div>
          <UiButton variant="primary" @click="store.toast('Đã lưu cài đặt thông báo')">Lưu</UiButton>
        </section>

        <!-- Giao diện -->
        <section v-else-if="tab === 'giao-dien'" class="card p-6">
          <h2 class="font-semibold">Chế độ hiển thị</h2>
          <div class="mt-4 grid max-w-xl grid-cols-3 gap-3">
            <button v-for="[k, l, icon] in ([['light', 'Sáng', Sun], ['dark', 'Tối', Moon], ['system', 'Theo máy', Monitor]] as const)" :key="k" class="flex flex-col items-center gap-2 rounded-xl border-2 p-4 text-[13px] font-medium" :class="themePref === k ? 'border-brand-600' : 'border-line hover:border-brand-300'" @click="setTheme(k)">
              <component :is="icon" class="size-6" />{{ l }}<Check v-if="themePref === k" class="size-4 text-brand-600" />
            </button>
          </div>
        </section>

        <!-- Bảo mật -->
        <template v-else-if="tab === 'bao-mat'">
          <section class="card p-6">
            <h2 class="font-semibold">Cách đăng nhập của bạn</h2>
            <p class="mt-1 text-[13px] text-muted">Luôn có thể đăng nhập bằng mã OTP gửi về email {{ store.me.email }}.</p>
            <div class="mt-4 divide-y divide-line rounded-lg border border-line">
              <div class="flex items-center gap-3 px-4 py-3"><Mail class="size-5 text-muted" /><div class="flex-1"><b>Mã OTP qua email</b><div class="text-xs text-muted">Luôn bật</div></div><span class="text-xs font-medium text-emerald-700 dark:text-emerald-400">Đang dùng</span></div>
              <div class="flex items-center gap-3 px-4 py-3"><KeyRound class="size-5 text-muted" /><div class="flex-1"><b>Email + mật khẩu</b><div class="text-xs text-muted">{{ hasPassword ? 'Đã đặt mật khẩu' : 'Chưa đặt mật khẩu' }}</div></div><span v-if="hasPassword" class="text-xs font-medium text-emerald-700 dark:text-emerald-400">Đang dùng</span></div>
              <div class="flex items-center gap-3 px-4 py-3">
                <svg class="size-5" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" /></svg>
                <div class="flex-1"><b>Tài khoản Google</b><div class="text-xs text-muted">Chỉ liên kết được Gmail trùng email được mời</div></div>
                <UiButton size="sm" :variant="methods.includes('google') ? 'ghost' : 'outline'" @click="toggleGoogle">{{ methods.includes('google') ? 'Hủy liên kết' : 'Liên kết Google' }}</UiButton>
              </div>
            </div>
          </section>
          <section class="card p-6">
            <h2 class="font-semibold">{{ hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu' }}</h2>
            <div class="mt-4 grid max-w-md gap-3">
              <label v-if="hasPassword"><span class="field-label">Mật khẩu hiện tại</span><input v-model="pw.current" type="password" class="input" autocomplete="current-password" /></label>
              <label><span class="field-label">Mật khẩu mới</span><input v-model="pw.next" type="password" class="input" autocomplete="new-password" /></label>
              <label><span class="field-label">Nhập lại mật khẩu mới</span><input v-model="pw.confirm" type="password" class="input" autocomplete="new-password" /></label>
              <p class="text-xs" :class="pwErr ? 'text-red-600' : 'text-muted'">{{ pwErr || 'Tối thiểu 8 ký tự, có cả chữ và số. Team Lead không xem được mật khẩu của bạn.' }}</p>
              <UiButton variant="primary" class="justify-self-start" @click="savePw">{{ hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu' }}</UiButton>
            </div>
          </section>
          <section class="card flex flex-wrap items-center gap-4 p-6">
            <div class="flex-1"><h2 class="font-semibold">Đăng xuất mọi thiết bị</h2><p class="text-[13px] text-muted">Dùng khi quên đăng xuất ở máy dùng chung tại đơn vị.</p></div>
            <UiButton variant="danger" @click="store.toast('Đã đăng xuất khỏi mọi thiết bị khác')"><LogOut />Đăng xuất mọi nơi</UiButton>
          </section>
        </template>

        <!-- Thành viên -->
        <section v-else-if="tab === 'thanh-vien'" class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-line px-5 py-3.5">
            <h2 class="font-semibold">Thành viên <span class="text-muted">({{ store.people.length }})</span></h2>
            <UiButton size="sm" variant="primary" class="ml-auto" @click="invite = true"><Plus />Mời thành viên</UiButton>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/60 text-left text-xs text-muted"><tr><th class="px-5 py-2.5 font-medium">Người dùng</th><th class="px-3 font-medium">Vai trò</th><th class="px-3 font-medium">Trạng thái</th><th class="px-3 font-medium">Đăng nhập bằng</th><th class="px-3 font-medium">Lần gần nhất</th><th class="px-3 font-medium">Tự duyệt</th><th></th></tr></thead>
              <tbody class="divide-y divide-line">
                <tr v-for="p in store.people" :key="p.id">
                  <td class="px-5 py-2.5"><div class="flex items-center gap-2.5"><UserAvatar :id="p.id" size="md" /><div><div class="font-medium">{{ p.name }}</div><div class="text-xs text-muted">{{ p.email }}</div></div></div></td>
                  <td class="px-3"><select v-model="p.role" class="input h-8 w-28" :disabled="p.id === store.me.id"><option v-for="r in (['LEAD', 'BA', 'DEV'] as const)" :key="r" :value="r">{{ ROLE_LABELS[r] }}</option></select></td>
                  <td class="px-3"><span class="rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap" :class="statusTone[p.status]">{{ statusLabel[p.status] }}</span></td>
                  <td class="px-3"><span v-for="m in p.loginMethods" :key="m" class="mr-1 rounded bg-surface-2 px-1.5 py-0.5 text-[11px]">{{ METHOD_LABEL[m] }}</span><span v-if="!p.loginMethods.length" class="text-muted">—</span></td>
                  <td class="px-3 whitespace-nowrap text-muted">{{ p.lastLogin ? timeAgo(p.lastLogin) : 'Chưa đăng nhập' }}</td>
                  <td class="px-3"><input v-model="p.canSelfApprove" type="checkbox" class="accent-brand-600" :disabled="p.role !== 'BA'" /></td>
                  <td class="px-3 text-right whitespace-nowrap">
                    <button v-if="p.status === 'INVITED'" class="text-xs text-brand-700 hover:underline dark:text-brand-300" @click="store.toast(`Đã gửi lại lời mời tới ${p.email}`)">Gửi lại</button>
                    <button v-else-if="p.id !== store.me.id" class="mr-3 text-xs text-brand-700 hover:underline dark:text-brand-300" @click="store.toast(`Đã gửi email đặt lại mật khẩu tới ${p.email}`)">Gửi link đặt lại MK</button>
                    <button v-if="p.id !== store.me.id && p.status !== 'INVITED'" class="text-xs hover:underline" :class="p.status === 'LOCKED' ? 'text-emerald-700' : 'text-red-700'" @click="p.status = p.status === 'LOCKED' ? 'ACTIVE' : 'LOCKED'; store.toast(p.status === 'LOCKED' ? `Đã khóa ${p.name}, mọi phiên bị hủy` : `Đã mở khóa ${p.name}`)">{{ p.status === 'LOCKED' ? 'Mở khóa' : 'Khóa' }}</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <UiModal v-model:open="invite" title="Mời thành viên" description="Người được mời nhận email, bấm link để kích hoạt tài khoản.">
            <div class="grid gap-3 px-5 py-4">
              <label><span class="field-label">Email</span><input v-model="inv.email" type="email" class="input" placeholder="ten@gmail.com" /></label>
              <label><span class="field-label">Họ tên</span><input v-model="inv.name" class="input" /></label>
              <label><span class="field-label">Vai trò</span><select v-model="inv.role" class="input"><option value="BA">BA</option><option value="DEV">DEV</option><option value="LEAD">Team Lead</option></select></label>
            </div>
            <template #footer><UiButton @click="invite = false">Hủy</UiButton><UiButton variant="primary" @click="sendInvite">Gửi lời mời</UiButton></template>
          </UiModal>
        </section>

        <!-- Đơn vị -->
        <section v-else-if="tab === 'don-vi'" class="card overflow-hidden">
          <div class="flex items-center border-b border-line px-5 py-3.5"><h2 class="font-semibold">Đơn vị ({{ UNITS.length }})</h2><UiButton size="sm" class="ml-auto" @click="store.toast('Bản mẫu: thêm đơn vị', 'info')"><Plus />Thêm</UiButton></div>
          <div class="max-h-[60vh] overflow-auto">
            <table class="w-full text-[13px]">
              <thead class="sticky top-0 bg-surface-2 text-left text-xs text-muted"><tr><th class="px-5 py-2.5 font-medium">Mã</th><th class="px-3 font-medium">Tên đầy đủ</th><th class="px-3 font-medium">Tên ngắn</th><th class="px-3 font-medium">Cách viết khác (bí danh)</th></tr></thead>
              <tbody class="divide-y divide-line">
                <tr v-for="u in UNITS" :key="u.code"><td class="px-5 py-2 font-mono text-xs">{{ u.code }}</td><td class="px-3">{{ u.name }}</td><td class="px-3">{{ u.short }}</td><td class="px-3 text-muted">{{ u.aliases.join('; ') || '—' }}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Ngày lễ -->
        <section v-else-if="tab === 'ngay-le'" class="card p-6">
          <h2 class="font-semibold">Ngày nghỉ lễ</h2>
          <p class="mt-1 text-[13px] text-muted">Không tính giờ làm việc và hạn xử lý vào những ngày này.</p>
          <div class="mt-4 flex flex-wrap gap-2">
            <input v-model="newHoliday.date" type="date" class="input w-44" />
            <input v-model="newHoliday.name" class="input w-64" placeholder="Tên ngày lễ" />
            <UiButton variant="primary" @click="newHoliday.date && newHoliday.name && (holidays.push({ ...newHoliday }), Object.assign(newHoliday, { date: '', name: '' }))"><Plus />Thêm</UiButton>
          </div>
          <ul class="mt-4 divide-y divide-line rounded-lg border border-line">
            <li v-for="(h, i) in holidays" :key="h.date + i" class="flex items-center gap-4 px-4 py-2.5 text-[13px]"><span class="w-24 font-medium tabular-nums">{{ fmtDate(h.date) }}</span><span class="flex-1">{{ h.name }}</span><button class="text-xs text-red-700 hover:underline" @click="holidays.splice(i, 1)">Xóa</button></li>
          </ul>
        </section>

        <!-- Cấu hình -->
        <section v-else-if="tab === 'cau-hinh'" class="card space-y-5 p-6">
          <h2 class="font-semibold">Cấu hình chung</h2>
          <div class="grid gap-4 sm:grid-cols-2">
            <label><span class="field-label">Giờ hành chính</span><input v-model="config.workHours" class="input font-mono" /></label>
            <label><span class="field-label">Ngày làm việc (1 = Thứ 2 … 7 = CN)</span><input v-model="config.workDays" class="input font-mono" /></label>
            <label><span class="field-label">Cảnh báo DEV chưa nhận việc sau (ngày làm việc)</span><input v-model.number="config.devDays" type="number" min="1" class="input" /></label>
            <label><span class="field-label">Cảnh báo BA chưa test sau (ngày làm việc)</span><input v-model.number="config.baDays" type="number" min="1" class="input" /></label>
            <label><span class="field-label">Hạn theo ưu tiên (ngày làm việc)</span><input v-model="config.sla" class="input font-mono" /></label>
            <label><span class="field-label">Nhắc "sắp đến hạn" khi còn (ngày)</span><input v-model.number="config.dueSoon" type="number" min="0" class="input" /></label>
            <label><span class="field-label">Giờ gửi email tổng hợp</span><input v-model.number="config.digest" type="number" min="0" max="23" class="input" /></label>
            <label><span class="field-label">Dung lượng file tối đa (MB)</span><input v-model.number="config.maxMb" type="number" min="1" class="input" /></label>
          </div>
          <label class="flex items-center gap-2 text-[13px]"><input v-model="config.notifyThreshold" type="checkbox" class="accent-brand-600" />Gửi email ngay khi task vượt ngưỡng (mỗi lần vượt chỉ nhắc 1 lần)</label>
          <UiButton variant="primary" @click="store.toast('Đã lưu cấu hình')">Lưu cấu hình</UiButton>
        </section>

        <section v-else class="card p-10 text-center text-muted">Mục này chỉ dành cho Team Lead.</section>
      </div>
    </div>
  </div>
</template>
