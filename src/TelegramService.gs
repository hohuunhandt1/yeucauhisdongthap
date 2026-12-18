/**
 * TelegramService.gs – kênh Telegram (mục 4.5 kế hoạch).
 *
 * - Team Lead tạo bot bằng @BotFather, dán token trên trang Admin. Token lưu trong Script Properties
 *   (không nằm trong Google Sheet, không bao giờ trả về trình duyệt).
 * - Kết nối từng người: app tạo mã dùng một lần (15 phút) → người dùng mở t.me/<bot>?start=<mã> và bấm Start
 *   → app đọc tin nhắn bằng getUpdates (không dùng webhook vì Web App Apps Script trả 302 cho POST) và lưu chat_id.
 *   getUpdates chạy khi người dùng bấm "Tôi đã bấm Start" và trong trigger mỗi giờ.
 */
const TelegramService = (function () {
  const PROP_TOKEN = 'TELEGRAM_BOT_TOKEN';
  const PROP_OFFSET = 'TELEGRAM_OFFSET';
  const LINK_TTL = 900;

  function props_() { return PropertiesService.getScriptProperties(); }
  function token_() { return String(props_().getProperty(PROP_TOKEN) || ''); }
  function configured() { return !!token_(); }
  function botName() { return String(getConfig('TELEGRAM_BOT_NAME') || ''); }

  function call_(method, payload, token) {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + (token || token_()) + '/' + method, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(payload || {}), muteHttpExceptions: true,
    });
    let j = null;
    try { j = JSON.parse(res.getContentText()); } catch (e) { /* xử lý bên dưới */ }
    if (!j) throw new Error('Telegram trả về không hợp lệ (HTTP ' + res.getResponseCode() + ')');
    if (!j.ok) throw new Error('Telegram: ' + (j.description || ('HTTP ' + res.getResponseCode())));
    return j.result;
  }

  function requireConfigured_() {
    if (!configured()) throw appError('SETUP', 'Team Lead chưa cài bot Telegram (trang Admin danh mục → Telegram).');
  }

  function setConfig_(key, value) {
    const ex = Repo.findOne(SHEETS.CONFIG, function (r) { return String(r.key) === key; });
    if (ex) Repo.update(SHEETS.CONFIG, ex._row, { value: value });
    else Repo.insert(SHEETS.CONFIG, { key: key, value: value, note: '' });
    CacheService.getScriptCache().remove('config_map');
  }

  /** Team Lead nhập token bot (trống = gỡ bot). Kiểm tra bằng getMe trước khi lưu. */
  function setToken(actor, token) {
    if (!actor || actor.role !== ROLES.LEAD) throw appError('FORBIDDEN', 'Chỉ Team Lead cài bot Telegram.');
    const t = String(token || '').trim();
    if (!t) {
      props_().deleteProperty(PROP_TOKEN);
      props_().deleteProperty(PROP_OFFSET);
      Repo.withLock(function () { setConfig_('TELEGRAM_BOT_NAME', ''); });
      return { configured: false, bot: '' };
    }
    if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(t)) throw appError('VALIDATION', 'Token không đúng định dạng (dạng 123456789:AA…, lấy từ @BotFather).');
    let me;
    try { me = call_('getMe', {}, t); } catch (e) { throw appError('VALIDATION', 'Telegram không nhận token này: ' + e.message); }
    try { call_('deleteWebhook', {}, t); } catch (e) { /* bot chưa có webhook */ }
    props_().setProperty(PROP_TOKEN, t);
    props_().deleteProperty(PROP_OFFSET);
    Repo.withLock(function () { setConfig_('TELEGRAM_BOT_NAME', String(me.username || '')); });
    return { configured: true, bot: String(me.username || '') };
  }

  function escape_(s) {
    return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /**
   * Gửi nhiều tin cùng lúc. msgs: [{ chatId, html }] → [{ ok, error }] cùng thứ tự.
   */
  function sendMany(msgs) {
    if (!msgs.length) return [];
    if (isLoadTestMode()) return msgs.map(function () { return { ok: false, error: 'Bản sao thử tải: không gửi thật' }; });
    if (!configured()) return msgs.map(function () { return { ok: false, error: 'Chưa cài bot Telegram' }; });
    const url = 'https://api.telegram.org/bot' + token_() + '/sendMessage';
    const reqs = msgs.map(function (m) {
      return { url: url, method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        payload: JSON.stringify({ chat_id: m.chatId, text: String(m.html).slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }) };
    });
    let res;
    try {
      res = UrlFetchApp.fetchAll(reqs);
    } catch (e) {
      return msgs.map(function () { return { ok: false, error: String(e.message || e).slice(0, 200) }; });
    }
    return res.map(function (r) {
      let j = null;
      try { j = JSON.parse(r.getContentText()); } catch (e) { /* bỏ qua */ }
      return j && j.ok ? { ok: true } : { ok: false, error: String((j && j.description) || ('HTTP ' + r.getResponseCode())).slice(0, 200) };
    });
  }

  /** Bước 1 khi kết nối: tạo mã dùng một lần và link mở bot. */
  function linkStart(actor) {
    requireConfigured_();
    const bot = botName();
    if (!bot) throw appError('SETUP', 'Chưa có tên bot. Team Lead hãy lưu lại token bot trên trang Admin.');
    const code = Utilities.getUuid().replace(/-/g, '').slice(0, 10).toLowerCase();
    CacheService.getScriptCache().put('tglink_' + code, normEmail(actor.email), LINK_TTL);
    return { bot: bot, code: code, url: 'https://t.me/' + bot + '?start=' + code, minutes: LINK_TTL / 60 };
  }

  /**
   * Đọc tin nhắn mới gửi tới bot (getUpdates) và xử lý lệnh /start <mã>.
   * @return {{ linked: string[] }} email vừa kết nối
   */
  function poll() {
    if (!configured()) return { linked: [] };
    return Repo.withLock(function () {
      const offset = Number(props_().getProperty(PROP_OFFSET)) || 0;
      const updates = call_('getUpdates', { offset: offset, timeout: 0, allowed_updates: ['message'] }) || [];
      const cache = CacheService.getScriptCache();
      const replies = [];
      const linked = [];
      let next = offset;
      updates.forEach(function (u) {
        next = Math.max(next, Number(u.update_id) + 1);
        const msg = u.message;
        if (!msg || !msg.chat || msg.chat.type !== 'private') return;
        const text = String(msg.text || '').trim();
        const m = /^\/start(?:@\w+)?\s+([a-f0-9]{10})$/i.exec(text);
        if (!m) {
          replies.push({ chatId: msg.chat.id, html: 'Bot này chỉ gửi thông báo của app <b>' + escape_(APP.NAME) + '</b>.\n' +
            'Để kết nối: mở app → <b>Cài đặt của tôi</b> → <b>Kết nối Telegram</b>.' });
          return;
        }
        const key = 'tglink_' + m[1].toLowerCase();
        const email = cache.get(key);
        const user = email ? UserService.findByEmail(email) : null;
        if (!user || user.status !== USER_STATUS.ACTIVE) {
          replies.push({ chatId: msg.chat.id, html: 'Mã kết nối không đúng hoặc đã hết hạn. Hãy bấm lại <b>Kết nối Telegram</b> trong app.' });
          return;
        }
        cache.remove(key);
        Repo.update(SHEETS.USERS, user._row, { telegram_chat_id: String(msg.chat.id), notify_telegram: 'Y' });
        linked.push(normEmail(user.email));
        replies.push({ chatId: msg.chat.id, html: '✅ Đã kết nối Telegram cho <b>' + escape_(user.name || user.email) + '</b>.\n' +
          'Bạn sẽ nhận thông báo theo lựa chọn trong <b>Cài đặt của tôi</b>.' });
      });
      if (next !== offset) props_().setProperty(PROP_OFFSET, String(next));
      sendMany(replies);
      return { linked: linked };
    });
  }

  /** Người dùng bấm "Tôi đã bấm Start" – kiểm tra đã kết nối chưa. */
  function check(actor) {
    requireConfigured_();
    try {
      poll();
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw appError('SETUP', 'Không đọc được tin nhắn từ Telegram: ' + e.message);
    }
    const u = UserService.findByEmail(actor.email);
    return UserService.publicUser(u);
  }

  function test(actor) {
    requireConfigured_();
    const u = UserService.findByEmail(actor.email);
    if (!u || !String(u.telegram_chat_id || '')) throw appError('VALIDATION', 'Bạn chưa kết nối Telegram.');
    const r = sendMany([{ chatId: String(u.telegram_chat_id), html: '🔔 Tin nhắn thử từ <b>' + escape_(APP.NAME) + '</b>. Telegram của bạn đã sẵn sàng.' }])[0];
    if (!r.ok) throw appError('VALIDATION', 'Không gửi được: ' + r.error + '. Có thể bạn đã chặn bot – hãy kết nối lại.');
    return { ok: true };
  }

  function unlink(actor) {
    return Repo.withLock(function () {
      const u = UserService.findByEmail(actor.email);
      return UserService.publicUser(Repo.update(SHEETS.USERS, u._row, { telegram_chat_id: '', notify_telegram: 'N' }));
    });
  }

  return {
    configured: configured, botName: botName, setToken: setToken, sendMany: sendMany, escape: escape_,
    linkStart: linkStart, poll: poll, check: check, test: test, unlink: unlink,
  };
})();
