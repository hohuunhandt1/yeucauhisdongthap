import { createRouter, createWebHistory } from 'vue-router'
import AppShell from '@/components/app/AppShell.vue'
import { guardRedirect } from '@/lib/auth-rules'
import { useAuth } from '@/stores/auth'

// Cloudflare Pages: file public/_redirects trả index.html cho mọi đường dẫn (SPA fallback).
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/dang-nhap', component: () => import('@/views/auth/LoginView.vue'), meta: { title: 'Đăng nhập', public: true } },
    { path: '/kich-hoat', component: () => import('@/views/auth/ActivateView.vue'), meta: { title: 'Kích hoạt tài khoản', public: true } },
    { path: '/dat-lai-mat-khau', component: () => import('@/views/auth/ResetPasswordView.vue'), meta: { title: 'Đặt lại mật khẩu', public: true } },
    { path: '/chinh-sach-rieng-tu', component: () => import('@/views/PrivacyView.vue'), meta: { title: 'Chính sách quyền riêng tư', public: true } },
    { path: '/tinh-trang', component: () => import('@/views/SetupStatusView.vue'), meta: { title: 'Tình trạng hệ thống', public: true } },
    {
      path: '/',
      component: AppShell,
      children: [
        { path: '', component: () => import('@/views/ComingSoonView.vue'), meta: { title: 'Việc của tôi', week: 'Tuần 4', about: 'Những task đang chờ bạn xử lý (duyệt, làm, test, xác nhận), task sắp đến hạn và hoạt động gần đây của nhóm.' } },
        { path: 'tasks', component: () => import('@/views/TaskListView.vue'), meta: { title: 'Danh sách task' } },
        { path: 'tasks/moi', component: () => import('@/views/TaskFormView.vue'), meta: { title: 'Tạo yêu cầu' } },
        { path: 'tasks/:id/sua', component: () => import('@/views/TaskFormView.vue'), meta: { title: 'Sửa task' } },
        { path: 'tasks/:id', component: () => import('@/views/TaskPageView.vue'), meta: { title: 'Chi tiết task' } },
        { path: 'board', component: () => import('@/views/ComingSoonView.vue'), meta: { title: 'Board', week: 'Tuần 4', about: 'Bảng task theo cột trạng thái, kéo thả để chuyển bước (gửi duyệt, nhận việc, test, xác nhận).' } },
        { path: 'hang-cho', component: () => import('@/views/ComingSoonView.vue'), meta: { title: 'Hàng chờ Team Lead', week: 'Tuần 4', about: 'Task chờ Team Lead duyệt và task BA đã test OK chờ xác nhận hoàn thành.' } },
        { path: 'dashboard', component: () => import('@/views/ComingSoonView.vue'), meta: { title: 'Dashboard', week: 'Tuần 5', about: 'Số liệu tổng hợp: task theo trạng thái, đơn vị, người làm; thời gian xử lý từng bước; task quá hạn.' } },
        { path: 'cai-dat', component: () => import('@/views/SettingsView.vue'), meta: { title: 'Cài đặt' } },
        { path: 'bo-thiet-ke', component: () => import('@/views/DesignSystemView.vue'), meta: { title: 'Bộ thiết kế' } },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

// Chặn trang: chưa đăng nhập → /dang-nhap; mới được mời → /kich-hoat; bị khóa / thu hồi → đẩy ra.
router.beforeEach(async (to) => {
  const auth = useAuth()
  await auth.init()
  const go = guardRedirect({
    path: to.path,
    fullPath: to.fullPath,
    publicRoute: to.matched.some((m) => m.meta.public),
    signedIn: auth.signedIn,
    status: auth.profile?.status ?? null,
    next: to.query.next,
  })
  if (go === '/dang-nhap?loi=khong-hoat-dong') {
    auth.notice = auth.profile ? 'Tài khoản đã bị khóa hoặc thu hồi. Hãy liên hệ Team Lead.' : 'Tài khoản này chưa được mời vào hệ thống. Hãy liên hệ Team Lead.'
    await auth.signOut()
    return '/dang-nhap'
  }
  return go ?? true
})

router.afterEach((to) => {
  const t = to.meta.title as string | undefined
  document.title = (t ? `${t} · ` : '') + 'Quản lý yêu cầu HIS – Đồng Tháp'
  // Quay về từ link email / Google: Supabase đã đọc phiên từ #access_token=… (auth.init chạy trước),
  // xóa đoạn này khỏi thanh địa chỉ để không ai chép nhầm link có token.
  if (/access_token=|refresh_token=/.test(window.location.hash)) {
    history.replaceState(history.state, '', window.location.pathname + window.location.search)
  }
})
