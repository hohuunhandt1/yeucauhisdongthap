# Kế hoạch chi tiết Tuần 2: đăng nhập thật, mời thành viên, cài đặt

**Trạng thái:** **đã xong 19/12/2026** (duyệt 18/12/2026, đồng ý cả 5 đề xuất mục 6). Kết quả ở mục 10.

**Căn cứ:** `KeHoach_NangCap_Web_Supabase.md` mục 2.6 (đăng nhập), 6 (bảo mật), 9 (lộ trình Tuần 2); bản cũ `src/Auth.gs`, `src/UserService.gs`.
**Điều kiện bắt đầu (đã đủ):** CSDL Tuần 1 đã chạy trên Supabase (bảng `profiles`, `invites`, RLS); bản mẫu giao diện đã duyệt; SMTP Gmail `hohuunhandt@gmail.com` gửi được email.

---

## 1. Mục tiêu và kết quả bàn giao

Cuối Tuần 2, trên `https://yeucauhisdongthap.pages.dev`:

| # | Kết quả | Cách kiểm tra |
|---|---|---|
| 1 | Đăng nhập được bằng **cả 3 cách**: mã OTP 6 số qua email, email + mật khẩu, Google | Bạn đăng nhập thử cả 3 cách bằng `hohuunhandt@gmail.com` |
| 2 | **Chỉ người được mời** vào được; Gmail lạ bấm "Đăng nhập bằng Google" bị từ chối | Thử bằng một Gmail chưa được mời |
| 3 | Team Lead **mời** thành viên, gửi lại / thu hồi lời mời, **khóa / mở khóa**, đổi vai trò, gửi email đặt lại mật khẩu | Mời 1 tài khoản thử, đi hết luồng kích hoạt |
| 4 | Trang **Kích hoạt tài khoản**: xác nhận tên → chọn Đặt mật khẩu / Liên kết Google / Dùng OTP | Tài khoản thử kích hoạt xong, trạng thái đổi sang Đang hoạt động |
| 5 | **Quên mật khẩu** ở trang đăng nhập; trang **Bảo mật**: đặt / đổi mật khẩu, liên kết / hủy liên kết Google, đăng xuất mọi thiết bị | Làm thử từng thao tác |
| 6 | Trang **Cài đặt của tôi** (tên, kênh thông báo, giờ nhận tin tổng hợp, giao diện sáng/tối) lưu thật vào CSDL | Đổi, tải lại trang, vẫn giữ |
| 7 | **Trình duyệt đăng nhập nhiều tài khoản Google vẫn chạy** (lỗi cũ của bản Apps Script) | Chrome có 2–3 Gmail cùng đăng nhập; Google luôn hỏi chọn tài khoản |
| 8 | Người bị khóa: cả 3 cách đều không vào được, phiên đang mở bị đẩy ra trong vòng tối đa 1 giờ (hết hạn token), mọi truy vấn bị RLS chặn ngay | Khóa tài khoản thử khi nó đang mở app |
| 9 | Kiểu TypeScript sinh tự động từ CSDL (`web/src/types/db.ts`) — việc dời từ Tuần 1 | Có file, `npm run build` qua |

**Phạm vi:** các trang task (Danh sách, Board, Chi tiết, Form, Hàng chờ, Dashboard) **vẫn dùng dữ liệu giả** của bản mẫu đến Tuần 3–4, nhưng phải đăng nhập mới xem được, và có dải báo nhỏ "Dữ liệu mẫu". Chuông thông báo thật làm ở Tuần 5.

---

## 2. Thiết kế đăng nhập trên Supabase

### 2.1 Ba cách đăng nhập

