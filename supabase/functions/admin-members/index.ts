// Edge Function admin-members: các thao tác thành viên cần quyền quản trị Supabase Auth.
// Chỉ Team Lead (profiles.role = LEAD, status = ACTIVE) gọi được.
//   POST { action: 'invite', email, name, role }   mời mới (hoặc mời lại người đã thu hồi)
//   POST { action: 'resend', id }                   gửi lại lời mời (tạo lời mời mới, hạn mới)
//   POST { action: 'revoke', id }                   thu hồi lời mời chưa kích hoạt
//   POST { action: 'lock', id } / { action: 'unlock', id }
// Trả { ok: true, ... } hoặc { ok: false, code, message } (message tiếng Việt, hiện thẳng cho người dùng).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

type Role = 'LEAD' | 'BA' | 'DEV'
const ROLES: Role[] = ['LEAD', 'BA', 'DEV']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const BAN_FOREVER = '876000h' // ~100 năm

const ALLOWED_ORIGINS = [
  /^https:\/\/yeucauhisdongthap\.pages\.dev$/,
  /^https:\/\/[a-z0-9-]+\.yeucauhisdongthap\.pages\.dev$/,
  /^http:\/\/localhost:5173$/,
]
const SITE_URL = 'https://yeucauhisdongthap.pages.dev'

class AppError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message) }
}

