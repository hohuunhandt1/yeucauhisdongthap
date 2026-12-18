import { createRouter, createWebHistory } from 'vue-router'
import AppShell from '@/components/app/AppShell.vue'

// Cloudflare Pages: file public/_redirects trả index.html cho mọi đường dẫn (SPA fallback).
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/dang-nhap', component: () => import('@/views/auth/LoginView.vue'), meta: { title: 'Đăng nhập' } },
    { path: '/kich-hoat', component: () => import('@/views/auth/ActivateView.vue'), meta: { title: 'Kích hoạt tài khoản' } },
    { path: '/dat-lai-mat-khau', component: () => import('@/views/auth/ResetPasswordView.vue'), meta: { title: 'Đặt lại mật khẩu' } },
    { path: '/tinh-trang', component: () => import('@/views/SetupStatusView.vue'), meta: { title: 'Tình trạng hệ thống' } },
    {
      path: '/',
      component: AppShell,
      children: [
        { path: '', component: () => import('@/views/HomeView.vue'), meta: { title: 'Việc của tôi' } },
        { path: 'tasks', component: () => import('@/views/TaskListView.vue'), meta: { title: 'Danh sách task' } },
        { path: 'tasks/moi', component: () => import('@/views/TaskFormView.vue'), meta: { title: 'Tạo yêu cầu' } },
        { path: 'tasks/:id/sua', component: () => import('@/views/TaskFormView.vue'), meta: { title: 'Sửa task' } },
        { path: 'tasks/:id', component: () => import('@/views/TaskPageView.vue'), meta: { title: 'Chi tiết task' } },
        { path: 'board', component: () => import('@/views/BoardView.vue'), meta: { title: 'Board' } },
        { path: 'hang-cho', component: () => import('@/views/LeadQueueView.vue'), meta: { title: 'Hàng chờ Team Lead' } },
        { path: 'dashboard', component: () => import('@/views/DashboardView.vue'), meta: { title: 'Dashboard' } },
        { path: 'cai-dat', component: () => import('@/views/SettingsView.vue'), meta: { title: 'Cài đặt' } },
        { path: 'bo-thiet-ke', component: () => import('@/views/DesignSystemView.vue'), meta: { title: 'Bộ thiết kế' } },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.afterEach((to) => {
  const t = to.meta.title as string | undefined
  document.title = (t ? `${t} · ` : '') + 'Quản lý yêu cầu HIS – Đồng Tháp'
})
