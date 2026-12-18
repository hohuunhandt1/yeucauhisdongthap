/** Kiểu dữ liệu các bảng/hàm dùng ở Tuần 2. Kiểu đầy đủ sinh tự động vào src/types/db.ts (workflow Supabase). */
import type { Role } from './domain'
import type { AccountStatus } from './auth-rules'

export interface Profile {
  id: string
  email: string
  name: string
  avatar_url: string | null
  role: Role
  status: AccountStatus
  can_self_approve: boolean
  invited_at: string | null
  joined_at: string | null
  last_login_at: string | null
  notify_email: boolean
  notify_telegram: boolean
  telegram_chat_id: string | null
  notify_events: string[] | null
  digest_hour: number
  notify_email_instant: boolean
  theme: 'light' | 'dark' | 'system'
}

export interface Member {
  id: string
  email: string
  name: string
  avatar_url: string | null
  role: Role
  status: AccountStatus
  can_self_approve: boolean
  invited_at: string | null
  joined_at: string | null
  last_login_at: string | null
  has_password: boolean
  providers: string[]
  invite_expires_at: string | null
  invite_expired: boolean
}

export interface AuthInfo {
  has_password: boolean
  providers: string[]
  last_sign_in_at: string | null
}