| Cách | Hàm Supabase | Ghi chú |
|---|---|---|
| Mã OTP 6 số | `signInWithOtp({ email, options: { shouldCreateUser: false } })` → `verifyOtp({ type: 'email' })` | Email lạ: vẫn báo chung "Nếu email đã được mời, mã sẽ được gửi…" (như bản cũ, không lộ ai là thành viên) |
| Email + mật khẩu | `signInWithPassword` | Tối thiểu 8 ký tự, có chữ và số (cấu hình trong Supabase) |
| Google | `signInWithOAuth({ provider: 'google', options: { queryParams: { prompt: 'select_account' } } })` | `prompt=select_account` buộc Google hỏi chọn tài khoản → hết lỗi trình duyệt nhiều Gmail. Gmail trùng email được mời thì Supabase tự gắn vào đúng tài khoản |

### 2.2 Chặn người lạ: 3 lớp

1. **Tắt đăng ký tự do** (đã tắt ở Tuần 0). Không ai tự tạo được tài khoản, kể cả qua Google.
2. **Auth Hook "Before User Created" bằng hàm SQL** (không cần Edge Function): chỉ cho tạo user khi email có **lời mời còn hạn** trong bảng `invites`. Gmail lạ bị từ chối kèm thông báo tiếng Việt.
3. **RLS** (đã có từ Tuần 1): người không ở trạng thái ACTIVE không đọc được dữ liệu nào.

### 2.3 Mời thành viên và kích hoạt

```
Team Lead nhập email, tên, vai trò → Edge Function admin-members:
   ghi invites (hạn 7 ngày như bản cũ) → auth.admin.inviteUserByEmail → tạo profiles (INVITED)
→ Email mời tiếng Việt: nút "Kích hoạt" + hướng dẫn dự phòng "vào trang đăng nhập, nhập email để nhận mã"
→ Trang Kích hoạt: xác nhận tên → Đặt mật khẩu ngay / Liên kết Google / Bỏ qua (dùng OTP)
→ hàm SQL activate_me(): kiểm tra lời mời còn hạn → ACTIVE, ghi joined_at, đánh dấu lời mời đã dùng
```

- Link trong email của Supabase chỉ sống bằng thời hạn mã OTP (đề xuất 15 phút, xem mục 6). Vì vậy email mời có thêm **cách dự phòng**: vào trang đăng nhập, nhập email, nhận mã OTP. Lời mời vẫn có hiệu lực **7 ngày** như bản cũ; hết hạn thì `activate_me()` từ chối và app báo "Lời mời đã hết hạn, hãy nhờ Team Lead gửi lại".
- **Khóa:** Edge Function đặt `status = LOCKED` và cấm đăng nhập (`ban_duration`) trên Supabase Auth → không đăng nhập lại được bằng cách nào, không làm mới phiên được. **Mở khóa** làm ngược lại.
- **Thu hồi lời mời:** đánh dấu `revoked`, trạng thái REVOKED, xóa user chưa kích hoạt khỏi Supabase Auth.

### 2.4 Phần mã phía máy chủ

| Thành phần | Loại | Việc |
|---|---|---|
| `0010_auth.sql` | migration | Hàm hook `before_user_created`; `activate_me()`; `touch_last_login()`; `lead_update_member()` (đổi tên, vai trò, quyền tự duyệt; không tự đổi vai trò mình, như bản cũ); `members_list()` cho Team Lead kèm cách đăng nhập đang dùng và lần đăng nhập gần nhất (đọc từ `auth.identities`, `auth.users`) |
| `admin-members` | Edge Function (dùng `service_role`, chỉ Team Lead gọi được) | `invite`, `resend`, `revoke`, `lock`, `unlock` |
| Gửi email đặt lại mật khẩu cho thành viên | phía trình duyệt | `resetPasswordForEmail`, không cần quyền đặc biệt |

Gộp 5 thao tác vào **một** Edge Function để bớt việc deploy. Team Lead không bao giờ xem hay đặt hộ mật khẩu.

### 2.5 Phía web

