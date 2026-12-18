/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL project Supabase, ví dụ https://xxxx.supabase.co */
  readonly VITE_SUPABASE_URL: string
  /** Khóa công khai (anon / publishable) – an toàn khi đưa lên trình duyệt, dữ liệu được RLS bảo vệ */
  readonly VITE_SUPABASE_ANON_KEY: string
  /** local | preview | prod – hiện nhãn môi trường trên giao diện */
  readonly VITE_APP_ENV?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, unknown>
  export default component
}
