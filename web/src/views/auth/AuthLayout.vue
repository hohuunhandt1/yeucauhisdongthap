<template>
  <!-- Nền xanh VNPT toàn màn hình, khung đăng nhập to nằm giữa để người dùng tập trung -->
  <div class="light-scope relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-brand-700 px-4 py-10">
    <div class="absolute inset-0 bg-[radial-gradient(circle_at_15%_15%,#1b84d0_0,transparent_45%),radial-gradient(circle_at_85%_90%,#082a46_0,transparent_55%)]"></div>

    <div class="relative w-full max-w-[480px]">
      <div class="mb-6 flex items-center justify-center gap-3 text-white">
        <img src="/favicon.svg" alt="" class="size-11 rounded-xl ring-2 ring-white/30" />
        <div>
          <div class="text-lg leading-tight font-semibold">Quản lý yêu cầu HIS</div>
          <div class="text-sm text-brand-100">Nhóm HIS L2 · Đồng Tháp</div>
        </div>
      </div>

      <div class="rounded-2xl bg-surface p-7 text-ink shadow-2xl sm:p-10">
        <slot />
      </div>

      <p class="mt-6 text-center text-xs text-brand-100">
        Cần hỗ trợ, liên hệ Team Lead · <a href="/chinh-sach-rieng-tu" class="underline-offset-2 hover:underline">Quyền riêng tư</a>
      </p>
    </div>
  </div>
</template>