| Phần | Việc |
|---|---|
| `lib/supabase.ts`, store `auth` | Phiên đăng nhập, hồ sơ `profiles` của tôi, lắng nghe `onAuthStateChange` |
| Router | Chặn mọi trang trong app khi chưa đăng nhập hoặc chưa ACTIVE; quay về trang định vào sau khi đăng nhập |
| `/dang-nhap` | 3 cách đăng nhập + "Quên mật khẩu?"; thông báo lỗi tiếng Việt (sai mã, hết hạn, quá số lần, Gmail chưa được mời) |
| `/kich-hoat` | Luồng mục 2.3 |
| `/dat-lai-mat-khau` | Nhận link từ email, đặt mật khẩu mới (kiểm tra độ mạnh) |
| `/cai-dat` | Tab **Của tôi** (hồ sơ, thông báo, giao diện), tab **Bảo mật**, tab **Thành viên** (chỉ Team Lead) |
| Khung app | Tên, vai trò, ảnh đại diện thật; nút Đăng xuất; bỏ công tắc đổi vai trò giả của bản mẫu (giữ lại ở chế độ dev trên máy để tôi thử giao diện) |

Giao diện giữ đúng bản mẫu đã duyệt; chỉ nối dữ liệu thật.

---

## 3. Cấu hình Supabase Auth (tôi làm trên Dashboard, bạn đã đăng nhập sẵn trong trình duyệt của app)

| Mục | Giá trị |
|---|---|
| Site URL | `https://yeucauhisdongthap.pages.dev` |
| Redirect URLs | `https://yeucauhisdongthap.pages.dev/**`, `https://*.yeucauhisdongthap.pages.dev/**` (link xem trước), `http://localhost:5173/**` |
| Email OTP | 6 số, hết hạn **15 phút** |
| Mật khẩu | Tối thiểu 8 ký tự, bắt buộc có chữ và số |
| Giới hạn gửi email | 30 email/giờ cho cả hệ thống (mặc định khi dùng SMTP riêng) — đủ cho nhóm ~20 người |
| Mẫu email tiếng Việt | Mã đăng nhập, Lời mời, Đặt lại mật khẩu, Đổi email; màu xanh VNPT, không nhúng ảnh ngoài |
| Hook | Bật "Before User Created" → hàm `public.before_user_created` |
| Google | Bật provider, bạn tự dán Client ID / Client Secret (mục 5) |

Kiểm tra mật khẩu đã bị lộ (leaked password protection) chỉ có ở gói trả phí, gói Free không bật được; bù bằng quy tắc độ mạnh ở trên.

---

## 4. Deploy Edge Function và sinh kiểu TypeScript khi Supabase CLI bị chặn trên máy

Supabase CLI vẫn bị Windows Smart App Control chặn (xem `supabase/README.md`). Đề xuất: **chạy CLI trong GitHub Actions** (máy Linux của GitHub):

- Workflow `supabase.yml`, chạy khi bạn bấm tay (Run workflow) hoặc khi `supabase/functions/**` đổi trên `main`:
  `supabase functions deploy admin-members` và `supabase gen types typescript --project-id jfxvzzegmbqavrrrkmgq` → tạo pull request cập nhật `web/src/types/db.ts`.
- Cần **1 secret**: `SUPABASE_ACCESS_TOKEN`, bạn tự tạo và tự dán vào GitHub (mục 5). Không cần mật khẩu Database.
- Migration vẫn chạy bằng SQL Editor như Tuần 1.

Dự phòng nếu không muốn tạo token: tôi deploy Edge Function bằng trình soạn thảo Edge Functions trên Dashboard, và tự viết kiểu TypeScript từ schema.

---

## 5. Việc cần bạn làm

| Khi nào | Việc | Ghi chú |
|---|---|---|
| Ngày 1 | Tạo **OAuth Client Google** theo `HuongDan_Tuan0_ThietLap.md` mục 5, rồi **tự dán** Client ID và Client Secret vào Supabase → Authentication → Sign In / Providers → Google | Tôi không xem Client Secret. Mất khoảng 10 phút |
| Ngày 1 | Tạo **Supabase access token** (supabase.com/dashboard/account/tokens, tên `github-actions`) và **tự dán** vào GitHub repo → Settings → Secrets and variables → Actions → New secret `SUPABASE_ACCESS_TOKEN` | Chỉ cần nếu bạn chọn phương án GitHub Actions (quyết định 2) |
| Ngày 3–4 | Mở hộp thư của tài khoản thử (quyết định 3), **đọc mã OTP / bấm link mời** khi tôi nhờ | Tôi không đọc được email của bạn |
| Ngày 5 | Đăng nhập thử cả 3 cách, mời / khóa một tài khoản thử, góp ý | Nên thử cả trên điện thoại |

