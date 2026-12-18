/**
 * Mailer.gs – gửi email (OTP, lời mời). Gmail cá nhân: khoảng 100 người nhận/ngày.
 */

function getWebAppUrl() {
  const configured = String(getConfig('WEBAPP_URL') || '').trim();
  if (configured) return configured;
  try {
    return ScriptApp.getService().getUrl() || '';
  } catch (e) {
    return '';
  }
}

function sendMail_(to, subject, html, text) {
  if (isLoadTestMode()) return; // bản sao thử tải: không gửi thật
  if (MailApp.getRemainingDailyQuota() < 1) {
    throw appError('MAIL_QUOTA', 'Đã hết hạn mức gửi email trong ngày của tài khoản Gmail. Vui lòng thử lại vào ngày mai.');
  }
  MailApp.sendEmail({ to: to, subject: subject, htmlBody: html, body: text, name: APP.NAME });
}

function mailLayout_(title, bodyHtml) {
  return '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">' +
    '<div style="background:#1e293b;color:#fff;padding:14px 20px;font-size:16px;font-weight:bold">' + escapeHtml(APP.NAME) + '</div>' +
    '<div style="padding:20px;color:#0f172a;font-size:14px;line-height:1.6">' +
    '<h2 style="font-size:18px;margin:0 0 12px">' + escapeHtml(title) + '</h2>' + bodyHtml + '</div>' +
    '<div style="padding:10px 20px;background:#f8fafc;color:#64748b;font-size:12px">Email tự động, vui lòng không trả lời.</div></div>';
}

function sendOtpMail(email, code, minutes) {
  const html = mailLayout_('Mã đăng nhập',
    '<p>Mã đăng nhập của bạn là:</p>' +
    '<p style="font-size:28px;font-weight:bold;letter-spacing:6px;margin:8px 0">' + escapeHtml(code) + '</p>' +
    '<p>Mã có hiệu lực trong ' + minutes + ' phút. Nếu bạn không yêu cầu đăng nhập, hãy bỏ qua email này.</p>');
  const text = 'Mã đăng nhập ' + APP.NAME + ': ' + code + ' (hiệu lực ' + minutes + ' phút).';
  sendMail_(email, 'Mã đăng nhập: ' + code, html, text);
}

function sendInviteMail(invite, token, inviterName) {
  const base = getWebAppUrl();
  if (!base) throw appError('NO_URL', 'Chưa có link Web App. Hãy deploy Web App hoặc điền WEBAPP_URL trong sheet Config.');
  const link = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'invite=' + token;
  const days = getConfigNumber('INVITE_DAYS') || 7;
  const html = mailLayout_('Lời mời tham gia',
    '<p>Chào ' + escapeHtml(invite.name) + ',</p>' +
    '<p>' + escapeHtml(inviterName) + ' mời bạn tham gia hệ thống <b>' + escapeHtml(APP.NAME) + '</b> với vai trò <b>' +
    escapeHtml(ROLE_LABELS[invite.role] || invite.role) + '</b>.</p>' +
    '<p style="margin:20px 0"><a href="' + escapeHtml(link) + '" style="background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Nhận lời mời</a></p>' +
    '<p>Lời mời có hiệu lực trong ' + days + ' ngày. Khi đăng nhập, hệ thống sẽ gửi mã OTP về email này.</p>' +
    '<p style="color:#64748b;font-size:12px">Nếu nút không bấm được, hãy mở link: ' + escapeHtml(link) + '</p>');
  const text = 'Bạn được mời tham gia ' + APP.NAME + ' với vai trò ' + (ROLE_LABELS[invite.role] || invite.role) +
    '. Mở link để nhận lời mời: ' + link;
  sendMail_(invite.email, 'Lời mời tham gia ' + APP.NAME, html, text);
}
