/**
 * Đăng nhập thật (Supabase Auth): phiên, hồ sơ của tôi, các thao tác tài khoản.
 * Lỗi trả về là câu tiếng Việt (authErrorMessage) để hiện thẳng cho người dùng.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { authErrorMessage, isHiddenOtpError, normEmail } from '@/lib/auth-rules'
import { setTheme } from '@/lib/theme'
import type { AuthInfo, Member, Profile } from '@/lib/types'
import type { Role } from '@/lib/domain'

/** Kết quả thao tác: '' = thành công, còn lại là câu báo lỗi. */
export type Result = Promise<string>

const origin = () => window.location.origin

function sb() {
  if (!supabase) throw new Error('Chưa cấu hình Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).')
  return supabase
}

export const useAuth = defineStore('auth', () => {
  const session = ref<Session | null>(null)
  const profile = ref<Profile | null>(null)
  const ready = ref(false)
  /** Câu báo khi bị đẩy ra (khóa, hết phiên); trang đăng nhập hiện rồi xóa. */
  const notice = ref('')
  let readyPromise: Promise<void> | null = null

  const signedIn = computed(() => !!session.value)
  const isLead = computed(() => profile.value?.status === 'ACTIVE' && profile.value.role === 'LEAD')

  async function loadProfile() {
    const uid = session.value?.user.id
    if (!uid || !supabase) {
      profile.value = null
      return
    }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle()
    // Lỗi mạng / lỗi tạm thời: giữ hồ sơ đang có, không làm trống giao diện.
    if (error && profile.value?.id === uid) return
    profile.value = (data as Profile | null) ?? null
    if (profile.value?.theme) setTheme(profile.value.theme)
  }

  /** Gọi một lần khi mở app (router guard đợi hàm này). */
  function init() {
    readyPromise ??= (async () => {
      if (!supabase) {
        ready.value = true
        return
      }
      const { data } = await supabase.auth.getSession()
      session.value = data.session
      await loadProfile()
      ready.value = true

      supabase.auth.onAuthStateChange((event, s) => {
        session.value = s
        // Không gọi Supabase trực tiếp trong callback (tránh khóa), đẩy sang lượt sau.
        if (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'SIGNED_OUT') {
          setTimeout(async () => {
            await loadProfile()
            if (event === 'SIGNED_IN' && profile.value?.status === 'ACTIVE') await supabase!.rpc('touch_last_login')
          }, 0)
        }
      })

      // Quay lại tab: kiểm tra tài khoản còn hoạt động (bị khóa thì đẩy ra ngay).
      document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState !== 'visible' || !session.value) return
        await loadProfile()
        if (profile.value && profile.value.status !== 'ACTIVE' && profile.value.status !== 'INVITED') {
          notice.value = 'Tài khoản đã bị khóa hoặc thu hồi. Hãy liên hệ Team Lead.'
          await signOut()
          window.location.assign('/dang-nhap')
        }
      })
    })()
    return readyPromise
  }

  /** Sau khi đăng nhập xong: lấy phiên mới nhất và hồ sơ. */
  async function refresh() {
    const { data } = await sb().auth.getSession()
    session.value = data.session
    await loadProfile()
  }

  /* ---------- Đăng nhập ---------- */
  async function sendOtp(email: string): Result {
    const e = normEmail(email)
    const ask = () => sb().auth.signInWithOtp({ email: e, options: { shouldCreateUser: false } })
    let { error } = await ask()
    // Người được mời chưa bấm link trong thư: xác nhận email (nếu lời mời còn hạn) rồi xin mã lại.
    if (error?.code === 'signup_disabled') {
      await sb().rpc('confirm_invited', { p_email: e })
      ;({ error } = await ask())
    }
    return error && !isHiddenOtpError(error) ? authErrorMessage(error) : ''
  }
  async function verifyOtp(email: string, token: string): Result {
    const { error } = await sb().auth.verifyOtp({ email: normEmail(email), token, type: 'email' })
    if (error) return authErrorMessage(error)
    await refresh()
    return ''
  }
  async function signInPassword(email: string, password: string): Result {
    const { error } = await sb().auth.signInWithPassword({ email: normEmail(email), password })
    if (error) return authErrorMessage(error)
    await refresh()
    return ''
  }
  /** Supabase đã bật đăng nhập Google chưa (đọc /auth/v1/settings, công khai). */
  async function googleEnabled(): Promise<boolean> {
    try {
      const c = sb() as unknown as { supabaseUrl: string; supabaseKey: string }
      const s = await fetch(`${c.supabaseUrl}/auth/v1/settings`, { headers: { apikey: c.supabaseKey } }).then((r) => r.json())
      return !!s?.external?.google
    } catch {
      return true // không kiểm tra được thì cứ thử, Supabase sẽ báo lỗi
    }
  }
  const GOOGLE_OFF = 'Đăng nhập bằng Google chưa được bật. Hãy dùng "Mã qua email" hoặc mật khẩu.'

  /** Google: luôn hỏi chọn tài khoản để trình duyệt đăng nhập nhiều Gmail vẫn chạy đúng. */
  async function signInGoogle(next = '/'): Result {
    if (!(await googleEnabled())) return GOOGLE_OFF
    const redirectTo = `${origin()}/dang-nhap${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`
    const { error } = await sb().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, queryParams: { prompt: 'select_account' } },
    })
    return error ? authErrorMessage(error) : ''
  }
  async function sendReset(email: string): Result {
    const { error } = await sb().auth.resetPasswordForEmail(normEmail(email), { redirectTo: `${origin()}/dat-lai-mat-khau` })
    return error && !isHiddenOtpError(error) && error.status !== 400 ? authErrorMessage(error) : ''
  }
  /** Đăng xuất. Trả '' khi thành công, câu tiếng Việt khi lỗi. */
  async function signOut(scope: 'local' | 'others' | 'global' = 'local'): Result {
    const { error } = supabase ? await supabase.auth.signOut({ scope }) : { error: null }
    if (scope !== 'others') {
      session.value = null
      profile.value = null
    }
    return error ? authErrorMessage(error) : ''
  }

  /* ---------- Kích hoạt, hồ sơ ---------- */
  async function activate(name: string): Result {
    const { data, error } = await sb().rpc('activate_me', { p_name: name })
    if (error) return error.message || authErrorMessage(error)
    profile.value = data as Profile
    return ''
  }
  async function updateMe(patch: Partial<Pick<Profile,
    'name' | 'notify_email' | 'notify_telegram' | 'notify_events' | 'digest_hour' | 'notify_email_instant' | 'theme'>>): Result {
    if (!profile.value) return 'Bạn cần đăng nhập.'
    const { data, error } = await sb().from('profiles').update(patch).eq('id', profile.value.id).select().single()
    if (error) return authErrorMessage(error)
    profile.value = data as Profile
    return ''
  }

  /* ---------- Bảo mật ---------- */
  async function authInfo(): Promise<AuthInfo | null> {
    const { data } = await sb().rpc('my_auth_info')
    return ((data as AuthInfo[] | null) ?? [])[0] ?? null
  }
  async function setPassword(next: string, current?: string): Result {
    const email = profile.value?.email ?? session.value?.user.email ?? ''
    if (current !== undefined) {
      const { error } = await sb().auth.signInWithPassword({ email, password: current })
      if (error) return 'Mật khẩu hiện tại không đúng.'
    }
    const { error } = await sb().auth.updateUser({ password: next })
    return error ? authErrorMessage(error) : ''
  }
  async function linkGoogle(redirectPath = '/cai-dat?tab=bao-mat'): Result {
    if (!(await googleEnabled())) return GOOGLE_OFF
    const { error } = await sb().auth.linkIdentity({
      provider: 'google',
      options: { redirectTo: `${origin()}${redirectPath}`, queryParams: { prompt: 'select_account' } },
    })
    return error ? authErrorMessage(error) : ''
  }
  /** Hủy liên kết Google. Trả '' khi thành công. */
  async function unlinkGoogle(): Result {
    const { data, error } = await sb().auth.getUserIdentities()
    if (error) return authErrorMessage(error)
    const g = data.identities.find((i) => i.provider === 'google')
    if (!g) return ''
    if (data.identities.length < 2) return authErrorMessage({ code: 'single_identity_not_deletable' })
    const { error: e2 } = await sb().auth.unlinkIdentity(g)
    return e2 ? authErrorMessage(e2) : ''
  }
  /**
   * Chỉ chấp nhận Gmail trùng email được mời: nếu vừa liên kết một Google khác email,
   * tự hủy liên kết và báo lỗi.
   */
  async function enforceGoogleEmail(): Result {
    const { data } = await sb().auth.getUserIdentities()
    const g = data?.identities.find((i) => i.provider === 'google')
    const gEmail = normEmail(String(g?.identity_data?.email ?? ''))
    const mine = normEmail(profile.value?.email ?? '')
    if (g && gEmail && gEmail !== mine && data!.identities.length > 1) {
      await sb().auth.unlinkIdentity(g)
      return `Chỉ liên kết được Gmail trùng email được mời (${mine}). Tài khoản ${gEmail} đã bị hủy liên kết.`
    }
    return ''
  }

  /* ---------- Team Lead: thành viên ---------- */
  async function members(): Promise<{ rows: Member[]; error: string }> {
    const { data, error } = await sb().rpc('members_list')
    return { rows: (data as Member[] | null) ?? [], error: error ? error.message : '' }
  }
  async function adminMembers(body: Record<string, unknown>): Promise<{ error: string; data?: Record<string, unknown> }> {
    const { data, error } = await sb().functions.invoke('admin-members', { body })
    if (error) {
      // Lỗi HTTP: đọc câu báo tiếng Việt máy chủ trả về.
      const ctx = (error as { context?: Response }).context
      try {
        const j = ctx ? await ctx.json() : null
        if (j?.message) return { error: j.message }
      } catch { /* bỏ qua */ }
      return { error: authErrorMessage(error) }
    }
    return { error: '', data }
  }
  async function updateMember(id: string, name: string, role: Role, canSelfApprove: boolean): Result {
    const { error } = await sb().rpc('lead_update_member', {
      p_id: id, p_name: name, p_role: role, p_can_self_approve: canSelfApprove,
    })
    return error ? error.message : ''
  }
  async function sendResetFor(email: string): Result {
    const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: `${origin()}/dat-lai-mat-khau` })
    return error ? authErrorMessage(error) : ''
  }

  return {
    session, profile, ready, notice, signedIn, isLead,
    init, refresh, loadProfile,
    sendOtp, verifyOtp, signInPassword, signInGoogle, sendReset, signOut,
    activate, updateMe, authInfo, setPassword, linkGoogle, unlinkGoogle, enforceGoogleEmail,
    members, adminMembers, updateMember, sendResetFor,
  }
})
