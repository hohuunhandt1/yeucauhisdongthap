import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { VueQueryPlugin } from '@tanstack/vue-query'
import App from './App.vue'
import { router } from './router'
import './style.css'

// Chế độ tối: theo lựa chọn đã lưu, mặc định theo hệ điều hành.
const saved = localStorage.getItem('theme')
if (saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
  document.documentElement.classList.add('dark')
}

createApp(App).use(createPinia()).use(VueQueryPlugin).use(router).mount('#app')
