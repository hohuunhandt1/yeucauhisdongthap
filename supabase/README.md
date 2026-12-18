# supabase/

Cấu hình và mã phía Supabase, quản lý bằng Supabase CLI (`npx supabase …`).

**Môi trường:** chỉ có **một project production**, ref `odjynfsylrnwojyfrozc` (Singapore).

| Thư mục | Nội dung | Tuần |
|---|---|---|
| `migrations/` | Schema, index, RLS, hàm SQL (workflow, giờ làm việc), seed danh mục | 1 |
| `functions/` | Edge Functions: `invite-user`, `before-user-created`, `notify-dispatch`, `telegram-webhook`, `daily-digest`, `threshold-check` | 2–5 |
| `config.toml` | Sinh bởi `npx supabase init` khi bắt đầu Tuần 1 | 1 |

Nguyên tắc:
- **Không sửa schema bằng tay trên Dashboard.** Mọi thay đổi là một file trong `migrations/`, áp dụng bằng:

```powershell
npx supabase link --project-ref odjynfsylrnwojyfrozc
npx supabase db push
```

- **Trước go-live:** project còn trống nên được dùng luôn để phát triển và chạy dữ liệu test. Trước ngày go-live, chạy script dọn sạch dữ liệu test, chỉ giữ danh mục và cấu hình.
- **Sau go-live:** không chạy dữ liệu test trên project này nữa. Migration mới phải chạy thử trước trên Supabase cục bộ (`npx supabase start`, cần Docker Desktop), sau đó mới `db push`. Luôn sao lưu trước khi đẩy.

Khóa `service_role`, mật khẩu SMTP, token Telegram chỉ đặt trong Supabase secrets / GitHub Secrets, không ghi vào file trong repo.
