# Hướng dẫn Tuần 0: thiết lập tài khoản và dịch vụ

**Người thực hiện:** Team Lead, đăng nhập bằng **Gmail của Team Lead** ở mọi bước.
**Thời gian:** khoảng 1–2 giờ.
**Đã có sẵn trên máy:** thư mục `web/` (khung web Vue 3, build được), `.github/workflows/` (CI, keepalive), `supabase/`.

> 🔒 **Quy tắc bí mật.** Không dán vào chat các thông tin sau: **mật khẩu DB Supabase**, khóa **`service_role` / secret key**, **App Password Gmail**, **Client Secret Google**. Bạn tự nhập chúng thẳng vào trang Supabase/Cloudflare/GitHub. Chỉ **Project URL** và khóa **anon / publishable** là công khai, được ghi vào file `web/.env.local` trên máy.

Thứ tự đề xuất: 1 → 2 → 3 → 4 → 5 → 6 → 7. Bước 5 (Google) có thể để sang Tuần 2 nếu thiếu thời gian.

---

## 1. Cài Git trên máy

Máy hiện **chưa có Git** (cần để đưa code lên GitHub). Mở PowerShell và chạy:

```powershell
winget install --id Git.Git -e
```

Tùy chọn, nếu thích thao tác bằng giao diện:

```powershell
winget install --id GitHub.GitHubDesktop -e
```

Cài xong, **đóng và mở lại** Claude/PowerShell, rồi báo tôi. Tôi sẽ khởi tạo repo và tạo commit đầu tiên trên máy.

## 2. GitHub: tạo repo riêng tư

1. Vào https://github.com, đăng nhập (hoặc đăng ký) bằng Gmail Team Lead.
2. **New repository**:
   - Repository name: `yeucauhisdongthap`
   - Chọn **Private**
   - **Không** tích README / .gitignore / license (repo trống)
3. Bấm **Create repository**, rồi gửi tôi **địa chỉ repo** (dạng `https://github.com/<tên>/yeucauhisdongthap`). Tôi sẽ đẩy code lên. Lần đầu đẩy, Git mở trình duyệt để bạn đăng nhập GitHub (Git Credential Manager); bạn tự đăng nhập.

> File Excel `Xử lý lỗi phiếu in, báo cáo OS DTP.xlsx` và mọi file `.env` đã được chặn trong `.gitignore`, sẽ **không** lên GitHub.

## 3. Supabase: một project production (đã xong ✔)

> **Đã chốt 18/12/2026:** chỉ dùng **một môi trường production**, không có staging. Project đã tạo: `jfxvzzegmbqavrrrkmgq` (Singapore).

1. Vào https://supabase.com → **Start your project** → đăng nhập bằng GitHub hoặc Gmail Team Lead.
2. Tạo Organization (gói **Free**), tên ví dụ `HIS L2 Dong Thap`.
3. Tạo **1 project**, region **Southeast Asia (Singapore)**. ⚠️ Ô Region mặc định là **Auto**: Supabase có thể tự đặt ở châu Âu (lần tạo đầu tiên đã ra West EU – Ireland, phải tạo lại). Phải mở *Need a specific region?* và chọn đúng Singapore; region **không đổi được** sau khi tạo. Nên đặt tên `yeucauhisdongthap`; nếu đã đặt tên khác (ví dụ `…-staging`), đổi trong **Project Settings → General → Project name**. Đổi tên không ảnh hưởng URL hay khóa.
   - **Database Password:** bấm *Generate*, lưu vào trình quản lý mật khẩu. **Không gửi cho tôi.**
4. Trong project: vào **Project Settings → API Keys** (hoặc *Data API*), lấy:
   - **Project URL** (`https://xxxx.supabase.co`)
   - Khóa **anon** (hoặc **publishable**, dạng `sb_publishable_…`). **Không** lấy `service_role` / secret.
5. Trên máy, chép `web/.env.example` thành `web/.env.local` rồi điền 2 giá trị đó:

```powershell
Copy-Item web\.env.example web\.env.local
```

   Mở `web/.env.local`, điền `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, để `VITE_APP_ENV=local`. Báo tôi khi xong: tôi chạy thử, trang Tuần 0 sẽ hiện chấm xanh "Kết nối Supabase thành công".

## 4. Gmail: App Password cho SMTP

Gmail gửi thư: **`hohuunhandt@gmail.com`** (đổi từ `hohuunhandt1@gmail.com` ngày 18/12/2026). App Password phải tạo **trên chính tài khoản này**; nên mở cửa sổ ẩn danh chỉ đăng nhập tài khoản đó.

1. Gmail gửi thư phải bật **Xác minh 2 bước**: https://myaccount.google.com/security
2. Tạo App Password: https://myaccount.google.com/apppasswords → tên `Supabase SMTP` → Google hiện mã 16 ký tự.
3. Nhập **thẳng** vào Supabase: **Authentication → Emails → SMTP Settings** → *Enable custom SMTP*:

| Trường | Giá trị |
|---|---|
| Sender email | `hohuunhandt@gmail.com` |
| Sender name | `Quản lý yêu cầu HIS - Đồng Tháp` |
| Host | `smtp.gmail.com` |
| Port | `465` |
| Username | `hohuunhandt@gmail.com` |
| Password | App Password 16 ký tự (bỏ dấu cách) |

4. Bấm **Save**. Mẫu nội dung email (OTP, mời, đặt lại mật khẩu) bằng tiếng Việt tôi sẽ soạn ở Tuần 2.

## 5. Google Cloud: OAuth Client cho "Đăng nhập bằng Google"

1. Vào https://console.cloud.google.com bằng Gmail Team Lead → tạo project `yeucauhisdongthap` (không cần gắn thẻ thanh toán).
2. **Google Auth Platform → Branding** (tên cũ: *OAuth consent screen*):
   - App name `Quản lý yêu cầu HIS - Đồng Tháp`, support email = Gmail Team Lead
   - Audience: **External**
   - Data access: chỉ các scope `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`
   - Bấm **Publish app** (chuyển sang *In production*). Với 3 scope cơ bản này, Google **không** yêu cầu thẩm định.
3. **Clients → Create client** → loại **Web application**, tên `Supabase`:
   - **Authorized JavaScript origins:** `https://yeucauhisdongthap.pages.dev` và `http://localhost:5173`
   - **Authorized redirect URIs:** `https://jfxvzzegmbqavrrrkmgq.supabase.co/auth/v1/callback`
