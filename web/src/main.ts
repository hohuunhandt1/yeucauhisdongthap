import { createApp } from "vue"
import "./lib/theme"
import { createPinia } from 'pinia'
import { VueQueryPlugin } from '@tanstack/vue-query'
import App from './App.vue'
import { router } from './router'
import { logClientError } from './api/admin'
import './style.css'


const app = createApp(App).use(createPinia()).use(VueQueryPlugin).use(router)
// Lỗi không bắt được: ghi lên app_logs (Team Lead xem ở Cài đặt → Hạn mức & lỗi), vẫn in ra console.
app.config.errorHandler = (err, _vm, info) => {
  console.error(err)
  logClientError(`vue:${info}`, err)
}
window.addEventListener('unhandledrejection', (e) => logClientError('promise', e.reason))
window.addEventListener('error', (e) => { if (e.error) logClientError('window', e.error) })
app.mount('#app')
