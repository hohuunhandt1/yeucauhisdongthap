/** Danh sách thành viên thật (bảng profiles) để hiện tên, chọn DEV, gợi ý nhắc tên @. Tải 1 lần sau khi đăng nhập. */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { supabase } from '@/lib/supabase'
import type { Role } from '@/lib/domain'

export interface PersonRow {
  id: string
  name: string
  email: string
  role: Role
  status: 'INVITED' | 'ACTIVE' | 'LOCKED' | 'REVOKED'
  avatar_url: string | null
}

const PALETTE = ['#0072BC', '#0e7490', '#7c3aed', '#be185d', '#b45309', '#15803d', '#4338ca', '#9f1239']
export function colorOf(seed: string) {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return PALETTE[h % PALETTE.length]
}

export const usePeople = defineStore('people', () => {
  const rows = ref<PersonRow[]>([])
  const loaded = ref(false)
  let pending: Promise<void> | null = null

  function load(force = false) {
    if (!supabase || (loaded.value && !force)) return Promise.resolve()
    pending ??= (async () => {
      const { data } = await supabase!.from('profiles').select('id,name,email,role,status,avatar_url').order('name')
      if (data) {
        rows.value = data as PersonRow[]
        loaded.value = true
      }
    })().finally(() => (pending = null))
    return pending
  }

  const byId = computed(() => new Map(rows.value.map((p) => [p.id, p])))
  const get = (id: string | null | undefined) => (id ? byId.value.get(id) : undefined)
  const displayName = (id: string | null | undefined) => {
    const p = get(id)
    return p ? p.name || p.email : ''
  }
  const active = (role?: Role) => rows.value.filter((p) => p.status === 'ACTIVE' && (!role || p.role === role))

  return { rows, loaded, load, get, displayName, active }
})
