/**
 * Auth.gs – đăng nhập bằng email + OTP và quản lý phiên.
 * Gmail cá nhân không cho Web App biết email người dùng, nên hệ thống tự xác thực:
 *  - chỉ người đã được mời (ACTIVE, hoặc INVITED còn lời mời hợp lệ) mới nhận được OTP;
 *  - OTP và token phiên chỉ lưu dạng băm có muối.
 */
const Auth = (function () {
  const OTP_MAX_ATTEMPTS = 5;
  const SESSION_CACHE_SECONDS = 21600; // 6 giờ – giới hạn tối đa của CacheService

  function cache() { return CacheService.getScriptCache(); }

  /** Người dùng có được phép nhận OTP không. */
  function canLogin_(user) {
    if (!user) return false;
    if (user.status === USER_STATUS.ACTIVE) return true;
    if (user.status === USER_STATUS.INVITED) return !!UserService.findValidInvite(user.email);
    return false;
  }

  /**
   * Gửi OTP. Luôn trả về cùng một kết quả dù email có tồn tại hay không
   * (không để lộ ai là thành viên).
   */
  function requestOtp(emailRaw) {
    const email = normEmail(emailRaw);
    if (!isValidEmail(email)) throw appError('VALIDATION', 'Email không hợp lệ.');
    const generic = { sent: true, message: 'Nếu email đã được mời vào hệ thống, mã đăng nhập sẽ được gửi trong ít phút.' };

    const emailHash = hashSecret('email:' + email);
    const countKey = 'otpcnt_' + emailHash;
    const count = Number(cache().get(countKey) || 0);
    const maxPerHour = getConfigNumber('OTP_MAX_PER_HOUR') || 5;
    if (count >= maxPerHour) return generic;
    cache().put(countKey, String(count + 1), 3600);

    const user = UserService.findByEmail(email);
    if (!canLogin_(user)) return generic;

    const minutes = getConfigNumber('OTP_MINUTES') || 10;
    const code = randomOtp();
    const entry = { h: hashSecret('otp:' + email + ':' + code), n: 0, exp: Date.now() + minutes * 60000 };
    cache().put('otp_' + emailHash, JSON.stringify(entry), minutes * 60);
    sendOtpMail(email, code, minutes);
    return generic;
  }

  /** Kiểm tra OTP, kích hoạt tài khoản được mời (nếu cần) và tạo phiên đăng nhập. */
  function verifyOtp(emailRaw, codeRaw, userAgent) {
    const email = normEmail(emailRaw);
    const code = String(codeRaw || '').replace(/\s/g, '');
    const fail = appError('OTP_INVALID', 'Mã không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc xin mã mới.');
    if (!isValidEmail(email) || !/^\d{6}$/.test(code)) throw fail;

    const key = 'otp_' + hashSecret('email:' + email);
    const raw = cache().get(key);
    if (!raw) throw fail;
    const entry = JSON.parse(raw);
    const remaining = Math.floor((entry.exp - Date.now()) / 1000);
    if (remaining <= 0) { cache().remove(key); throw fail; }

    if (!safeEqual(entry.h, hashSecret('otp:' + email + ':' + code))) {
      entry.n++;
      if (entry.n >= OTP_MAX_ATTEMPTS) {
        cache().remove(key);
        throw appError('OTP_LOCKED', 'Nhập sai quá ' + OTP_MAX_ATTEMPTS + ' lần. Hãy xin mã mới.');
      }
      cache().put(key, JSON.stringify(entry), Math.max(remaining, 1));
      throw fail;
    }
    cache().remove(key);

    return Repo.withLock(function () {
      let user = UserService.findByEmail(email);
      if (!canLogin_(user)) throw appError('FORBIDDEN', 'Tài khoản không còn quyền truy cập. Hãy liên hệ Team Lead.');
      const now = new Date();
      if (user.status === USER_STATUS.INVITED) {
        user = UserService.activateInvited_(user, now);
      }
      Repo.update(SHEETS.USERS, user._row, { last_login_at: now });

      const token = randomToken();
      const days = getConfigNumber('SESSION_DAYS') || 7;
      const expires = addDays(now, days);
      const tokenHash = hashSecret('session:' + token);
      Repo.insert(SHEETS.SESSIONS, {
        token_hash: tokenHash, email: email, created_at: now, expires_at: expires, last_seen_at: now,
        user_agent: String(userAgent || '').slice(0, 200), revoked: 'N',
      });
      cache().put('s_' + tokenHash, JSON.stringify({ email: email, exp: expires.getTime() }), SESSION_CACHE_SECONDS);
      return { token: token, expiresAt: expires.toISOString(), user: UserService.publicUser(user) };
    });
  }

  /** Trả về người dùng ACTIVE ứng với token, hoặc ném lỗi AUTH. */
  function requireUser(token) {
    const authErr = appError('AUTH', 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    if (!isHexToken(token)) throw authErr;
    const tokenHash = hashSecret('session:' + token);
    let sess = null;
    const raw = cache().get('s_' + tokenHash);
    if (raw) {
      sess = JSON.parse(raw);
    } else {
      const row = Repo.findOne(SHEETS.SESSIONS, function (s) { return s.token_hash === tokenHash; });
      if (row && !isYes(row.revoked)) {
        const exp = row.expires_at instanceof Date ? row.expires_at.getTime() : new Date(row.expires_at).getTime();
        sess = { email: normEmail(row.email), exp: exp };
        cache().put('s_' + tokenHash, JSON.stringify(sess), SESSION_CACHE_SECONDS);
      }
    }
    if (!sess || !(sess.exp > Date.now())) throw authErr;
    const user = UserService.findByEmail(sess.email);
    if (!user || user.status !== USER_STATUS.ACTIVE) {
      cache().remove('s_' + tokenHash);
      throw authErr;
    }
    return user;
  }

  function logout(token) {
    if (!isHexToken(token)) return { ok: true };
    const tokenHash = hashSecret('session:' + token);
    Repo.withLock(function () {
      Repo.updateWhere(SHEETS.SESSIONS, function (s) { return s.token_hash === tokenHash; }, { revoked: 'Y' });
    });
    cache().remove('s_' + tokenHash);
    return { ok: true };
  }

  /** Hủy mọi phiên của một email (dùng khi khóa tài khoản hoặc "Đăng xuất mọi thiết bị"). Gọi bên trong lock. */
  function revokeAllSessions_(emailRaw) {
    const email = normEmail(emailRaw);
    const rows = Repo.find(SHEETS.SESSIONS, function (s) { return normEmail(s.email) === email && !isYes(s.revoked); });
    rows.forEach(function (s) {
      Repo.update(SHEETS.SESSIONS, s._row, { revoked: 'Y' });
      cache().remove('s_' + s.token_hash);
    });
    return rows.length;
  }

  function logoutAll(user) {
    const n = Repo.withLock(function () { return revokeAllSessions_(user.email); });
    return { revoked: n };
  }

  return {
    requestOtp: requestOtp,
    verifyOtp: verifyOtp,
    requireUser: requireUser,
    logout: logout,
    logoutAll: logoutAll,
    revokeAllSessions_: revokeAllSessions_,
  };
})();
