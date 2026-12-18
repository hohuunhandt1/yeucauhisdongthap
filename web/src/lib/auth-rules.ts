/**
 * Quy tắc đăng nhập dùng chung (không phụ thuộc Supabase để test được bằng Vitest):
 * độ mạnh mật khẩu, đổi lỗi Supabase sang câu tiếng Việt, quyết định chặn trang.
 */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const normEmail = (s: string) => s.trim().toLowerCase()

/** Khớp cấu hình Supabase Auth: tối thiểu 8 ký tự, có chữ và số. */
export function passwordRules(pw: string, confirm?: string) {
  const rules: [string, boolean][] = [
    ['Ít nhất 8 ký tự', pw.length >= 8],
    ['Có chữ cái', /\p{L}/u.test(pw)],
    ['Có chữ số', /\d/.test(pw)],
  ]
  if (confirm !== undefined) rules.push(['Hai lần nhập khớp nhau', pw.length > 0 && pw === confirm])
  return rules
}
export const passwordOk = (pw: string, confirm?: string) => passwordRules(pw, confirm).every(([, ok]) => ok)

/** Câu chung khi gửi mã / link: không để lộ email có phải thành viên hay không. */
export const GENERIC_OTP_SENT = 'Nếu email đã được mời vào hệ thống, mã đăng nhập sẽ được gửi trong ít phút. Kiểm tra cả thư mục Spam.'
export const GENERIC_RESET_SENT = 'Nếu email là thành viên, email đặt lại mật khẩu đã được gửi. Kiểm tra cả thư mục Spam.'

interface AnyError { code?: string; message?: string; status?: number; name?: string }

/** Lỗi khi gửi mã OTP mà thực chất là "email không tồn tại": coi như đã gửi để không lộ thành viên. */
export function isHiddenOtpError(e: AnyError | null | undefined) {
  if (!e) return false
  const m = (e.message ?? '').toLowerCase()
  return e.code === 'otp_disabled' || e.code === 'signup_disabled' || e.code === 'user_not_found' ||
    m.includes('signups not allowed') || m.includes('user not found')
}

/** Đổi lỗi Supabase Auth sang câu tiếng Việt cho người dùng. */
export function authErrorMessage(e: AnyError | null | undefined): string {
  if (!e) return ''
  const code = e.code ?? ''
  const m = (e.message ?? '').toLowerCase()
  const map: Record<string, string> = {
    invalid_credentials: 'Email hoặc mật khẩu không đúng.',
    otp_expired: 'Mã không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc xin mã mới.',
    over_email_send_rate_limit: 'Bạn vừa xin mã quá nhiều lần. Hãy đợi vài phút rồi thử lại.',
    over_request_rate_limit: 'Thao tác quá nhanh. Hãy đợi một chút rồi thử lại.',
    user_banned: 'Tài khoản đã bị khóa. Hãy liên hệ Team Lead.',
    weak_password: 'Mật khẩu chưa đủ mạnh: tối thiểu 8 ký tự, có cả chữ và số.',
    same_password: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
    identity_already_exists: 'Tài khoản Google này đã được liên kết với người dùng khác.',
    single_identity_not_deletable: 'Không thể hủy cách đăng nhập cuối cùng còn lại.',
    manual_linking_disabled: 'Hệ thống chưa bật liên kết tài khoản. Hãy báo Team Lead.',
    email_address_invalid: 'Email không hợp lệ.',
    email_not_confirmed: 'Tài khoản chưa kích hoạt. Hãy đăng nhập bằng mã gửi qua email.',
    session_not_found: 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.',
    reauthentication_needed: 'Hãy đăng nhập lại rồi thử đổi mật khẩu.',
    provider_disabled: 'Đăng nhập bằng Google chưa được bật. Hãy dùng mã qua email.',
    validation_failed: 'Thông tin chưa hợp lệ.',
  }
  if (map[code]) return map[code]
  if (m.includes('chưa được mời')) return e.message!
  if (m.includes('invalid login credentials')) return map.invalid_credentials
  if (m.includes('token has expired') || m.includes('otp') && m.includes('invalid')) return map.otp_expired
  if (m.includes('rate limit') || e.status === 429) return map.over_email_send_rate_limit
  if (m.includes('banned')) return map.user_banned
  if (m.includes('password')) return map.weak_password
  if (m.includes('failed to fetch') || m.includes('network')) return 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.'
  return 'Có lỗi xảy ra, hãy thử lại. Nếu vẫn lỗi, báo Team Lead.'
}

/**
 * Lỗi Supabase trả về trên URL sau khi bấm link email hoặc quay về từ Google,
 * ví dụ #error=access_denied&error_code=otp_expired&error_description=...
 */
export function urlAuthError(href: string): string {
  const u = new URL(href)
  const params = new URLSearchParams(u.hash.replace(/^#/, ''))
  u.searchParams.forEach((v, k) => params.set(k, v))
  if (!params.get('error') && !params.get('error_code')) return ''
  const desc = params.get('error_description') ?? ''
  const code = params.get('error_code') ?? ''
  if (/chưa được mời/i.test(desc)) return desc
  if (code === 'otp_expired') return 'Link đã hết hạn hoặc đã được dùng. Hãy nhập email để nhận mã đăng nhập mới.'
  if (/signups? not allowed|user not found|not allowed/i.test(desc)) {
    return 'Email này chưa được mời vào hệ thống. Hãy liên hệ Team Lead.'
  }
  return authErrorMessage({ code, message: desc })
}

export type AccountStatus = 'INVITED' | 'ACTIVE' | 'LOCKED' | 'REVOKED'

/**
 * Chặn trang: trả về đường dẫn cần chuyển tới, hoặc null nếu được vào.
 *  - publicRoute: trang đăng nhập / kích hoạt / đặt lại mật khẩu / tình trạng
 */
export function guardRedirect(opts: {
  path: string
  fullPath: string
  publicRoute: boolean
  signedIn: boolean
  status: AccountStatus | null
  /** ?next= trên trang đăng nhập */
  next?: unknown
}): string | null {
  const { path, fullPath, publicRoute, signedIn, status } = opts
  if (publicRoute) {
    if (path === '/dang-nhap' && signedIn && status === 'ACTIVE') return safeNext(opts.next)
    if (path === '/dang-nhap' && signedIn && status === 'INVITED') return '/kich-hoat'
    return null
  }
  if (!signedIn) return fullPath === '/' ? '/dang-nhap' : `/dang-nhap?next=${encodeURIComponent(fullPath)}`
  if (status === 'INVITED') return '/kich-hoat'
  if (status !== 'ACTIVE') return '/dang-nhap?loi=khong-hoat-dong'
  return null
}

/** Chỉ cho quay về đường dẫn nội bộ (chống chuyển hướng ra trang lạ). */
export function safeNext(next: unknown): string {
  const s = typeof next === 'string' ? next : ''
  return s.startsWith('/') && !s.startsWith('//') ? s : '/'
}
