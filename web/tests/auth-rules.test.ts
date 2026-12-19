import { describe, expect, it } from 'vitest'
import { authErrorMessage, guardRedirect, isHiddenOtpError, passwordOk, safeNext, urlAuthError } from '../src/lib/auth-rules'

describe('mật khẩu', () => {
  it('đủ 8 ký tự, có chữ và số', () => expect(passwordOk('abc12345')).toBe(true))
  it('chữ có dấu tiếng Việt vẫn tính là chữ', () => expect(passwordOk('đồngtháp1')).toBe(true))
  it('thiếu số', () => expect(passwordOk('abcdefgh')).toBe(false))
  it('thiếu chữ', () => expect(passwordOk('12345678')).toBe(false))
  it('ngắn hơn 8', () => expect(passwordOk('ab1')).toBe(false))
  it('nhập lại không khớp', () => expect(passwordOk('abc12345', 'abc12346')).toBe(false))
  it('nhập lại khớp', () => expect(passwordOk('abc12345', 'abc12345')).toBe(true))
})

describe('lỗi Supabase → tiếng Việt', () => {
  it('sai mật khẩu', () => expect(authErrorMessage({ code: 'invalid_credentials' })).toBe('Email hoặc mật khẩu không đúng.'))
  it('mã hết hạn', () => expect(authErrorMessage({ code: 'otp_expired' })).toMatch(/hết hạn/))
  it('tài khoản bị khóa', () => expect(authErrorMessage({ message: 'User is banned' })).toMatch(/bị khóa/))
  it('lỗi mạng', () => expect(authErrorMessage({ message: 'Failed to fetch' })).toMatch(/kết nối/))
  it('lỗi lạ có câu chung', () => expect(authErrorMessage({ message: 'xyz' })).toMatch(/thử lại/))
  it('email chưa mời khi xin OTP bị giấu (không lộ thành viên)', () => {
    expect(isHiddenOtpError({ code: 'otp_disabled', message: 'Signups not allowed for otp' })).toBe(true)
    expect(isHiddenOtpError({ code: 'over_email_send_rate_limit' })).toBe(false)
  })
})

describe('lỗi trên URL sau khi bấm link / quay về từ Google', () => {
  it('link hết hạn', () =>
    expect(urlAuthError('https://x.dev/kich-hoat#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid')).toMatch(/hết hạn/))
  it('Gmail lạ bị hook chặn: giữ nguyên câu tiếng Việt', () =>
    expect(urlAuthError('https://x.dev/dang-nhap?error=server_error&error_description=Email%20n%C3%A0y%20ch%C6%B0a%20%C4%91%C6%B0%E1%BB%A3c%20m%E1%BB%9Di')).toMatch(/chưa được mời/))
  it('không có lỗi', () => expect(urlAuthError('https://x.dev/dang-nhap?next=/board')).toBe(''))
})

describe('chặn trang', () => {
  const base = { path: '/board', fullPath: '/board', publicRoute: false, signedIn: true, status: 'ACTIVE' as const }
  it('đang hoạt động: vào được', () => expect(guardRedirect(base)).toBeNull())
  it('chưa đăng nhập: về trang đăng nhập kèm next', () =>
    expect(guardRedirect({ ...base, signedIn: false, status: null })).toBe('/dang-nhap?next=%2Fboard'))
  it('chưa đăng nhập ở trang chủ: không kèm next', () =>
    expect(guardRedirect({ ...base, path: '/', fullPath: '/', signedIn: false, status: null })).toBe('/dang-nhap'))
  it('mới được mời: sang kích hoạt', () => expect(guardRedirect({ ...base, status: 'INVITED' })).toBe('/kich-hoat'))
  it('bị khóa: bị đẩy ra', () => expect(guardRedirect({ ...base, status: 'LOCKED' })).toBe('/dang-nhap?loi=khong-hoat-dong'))
  it('có phiên nhưng không có hồ sơ (người lạ): bị đẩy ra', () =>
    expect(guardRedirect({ ...base, status: null })).toBe('/dang-nhap?loi=khong-hoat-dong'))
  it('đã đăng nhập mà mở trang đăng nhập: đi tiếp tới next', () =>
    expect(guardRedirect({ ...base, path: '/dang-nhap', fullPath: '/dang-nhap', publicRoute: true, next: '/board' })).toBe('/board'))
  it('trang công khai: luôn vào được', () =>
    expect(guardRedirect({ ...base, path: '/dat-lai-mat-khau', publicRoute: true, signedIn: false, status: null })).toBeNull())
  it('next chỉ nhận đường dẫn nội bộ', () => {
    expect(safeNext('//evil.com')).toBe('/')
    expect(safeNext('https://evil.com')).toBe('/')
    expect(safeNext('/tasks?x=1')).toBe('/tasks?x=1')
  })
})
