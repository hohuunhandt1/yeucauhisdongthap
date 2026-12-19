# Hướng dẫn sao lưu và khôi phục CSDL

## 1. Sao lưu chạy thế nào

- Mỗi đêm 23h (giờ Việt Nam), GitHub Actions chạy workflow **Backup** (`.github/workflows/backup.yml`).
- Workflow gọi `pg_dump` 3 schema:
  - `public`: dữ liệu app;
  - `auth`: tài khoản đăng nhập;
  - `supabase_migrations`: lịch sử migration.
- Bản sao lưu được mã hóa AES-256 bằng mật khẩu `BACKUP_PASSPHRASE`, rồi lưu thành **artifact riêng tư** của repo, giữ 30 ngày (khoảng 30 bản).
- File đính kèm nằm trên Google Drive nên không có trong bản sao lưu này.
- Muốn sao lưu ngay: GitHub → **Actions** → **Backup** → **Run workflow**.

## 2. Cài đặt lần đầu (Team Lead tự làm, không đưa giá trị cho ai)

1. Lấy chuỗi kết nối CSDL:
   - Mở Supabase → **Connect** → **Session pooler** → copy chuỗi `postgresql://postgres.jfxvzzegmbqavrrrkmgq:[YOUR-PASSWORD]@…:5432/postgres`.
   - Thay `[YOUR-PASSWORD]` bằng mật khẩu CSDL. Nếu quên mật khẩu, đặt lại tại Project Settings → Database.
2. Mở GitHub repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, tạo:
   - `BACKUP_DB_URL`: chuỗi kết nối ở bước 1;
   - `BACKUP_PASSPHRASE`: một mật khẩu dài do anh tự đặt.
3. **Cất `BACKUP_PASSPHRASE` ở nơi an toàn ngoài máy tính**, ví dụ trình quản lý mật khẩu hoặc giấy niêm phong. Mất mật khẩu này thì không mở được bất kỳ bản sao lưu nào.
4. Chạy thử: Actions → Backup → Run workflow. Lần chạy phải có màu xanh và có artifact `backup_YYYY-MM-DD_HHMM`.

## 3. Khôi phục

Chỉ làm khi thật sự cần, ví dụ dữ liệu bị xóa nhầm hoặc project hỏng. Nên thử trước trên một project Supabase trống.

1. Tải bản sao lưu: Actions → lần chạy Backup của ngày cần khôi phục → **Artifacts** → tải file zip → giải nén ra file `his-dongthap_….dump.gpg`.
2. Giải mã: cần `gpg`, có sẵn trong Git Bash.
   ```bash
   gpg --decrypt -o db.dump his-dongthap_2027-01-05_2300.dump.gpg
   ```
   Lệnh này sẽ hỏi `BACKUP_PASSPHRASE`.
3. Xem trong bản sao lưu có gì:
   ```bash
   pg_restore -l db.dump | head -50
   ```
4. Khôi phục vào project đích. Dùng chuỗi Session pooler của project đó.
   - **Project trống:** chạy toàn bộ migration trước, hoặc khôi phục cả cấu trúc:
     ```bash
     pg_restore --no-owner --no-privileges -d "$DB_URL" db.dump
     ```
   - **Chỉ lấy lại dữ liệu một bảng**, ví dụ `tasks`, vào một schema tạm để so sánh rồi chép lại phần cần thiết:
     ```bash
     pg_restore --no-owner -t tasks -f tasks.sql db.dump
     ```
5. Sau khi khôi phục, chạy lại các test SQL trong `supabase/tests/` để kiểm tra hàm và quyền.

## 4. Lưu ý

- Artifact của repo riêng tư chỉ người có quyền vào repo mới tải được; nội dung vẫn đã được mã hóa.
- Nếu đổi mật khẩu CSDL trên Supabase, phải cập nhật lại `BACKUP_DB_URL`. Không cập nhật thì lần sao lưu sau sẽ lỗi, và GitHub gửi email báo lỗi workflow.
