// Edge Function drive-files: file đính kèm lưu trên Google Drive của tài khoản Team Lead đã kết nối.
// File để riêng tư trên Drive (không tạo link chia sẻ); app chỉ có quyền drive.file (chỉ thấy file do chính app tạo).
//   POST { action: 'connect', return_to }        Team Lead: lấy link đăng nhập Google để kết nối Drive
//   POST { action: 'disconnect' }                Team Lead: ngắt kết nối (file trên Drive giữ nguyên)
//   POST { action: 'start', task_id, name, mime, size }  tạo phiên tải lên; trình duyệt PUT file thẳng lên Google
//   POST { action: 'finish', task_id, file_id }  kiểm tra file vừa tải trên Drive rồi ghi vào bảng attachments
//   POST { action: 'file', id }                  trả nội dung file (chỉ người xem được task)
//   GET  ?code=…&state=…                         Google gọi lại sau khi Team Lead cho phép
// Lỗi trả { ok: false, code, message } (message tiếng Việt).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = [
  /^https:\/\/yeucauhisdongthap\.pages\.dev$/,
  /^https:\/\/[a-z0-9-]+\.yeucauhisdongthap\.pages\.dev$/,
  /^http:\/\/localhost:5173$/,
]
const SITE_URL = 'https://yeucauhisdongthap.pages.dev'
const FOLDER_NAME = 'YeuCauHIS_DongThap - File dinh kem (web)'
const SCOPES = 'openid email https://www.googleapis.com/auth/drive.file'
const MIME_OK = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
])
const BUSINESS_CODES = new Set(['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT'])

class AppError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message) }
}

const isAllowedOrigin = (o: string | null | undefined) => !!o && ALLOWED_ORIGINS.some((re) => re.test(o))

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? origin! : SITE_URL,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Disposition, Content-Type, Content-Length',
    Vary: 'Origin',
  }
}

function envKey(legacy: string, jsonName: string, label: string): string {
  const k = Deno.env.get(legacy)
  if (k) return k
  const keys = JSON.parse(Deno.env.get(jsonName) ?? '{}')
  const v = keys.default ?? Object.values(keys)[0]
  if (!v) throw new AppError('CONFIG', `Máy chủ thiếu ${label}.`, 500)
  return v as string
}
const serviceKey = () => envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS', 'khóa quản trị')
const anonKey = () => envKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS', 'khóa công khai')

function googleClient() {
  const id = Deno.env.get('GOOGLE_CLIENT_ID')
  const secret = Deno.env.get('GOOGLE_CLIENT_SECRET')
  if (!id || !secret) {
    throw new AppError('DRIVE_SETUP', 'Máy chủ chưa có GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (Team Lead dán vào Supabase → Edge Functions → Secrets).', 500)
  }
  return { id, secret }
}
const callbackUrl = () => `${Deno.env.get('SUPABASE_URL')}/functions/v1/drive-files`

// ---------- Kết nối Drive ----------
interface DriveRow {
  account_email: string | null
  refresh_token: string | null
  access_token: string | null
  access_expires_at: string | null
  folder_id: string | null
}

async function tokenRequest(params: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, data }
}

/** Access token còn hạn (tự làm mới bằng refresh token, lưu lại để lần sau dùng tiếp). */
async function accessToken(db: SupabaseClient): Promise<{ token: string; folder: string }> {
  const { data: row } = await db.from('drive_auth').select('*').eq('id', 1).maybeSingle<DriveRow>()
  if (!row?.refresh_token || !row.folder_id) {
    throw new AppError('DRIVE_OFF', 'Chưa kết nối Google Drive để lưu file. Team Lead vào Cài đặt → Lưu file trên Google Drive → Kết nối.', 409)
  }
  if (row.access_token && row.access_expires_at && Date.parse(row.access_expires_at) - Date.now() > 60_000) {
    return { token: row.access_token, folder: row.folder_id }
  }
  const g = googleClient()
  const { ok, data } = await tokenRequest({
    grant_type: 'refresh_token', refresh_token: row.refresh_token, client_id: g.id, client_secret: g.secret,
  })
  if (!ok) {
    console.error('refresh token', data)
    if (data.error === 'invalid_grant') {
      throw new AppError('DRIVE_OFF', 'Kết nối Google Drive đã hết hiệu lực (đổi mật khẩu hoặc gỡ quyền). Team Lead vào Cài đặt bấm Kết nối lại.', 409)
    }
    throw new AppError('DRIVE', 'Không kết nối được Google Drive, hãy thử lại sau ít phút.', 502)
  }
  const expires = new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000).toISOString()
  await db.from('drive_auth').update({ access_token: data.access_token, access_expires_at: expires }).eq('id', 1)
  return { token: data.access_token, folder: row.folder_id }
}

