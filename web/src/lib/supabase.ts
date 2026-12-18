import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

/** true khi đã khai báo VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY (file .env.local hoặc biến môi trường Cloudflare). */
export const supabaseConfigured = Boolean(url && key)

/** Client Supabase dùng chung; null khi chưa cấu hình (Tuần 0). */
export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null

export const appEnv = import.meta.env.VITE_APP_ENV || (import.meta.env.DEV ? 'local' : 'prod')
