import { ref } from 'vue'

export type ThemePref = 'light' | 'dark' | 'system'

/** Chế độ sáng / tối: lưu lựa chọn trong trình duyệt, "system" theo hệ điều hành. */
export const themePref = ref<ThemePref>((localStorage.getItem('theme') as ThemePref) || 'system')
export const isDark = ref(false)

const mq = window.matchMedia('(prefers-color-scheme: dark)')
function apply() {
  isDark.value = themePref.value === 'dark' || (themePref.value === 'system' && mq.matches)
  document.documentElement.classList.toggle('dark', isDark.value)
}
mq.addEventListener('change', apply)
apply()

export function setTheme(p: ThemePref) {
  themePref.value = p
  if (p === 'system') localStorage.removeItem('theme')
  else localStorage.setItem('theme', p)
  apply()
}
export function toggleTheme() {
  setTheme(isDark.value ? 'light' : 'dark')
}