4. Google hiện **Client ID** và **Client Secret**. Nhập **thẳng** vào Supabase: **Authentication → Sign In / Providers → Google** → Enable → dán Client ID, Client Secret → Save.

## 6. Cloudflare Pages: kết nối repo

Làm **sau** khi tôi đã đẩy code lên GitHub (bước 2).

1. Vào https://dash.cloudflare.com, đăng ký/đăng nhập bằng Gmail Team Lead (gói Free).
2. **Workers & Pages → Create → Pages → Connect to Git** → cho phép Cloudflare truy cập repo `yeucauhisdongthap`.
3. Cấu hình build:

| Trường | Giá trị |
|---|---|
| Project name | `yeucauhisdongthap` (sẽ thành `yeucauhisdongthap.pages.dev`) |
| Production branch | `main` |
| Framework preset | `Vue` (hoặc None) |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory (Advanced) | `web` |

4. **Environment variables:**

| Biến | Production | Preview |
|---|---|---|
| `NODE_VERSION` | `22` | `22` |
| `VITE_SUPABASE_URL` | `https://jfxvzzegmbqavrrrkmgq.supabase.co` | giống Production |
| `VITE_SUPABASE_ANON_KEY` | khóa `sb_publishable_…` | giống Production |
| `VITE_APP_ENV` | `prod` | `preview` |

> Chỉ có một CSDL, nên link xem trước (Preview) của các nhánh khác cũng đọc/ghi **dữ liệu thật**. Trang Preview hiện nhãn `PREVIEW` để phân biệt; chỉ dùng để xem giao diện, không thao tác thử trên task thật.

5. **Save and Deploy**. Nếu Cloudflare báo tên `yeucauhisdongthap` đã có người dùng, báo tôi trước khi chọn tên khác (phải sửa lại OAuth và tài liệu).

## 7. GitHub Secrets cho job giữ Supabase hoạt động

Repo GitHub → **Settings → Secrets and variables → Actions → New repository secret**, tạo 2 secret:

- `SUPABASE_URL` = `https://jfxvzzegmbqavrrrkmgq.supabase.co`
- `SUPABASE_ANON_KEY` = khóa `sb_publishable_…`

Job `Supabase keepalive` chạy 8h17 sáng mỗi ngày. Chạy thử ngay: tab **Actions → Supabase keepalive → Run workflow**.

## 8. Kiểm tra mạng tại bệnh viện

Nhờ 1–2 BA, mỗi người ở một đơn vị (nên chọn BVĐK Tỉnh và 1 TTYT), mở trên **máy tính nội bộ** và **điện thoại 4G**:
- `https://yeucauhisdongthap.pages.dev`: trang có thanh xanh, mục "Kết nối Supabase thành công" có chấm xanh.

Nếu bị chặn, chụp màn hình gửi tôi để chọn phương án dự phòng.

---

## Thông tin đã thiết lập (không chứa bí mật)

| Mục | Giá trị |
|---|---|
| Repo GitHub (riêng tư) | `https://github.com/hohuunhandt1/yeucauhisdongthap` |
| Supabase **production** (môi trường duy nhất) | `https://jfxvzzegmbqavrrrkmgq.supabase.co` (ref `jfxvzzegmbqavrrrkmgq`), đã nối vào `web/.env.local`, kết nối OK ngày 18/12/2026 |
| Cloudflare Pages | _chưa tạo_ (`yeucauhisdongthap.pages.dev`) |

## Kết thúc Tuần 0 khi

- [x] Git đã cài, code nằm trên repo GitHub riêng tư
- [x] Project Supabase production (Singapore), `web/.env.local` đã điền
- [x] Đã tắt "Allow new users to sign up" (bật thêm "Allow manual linking")
- [x] SMTP Gmail đã cấu hình, giới hạn 100 email/giờ, gửi thử thư mời thành công 18/12/2026 (gửi từ `hohuunhandt@gmail.com`)
  - Lưu ý: ô Password phải là **App Password 16 ký tự** do Google sinh (myaccount.google.com/apppasswords), không phải mật khẩu đăng nhập Gmail; dán liền, không dấu cách. Sai sẽ báo lỗi `535 Username and Password not accepted`.
- [ ] OAuth Google đã nhập vào Supabase (hoặc dời sang Tuần 2)
- [x] `https://yeucauhisdongthap.pages.dev` mở được, chấm xanh Supabase (Cloudflare Pages nối repo, nhánh `main`; Preview dùng `VITE_APP_ENV=preview`)
- [x] Keepalive chạy thử thành công (GitHub Secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`; log `HTTP 200`)
- [ ] Đã kiểm tra mạng tại ít nhất 1 đơn vị
