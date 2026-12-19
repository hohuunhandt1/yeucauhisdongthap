<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Bell, Building2, CalendarDays, Check, HardDrive, KeyRound, LogOut, Mail, Monitor, Moon, Palette, Plus, RefreshCw, Send, ShieldCheck, SlidersHorizontal, Sun, User, Users } from 'lucide-vue-next'
import UiButton from '@/components/ui/UiButton.vue'
import UiModal from '@/components/ui/UiModal.vue'
import UserAvatar from '@/components/ui/UserAvatar.vue'
import { NOTIFY_EVENTS, ROLE_LABELS, UNITS, type Role } from '@/lib/domain'
import { setTheme, themePref, type ThemePref } from '@/lib/theme'
import { fmtDate, timeAgo } from '@/lib/format'
import { EMAIL_RE, passwordOk, passwordRules, urlAuthError } from '@/lib/auth-rules'
import type { AuthInfo, Member } from '@/lib/types'
import { SAMPLE_HOLIDAYS } from '@/mock/data'
import { useProto } from '@/stores/proto'
import { useAuth } from '@/stores/auth'
import { driveConnectUrl, driveDisconnect, driveStatus, type DriveStatus } from '@/api/tasks'

const store = useProto() // chỉ dùng cho thông báo nổi (toast) và các mục quản trị còn là bản mẫu
const auth = useAuth()
const route = useRoute()
const router = useRouter()
// Hồ sơ có thể trống một nhịp (phiên vừa bị đăng xuất ở máy khác): dùng bản trống để trang không bị lỗi khi vẽ.
const EMPTY_ME = { id: '', email: '', name: '', role: 'DEV' } as unknown as NonNullable<typeof auth.profile>
const me = computed(() => auth.profile ?? EMPTY_ME)
const lead = computed(() => auth.isLead)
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
        { k: 'drive', label: 'Lưu file', icon: HardDrive },
        { k: 'cau-hinh', label: 'Cấu hình', icon: SlidersHorizontal },
      ]
    : []),
])
const tab = ref(String(route.query.tab ?? 'ho-so'))
watch(tab, (v) => router.replace({ query: { tab: v } }))
watch(() => route.query.tab, (v) => v && (tab.value = String(v)))
const welcome = ref(route.query.moi === '1')

/* ---------- Hồ sơ ---------- */
const profile = reactive({ name: me.value.name })
const saving = ref(false)
async function saveProfile() {
  const name = profile.name.trim().replace(/\s+/g, ' ')
  if (!name) return store.toast('Hãy nhập họ tên', 'error')
  saving.value = true
  const err = await auth.updateMe({ name })
  saving.value = false
  store.toast(err || 'Đã lưu hồ sơ', err ? 'error' : 'ok')
}

/* ---------- Thông báo ---------- */
const ALL_EVENTS = NOTIFY_EVENTS.map(([k]) => k as string)
const notif = reactive({
  email: me.value.notify_email,
  instant: me.value.notify_email_instant,
  digest: me.value.digest_hour,
  events: me.value.notify_events === null ? [...ALL_EVENTS] : me.value.notify_events.filter((e) => e !== 'NONE'),
})
async function saveNotif() {
  saving.value = true
  const events = notif.events.length === ALL_EVENTS.length ? null : notif.events.length ? notif.events : ['NONE']
  const err = await auth.updateMe({ notify_email: notif.email, notify_email_instant: notif.instant, digest_hour: notif.digest, notify_events: events })
  saving.value = false
  welcome.value = false
  store.toast(err || 'Đã lưu cài đặt thông báo', err ? 'error' : 'ok')
}

/* ---------- Giao diện ---------- */
async function chooseTheme(t: ThemePref) {
  setTheme(t)
  await auth.updateMe({ theme: t })
}

