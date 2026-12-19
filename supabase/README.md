# supabase/

Cấu hình và mã phía Supabase.

**Môi trường:** chỉ có **một project production**, ref `jfxvzzegmbqavrrrkmgq` (Singapore).

| Thư mục | Nội dung | Tuần |
|---|---|---|
| `migrations/` | Schema, index, RLS, hàm SQL (giờ làm việc, sau này workflow), quyền bảng, seed danh mục | 1 → |
| `tests/` | Test SQL chạy trong SQL Editor (tự hoàn tác, báo kết quả ở ô thông báo) | 1 → |
| `functions/` | Edge Functions: `admin-members` (mời / gửi lại / thu hồi / khóa / mở khóa); sau này `notify-dispatch`, `telegram-webhook`, `daily-digest`, `threshold-check` | 2–5 |
| `templates/` | Mẫu email tiếng Việt (bản lưu; nội dung thật nằm trên Dashboard → Authentication → Emails) | 2 |

## Đã áp dụng (18/12/2026)

Migration `20261218000001` → `20261218000009` đã chạy trên project và được ghi vào
`supabase_migrations.schema_migrations`, nên Supabase CLI (khi dùng được) sẽ không chạy lại.
Test `tests/tuan1_test.sql`: **33/33 đạt**.

Migration `20261218000010_auth` (Tuần 2) đã chạy; test `tests/tuan2_test.sql`: **16/16 đạt**.
Migration `20261219000011_otp_cho_nguoi_duoc_moi` đã chạy: hàm `confirm_invited` để người được mời chưa bấm link vẫn xin được mã OTP.

## Cấu hình Supabase Auth (đặt trên Dashboard ngày 18/12/2026)

| Mục | Giá trị |
|---|---|
| Đăng ký tự do | Tắt. Liên kết thủ công (manual linking): bật |
| Site URL | `https://yeucauhisdongthap.pages.dev` |
| Redirect URLs | `https://yeucauhisdongthap.pages.dev/**`, `https://*.yeucauhisdongthap.pages.dev/**`, `http://localhost:5173/**` |
| Email OTP | 6 số, hết hạn 900 giây (15 phút) |
| Mật khẩu | Tối thiểu 8 ký tự, bắt buộc có chữ và số |
| Auth Hook | Before User Created → `public.before_user_created` (chỉ email có lời mời còn hạn) |
| Mẫu email | Confirm sign up, Invite user, Magic link/OTP, Reset password, Change email: dán từ `templates/`, tiêu đề trong `templates/subjects.json` |
| Edge Function `admin-members` | Verify JWT ở cổng: **tắt** (hàm tự kiểm tra phiên và quyền Team Lead) |
| Google | Team Lead tự nhập Client ID / Client Secret |

## Cách áp dụng migration và deploy Edge Function

**Supabase CLI không chạy được trên máy phát triển hiện tại**: Windows (Smart App Control) chặn file `supabase.exe`.
Vì vậy migration được áp dụng bằng **SQL Editor** trên Dashboard:

1. Gộp các file migration mới thành một khối `begin; … commit;`, cuối khối thêm
   `insert into supabase_migrations.schema_migrations (version, name) values ('<số>', '<tên>');`
2. Dán vào SQL Editor, bấm Run.
3. Chạy lại file test trong `tests/` để kiểm tra.

Edge Functions và kiểu TypeScript: workflow `.github/workflows/supabase.yml` chạy CLI trên máy Linux của GitHub
(cần secret `SUPABASE_ACCESS_TOKEN` do Team Lead tự thêm). Dự phòng: dán code vào Dashboard → Edge Functions → trình soạn thảo.

## Nguyên tắc

- **Không sửa schema bằng tay trên Dashboard.** Mọi thay đổi là một file trong `migrations/`, đánh số tăng dần.
- **Bảng mới phải tự cấp quyền:** project này không tự GRANT cho bảng tạo bằng SQL. Mỗi bảng mới cần
  `enable row level security`, policy, và `grant select …` cho `authenticated` (xem `…0009_grants.sql`).
- Không ai sửa thẳng `tasks`, `status_log`, `history`, `comments`, `attachments`: chỉ qua hàm SQL `SECURITY DEFINER` (Tuần 3–4).
- **Trước go-live:** project còn trống nên được dùng luôn để phát triển và chạy dữ liệu test. Trước ngày go-live, chạy script dọn sạch dữ liệu test, chỉ giữ danh mục và cấu hình.
- **Sau go-live:** luôn sao lưu trước khi áp dụng migration mới.

Khóa `service_role`, mật khẩu DB, mật khẩu SMTP, token Telegram chỉ đặt trong Supabase secrets / GitHub Secrets, không ghi vào file trong repo.