function cors(origin: string | null) {
  const ok = origin && ALLOWED_ORIGINS.some((re) => re.test(origin))
  return {
    'Access-Control-Allow-Origin': ok ? origin! : SITE_URL,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  // Project dùng khóa kiểu mới: SUPABASE_SECRET_KEYS = {"default":"sb_secret_..."}
  const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
  const k = keys.default ?? Object.values(keys)[0]
  if (!k) throw new AppError('CONFIG', 'Máy chủ thiếu khóa quản trị.', 500)
  return k as string
}

const normEmail = (s: unknown) => String(s ?? '').trim().toLowerCase()
const cleanName = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').slice(0, 100)

async function configNumber(db: SupabaseClient, key: string, fallback: number) {
  const { data } = await db.from('config').select('value').eq('key', key).maybeSingle()
  const n = Number(data?.value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

async function getProfile(db: SupabaseClient, id: unknown) {
  const { data, error } = await db.from('profiles').select('*').eq('id', String(id ?? '')).maybeSingle()
  if (error) throw error
  if (!data) throw new AppError('NOT_FOUND', 'Không tìm thấy thành viên.', 404)
  return data
}

/** Tạo lời mời mới (thu hồi lời mời cũ chưa dùng) và gửi email mời của Supabase. */
async function sendInvite(
  db: SupabaseClient, actorId: string, email: string, name: string, role: Role, redirectTo: string,
) {
  await db.from('invites').update({ revoked: true }).ilike('email', email).is('used_at', null).eq('revoked', false)
  const days = await configNumber(db, 'INVITE_DAYS', 7)
  const expires = new Date(Date.now() + days * 86400_000).toISOString()
  const { error: insErr } = await db.from('invites')
    .insert({ email, name, role, invited_by: actorId, expires_at: expires })
  if (insErr) throw insErr

  const { data, error } = await db.auth.admin.inviteUserByEmail(email, { redirectTo, data: { name } })
  if (!error) return { userId: data.user.id, emailSent: true, expires }

  // Email đã có tài khoản Auth đã xác nhận → Supabase không gửi thư mời.
  if (/already.*registered|already exists/i.test(error.message)) {
    const existingId = await findAuthUserId(db, email)
    if (!existingId) throw error
    // Tài khoản chưa từng hoạt động trong app (không có hồ sơ, hoặc hồ sơ chỉ ở trạng thái Đã mời):
    // xóa tài khoản Auth cũ rồi mời lại để thư mời được gửi thật.
    const { data: prof } = await db.from('profiles').select('status').eq('id', existingId).maybeSingle()
    if (!prof || prof.status === 'INVITED') {
      const { error: delErr } = await db.auth.admin.deleteUser(existingId)
      if (delErr) throw delErr
      const again = await db.auth.admin.inviteUserByEmail(email, { redirectTo, data: { name } })
      if (again.error) throw again.error
      return { userId: again.data.user.id, emailSent: true, expires }
    }
    // Từng là thành viên (đã bị thu hồi): giữ tài khoản và lịch sử; lời mời mới vẫn hiệu lực
    // → họ đăng nhập bằng mã OTP để kích hoạt lại.
    await db.auth.admin.updateUserById(existingId, { ban_duration: 'none' }) // bỏ cấm nếu từng bị thu hồi
    return { userId: existingId, emailSent: false, expires }
  }
  throw error
}

async function findAuthUserId(db: SupabaseClient, email: string): Promise<string | null> {
  const { data } = await db.from('profiles').select('id').ilike('email', email).maybeSingle()
  if (data?.id) return data.id
  for (let page = 1; page <= 20; page++) {
    const { data: res, error } = await db.auth.admin.listUsers({ page, perPage: 100 })
    if (error) throw error
    const u = res.users.find((x) => normEmail(x.email) === email)
    if (u) return u.id
    if (res.users.length < 100) break
  }
  return null
}

async function handle(db: SupabaseClient, actor: { id: string }, body: Record<string, unknown>, origin: string) {
  const redirectTo = `${origin}/kich-hoat`
  switch (body.action) {
    case 'invite': {
      const email = normEmail(body.email)
      const name = cleanName(body.name)
      const role = String(body.role ?? '') as Role
      if (!EMAIL_RE.test(email)) throw new AppError('VALIDATION', 'Email không hợp lệ.')
      if (!name) throw new AppError('VALIDATION', 'Hãy nhập họ tên.')
      if (!ROLES.includes(role)) throw new AppError('VALIDATION', 'Vai trò không hợp lệ.')

      const { data: existing } = await db.from('profiles').select('id,status').ilike('email', email).maybeSingle()
      if (existing && (existing.status === 'ACTIVE' || existing.status === 'LOCKED')) {
        throw new AppError('EXISTS', 'Email này đã là thành viên. Hãy đổi vai trò hoặc mở khóa trong danh sách.', 409)
      }
      const r = await sendInvite(db, actor.id, email, name, role, redirectTo)
      const { error } = await db.from('profiles').upsert({
        id: r.userId, email, name, role, status: 'INVITED',
        can_self_approve: role === 'LEAD' || role === 'BA',
        invited_by: actor.id, invited_at: new Date().toISOString(),
      })
      if (error) throw error
      return { ok: true, emailSent: r.emailSent, expiresAt: r.expires }
    }

    case 'resend': {
      const p = await getProfile(db, body.id)
      if (p.status !== 'INVITED') throw new AppError('VALIDATION', 'Không có lời mời đang chờ cho thành viên này.')
      const r = await sendInvite(db, actor.id, normEmail(p.email), p.name, p.role, redirectTo)
      // Tài khoản Auth có thể vừa được tạo lại (id mới) → ghi lại hồ sơ theo id trả về.
      const { error } = await db.from('profiles').upsert({
        id: r.userId, email: normEmail(p.email), name: p.name, role: p.role, status: 'INVITED',
        can_self_approve: p.can_self_approve, invited_by: actor.id, invited_at: new Date().toISOString(),
      })
      if (error) throw error
      return { ok: true, emailSent: r.emailSent, expiresAt: r.expires }
    }

    case 'revoke': {
      const p = await getProfile(db, body.id)
      if (p.status !== 'INVITED') throw new AppError('VALIDATION', 'Chỉ thu hồi được lời mời chưa kích hoạt.')
      await db.from('invites').update({ revoked: true }).ilike('email', p.email).is('used_at', null).eq('revoked', false)
      const { data: u } = await db.auth.admin.getUserById(p.id)
      if (u?.user && !u.user.last_sign_in_at) {
        // Chưa đăng nhập lần nào: xóa hẳn khỏi Auth (hồ sơ xóa theo); bảng invites vẫn giữ dấu vết.
        const { error } = await db.auth.admin.deleteUser(p.id)
        if (error) throw error
        return { ok: true, deleted: true }
      }
      await db.auth.admin.updateUserById(p.id, { ban_duration: BAN_FOREVER })
      await db.from('profiles').update({ status: 'REVOKED' }).eq('id', p.id)
      return { ok: true, deleted: false }
    }

    case 'lock': {
      const p = await getProfile(db, body.id)
      if (p.id === actor.id) throw new AppError('FORBIDDEN', 'Bạn không thể tự khóa tài khoản của mình.', 403)
      if (p.status !== 'ACTIVE') throw new AppError('VALIDATION', 'Chỉ khóa được thành viên đang hoạt động.')
      const { error } = await db.auth.admin.updateUserById(p.id, { ban_duration: BAN_FOREVER })
      if (error) throw error
      await db.from('profiles').update({ status: 'LOCKED' }).eq('id', p.id)
      return { ok: true }
    }

    case 'unlock': {
      const p = await getProfile(db, body.id)
      if (p.status !== 'LOCKED') throw new AppError('VALIDATION', 'Thành viên này không bị khóa.')
      const { error } = await db.auth.admin.updateUserById(p.id, { ban_duration: 'none' })
      if (error) throw error
      await db.from('profiles').update({ status: 'ACTIVE' }).eq('id', p.id)
      return { ok: true }
    }

    default:
      throw new AppError('VALIDATION', 'Thao tác không hợp lệ.')
  }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const headers = { ...cors(origin), 'Content-Type': 'application/json' }
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers })

  try {
    if (req.method !== 'POST') throw new AppError('METHOD', 'Chỉ nhận POST.', 405)
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt) throw new AppError('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)

    const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: who, error: whoErr } = await db.auth.getUser(jwt)
    if (whoErr || !who.user) throw new AppError('UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.', 401)
    const { data: me } = await db.from('profiles').select('id,role,status').eq('id', who.user.id).maybeSingle()
    if (!me || me.role !== 'LEAD' || me.status !== 'ACTIVE') {
      throw new AppError('FORBIDDEN', 'Chỉ Team Lead làm được thao tác này.', 403)
    }

    const body = await req.json().catch(() => ({}))
    const site = origin && ALLOWED_ORIGINS.some((re) => re.test(origin)) ? origin : SITE_URL
    return reply(200, await handle(db, me, body, site))
  } catch (e) {
    if (e instanceof AppError) return reply(e.status, { ok: false, code: e.code, message: e.message })
    console.error(e)
    return reply(500, { ok: false, code: 'SERVER', message: 'Có lỗi phía máy chủ, hãy thử lại sau ít phút.' })
  }
})