---

## 6. Quyết định cần bạn chốt

| # | Câu hỏi | Đề xuất của tôi |
|---|---|---|
| 1 | Thời hạn mã OTP và link trong email | **15 phút** (bản cũ 10 phút; dài hơn một chút vì link mời cũng dùng thời hạn này) |
| 2 | Cách deploy Edge Function + sinh kiểu TypeScript | **GitHub Actions** với secret `SUPABASE_ACCESS_TOKEN` do bạn tự tạo (mục 4); về sau dùng tiếp cho Telegram, digest ở Tuần 5 |
| 3 | Tài khoản thử để làm thành viên trong tuần | **Dùng lại `hohuunhandt1@gmail.com`** (đang là user "đã mời" trên Supabase): tôi xóa user cũ rồi mời lại đúng luồng mới với vai trò BA. Có thể thêm `hohuunhandt+dev@gmail.com` (thư về cùng hộp thư `hohuunhandt`) làm DEV. Xong UAT thì thu hồi |
| 4 | Các trang task trong tuần này | **Giữ dữ liệu giả, bắt buộc đăng nhập**, có dải "Dữ liệu mẫu" (Tuần 3 thay bằng dữ liệu thật) |
| 5 | Phiên đăng nhập | Giữ mặc định Supabase: tự gia hạn khi đang dùng, token sống 1 giờ; "Đăng xuất mọi thiết bị" hủy tất cả. Khóa tài khoản có hiệu lực ngay với dữ liệu (RLS), tối đa 1 giờ với phiên |

---

## 7. Lịch làm việc dự kiến

| Ngày | Việc |
|---|---|
| 1 | Cấu hình Supabase Auth (mục 3) + mẫu email tiếng Việt; migration `0010_auth` + test SQL; bạn tạo OAuth Google và token |
| 2 | Store `auth`, chặn trang; trang Đăng nhập 3 cách; Quên mật khẩu, Đặt lại mật khẩu |
| 3 | Edge Function `admin-members` + workflow GitHub Actions; sinh kiểu TypeScript; trang Thành viên |
| 4 | Trang Kích hoạt; Cài đặt của tôi; Bảo mật; thử đủ luồng với tài khoản thử (cần bạn đọc email) |
| 5 | Thử nhiều tài khoản Google, điện thoại, chế độ tối, khóa khi đang mở app; sửa lỗi; gộp `main`; **bạn thử và duyệt** |

Làm trên nhánh `tuan2-dang-nhap`, có link xem trước của Cloudflare. Gộp vào `main` sau khi bạn thử xong.

---

## 8. Test

| Loại | Nội dung |
|---|---|
| SQL (`supabase/tests/tuan2_test.sql`, tự hoàn tác như Tuần 1) | Hook chặn email không có lời mời / lời mời hết hạn / đã thu hồi; `activate_me` đúng và sai hạn; `lead_update_member` chỉ Team Lead, không tự đổi vai trò mình; `members_list` BA/DEV không gọi được; người bị khóa không đọc được gì |
| Vitest | Kiểm tra độ mạnh mật khẩu; đổi mã lỗi Supabase sang câu tiếng Việt; logic chặn trang của router |
| Thử tay trên trình duyệt | Cả 3 cách đăng nhập; mời → kích hoạt; quên mật khẩu; liên kết / hủy liên kết Google (không hủy được cách cuối cùng); đăng xuất mọi thiết bị; khóa / mở khóa; Gmail lạ bị từ chối; nhiều Gmail trong một trình duyệt |