/* ---------- Bảo mật ---------- */
const info = ref<AuthInfo | null>(null)
const hasPassword = computed(() => !!info.value?.has_password)
const hasGoogle = computed(() => !!info.value?.providers.includes('google'))
const pw = reactive({ current: '', next: '', confirm: '' })
const pwRules = computed(() => passwordRules(pw.next, pw.confirm))
const pwBusy = ref(false)
async function loadSecurity() {
  info.value = await auth.authInfo()
}
async function savePw() {
  if (!passwordOk(pw.next, pw.confirm)) return store.toast('Mật khẩu mới chưa đạt yêu cầu', 'error')
  if (hasPassword.value && !pw.current) return store.toast('Hãy nhập mật khẩu hiện tại', 'error')
  pwBusy.value = true
  const had = hasPassword.value
  const err = await auth.setPassword(pw.next, had ? pw.current : undefined)
  pwBusy.value = false
  if (err) return store.toast(err, 'error')
  store.toast(had ? 'Đã đổi mật khẩu' : 'Đã đặt mật khẩu, lần sau có thể đăng nhập bằng email + mật khẩu')
  Object.assign(pw, { current: '', next: '', confirm: '' })
  await loadSecurity()
}
async function toggleGoogle() {
  if (!hasGoogle.value) {
    const err = await auth.linkGoogle()
    if (err) store.toast(err, 'error')
    return // trình duyệt chuyển sang Google
  }
  const err = await auth.unlinkGoogle()
  store.toast(err || 'Đã hủy liên kết Google', err ? 'error' : 'ok')
  await loadSecurity()
}
const confirmOut = ref(false)
const outBusy = ref(false)
async function logoutOthers() {
  outBusy.value = true
  const err = await auth.signOut('others')
  outBusy.value = false
  confirmOut.value = false
  store.toast(err || 'Đã đăng xuất khỏi mọi thiết bị khác. Máy này vẫn giữ đăng nhập.', err ? 'error' : 'ok')
}