async function drive(token: string, path: string, init: RequestInit = {}) {
  const res = await fetch(`https://www.googleapis.com${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  })
  return res
}

async function ensureFolder(token: string, current: string | null): Promise<string> {
  if (current) {
    const r = await drive(token, `/drive/v3/files/${encodeURIComponent(current)}?fields=id,trashed`)
    if (r.ok && !(await r.json()).trashed) return current
  }
  const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${FOLDER_NAME}' and trashed=false`)
  const found = await drive(token, `/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`)
  if (found.ok) {
    const f = (await found.json()).files?.[0]
    if (f?.id) return f.id
  }
  const created = await drive(token, '/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  })
  if (!created.ok) {
    console.error('create folder', created.status, await created.text().catch(() => ''))
    throw new AppError('DRIVE', 'Không tạo được thư mục lưu file trên Google Drive.', 502)
  }
  return (await created.json()).id
}

function emailFromIdToken(idToken: string | undefined): string | null {
  try {
    const part = idToken!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))).email ?? null
  } catch {
    return null
  }
}

/** Google gọi lại sau khi Team Lead cho phép: đổi mã lấy token, tạo thư mục, lưu, rồi đưa về trang Cài đặt. */
async function oauthCallback(db: SupabaseClient, url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? ''
  const { data: row } = await db.from('drive_auth').select('pending_state,pending_by,pending_return,pending_at,folder_id,account_email')
    .eq('id', 1).maybeSingle()
  const back = isAllowedOrigin(row?.pending_return) ? row!.pending_return : SITE_URL
  const go = (q: string) => Response.redirect(`${back}/cai-dat?tab=drive&${q}`, 302)

  const fresh = row?.pending_at && Date.now() - Date.parse(row.pending_at) < 10 * 60_000
  if (!state || !row?.pending_state || state !== row.pending_state || !fresh) return go('drive=error&reason=state')
  await db.from('drive_auth').update({ pending_state: null }).eq('id', 1)
  if (url.searchParams.get('error')) return go('drive=error&reason=denied')

  const g = googleClient()
  const { ok, data } = await tokenRequest({
    grant_type: 'authorization_code', code: url.searchParams.get('code') ?? '', redirect_uri: callbackUrl(),
    client_id: g.id, client_secret: g.secret,
  })
  if (!ok || !data.refresh_token) {
    console.error('code exchange', data)
    return go('drive=error&reason=token')
  }
  if (!String(data.scope ?? '').includes('drive.file')) return go('drive=error&reason=scope')
  const email = emailFromIdToken(data.id_token)
  const sameAccount = email && email === row.account_email
  let folder: string
  try {
    folder = await ensureFolder(data.access_token, sameAccount ? row.folder_id : null)
  } catch {
    return go('drive=error&reason=folder')
  }
  await db.from('drive_auth').update({
    account_email: email,
    refresh_token: data.refresh_token,
    access_token: data.access_token,
    access_expires_at: new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000).toISOString(),
    folder_id: folder,
    connected_by: row.pending_by,
    connected_at: new Date().toISOString(),
    pending_by: null, pending_return: null, pending_at: null,
  }).eq('id', 1)
  return go('drive=ok')
}

// ---------- Thao tác của người dùng ----------
interface Me { id: string; role: string; status: string }

function rpcError(error: { message: string; hint?: string | null; code?: string }) {
  if (error.hint && BUSINESS_CODES.has(error.hint)) {
    return new AppError(error.hint, error.message, error.hint === 'NOT_FOUND' ? 404 : error.hint === 'FORBIDDEN' ? 403 : 400)
  }
  console.error(error)
  return new AppError('SERVER', 'Có lỗi phía máy chủ, hãy thử lại sau ít phút.', 500)
}

