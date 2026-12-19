/** Thông báo nổi (toast) dùng chung cho mọi trang. */
import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface Toast {
  id: number
  text: string
  tone: 'ok' | 'error' | 'info'
}

export const useUi = defineStore('ui', () => {
  const toasts = ref<Toast[]>([])
  let toastNo = 0

  function toast(text: string, tone: Toast['tone'] = 'ok') {
    const id = ++toastNo
    toasts.value.push({ id, text, tone })
    setTimeout(() => (toasts.value = toasts.value.filter((x) => x.id !== id)), 3800)
  }

  return { toasts, toast }
})
