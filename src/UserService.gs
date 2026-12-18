/**
 * UserService.gs – thành viên: mời qua Gmail, chấp nhận lời mời, đổi vai trò, khóa/mở khóa.
 * Không xóa thành viên – chỉ khóa – để lịch sử task vẫn hiện đúng người.
 */
const UserService = (function () {

  function findByEmail(emailRaw) {
    const email = normEmail(emailRaw);
    if (!email) return null;
    return Repo.findOne(SHEETS.USERS, function (u) { return normEmail(u.email) === email; });
  }

  function publicUser(u) {
    return {
      email: normEmail(u.email),
      name: String(u.name || ''),
      role: String(u.role || ''),
      roleLabel: ROLE_LABELS[u.role] || String(u.role || ''),
      status: String(u.status || ''),
      canSelfApprove: u.role === ROLES.LEAD || isYes(u.can_self_approve),
      invitedAt: toClientValue(u.invited_at),
      joinedAt: toClientValue(u.joined_at),
      lastLoginAt: toClientValue(u.last_login_at),
      notifyEmail: String(u.notify_email || 'Y').toUpperCase() !== 'N', // trống = mặc định nhận email
      notifyEmailInstant: isYes(u.notify_email_instant),
      notifyTelegram: isYes(u.notify_telegram),
      telegramConnected: !!String(u.telegram_chat_id || ''),
      // Sự kiện muốn nhận: trống = tất cả; NONE = không nhận gì.
      notifyEvents: (function () {
        const ev = String(u.notify_events || '').trim().toUpperCase();
        if (!ev) return NOTIFY_EVENTS.map(function (e) { return e[0]; });
        return ev === 'NONE' ? [] : ev.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
      })(),
    };
  }

  function requireLead_(actor) {
    if (!actor || actor.role !== ROLES.LEAD) throw appError('FORBIDDEN', 'Chỉ Team Lead được thực hiện thao tác này.');
  }

  function cleanName_(name) {
    const s = String(name || '').replace(/\s+/g, ' ').trim();
    if (!s) throw appError('VALIDATION', 'Vui lòng nhập tên.');
    if (s.length > 80) throw appError('VALIDATION', 'Tên quá dài (tối đa 80 ký tự).');
    return s;
  }

  function cleanRole_(role) {
    const r = String(role || '').toUpperCase();
    if (!ROLES[r]) throw appError('VALIDATION', 'Vai trò không hợp lệ (Team Lead / BA / DEV).');
    return r;
  }

  /** Lời mời còn hiệu lực gần nhất của email (chưa dùng, chưa thu hồi, chưa hết hạn). */
  function findValidInvite(emailRaw) {
    const email = normEmail(emailRaw);
    const now = Date.now();
    const list = Repo.find(SHEETS.INVITES, function (i) {
      return normEmail(i.email) === email && !i.used_at && !isYes(i.revoked) &&
        new Date(i.expires_at).getTime() > now;
    });
    return list.length ? list[list.length - 1] : null;
  }

  /** Tạo lời mời mới (thu hồi lời mời cũ) và gửi email. Gọi bên trong lock. */
  function issueInvite_(user, actor) {
    const email = normEmail(user.email);
    Repo.updateWhere(SHEETS.INVITES, function (i) {
      return normEmail(i.email) === email && !i.used_at && !isYes(i.revoked);
    }, { revoked: 'Y' });
    const token = randomToken();
    const now = new Date();
    const invite = {
      token_hash: hashSecret('invite:' + token), email: email, name: user.name, role: user.role,
      invited_by: normEmail(actor.email), created_at: now,
      expires_at: addDays(now, getConfigNumber('INVITE_DAYS') || 7), used_at: '', revoked: 'N',
    };
    Repo.insert(SHEETS.INVITES, invite);
    sendInviteMail(invite, token, actor.name || actor.email);
    return invite;
  }

  /** Danh sách thành viên. Team Lead thấy tất cả; BA/DEV chỉ thấy người đang hoạt động. */
  function list(actor) {
    const users = Repo.all(SHEETS.USERS).map(publicUser);
    if (actor.role === ROLES.LEAD) {
      const now = Date.now();
      const invites = Repo.all(SHEETS.INVITES);
      users.forEach(function (u) {
        if (u.status !== USER_STATUS.INVITED) return;
        const valid = invites.filter(function (i) {
          return normEmail(i.email) === u.email && !i.used_at && !isYes(i.revoked);
        });
        const last = valid.length ? valid[valid.length - 1] : null;
        u.inviteExpiresAt = last ? toClientValue(last.expires_at) : '';
        u.inviteExpired = !last || new Date(last.expires_at).getTime() <= now;
      });
      return users;
    }
    return users.filter(function (u) { return u.status === USER_STATUS.ACTIVE; })
      .map(function (u) { return { email: u.email, name: u.name, role: u.role, roleLabel: u.roleLabel }; });
  }

  function invite(actor, payload) {
    requireLead_(actor);
    const email = normEmail(payload && payload.email);
    if (!isValidEmail(email)) throw appError('VALIDATION', 'Email không hợp lệ.');
    const name = cleanName_(payload.name);
    const role = cleanRole_(payload.role);
    if (!getWebAppUrl()) {
      throw appError('NO_URL', 'Chưa có link Web App. Hãy deploy Web App hoặc điền WEBAPP_URL trong sheet Config trước khi mời.');
    }

    return Repo.withLock(function () {
      let user = findByEmail(email);
      if (user && (user.status === USER_STATUS.ACTIVE || user.status === USER_STATUS.LOCKED)) {
        throw appError('EXISTS', 'Email này đã là thành viên. Hãy đổi vai trò hoặc mở khóa trong danh sách.');
      }
      const now = new Date();
      const fields = {
        email: email, name: name, role: role, status: USER_STATUS.INVITED,
        can_self_approve: role === ROLES.BA ? 'Y' : (role === ROLES.LEAD ? 'Y' : 'N'),
        invited_by: normEmail(actor.email), invited_at: now, joined_at: '',
        notify_email: 'Y', notify_telegram: 'N',
      };
      if (user) {
        user = Repo.update(SHEETS.USERS, user._row, fields);
      } else {
        Repo.insert(SHEETS.USERS, fields);
        user = findByEmail(email);
      }
      issueInvite_(user, actor);
      return publicUser(user);
    });
  }

  function resendInvite(actor, emailRaw) {
    requireLead_(actor);
    return Repo.withLock(function () {
      const user = findByEmail(emailRaw);
      if (!user || user.status !== USER_STATUS.INVITED) throw appError('NOT_FOUND', 'Không có lời mời đang chờ cho email này.');
      issueInvite_(user, actor);
      return publicUser(user);
    });
  }

  function revokeInvite(actor, emailRaw) {
    requireLead_(actor);
    return Repo.withLock(function () {
      const user = findByEmail(emailRaw);
      if (!user || user.status !== USER_STATUS.INVITED) throw appError('NOT_FOUND', 'Không có lời mời đang chờ cho email này.');
      const email = normEmail(user.email);
      Repo.updateWhere(SHEETS.INVITES, function (i) {
        return normEmail(i.email) === email && !i.used_at && !isYes(i.revoked);
      }, { revoked: 'Y' });
      return publicUser(Repo.update(SHEETS.USERS, user._row, { status: USER_STATUS.REVOKED }));
    });
  }

  /** Thông tin lời mời từ link trong email (không cần đăng nhập). */
  function inviteInfo(token) {
    const invalid = appError('INVITE_INVALID', 'Lời mời không hợp lệ, đã được dùng hoặc đã hết hạn. Hãy nhờ Team Lead gửi lại.');
    if (!isHexToken(token)) throw invalid;
    const h = hashSecret('invite:' + token);
    const inv = Repo.findOne(SHEETS.INVITES, function (i) { return i.token_hash === h; });
    if (!inv || inv.used_at || isYes(inv.revoked) || new Date(inv.expires_at).getTime() <= Date.now()) throw invalid;
    const user = findByEmail(inv.email);
    if (!user || user.status !== USER_STATUS.INVITED) throw invalid;
    return { email: normEmail(inv.email), name: String(user.name || ''), role: user.role, roleLabel: ROLE_LABELS[user.role] || user.role };
  }

  /** Kích hoạt tài khoản được mời sau khi xác thực OTP lần đầu. Gọi bên trong lock. */
  function activateInvited_(user, now) {
    const inv = findValidInvite(user.email);
    if (inv) Repo.update(SHEETS.INVITES, inv._row, { used_at: now });
    return Repo.update(SHEETS.USERS, user._row, { status: USER_STATUS.ACTIVE, joined_at: now });
  }

  /** Team Lead đổi tên, vai trò, quyền tự duyệt của thành viên. */
  function updateMember(actor, payload) {
    requireLead_(actor);
    return Repo.withLock(function () {
      const user = findByEmail(payload && payload.email);
      if (!user) throw appError('NOT_FOUND', 'Không tìm thấy thành viên.');
      const patch = {};
      if (payload.name !== undefined) patch.name = cleanName_(payload.name);
      if (payload.role !== undefined) {
        const role = cleanRole_(payload.role);
        if (role !== user.role) {
          if (normEmail(user.email) === normEmail(actor.email)) {
            throw appError('FORBIDDEN', 'Bạn không thể tự đổi vai trò của chính mình.');
          }
          patch.role = role;
          if (role === ROLES.DEV) patch.can_self_approve = 'N';
          if (role === ROLES.LEAD) patch.can_self_approve = 'Y';
        }
      }
      if (payload.canSelfApprove !== undefined) {
        const role = patch.role || user.role;
        if (role === ROLES.BA) patch.can_self_approve = payload.canSelfApprove ? 'Y' : 'N';
      }
      return publicUser(Repo.update(SHEETS.USERS, user._row, patch));
    });
  }

  function lock(actor, emailRaw) {
    requireLead_(actor);
    return Repo.withLock(function () {
      const user = findByEmail(emailRaw);
      if (!user) throw appError('NOT_FOUND', 'Không tìm thấy thành viên.');
      if (normEmail(user.email) === normEmail(actor.email)) throw appError('FORBIDDEN', 'Bạn không thể tự khóa tài khoản của mình.');
      if (user.status !== USER_STATUS.ACTIVE) throw appError('VALIDATION', 'Chỉ khóa được thành viên đang hoạt động.');
      Auth.revokeAllSessions_(user.email);
      return publicUser(Repo.update(SHEETS.USERS, user._row, { status: USER_STATUS.LOCKED }));
    });
  }

  function unlock(actor, emailRaw) {
    requireLead_(actor);
    return Repo.withLock(function () {
      const user = findByEmail(emailRaw);
      if (!user || user.status !== USER_STATUS.LOCKED) throw appError('VALIDATION', 'Thành viên này không bị khóa.');
      return publicUser(Repo.update(SHEETS.USERS, user._row, { status: USER_STATUS.ACTIVE }));
    });
  }

  /** Người dùng tự đổi tên hiển thị. */
  function updateMe(actor, payload) {
    return Repo.withLock(function () {
      const user = findByEmail(actor.email);
      payload = payload || {};
      const patch = {};
      if (payload.name !== undefined) patch.name = cleanName_(payload.name);
      if (payload.notifyEmail !== undefined) patch.notify_email = payload.notifyEmail ? 'Y' : 'N';
      if (payload.notifyEmailInstant !== undefined) patch.notify_email_instant = payload.notifyEmailInstant ? 'Y' : 'N';
      if (payload.notifyTelegram !== undefined) {
        if (payload.notifyTelegram && !String(user.telegram_chat_id || '')) throw appError('VALIDATION', 'Hãy kết nối Telegram trước.');
        patch.notify_telegram = payload.notifyTelegram ? 'Y' : 'N';
      }
      if (payload.notifyEvents !== undefined) {
        if (!Array.isArray(payload.notifyEvents)) throw appError('VALIDATION', 'Danh sách sự kiện không hợp lệ.');
        const codes = NOTIFY_EVENTS.map(function (e) { return e[0]; });
        const chosen = codes.filter(function (c) { return payload.notifyEvents.indexOf(c) >= 0; });
        patch.notify_events = chosen.length === codes.length ? '' : (chosen.length ? chosen.join(',') : 'NONE');
      }
      if (!Object.keys(patch).length) throw appError('VALIDATION', 'Không có gì để lưu.');
      return publicUser(Repo.update(SHEETS.USERS, user._row, patch));
    });
  }

  return {
    findByEmail: findByEmail,
    publicUser: publicUser,
    findValidInvite: findValidInvite,
    list: list,
    invite: invite,
    resendInvite: resendInvite,
    revokeInvite: revokeInvite,
    inviteInfo: inviteInfo,
    activateInvited_: activateInvited_,
    updateMember: updateMember,
    lock: lock,
    unlock: unlock,
    updateMe: updateMe,
  };
})();
