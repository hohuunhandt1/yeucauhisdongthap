# supabase/

Cấu hình và mã phía Supabase, quản lý bằng Supabase CLI (`npx supabase …`).

| Thư mục | Nội dung | Tuần |
|---|---|---|
| `migrations/` | Schema, index, RLS, hàm SQL (workflow, giờ làm việc), seed danh mục | 1 |
| `functions/` | Edge Functions: `invite-user`, `before-user-created`, `notify-dispatch`, `telegram-webhook`, `daily-digest`, `threshold-check` | 2–5 |
| `config.toml` | Sinh bởi `npx supabase init` khi bắt đầu Tuần 1 | 1 |

Nguyên tắc: **không sửa schema bằng tay trên Dashboard production**. Mọi thay đổi là một file trong `migrations/`, áp dụng lên staging trước, rồi production:

```powershell
npx supabase link --project-ref <ref-staging>
npx supabase db push
```

Khóa `service_role`, mật khẩu SMTP, token Telegram chỉ đặt trong Supabase secrets / GitHub Secrets, không ghi vào file trong repo.
