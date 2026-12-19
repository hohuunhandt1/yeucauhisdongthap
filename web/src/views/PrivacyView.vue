<template>
  <div class="min-h-dvh bg-surface px-6 py-10 text-fg">
    <article class="mx-auto max-w-2xl space-y-5 text-sm leading-relaxed">
      <div class="flex items-center gap-3">
        <img src="/favicon.svg" alt="" class="size-10 rounded-xl" />
        <span class="font-semibold">Quản lý yêu cầu HIS – Đồng Tháp</span>
      </div>
      <h1 class="text-2xl font-bold">Chính sách quyền riêng tư</h1>
      <p class="text-muted">Áp dụng từ ngày 19/12/2026.</p>

      <p>
        Đây là ứng dụng nội bộ của Nhóm HIS L2 Đồng Tháp, dùng để theo dõi yêu cầu hỗ trợ phần mềm HIS từ các đơn vị.
        Chỉ người được Team Lead mời mới đăng nhập được.
      </p>

      <h2 class="text-base font-semibold">Thông tin chúng tôi lưu</h2>
      <ul class="list-disc space-y-1 pl-5">
        <li>Họ tên, địa chỉ email, vai trò trong nhóm và cài đặt cá nhân (thông báo, giao diện).</li>
        <li>Thời điểm đăng nhập gần nhất và cách đăng nhập bạn đã bật (mã qua email, mật khẩu, Google).</li>
        <li>Nội dung các yêu cầu, bình luận và lịch sử xử lý bạn tạo trong ứng dụng.</li>
      </ul>

      <h2 class="text-base font-semibold">Khi đăng nhập bằng Google</h2>
      <p>
        Ứng dụng chỉ nhận từ Google địa chỉ email, tên và ảnh đại diện của tài khoản bạn chọn, để xác nhận bạn là người đã được mời.
        Ứng dụng không đọc Gmail, Drive, danh bạ hay bất kỳ dữ liệu Google nào khác. Bạn có thể gỡ liên kết Google bất cứ lúc nào
        trong Cài đặt → Bảo mật.
      </p>

      <h2 class="text-base font-semibold">Sử dụng và chia sẻ</h2>
      <p>
        Thông tin chỉ dùng để vận hành ứng dụng trong nhóm: đăng nhập, phân quyền, gửi thông báo về yêu cầu.
        Không bán, không chia sẻ cho bên thứ ba và không dùng cho quảng cáo. Mật khẩu được mã hóa; Team Lead cũng không xem được.
      </p>

      <h2 class="text-base font-semibold">Lưu trữ</h2>
      <p>
        Dữ liệu lưu trên Supabase (máy chủ tại Singapore). Khi bạn rời nhóm, Team Lead thu hồi tài khoản;
        lịch sử xử lý yêu cầu được giữ lại để tra cứu công việc.
      </p>

      <h2 class="text-base font-semibold">Liên hệ</h2>
      <p>Muốn xem, sửa hoặc xóa thông tin của bạn, hãy liên hệ Team Lead của Nhóm HIS L2 Đồng Tháp.</p>

      <p class="pt-4"><RouterLink to="/dang-nhap" class="text-brand-600 hover:underline">← Về trang đăng nhập</RouterLink></p>
    </article>
  </div>
</template>