async function perms(userDb: SupabaseClient, taskId: string) {
  const { data, error } = await userDb.rpc('task_perms_of', { p_id: taskId })
  if (error) throw rpcError(error)
  return data as { view: boolean; attach: boolean }
}

function cleanFileName(s: unknown) {
  const n = String(s ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return (n || 'file').slice(0, 200)
}

async function maxBytes(db: SupabaseClient) {
  const { data } = await db.from('config').select('value').eq('key', 'MAX_UPLOAD_MB').maybeSingle()
  const mb = Number(data?.value)
  return (Number.isFinite(mb) && mb > 0 ? mb : 10) * 1024 * 1024
}

async function handle(db: SupabaseClient, userDb: SupabaseClient, me: Me, body: Record<string, unknown>, origin: string) {
  const action = String(body.action ?? '')
  const isLead = me.role === 'LEAD'

  if (action === 'connect') {
    if (!isLead) throw new AppError('FORBIDDEN', 'Chỉ Team Lead kết nối được Google Drive.', 403)
    const g = googleClient()
    const state = crypto.randomUUID() + crypto.randomUUID()
    const returnTo = isAllowedOrigin(String(body.return_to ?? '')) ? String(body.return_to) : origin
    const { error } = await db.from('drive_auth').upsert({
      id: 1, pending_state: state, pending_by: me.id, pending_return: returnTo, pending_at: new Date().toISOString(),
    })
    if (error) throw error
    const p = new URLSearchParams({
      client_id: g.id, redirect_uri: callbackUrl(), response_type: 'code', scope: SCOPES, state,
      access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false',
    })
    return { ok: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${p}` }
  }

  if (action === 'disconnect') {
    if (!isLead) throw new AppError('FORBIDDEN', 'Chỉ Team Lead ngắt được kết nối Google Drive.', 403)
    const { data: row } = await db.from('drive_auth').select('refresh_token').eq('id', 1).maybeSingle()
    if (row?.refresh_token) {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(row.refresh_token)}`, { method: 'POST' })
        .catch(() => undefined)
    }
    await db.from('drive_auth').update({ refresh_token: null, access_token: null, access_expires_at: null }).eq('id', 1)
    return { ok: true }
  }

  if (action === 'start') {
    const taskId = String(body.task_id ?? '').trim().toUpperCase()
    const p = await perms(userDb, taskId)
    if (!p.attach) throw new AppError('FORBIDDEN', 'Không thêm được file vào task này (task đã hoàn thành).', 403)
    const mime = String(body.mime ?? '').toLowerCase()
    const size = Number(body.size)
    if (!MIME_OK.has(mime)) throw new AppError('VALIDATION', 'Chỉ đính kèm được ảnh (PNG, JPG, GIF, WEBP), PDF, Word, Excel hoặc TXT.')
    const limit = await maxBytes(db)
    if (!Number.isFinite(size) || size <= 0) throw new AppError('VALIDATION', 'File rỗng.')
    if (size > limit) throw new AppError('VALIDATION', `File quá lớn (tối đa ${Math.round(limit / 1048576)} MB).`)
    const name = cleanFileName(body.name)
    const { token, folder } = await accessToken(db)
    const res = await drive(token, '/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mime,
        'X-Upload-Content-Length': String(size),
        Origin: origin,   // để trình duyệt PUT thẳng lên Google (CORS)
      },
      body: JSON.stringify({
        name: `${taskId} - ${name}`, parents: [folder],
        appProperties: { task_id: taskId, uploader: me.id, app: 'yeucauhisdongthap' },
      }),
    })
    const uploadUrl = res.headers.get('Location')
    if (!res.ok || !uploadUrl) {
      console.error('start upload', res.status, await res.text().catch(() => ''))
      throw new AppError('DRIVE', 'Không tạo được phiên tải file lên Google Drive, hãy thử lại.', 502)
    }
    return { ok: true, upload_url: uploadUrl, name }
  }

  if (action === 'finish') {
    const taskId = String(body.task_id ?? '').trim().toUpperCase()
    const fileId = String(body.file_id ?? '').trim()
    if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId)) throw new AppError('VALIDATION', 'Mã file không hợp lệ.')
    const p = await perms(userDb, taskId)
    if (!p.attach) throw new AppError('FORBIDDEN', 'Không thêm được file vào task này (task đã hoàn thành).', 403)
    const { token, folder } = await accessToken(db)
    const res = await drive(token, `/drive/v3/files/${fileId}?fields=id,name,mimeType,size,appProperties,parents,trashed`)
    if (!res.ok) throw new AppError('NOT_FOUND', 'Không tìm thấy file vừa tải lên Google Drive.', 404)
    const f = await res.json()
    if (f.trashed || f.appProperties?.task_id !== taskId || f.appProperties?.uploader !== me.id || !f.parents?.includes(folder)) {
      throw new AppError('FORBIDDEN', 'File không khớp với task hoặc người tải lên.', 403)
    }
    const name = String(f.name ?? '').replace(new RegExp(`^${taskId} - `), '')
    const { data, error } = await db.rpc('attachment_add', {
      p_task_id: taskId, p_drive_file_id: f.id, p_name: name, p_mime: f.mimeType, p_size: Number(f.size) || null, p_by: me.id,
    })
    if (error) {
      if (error.code === '23505') {
        const { data: existing } = await db.from('attachments').select('*').eq('drive_file_id', f.id).maybeSingle()
        return { ok: true, attachment: existing }
      }
      // Không ghi được bản ghi: chuyển file vừa tải vào Thùng rác Drive để không để lại file mồ côi (khôi phục được 30 ngày).
      const t = await drive(token, `/drive/v3/files/${f.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
      })
      if (!t.ok) console.error('trash orphan', f.id, t.status)
      throw rpcError(error)
    }
    return { ok: true, attachment: data }
  }

  throw new AppError('BAD_ACTION', 'Thao tác không hợp lệ.')
}

/** Trả nội dung file: đọc bản ghi bằng quyền của người dùng (RLS: chỉ người xem được task), rồi lấy từ Drive. */
async function sendFile(db: SupabaseClient, userDb: SupabaseClient, id: unknown, headers: Record<string, string>) {
  const { data: att, error } = await userDb.from('attachments').select('id,name,mime,drive_file_id')
    .eq('id', Number(id)).maybeSingle()
  if (error) throw rpcError(error)
  if (!att?.drive_file_id) throw new AppError('NOT_FOUND', 'Không tìm thấy file hoặc bạn không có quyền xem.', 404)
  const { token } = await accessToken(db)
  const res = await drive(token, `/drive/v3/files/${att.drive_file_id}?alt=media`)
  if (!res.ok || !res.body) {
    console.error('download', res.status)
    throw new AppError('DRIVE', 'Không lấy được file từ Google Drive, hãy thử lại.', 502)
  }
  const ascii = att.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')
  return new Response(res.body, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': att.mime || res.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(att.name)}`,
      'Cache-Control': 'private, max-age=600',
    },
  })
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin')
  const base = cors(origin)
  const json = { ...base, 'Content-Type': 'application/json' }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: base })
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: json })

  try {
    const url = new URL(req.url)
    const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    if (req.method === 'GET' && (url.searchParams.has('state') || url.searchParams.has('code'))) {
      return await oauthCallback(db, url)
    }
    if (req.method !== 'POST') throw new AppError('METHOD', 'Chỉ nhận POST.', 405)

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt) throw new AppError('UNAUTHENTICATED', 'Bạn cần đăng nhập.', 401)
    const { data: who, error: whoErr } = await db.auth.getUser(jwt)
    if (whoErr || !who.user) throw new AppError('UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn, hãy đăng nhập lại.', 401)
    const { data: me } = await db.from('profiles').select('id,role,status').eq('id', who.user.id).maybeSingle<Me>()
    if (!me || me.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'Tài khoản chưa kích hoạt hoặc đã bị khóa.', 403)

    const userDb = createClient(Deno.env.get('SUPABASE_URL')!, anonKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    })
    const body = await req.json().catch(() => ({}))
    const site = isAllowedOrigin(origin) ? origin! : SITE_URL
    if (body.action === 'file') return await sendFile(db, userDb, body.id, base)
    return reply(200, await handle(db, userDb, me, body, site))
  } catch (e) {
    if (e instanceof AppError) return reply(e.status, { ok: false, code: e.code, message: e.message })
    console.error(e)
    return reply(500, { ok: false, code: 'SERVER', message: 'Có lỗi phía máy chủ, hãy thử lại sau ít phút.' })
  }
})
