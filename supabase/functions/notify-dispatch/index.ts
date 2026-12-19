// Edge Function notify-dispatch: gửi các tin trong notify_queue (email qua SMTP Gmail, Telegram qua Bot API).
//   Gọi bởi pg_cron mỗi phút (header x-jobs-key, khóa tự sinh trong Vault) hoặc bởi người dùng đã đăng nhập
//   (nút "Gửi thử cho tôi" – chỉ đẩy hàng đợi đi sớm, không gửi được gì ngoài hàng đợi).
//   Tin của cùng 1 người trên cùng 1 kênh trong 1 lần chạy được gom thành 1 email / 1 tin Telegram.
// Secrets (Supabase → Edge Functions → Secrets): SMTP_USER (địa chỉ Gmail gửi), SMTP_PASS (App Password – Team Lead tự dán),
//   TELEGRAM_BOT_TOKEN (Team Lead tự dán). Thiếu secret thì tin của kênh đó chờ lại, không bị tính là lỗi.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import nodemailer from 'npm:nodemailer@6.9.16'
import { group, render, type Message, type QueueItem } from './render.ts'

const SITE_URL = 'https://yeucauhisdongthap.pages.dev'
const FROM_NAME = 'Yêu cầu HIS Đồng Tháp'

function envKey(legacy: string, jsonName: string): string {
  const k = Deno.env.get(legacy)
  if (k) return k
  const keys = JSON.parse(Deno.env.get(jsonName) ?? '{}')
  return (keys.default ?? Object.values(keys)[0] ?? '') as string
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    },
  })

async function allowed(db: SupabaseClient, req: Request): Promise<boolean> {
  const key = req.headers.get('x-jobs-key')
  if (key) {
    const { data } = await db.rpc('jobs_key_ok', { p_key: key })
    return data === true
  }
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return false
  const { data: who } = await db.auth.getUser(jwt)
  if (!who?.user) return false
  const { data: me } = await db.from('profiles').select('status').eq('id', who.user.id).maybeSingle()
  return me?.status === 'ACTIVE'
}

let mailer: ReturnType<typeof nodemailer.createTransport> | null = null
function smtp() {
  const user = Deno.env.get('SMTP_USER')
  const pass = Deno.env.get('SMTP_PASS')
  if (!user || !pass) return null
  mailer ??= nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
  return { mailer, user }
}

async function sendEmail(m: Message) {
  const s = smtp()!
  await s.mailer.sendMail({ from: `"${FROM_NAME}" <${s.user}>`, to: m.to, subject: m.subject, html: m.html, text: m.text })
}

async function sendTelegram(m: Message) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')!
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: m.to, text: m.html.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  const b = await r.json().catch(() => ({}))
  if (!r.ok || !b.ok) throw new Error(`Telegram ${r.status}: ${b.description ?? 'lỗi không rõ'}`)
}

async function dispatch(db: SupabaseClient) {
  const hasMail = !!smtp()
  const hasTg = !!Deno.env.get('TELEGRAM_BOT_TOKEN')
  let sent = 0, failed = 0, waiting = 0
  const started = Date.now()
  for (let round = 0; round < 5 && Date.now() - started < 40_000; round++) {
    const { data, error } = await db.rpc('job_claim', { p_limit: 100 })
    if (error) throw new Error(error.message)
    const items: QueueItem[] = data?.items ?? []
    if (!items.length) break
    const ok: number[] = []
    const bad: { id: number; error: string }[] = []
    for (const g of group(items)) {
      const ch = g[0].channel
      if ((ch === 'EMAIL' && !hasMail) || (ch === 'TELEGRAM' && !hasTg)) { waiting += g.length; continue } // chờ cấu hình, khóa tự hết sau 5 phút
      const to = ch === 'EMAIL' ? g[0].to_email : g[0].chat_id
      if (!to) { g.forEach((x) => bad.push({ id: x.id, error: ch === 'EMAIL' ? 'Không có địa chỉ email' : 'Người nhận chưa kết nối Telegram' })); continue }
      try {
        const m = render(g, SITE_URL)
        if (ch === 'EMAIL') await sendEmail(m); else await sendTelegram(m)
        ok.push(...m.ids)
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).slice(0, 400)
        g.forEach((x) => bad.push({ id: x.id, error: msg }))
      }
    }
    if (ok.length || bad.length) {
      const { error: e2 } = await db.rpc('job_done', { p_sent: ok, p_failed: bad })
      if (e2) throw new Error(e2.message)
    }
    sent += ok.length
    failed += bad.length
    if (items.length < 100 || waiting) break
  }
  return { sent, failed, waiting, smtp: hasMail, telegram: hasTg }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return json(200, { ok: true })
  if (req.method !== 'POST') return json(405, { ok: false, message: 'Chỉ nhận POST.' })
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    if (!(await allowed(db, req))) return json(401, { ok: false, message: 'Không có quyền.' })
    return json(200, { ok: true, ...(await dispatch(db)) })
  } catch (e) {
    console.error(e)
    return json(500, { ok: false, message: String((e as Error)?.message ?? e) })
  }
})