/* ---------- Thành viên (Team Lead) ---------- */
const members = ref<Member[]>([])
const membersErr = ref('')
const loadingMembers = ref(false)
async function loadMembers() {
  loadingMembers.value = true
  const r = await auth.members()
  members.value = r.rows
  membersErr.value = r.error
  loadingMembers.value = false
}
const invite = ref(false)
const inv = reactive({ email: '', name: '', role: 'BA' as Role })
const busyId = ref('')
async function sendInvite() {
  if (!EMAIL_RE.test(inv.email.trim()) || !inv.name.trim()) return store.toast('Nhập đủ email và họ tên', 'error')
  busyId.value = 'invite'
  const r = await auth.adminMembers({ action: 'invite', email: inv.email, name: inv.name, role: inv.role })
  busyId.value = ''
  if (r.error) return store.toast(r.error, 'error')
  store.toast(r.data?.emailSent === false
    ? `Đã tạo lời mời cho ${inv.email}. Người này đã có tài khoản: nhắc họ đăng nhập bằng mã qua email để kích hoạt.`
    : `Đã gửi lời mời tới ${inv.email}`)
  invite.value = false
  Object.assign(inv, { email: '', name: '', role: 'BA' })
  await loadMembers()
}
async function act(m: Member, action: 'resend' | 'revoke' | 'lock' | 'unlock') {
  const ask = { revoke: `Thu hồi lời mời của ${m.email}?`, lock: `Khóa tài khoản ${m.name}? Người này sẽ không đăng nhập được bằng bất kỳ cách nào.`, resend: '', unlock: '' }[action]
  if (ask && !window.confirm(ask)) return
  busyId.value = m.id
  const r = await auth.adminMembers({ action, id: m.id })
  busyId.value = ''
  if (r.error) return store.toast(r.error, 'error')
  store.toast({ resend: `Đã gửi lại lời mời tới ${m.email}`, revoke: `Đã thu hồi lời mời của ${m.email}`, lock: `Đã khóa ${m.name}`, unlock: `Đã mở khóa ${m.name}` }[action])
  await loadMembers()
}
async function saveMember(m: Member) {
  busyId.value = m.id
  const err = await auth.updateMember(m.id, m.name, m.role, m.can_self_approve)
  busyId.value = ''
  store.toast(err || `Đã lưu ${m.name}`, err ? 'error' : 'ok')
  if (err) await loadMembers()
}
async function resetFor(m: Member) {
  const err = await auth.sendResetFor(m.email)
  store.toast(err || `Đã gửi email đặt lại mật khẩu tới ${m.email}`, err ? 'error' : 'ok')
}
const METHOD_LABEL: Record<string, string> = { email: 'OTP', password: 'Mật khẩu', google: 'Google' }
const methodsOf = (m: Member) => [...m.providers.filter((p) => p !== 'email').map((p) => METHOD_LABEL[p] ?? p), ...(m.has_password ? ['Mật khẩu'] : []), ...(m.providers.includes('email') ? ['OTP'] : [])]
const statusTone: Record<string, string> = { ACTIVE: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300', INVITED: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300', LOCKED: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300', REVOKED: 'bg-slate-100 text-slate-500 dark:bg-slate-900 dark:text-slate-400' }
const statusLabel: Record<string, string> = { ACTIVE: 'Đang hoạt động', INVITED: 'Đã mời', LOCKED: 'Đã khóa', REVOKED: 'Đã thu hồi' }

/* ---------- Lưu file trên Google Drive (Team Lead) ---------- */
const drive = ref<DriveStatus | null>(null)
const driveBusy = ref(false)
const DRIVE_REASON: Record<string, string> = {
  state: 'Phiên kết nối đã hết hạn hoặc không hợp lệ. Hãy bấm Kết nối lại.',
  denied: 'Bạn đã không cho phép truy cập Google Drive.',
  token: 'Google không cấp quyền dùng lâu dài (hoặc máy chủ chưa có Client Secret). Hãy thử kết nối lại.',
  folder: 'Đã cho phép nhưng không tạo được thư mục trên Drive (dự án Google chưa bật Google Drive API, hoặc Drive đầy). Hãy thử kết nối lại.',
  scope: 'Bạn chưa tích ô cho phép ứng dụng tạo file trên Google Drive. Hãy kết nối lại và tích ô đó.',
}
async function loadDrive() {
  try {
    drive.value = await driveStatus()
  } catch (e) {
    store.toast((e as Error).message, 'error')
  }
}
async function connectDrive() {
  driveBusy.value = true
  try {
    window.location.href = await driveConnectUrl()
  } catch (e) {
    store.toast((e as Error).message, 'error')
    driveBusy.value = false
  }
}
async function disconnectDrive() {
  if (!confirm('Ngắt kết nối Google Drive? File đã đính kèm vẫn nằm trên Drive nhưng web sẽ không mở được và không tải file mới lên được cho tới khi kết nối lại.')) return
  driveBusy.value = true
  try {
    await driveDisconnect()
    store.toast('Đã ngắt kết nối Google Drive')
    await loadDrive()
  } catch (e) {
    store.toast((e as Error).message, 'error')
  } finally {
    driveBusy.value = false
  }
}

/* ---------- Mục quản trị còn là bản mẫu (Tuần 5) ---------- */
const config = reactive({ workHours: '07:30-11:30,13:30-17:00', workDays: '1,2,3,4,5', devDays: 3, baDays: 1, sla: 'URGENT:1,HIGH:3,MEDIUM:5,LOW:10', dueSoon: 1, digest: 8, maxMb: 5, notifyThreshold: true })
const holidays = ref([...SAMPLE_HOLIDAYS])
const newHoliday = reactive({ date: '', name: '' })

onMounted(async () => {
  const urlErr = urlAuthError(window.location.href)
  if (urlErr) {
    store.toast(urlErr, 'error')
    history.replaceState(null, '', `/cai-dat?tab=${tab.value}`)
  }
  // Vừa quay về từ Google sau khi liên kết: chỉ giữ Gmail trùng email được mời.
  const wrong = await auth.enforceGoogleEmail()
  if (wrong) store.toast(wrong, 'error')
  // Vừa quay về từ Google sau khi kết nối Drive.
  const d = route.query.drive
  if (d === 'ok') store.toast('Đã kết nối Google Drive')
  else if (d === 'error') store.toast(DRIVE_REASON[String(route.query.reason)] ?? 'Kết nối Google Drive không thành công. Hãy thử lại.', 'error')
  if (d) router.replace({ query: { tab: tab.value } })
})
watch(tab, (t) => {
  if (t === 'bao-mat') loadSecurity()
  if (t === 'thanh-vien' && lead.value) loadMembers()
  if (t === 'drive' && lead.value) loadDrive()
}, { immediate: true })
</script>

<template>
  <div class="mx-auto max-w-6xl px-4 py-6 sm:px-6">
    <h1 class="mb-5 text-xl font-semibold">Cài đặt</h1>
    <div v-if="welcome" class="mb-5 rounded-xl border border-brand-200 bg-brand-50 p-4 text-[13px] text-brand-900 dark:border-brand-800 dark:bg-brand-900/50 dark:text-brand-100">
      <b>Chào mừng {{ me.name }}!</b> Tài khoản đã kích hoạt. Hãy chọn cách nhận thông báo rồi bấm Lưu.
    </div>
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
            <UserAvatar :name="me.name || me.email" size="lg" />
            <div><div class="font-semibold">{{ me.name }}</div><div class="text-[13px] text-muted">{{ me.email }} · {{ ROLE_LABELS[me.role] }}</div></div>
          </div>
          <form class="grid max-w-xl gap-4 sm:grid-cols-2" @submit.prevent="saveProfile">
            <label><span class="field-label">Họ tên</span><input v-model="profile.name" class="input" maxlength="100" /></label>
            <label><span class="field-label">Email</span><input :value="me.email" class="input" disabled /></label>
            <p class="text-xs text-muted sm:col-span-2">Vai trò và quyền tự duyệt do Team Lead đặt.</p>
            <UiButton type="submit" variant="primary" class="justify-self-start" :disabled="saving">Lưu</UiButton>
          </form>
        </section>

        <!-- Thông báo -->
        <section v-else-if="tab === 'thong-bao'" class="card space-y-6 p-6">
          <div>
            <h2 class="font-semibold">Kênh nhận thông báo</h2>
            <div class="mt-3 grid gap-3 sm:grid-cols-2">
              <label class="flex cursor-pointer items-start gap-3 rounded-lg border p-4" :class="notif.email ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-900/30' : 'border-line'">
                <input v-model="notif.email" type="checkbox" class="mt-1 accent-brand-600" />
                <span><b class="flex items-center gap-1.5"><Mail class="size-4" />Email</b><span class="text-[13px] text-muted">{{ me.email }}</span></span>
              </label>
              <div class="flex items-start gap-3 rounded-lg border border-dashed border-line p-4 opacity-70">
                <Send class="mt-0.5 size-4" />
                <span><b>Telegram</b><span class="block text-[13px] text-muted">Sắp có: kết nối bot Telegram</span></span>
              </div>
            </div>
          </div>
          <div class="grid max-w-xl gap-4 sm:grid-cols-2">
            <label class="flex items-center gap-2 text-[13px]"><input v-model="notif.instant" type="checkbox" class="accent-brand-600" :disabled="!notif.email" />Gửi email ngay khi có sự kiện</label>
            <label class="flex items-center gap-2 text-[13px]">Email tổng hợp mỗi ngày lúc
              <select v-model.number="notif.digest" class="input h-8 w-24" :disabled="!notif.email"><option v-for="h in 24" :key="h" :value="h - 1">{{ String(h - 1).padStart(2, '0') }}:00</option></select>
            </label>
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
          <UiButton variant="primary" :disabled="saving" @click="saveNotif">Lưu</UiButton>
        </section>

        <!-- Giao diện -->
        <section v-else-if="tab === 'giao-dien'" class="card p-6">
          <h2 class="font-semibold">Chế độ hiển thị</h2>
          <p class="mt-1 text-[13px] text-muted">Lưu theo tài khoản, áp dụng trên mọi máy bạn đăng nhập.</p>
          <div class="mt-4 grid max-w-xl grid-cols-3 gap-3">
            <button v-for="[k, l, icon] in ([['light', 'Sáng', Sun], ['dark', 'Tối', Moon], ['system', 'Theo máy', Monitor]] as const)" :key="k" class="flex flex-col items-center gap-2 rounded-xl border-2 p-4 text-[13px] font-medium" :class="themePref === k ? 'border-brand-600' : 'border-line hover:border-brand-300'" @click="chooseTheme(k)">
              <component :is="icon" class="size-6" />{{ l }}<Check v-if="themePref === k" class="size-4 text-brand-600" />
            </button>
          </div>
        </section>

        <!-- Bảo mật -->
        <template v-else-if="tab === 'bao-mat'">
          <section class="card p-6">
            <h2 class="font-semibold">Cách đăng nhập của bạn</h2>
            <p class="mt-1 text-[13px] text-muted">Luôn có thể đăng nhập bằng mã OTP gửi về email {{ me.email }}.</p>
            <div class="mt-4 divide-y divide-line rounded-lg border border-line">
              <div class="flex items-center gap-3 px-4 py-3"><Mail class="size-5 text-muted" /><div class="flex-1"><b>Mã OTP qua email</b><div class="text-xs text-muted">Luôn bật</div></div><span class="text-xs font-medium text-emerald-700 dark:text-emerald-400">Đang dùng</span></div>
              <div class="flex items-center gap-3 px-4 py-3"><KeyRound class="size-5 text-muted" /><div class="flex-1"><b>Email + mật khẩu</b><div class="text-xs text-muted">{{ info ? (hasPassword ? 'Đã đặt mật khẩu' : 'Chưa đặt mật khẩu') : 'Đang tải…' }}</div></div><span v-if="hasPassword" class="text-xs font-medium text-emerald-700 dark:text-emerald-400">Đang dùng</span></div>
              <div class="flex items-center gap-3 px-4 py-3">
                <svg class="size-5" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.56c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" /><path fill="#FBBC05" d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" /></svg>
                <div class="flex-1"><b>Tài khoản Google</b><div class="text-xs text-muted">{{ hasGoogle ? 'Đã liên kết' : 'Chỉ liên kết được Gmail trùng email được mời' }}</div></div>
                <UiButton size="sm" :variant="hasGoogle ? 'ghost' : 'outline'" :disabled="!info" @click="toggleGoogle">{{ hasGoogle ? 'Hủy liên kết' : 'Liên kết Google' }}</UiButton>
              </div>
            </div>
          </section>
          <section class="card p-6">
            <h2 class="font-semibold">{{ hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu' }}</h2>
            <form class="mt-4 grid max-w-md gap-3" @submit.prevent="savePw">
              <input type="email" :value="me.email" autocomplete="username" class="hidden" readonly />
              <label v-if="hasPassword"><span class="field-label">Mật khẩu hiện tại</span><input v-model="pw.current" type="password" class="input" autocomplete="current-password" /></label>
              <label><span class="field-label">Mật khẩu mới</span><input v-model="pw.next" type="password" class="input" autocomplete="new-password" /></label>
              <label><span class="field-label">Nhập lại mật khẩu mới</span><input v-model="pw.confirm" type="password" class="input" autocomplete="new-password" /></label>
              <ul class="space-y-0.5 text-xs">
                <li v-for="[l, v] in pwRules" :key="l" :class="v ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted'">{{ v ? '✓' : '○' }} {{ l }}</li>
              </ul>
              <p class="text-xs text-muted">Team Lead không xem được mật khẩu của bạn.</p>
              <UiButton type="submit" variant="primary" class="justify-self-start" :disabled="pwBusy || !info">{{ hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu' }}</UiButton>
            </form>
          </section>
          <section class="card flex flex-wrap items-center gap-4 p-6">
            <div class="flex-1"><h2 class="font-semibold">Đăng xuất mọi thiết bị khác</h2><p class="text-[13px] text-muted">Dùng khi quên đăng xuất ở máy dùng chung tại đơn vị. Máy này vẫn giữ đăng nhập.</p></div>
            <UiButton variant="danger" @click="confirmOut = true"><LogOut />Đăng xuất mọi nơi</UiButton>
          </section>
          <UiModal v-model:open="confirmOut" title="Đăng xuất mọi thiết bị khác?" description="Các máy khác phải đăng nhập lại; máy này vẫn giữ đăng nhập.">
            <template #footer><UiButton @click="confirmOut = false">Hủy</UiButton><UiButton variant="danger" :disabled="outBusy" @click="logoutOthers">{{ outBusy ? 'Đang đăng xuất…' : 'Đăng xuất mọi nơi' }}</UiButton></template>
          </UiModal>
        </template>

        <!-- Thành viên -->
        <section v-else-if="tab === 'thanh-vien'" class="card overflow-hidden">
          <div class="flex items-center gap-3 border-b border-line px-5 py-3.5">
            <h2 class="font-semibold">Thành viên <span class="text-muted">({{ members.length }})</span></h2>
            <UiButton size="icon" variant="ghost" class="ml-auto" title="Tải lại" @click="loadMembers"><RefreshCw :class="loadingMembers && 'animate-spin'" /></UiButton>
            <UiButton size="sm" variant="primary" @click="invite = true"><Plus />Mời thành viên</UiButton>
          </div>
          <p v-if="membersErr" class="px-5 py-4 text-[13px] text-red-700">{{ membersErr }}</p>
          <div class="overflow-x-auto">
            <table class="w-full text-[13px]">
              <thead class="bg-surface-2/60 text-left text-xs text-muted"><tr><th class="py-2.5 pr-2 pl-4 font-medium">Người dùng</th><th class="px-3 font-medium">Vai trò</th><th class="px-3 font-medium">Trạng thái</th><th class="hidden px-3 font-medium xl:table-cell">Đăng nhập bằng</th><th class="hidden px-3 font-medium xl:table-cell">Lần gần nhất</th><th class="px-3 font-medium" title="BA được tự duyệt yêu cầu của mình">Tự duyệt</th><th></th></tr></thead>
              <tbody class="divide-y divide-line">
                <tr v-for="m in members" :key="m.id" :class="busyId === m.id && 'opacity-50'">
                  <td class="py-2.5 pr-2 pl-4"><div class="flex items-center gap-2.5"><UserAvatar :name="m.name || m.email" size="md" /><div><div class="font-medium">{{ m.name }}</div><div class="text-xs text-muted">{{ m.email }}</div><div class="mt-0.5 text-[11px] text-muted xl:hidden">{{ methodsOf(m).join(' · ') || '—' }} · {{ m.last_login_at ? timeAgo(m.last_login_at) : 'Chưa đăng nhập' }}</div></div></div></td>
                  <td class="px-3"><select v-model="m.role" class="input h-8 w-24" :disabled="m.id === me.id || m.status === 'REVOKED'" @change="saveMember(m)"><option v-for="r in (['LEAD', 'BA', 'DEV'] as const)" :key="r" :value="r">{{ ROLE_LABELS[r] }}</option></select></td>
                  <td class="px-3">
                    <span class="rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap" :class="statusTone[m.status]">{{ statusLabel[m.status] }}</span>
                    <div v-if="m.status === 'INVITED'" class="mt-0.5 text-[11px] whitespace-nowrap" :class="m.invite_expired ? 'text-red-700 dark:text-red-400' : 'text-muted'">{{ m.invite_expired ? 'Lời mời đã hết hạn' : `Hạn ${fmtDate(m.invite_expires_at!)}` }}</div>
                  </td>
                  <td class="hidden px-3 xl:table-cell"><span v-for="x in methodsOf(m)" :key="x" class="mr-1 rounded bg-surface-2 px-1.5 py-0.5 text-[11px]">{{ x }}</span><span v-if="m.status === 'INVITED'" class="text-muted">—</span></td>
                  <td class="hidden px-3 whitespace-nowrap text-muted xl:table-cell">{{ m.last_login_at ? timeAgo(m.last_login_at) : 'Chưa đăng nhập' }}</td>
                  <td class="px-3"><input v-model="m.can_self_approve" type="checkbox" class="accent-brand-600" :disabled="m.role !== 'BA' || m.status === 'REVOKED'" @change="saveMember(m)" /></td>
                  <td class="px-3 text-right whitespace-nowrap"><div class="flex flex-col items-end gap-1 py-1">
                    <template v-if="m.status === 'INVITED'">
                      <button class="text-xs text-brand-700 hover:underline dark:text-brand-300" :disabled="!!busyId" @click="act(m, 'resend')">Gửi lại</button>
                      <button class="text-xs text-red-700 hover:underline" :disabled="!!busyId" @click="act(m, 'revoke')">Thu hồi</button>
                    </template>
                    <template v-else-if="m.id !== me.id && m.status !== 'REVOKED'">
                      <button v-if="m.status === 'ACTIVE'" class="text-xs text-brand-700 hover:underline dark:text-brand-300" @click="resetFor(m)" title="Gửi email có link đặt lại mật khẩu">Đặt lại mật khẩu</button>
                      <button class="text-xs hover:underline" :class="m.status === 'LOCKED' ? 'text-emerald-700' : 'text-red-700'" :disabled="!!busyId" @click="act(m, m.status === 'LOCKED' ? 'unlock' : 'lock')">{{ m.status === 'LOCKED' ? 'Mở khóa' : 'Khóa' }}</button>
                    </template>
                  </div></td>
                </tr>
                <tr v-if="!members.length && !loadingMembers"><td colspan="7" class="px-5 py-8 text-center text-muted">Chưa có thành viên</td></tr>
              </tbody>
            </table>
          </div>
          <UiModal v-model:open="invite" title="Mời thành viên" description="Người được mời nhận email, bấm nút Kích hoạt (hoặc đăng nhập bằng mã qua email) trong 7 ngày.">
            <form id="invite-form" class="grid gap-3 px-5 py-4" @submit.prevent="sendInvite">
              <label><span class="field-label">Email</span><input v-model="inv.email" type="email" class="input" placeholder="ten@gmail.com" /></label>
              <label><span class="field-label">Họ tên</span><input v-model="inv.name" class="input" maxlength="100" /></label>
              <label><span class="field-label">Vai trò</span><select v-model="inv.role" class="input"><option value="BA">BA</option><option value="DEV">DEV</option><option value="LEAD">Team Lead</option></select></label>
            </form>
            <template #footer><UiButton @click="invite = false">Hủy</UiButton><UiButton type="submit" form="invite-form" variant="primary" :disabled="busyId === 'invite'">{{ busyId === 'invite' ? 'Đang gửi…' : 'Gửi lời mời' }}</UiButton></template>
          </UiModal>
        </section>

        <!-- Đơn vị (bản mẫu) -->
        <section v-else-if="tab === 'don-vi'" class="card overflow-hidden">
          <div class="flex items-center border-b border-line px-5 py-3.5"><h2 class="font-semibold">Đơn vị ({{ UNITS.length }})</h2><span class="ml-3 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-900 dark:bg-amber-950 dark:text-amber-300">Bản mẫu</span><UiButton size="sm" class="ml-auto" @click="store.toast('Thêm / sửa đơn vị có ở trang Quản trị (Tuần 5)', 'info')"><Plus />Thêm</UiButton></div>
          <div class="max-h-[60vh] overflow-auto">
            <table class="w-full text-[13px]">
              <thead class="sticky top-0 bg-surface-2 text-left text-xs text-muted"><tr><th class="px-5 py-2.5 font-medium">Mã</th><th class="px-3 font-medium">Tên đầy đủ</th><th class="px-3 font-medium">Tên ngắn</th><th class="px-3 font-medium">Cách viết khác (bí danh)</th></tr></thead>
              <tbody class="divide-y divide-line">
                <tr v-for="u in UNITS" :key="u.code"><td class="px-5 py-2 font-mono text-xs">{{ u.code }}</td><td class="px-3">{{ u.name }}</td><td class="px-3">{{ u.short }}</td><td class="px-3 text-muted">{{ u.aliases.join('; ') || '—' }}</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Ngày lễ (bản mẫu) -->
        <section v-else-if="tab === 'ngay-le'" class="card p-6">
          <h2 class="font-semibold">Ngày nghỉ lễ <span class="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-normal text-amber-900 dark:bg-amber-950 dark:text-amber-300">Bản mẫu</span></h2>
          <p class="mt-1 text-[13px] text-muted">Không tính giờ làm việc và hạn xử lý vào những ngày này. Lưu thật từ Tuần 5.</p>
          <div class="mt-4 flex flex-wrap gap-2">
            <input v-model="newHoliday.date" type="date" class="input w-44" />
            <input v-model="newHoliday.name" class="input w-64" placeholder="Tên ngày lễ" />
            <UiButton variant="primary" @click="newHoliday.date && newHoliday.name && (holidays.push({ ...newHoliday }), Object.assign(newHoliday, { date: '', name: '' }))"><Plus />Thêm</UiButton>
          </div>
          <ul class="mt-4 divide-y divide-line rounded-lg border border-line">
            <li v-for="(h, i) in holidays" :key="h.date + i" class="flex items-center gap-4 px-4 py-2.5 text-[13px]"><span class="w-24 font-medium tabular-nums">{{ fmtDate(h.date) }}</span><span class="flex-1">{{ h.name }}</span><button class="text-xs text-red-700 hover:underline" @click="holidays.splice(i, 1)">Xóa</button></li>
          </ul>
        </section>

        <!-- Cấu hình (bản mẫu) -->
        <section v-else-if="tab === 'cau-hinh'" class="card space-y-5 p-6">
          <h2 class="font-semibold">Cấu hình chung <span class="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-normal text-amber-900 dark:bg-amber-950 dark:text-amber-300">Bản mẫu</span></h2>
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
          <UiButton variant="primary" @click="store.toast('Lưu cấu hình thật có ở trang Quản trị (Tuần 5)', 'info')">Lưu cấu hình</UiButton>
        </section>

        <!-- Lưu file trên Google Drive -->
        <section v-else-if="tab === 'drive' && lead" class="card space-y-5 p-6">
          <div>
            <h2 class="font-semibold">Lưu file đính kèm trên Google Drive</h2>
            <p class="mt-1 text-[13px] text-muted">File đính kèm của task được lưu vào thư mục riêng trên Google Drive của tài khoản kết nối. Web chỉ được thấy các file do chính web tạo ra (quyền <span class="font-mono">drive.file</span>), không đọc được file khác trong Drive. Người dùng xem file qua web, có kiểm tra quyền xem task.</p>
          </div>
          <div v-if="!drive" class="text-[13px] text-muted">Đang kiểm tra…</div>
          <div v-else-if="drive.connected" class="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <Check class="size-4" />
            <span>Đã kết nối <b>{{ drive.account_email }}</b><template v-if="drive.connected_at"> · {{ fmtDate(drive.connected_at) }}</template></span>
            <a v-if="drive.folder_id" :href="`https://drive.google.com/drive/folders/${drive.folder_id}`" target="_blank" rel="noopener" class="font-medium underline">Mở thư mục trên Drive</a>
          </div>
          <div v-else class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Chưa kết nối: mọi người chưa đính kèm file được.</div>
          <ol class="list-decimal space-y-1 pl-5 text-[13px] text-muted">
            <li>Bấm <b>Kết nối Google Drive</b>, chọn tài khoản Google dùng để lưu file (VD tài khoản có 5 TB).</li>
            <li>Cho phép ứng dụng tạo và mở file nó tạo ra trên Drive.</li>
            <li>Web quay về trang này và báo “Đã kết nối”.</li>
          </ol>
          <div class="flex flex-wrap gap-2">
            <UiButton variant="primary" :disabled="driveBusy || !drive" @click="connectDrive"><HardDrive />{{ drive?.connected ? 'Kết nối lại / đổi tài khoản' : 'Kết nối Google Drive' }}</UiButton>
            <UiButton v-if="drive?.connected" variant="ghost" :disabled="driveBusy" @click="disconnectDrive">Ngắt kết nối</UiButton>
          </div>
          <p class="text-xs text-muted">Giới hạn: tối đa 10 MB mỗi file; ảnh tự nén sang WebP 1.600 px trước khi tải lên. Gỡ file trên web chỉ ẩn khỏi task, file vẫn còn trên Drive.</p>
        </section>

        <section v-else class="card p-10 text-center text-muted">Mục này chỉ dành cho Team Lead.</section>
      </div>
    </div>
  </div>
</template>
