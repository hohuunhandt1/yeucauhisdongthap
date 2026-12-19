// Edge Function telegram:
//   * Webhook của bot (Telegram gọi, kèm header X-Telegram-Bot-Api-Secret-Token suy ra từ token, không cần secret riêng):
//       /start <mã>  → ghép chat với tài khoản (mã dùng 1 lần do web tạo, 15 phút);  /stop → hủy kết nối.
//   * POST { action: 'setup' }  Team Lead: đọc tên bot (getMe), lưu TELEGRAM_BOT_NAME, đăng ký webhook.
//   * POST { action: 'test' }   Người dùng: gửi tin thử tới Telegram đã kết nối của mình.
// Secret: TELEGRAM_BOT_TOKEN (Team Lead tự dán vào Supabase → Edge Functions → Secrets; tôi không nhìn thấy).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const SITE_URL = 'https://yeucauhisdongthap.pages.dev'
const FN_URL = 'https://jfxvzzegmbqavrrrkmgq.supabase.co/functions/v1/telegram'

function envKey(legacy: string, jsonName: string): string {
  const k = Deno.env.get(legacy)
  if (k) return k
  const keys = JSON.parse(Deno.env.get(jsonName) ?? '{}')
  return (keys.default ?? Object.values(keys)[0] ?? '') as string
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

async function hookSecret(token: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('his-dt-webhook:' + token))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48)
}

async function tg(token: string, method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const b = await r.json().catch(() => ({}))
  if (!r.ok || !b.ok) throw new Error(`Telegram ${method}: ${b.description ?? r.status}`)
  return b.result
}

async function webhook(db: SupabaseClient, token: string, req: Request) {
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== (await hookSecret(token))) return new Response('forbidden', { status: 403 })
  const u = await req.json().catch(() => ({}))
  const msg = u.message
  if (!msg?.chat?.id || typeof msg.text !== 'string') return new Response('ok')
  const chat = String(msg.chat.id)
  const say = (text: string) => tg(token, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }).catch(() => {})
  const [cmd, arg] = msg.text.trim().split(/\s+/, 2)
  if (cmd === '/start' && arg) {
    const { data: name } = await db.rpc('telegram_bind', { p_code: arg, p_chat: chat })
    await say(name
      ? `✅ Đã kết nối với tài khoản <b>${String(name).replace(/[<>&]/g, '')}</b>.\nBạn sẽ nhận thông báo task tại đây. Gõ /stop để hủy.`
      : '❌ Mã kết nối không đúng hoặc đã hết hạn (15 phút). Hãy bấm lại "Kết nối Telegram" trên web.')
  } else if (cmd === '/stop') {
    const { data: n } = await db.rpc('telegram_unbind_chat', { p_chat: chat })
    await say(n ? 'Đã hủy kết nối. Bạn sẽ không nhận thông báo ở đây nữa.' : 'Chat này chưa kết nối tài khoản nào.')
  } else {
    await say(`Bot thông báo của <a href="${SITE_URL}">Quản lý yêu cầu HIS – Đồng Tháp</a>.\nĐể kết nối: trên web vào Cài đặt → Thông báo → "Kết nối Telegram".`)
  }
  return new Response('ok')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json(405, { ok: false, message: 'Chỉ nhận POST.' })
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    if (req.headers.has('X-Telegram-Bot-Api-Secret-Token')) {
      if (!token) return new Response('not configured', { status: 503 })
      return await webhook(db, token, req)
    }

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: who } = jwt ? await db.auth.getUser(jwt) : { data: null }
    if (!who?.user) return json(401, { ok: false, message: 'Bạn cần đăng nhập.' })
    const { data: me } = await db.from('profiles').select('id,role,status,telegram_chat_id').eq('id', who.user.id).maybeSingle()
    if (!me || me.status !== 'ACTIVE') return json(403, { ok: false, message: 'Tài khoản chưa kích hoạt hoặc đã bị khóa.' })
    if (!token) return json(400, { ok: false, code: 'SETUP', message: 'Máy chủ chưa có TELEGRAM_BOT_TOKEN (Team Lead dán vào Supabase → Edge Functions → Secrets).' })

    const body = await req.json().catch(() => ({}))
    if (body.action === 'setup') {
      if (me.role !== 'LEAD') return json(403, { ok: false, message: 'Chỉ Team Lead thiết lập bot.' })
      const bot = await tg(token, 'getMe', {})
      await tg(token, 'setWebhook', { url: FN_URL, secret_token: await hookSecret(token), allowed_updates: ['message'], drop_pending_updates: true })
      const { error } = await db.rpc('telegram_set_bot', { p_name: bot.username })
      if (error) throw new Error(error.message)
      return json(200, { ok: true, bot: bot.username })
    }
    if (body.action === 'test') {
      if (!me.telegram_chat_id) return json(400, { ok: false, message: 'Bạn chưa kết nối Telegram.' })
      await tg(token, 'sendMessage', { chat_id: me.telegram_chat_id, text: '🔔 Tin thử từ Quản lý yêu cầu HIS – Đồng Tháp. Kết nối hoạt động tốt.' })
      return json(200, { ok: true })
    }
    return json(400, { ok: false, message: 'Thao tác không hợp lệ.' })
  } catch (e) {
    console.error(e)
    return json(500, { ok: false, message: String((e as Error)?.message ?? e) })
  }
})