---

## 9. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Gmail chặn hoặc đưa email mời / OTP vào Spam | Mẫu email gọn, không ảnh ngoài, gửi từ đúng `hohuunhandt@gmail.com`; dặn người được mời xem thư mục Spam lần đầu; Team Lead "Gửi lại lời mời" được |
| Vượt giới hạn 30 email/giờ khi mời nhiều người cùng lúc | Mời theo đợt; nâng giới hạn trong Supabase nếu cần (Gmail cho phép ~500 thư/ngày) |
| Link mời hết hạn (15 phút) trước khi người nhận mở | Email có hướng dẫn dự phòng bằng OTP; lời mời vẫn hiệu lực 7 ngày |
| Mạng bệnh viện chặn `accounts.google.com` hoặc `*.supabase.co` | Vẫn còn OTP và mật khẩu; việc kiểm tra mạng ở bệnh viện (còn lại từ Tuần 0) nên làm trong tuần này |
| GitHub Actions chưa có token | Dùng phương án dự phòng ở mục 4, không trễ lịch |

## 10. Kết quả (19/12/2026)

**Đã chạy trên Supabase:** migration `0010_auth` (test SQL 16/16 đạt) và `0011_otp_cho_nguoi_duoc_moi`; Edge Function `admin-members` (deploy bằng trình soạn thảo trên Dashboard vì chưa có token GitHub); cấu hình Auth, hook chặn email chưa mời, 5 mẫu email tiếng Việt; Google đã bật.

**Google Cloud:** project `yeucauhisdongthap` đứng tên `hohuunhandt@gmail.com`, màn hình đồng ý ở chế độ production, OAuth client Web, trang chính sách `/chinh-sach-rieng-tu`.

**Test tự động:** Vitest 42/42, build không lỗi.

**Thử tay (máy phát triển, dữ liệu thật):**

| Luồng | Kết quả |
|---|---|
| Mở trang cần đăng nhập khi chưa đăng nhập → về trang đăng nhập, xong quay lại đúng trang | Đạt |
| Email chưa mời xin mã → câu báo chung, không lộ thành viên | Đạt |
| Team Lead đăng nhập bằng mã OTP | Đạt (sau khi sửa lỗi email chưa xác nhận) |
| Mời `hohuunhandt1@gmail.com` làm BA → nhận thư mời → kích hoạt, đặt mật khẩu | Đạt (sau khi sửa lỗi tài khoản cũ còn tồn tại) |
| Khóa → đăng nhập bị chặn; mở khóa → dùng lại được | Đạt |
| Quên mật khẩu → link email → đặt mật khẩu mới, đăng xuất thiết bị khác | Đạt |
| Liên kết Google trong Bảo mật; đăng nhập bằng Google, có hỏi chọn tài khoản | Đạt |

**Lỗi phát hiện và đã sửa trong lúc thử:**
1. Tài khoản tạo bằng thư mời mà chưa bấm link thì không xin được mã OTP (Supabase coi là đăng ký mới) → hàm `confirm_invited`, trang đăng nhập tự gọi rồi xin mã lại.
2. Mời lại email còn tài khoản cũ chưa dùng app thì không có thư → hàm mời xóa tài khoản cũ rồi gửi thư mời thật.
3. Nút Google khi chưa bật ra trang lỗi Supabase → báo câu tiếng Việt.
4. Sau khi quay về từ Google, token nằm trên thanh địa chỉ → tự xóa.
5. Bảng Thành viên phải cuộn ngang → gọn lại, cột phụ gộp dưới email khi màn hình hẹp.

**Ghi chú:** tài khoản bị khóa vẫn nhận được thư mã OTP (Supabase gửi), nhưng nhập mã bị từ chối.

**Còn lại (không chặn Tuần 3):** secret `SUPABASE_ACCESS_TOKEN` trên GitHub để workflow sinh kiểu TypeScript; thu hồi `hohuunhandt1` sau UAT.
