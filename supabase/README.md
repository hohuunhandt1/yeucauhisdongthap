# supabase/

Cấu hình và mã phía Supabase.

**Môi trường:** chỉ có **một project production**, ref `jfxvzzegmbqavrrrkmgq` (Singapore).

| Thư mục | Nội dung | Tuần |
|---|---|---|
| `migrations/` | Schema, index, RLS, hàm SQL (giờ làm việc, sau này workflow), quyền bảng, seed danh mục | 1 → |
| `tests/` | Test SQL chạy trong SQL Editor (tự hoàn tác, báo kết quả ở ô thông báo) | 1 → |
| `functions/` | Edge Functions: `invite-user`, `before-user-created`, `notify-dispatch`, `telegram-webhook`, `daily-digest`, `threshold-check` | 2–5 |

## Đã áp dụng (18/12/2026)

Migration `20261218000001` → `20261218000009` đã chạy trên project và được ghi vào
`supabase_migrations.schema_migrations`, nên Supabase CLI (khi dùng được) sẽ không chạy lại.
Test `tests/tuan1_test.sql`: **33/33 đạt**.

## Cách áp dụng migration

**Supabase CLI không chạy được trên máy phát triển hiện tại**: Windows (Smart App Control) chặn file `supabase.exe`.
Vì vậy migration được áp dụng bằng **SQL Editor** trên Dashboard:

1. Gộp các file migration mới thành một khối `begin; … commit;`, cuối khối thêm
   `insert into supabase_migrations.schema_migrations (version, name) values ('<số>', '<tên>');`
2. Dán vào SQL Editor, bấm Run.
3. Chạy lại file test trong `tests/` để kiểm tra.

Phương án sau này (nếu cần CLI, ví dụ deploy Edge Functions): chạy CLI trong GitHub Actions (máy Linux),
dùng secret `SUPABASE_ACCESS_TOKEN` và mật khẩu DB do Team Lead tự thêm vào GitHub.

## Nguyên tắc

- **Không sửa schema bằng tay trên Dashboard.** Mọi thay đổi là một file trong `migrations/`, đánh số tăng dần.
- **Bảng mới phải tự cấp quyền:** project này không tự GRANT cho bảng tạo bằng SQL. Mỗi bảng mới cần
  `enable row level security`, policy, và `grant select …` cho `authenticated` (xem `…0009_grants.sql`).
- Không ai sửa thẳng `tasks`, `status_log`, `history`, `comments`, `attachments`: chỉ qua hàm SQL `SECURITY DEFINER` (Tuần 3–4).
- **Trước go-live:** project còn trống nên được dùng luôn để phát triển và chạy dữ liệu test. Trước ngày go-live, chạy script dọn sạch dữ liệu test, chỉ giữ danh mục và cấu hình.
- **Sau go-live:** luôn sao lưu trước khi áp dụng migration mới.

Khóa `service_role`, mật khẩu DB, mật khẩu SMTP, token Telegram chỉ đặt trong Supabase secrets / GitHub Secrets, không ghi vào file trong repo.
