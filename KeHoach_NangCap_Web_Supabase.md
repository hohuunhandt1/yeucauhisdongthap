# Kế hoạch nâng cấp: chuyển App quản lý task HIS L2 Đồng Tháp từ Apps Script sang Web App + CSDL thật

**Đầu vào:** source hiện tại trong `src/` (Apps Script, phiên bản `0.6.0-tuan6`) và kế hoạch cũ `KeHoach_AppScript_QuanLyTask_DTP.md`
**Ngày lập:** 18/12/2026 (cập nhật lần 2: đã chốt hạ tầng, đăng nhập, thiết kế lại giao diện)
**Trạng thái:** BẢN KẾ HOẠCH, chờ duyệt trước khi thực hiện

**Đã chốt (18/12/2026):**
- Web chạy trên **Cloudflare Pages**, code trong **repo GitHub riêng tư**.
- CSDL **Supabase**.
- Email OTP/thông báo gửi bằng **Gmail `hohuunhandt@gmail.com`** (SMTP + App Password; đổi từ `hohuunhandt1` ngày 18/12/2026).
- Bản Apps Script hiện chỉ có **~5.000 dòng dữ liệu test tải**, không có dữ liệu thật cần chuyển (mục 7).
- **Thiết kế lại toàn bộ giao diện** (mục 2.5).
- Đăng nhập **3 cách: OTP email, email + mật khẩu, Google**. Người dùng tự đặt / đổi / quên mật khẩu (mục 2.6).
- Địa chỉ **`yeucauhisdongthap.pages.dev`**; mọi tài khoản dịch vụ đứng tên **Team Lead**; tông màu **xanh nước biển theo logo VNPT**.
- **Chỉ một môi trường production**, không có staging: Supabase project `jfxvzzegmbqavrrrkmgq` (Singapore). Cách thử nghiệm an toàn xem mục 8.

---

## 1. Lý do nâng cấp

### 1.1 Hai vấn đề người dùng gặp

| # | Vấn đề | Nguyên nhân gốc (đọc từ source) |
|---|---|---|
| 1 | **Chậm khi dữ liệu nhiều lên** | Mỗi thao tác đi qua `google.script.run`, tốn sẵn 1–2 giây chỉ để khởi động. `Repo.all('Tasks')` đọc **cả sheet Tasks (41 cột × N dòng)** rồi lọc trong bộ nhớ. Đã phải chồng thêm 3 lớp cache tự viết (memo theo request, snapshot nén gzip chia mảnh 90KB trong CacheService, TextFinder cho StatusLog/History). Khi có người ghi thì cache bị xóa và người tiếp theo lại đọc toàn sheet. `LockService.getScriptLock()` khóa **toàn bộ** hệ thống mỗi lần ghi nên mọi người phải xếp hàng. Phải lưu trữ task cũ sang file khác (`ArchiveService`) để giữ tốc độ. |
| 2 | **Lỗi khi trình duyệt đăng nhập từ 2 tài khoản Google trở lên** | Đây là lỗi đã biết của Apps Script Web App: trang chạy trong iframe `googleusercontent.com`, và `google.script.run` dựa vào cookie của tài khoản Google **mặc định** (`/u/0`). Khi trình duyệt có nhiều tài khoản thì lời gọi bị lỗi phân quyền, hoặc trả "server error". Source không sửa được lỗi này vì nó nằm ở hạ tầng của Google. |

Cả hai đều là **giới hạn của nền tảng** (Sheet không phải CSDL, Apps Script không phải web server). Tối ưu thêm trong Apps Script không giải quyết tận gốc.

### 1.2 Mục tiêu

- Web tĩnh (SPA) **build trên GitHub, host miễn phí**, không thuê tên miền.
- Dữ liệu nằm trong **CSDL quan hệ thật (PostgreSQL trên Supabase)**, có index, có transaction, có phân quyền theo dòng.
- **Kế thừa 100% nghiệp vụ đã chốt**: 9 trạng thái, bảng Transitions, 2 đường duyệt (Lead duyệt / BA tự duyệt), vòng sửa lỗi, chỉ Lead được xác nhận hoàn thành, đo giờ làm việc, cảnh báo ngưỡng DEV 3 ngày / BA 1 ngày, thông báo email + Telegram, góp ý/báo lỗi, xuất báo cáo.
- Không phụ thuộc tài khoản Google của người dùng: hết lỗi nhiều tài khoản.
- **Chi phí: 0 đồng/tháng** ở quy mô team (~10–20 người, ~5.000–20.000 task).

### 1.3 Chỉ tiêu hiệu năng (so với hiện tại)

| Thao tác | Apps Script hiện tại | Mục tiêu bản mới |
|---|---|---|
| Mở app lần đầu | 3–6 s | < 1,5 s (file tĩnh từ CDN) |
| Mở danh sách / Board (5.000 task) | 2–5 s, chậm hơn khi cache bị xóa | < 0,5 s (phân trang, index) |
| Chuyển trạng thái / lưu task | 1,5–3 s, xếp hàng khi nhiều người | < 0,3 s, không khóa toàn hệ thống |
| Thấy thay đổi của người khác | Phải tải lại | Tự cập nhật (Realtime) |

---

## 2. Lựa chọn công nghệ

### 2.1 CSDL: đề xuất **Supabase** (không chọn Firebase)

| Tiêu chí | Supabase (PostgreSQL) | Firebase (Firestore) |
|---|---|---|
| Kiểu dữ liệu | **Quan hệ**: task ↔ status_log ↔ comments ↔ history, đúng như thiết kế sheet hiện tại | NoSQL dạng document, phải phi chuẩn hóa, báo cáo khó |
| Báo cáo thời gian (trung bình, **trung vị**, group by DEV/BA/tháng) | Viết bằng SQL (`percentile_cont`, `GROUP BY`) | Phải kéo dữ liệu về client để tính, hoặc duy trì bảng tổng hợp riêng |
| Phân quyền 3 vai trò | **Row Level Security** trên từng bảng | Security Rules, khó với các điều kiện phức tạp |
| Chuyển trạng thái an toàn khi 2 người bấm cùng lúc | Hàm SQL trong 1 transaction, khóa **đúng 1 dòng** + cột `version` | Transaction Firestore, nhưng logic phải đặt ở Cloud Functions |
| Đăng nhập email + OTP 6 số (đã chốt) | **Có sẵn** (`signInWithOtp`) | Chỉ có magic link, OTP phải tự làm |
| Hàm server (Telegram, email, cron) | Edge Functions + `pg_cron` có trong gói miễn phí | Cloud Functions **bắt buộc gói Blaze** (gắn thẻ thanh toán) |
| Realtime | Có | Có |
| Gói miễn phí | 500 MB DB, 1 GB file, 50.000 người dùng/tháng | 1 GB, 50k đọc/ngày |

**Kết luận:** Supabase hợp với dữ liệu và nghiệp vụ hiện có, gần như ánh xạ 1-1 từ các sheet sang bảng.

**Lưu ý gói miễn phí Supabase** (kiểm tra lại khi triển khai):
- Project bị **tạm dừng nếu 7 ngày không có truy cập**. Team dùng hằng ngày nên ít khi xảy ra; vẫn thêm 1 job GitHub Actions gọi API mỗi ngày để giữ project hoạt động.
- Gói Free **không có bản sao lưu tải về được**, nên tự sao lưu bằng GitHub Actions (mục 8).
- Email có sẵn của Supabase chỉ gửi vài email/giờ, nên **bắt buộc cấu hình SMTP riêng** (mục 2.3).

### 2.2 Frontend và nơi chạy web

- **Vue 3 + Vite + TypeScript**, viết mới các component `.vue` theo giao diện mới (mục 2.5). Chỉ **giữ nghiệp vụ, luồng màn hình và thuật ngữ tiếng Việt** của bản cũ; phần trình bày làm lại hoàn toàn.
- Thư viện:
  - `@supabase/supabase-js`;
  - `vue-router` (đường dẫn đẹp `/task/DTP-0001`; Cloudflare Pages hỗ trợ SPA fallback);
  - `Pinia` (trạng thái dùng chung), `@tanstack/vue-query` (cache dữ liệu, tự làm mới, thay `viewCache` cũ);
  - **Tailwind CSS + shadcn-vue** (bộ component dựng trên Reka UI, có sẵn hỗ trợ bàn phím và trình đọc màn hình, tùy biến được hoàn toàn);
  - `Chart.js` (dashboard), `SheetJS/xlsx` (xuất Excel ngay trên trình duyệt), `vue-draggable-plus` (kéo thả Board).
- **Đã chốt:** code trong **repo GitHub riêng tư**; mỗi lần push, Cloudflare Pages tự build và deploy.
  - Địa chỉ miễn phí **`yeucauhisdongthap.pages.dev`** (đã chốt), có HTTPS, CDN nhanh tại VN, không giới hạn băng thông.
  - Nhánh `main` lên production; nhánh khác tự có link xem trước (preview) để xem giao diện trước khi đưa lên. Preview dùng chung CSDL production, nên chỉ dùng để xem, không thao tác thử trên dữ liệu thật.

### 2.3 Gửi email và thông báo

| Loại | Kênh | Cách làm |
|---|---|---|
| OTP đăng nhập, lời mời, đặt lại mật khẩu | Email | Supabase Auth dùng **SMTP Gmail `hohuunhandt@gmail.com`** (đã chốt; App Password, khoảng 500 người nhận/ngày, nhiều hơn mức 100/ngày của Apps Script hiện tại) |
| Digest 8h sáng, cảnh báo ngưỡng | Email | Edge Function gửi qua cùng SMTP |
| Thông báo tức thời | **Telegram** | Edge Function gọi Bot API; dùng **webhook** thay cho cơ chế `poll()` hiện tại |
| Zalo | Để sau | Giữ thiết kế adapter như cũ |

### 2.4 Kiến trúc mới

```
┌─────────── Trình duyệt (SPA Vue 3, file tĩnh trên Cloudflare Pages) ──────────────────┐
│ Login (OTP/mật khẩu/Google) · Home · List · Board · Detail · Lead Queue · Dashboard · │
│ Time Report ·                                                                         │
│ Admin · Members · Settings · Feedback · Help                                          │
└──────┬───────────────────────┬────────────────────────┬────────────────────────────────┘
       │ đọc: REST (PostgREST)  │ ghi nghiệp vụ: RPC SQL  │ Realtime (websocket)
┌──────▼───────────────────────▼────────────────────────▼────────────────────────────────┐
│ Supabase                                                                                │
│  Auth (email OTP)   PostgreSQL + RLS + hàm SQL   Storage (file đính kèm, bucket riêng tư) │
│  Edge Functions: invite-user · notify-dispatch · telegram-webhook · daily-digest ·       │
│                  threshold-check                                                        │
│  pg_cron: mỗi phút gửi hàng đợi thông báo · mỗi giờ kiểm tra ngưỡng · 8h digest          │
└──────────────────────────┬──────────────────────────────────────────────────────────────┘
                           │ SMTP Gmail · Telegram Bot API
GitHub Actions: build + deploy web · sao lưu DB hằng đêm · ping giữ project hoạt động
```

**Nguyên tắc đặt logic:**
- **Đọc** (danh sách, board, chi tiết, danh mục): client gọi thẳng bảng/view qua `supabase-js`. RLS lọc theo vai trò, nên server chỉ trả về đúng dòng người dùng được xem.
- **Ghi có nghiệp vụ** (tạo/sửa task, chuyển trạng thái, xác nhận hàng loạt, bình luận): **hàm SQL `SECURITY DEFINER`** chạy trong 1 transaction và trả kết quả trong 1 lần gọi. Thay cho `Repo.withLock` + `WorkflowService`.
- **Việc cần gọi ra ngoài** (gửi email, Telegram, mời thành viên bằng quyền admin): Edge Function (Deno/TypeScript), giữ khóa `service_role` trong secrets, không đưa lên client.

### 2.5 Thiết kế lại toàn bộ giao diện (đã chốt)

**Nguyên tắc:**
- Giữ **nghiệp vụ và tên gọi** quen thuộc (trạng thái, nút "Gửi Team Lead duyệt", "Nhận fix"…), làm mới toàn bộ bố cục và hình thức.
- **Việc của tôi lên đầu:** mở app là thấy ngay việc mình phải làm (theo vai trò), không phải đi tìm.
- **Ít bấm, ít chờ:** mở chi tiết task dạng **ngăn kéo bên phải** (không rời danh sách/board), sửa trực tiếp từng trường, phím tắt.
- Dùng tốt trên **điện thoại** (BA test tại đơn vị), hỗ trợ **chế độ tối**.
- Một **bộ thiết kế (design system)** thống nhất: màu theo 9 trạng thái hiện có, cỡ chữ, khoảng cách, component dùng chung.

**Tông màu (đã chốt): xanh nước biển theo logo VNPT.**
- Màu chính khoảng `#0072BC`. Mã chính xác sẽ lấy từ file logo VNPT chính thức ở Tuần 1, sau đó sinh dải 10 sắc độ (50–950) cho nút, liên kết, thanh bên, trạng thái được chọn.
- Nền trắng và xám lạnh, chữ xám đậm; chế độ tối dùng nền xanh than.
- Màu 9 trạng thái được tinh chỉnh để hợp tông xanh nhưng vẫn phân biệt rõ (đỏ = trả lỗi/quá hạn, xanh lá = đạt/hoàn thành, vàng = chờ duyệt).
- Kiểm tra độ tương phản chữ/nền đạt chuẩn WCAG AA.
- Logo VNPT chỉ đặt ở trang đăng nhập và thanh bên nếu đơn vị cho phép; giao diện ghi tên app "Quản lý yêu cầu HIS – Đồng Tháp".

**Bố cục:** thanh bên trái (thu gọn được) · thanh trên có ô tìm kiếm toàn cục và **bảng lệnh Ctrl+K** (gõ `DTP-0123` để mở task, gõ tên lệnh để chuyển trang) · chuông thông báo trong app · ảnh đại diện và menu cá nhân.

| Màn hình | Thay đổi so với bản cũ |
|---|---|
| Đăng nhập | Một trang, 3 cách: OTP email, mật khẩu, nút "Đăng nhập bằng Google" (mục 2.6) |
| Trang chủ "Việc của tôi" | Thẻ đếm theo vai trò (Chờ tôi duyệt, Chờ tôi test, Việc mới giao, Bị trả lỗi, Quá hạn); danh sách việc ưu tiên; hoạt động gần đây của team |
| Danh sách | Bảng dày thông tin, chọn cột hiển thị, lọc dạng "chip", **lưu bộ lọc** (bảng `filters` đã có), chọn nhiều dòng để thao tác hàng loạt |
| Board Kanban | Kéo thả theo đúng bảng Transitions (cột không hợp lệ bị làm mờ khi kéo); swimlane theo DEV/BA/đơn vị; giới hạn WIP; tự cập nhật realtime |
| Chi tiết task | Ngăn kéo bên phải hoặc trang riêng; cột trái: nội dung, bình luận (nhắc tên @), lịch sử; cột phải: thuộc tính, nút chuyển trạng thái, **timeline thời gian theo bước** |
| Tạo/sửa task | Form theo mẫu "Tình huống phát sinh / Mong muốn"; dán ảnh Ctrl+V, kéo thả file; gợi ý "mẫu này đã từng sửa" ngay khi gõ tiêu đề |
| Hàng chờ Team Lead | 3 tab như cũ, duyệt nhanh trong hộp thoại, xác nhận hàng loạt |
| Dashboard, Báo cáo thời gian | Biểu đồ mới, lọc tháng/đơn vị/loại, xuất Excel |
| Thành viên, Admin, Cài đặt của tôi, Góp ý, Hướng dẫn | Giao diện mới; Cài đặt thêm phần **Bảo mật** (mật khẩu, liên kết Google, phiên đăng nhập) |

**Cách làm:**
1. **Bản mẫu (prototype) bấm thử được** cho các màn hình chính, dùng dữ liệu giả. Bạn duyệt trước khi lập trình thật.
2. Chốt design system (màu, chữ, component).
3. Lập trình theo bản mẫu đã duyệt.

### 2.6 Đăng nhập: 3 cách, chỉ người được mời (đã chốt)

| Cách | Cơ chế Supabase | Ghi chú |
|---|---|---|
| **OTP 6 số qua email** (giữ như cũ) | `signInWithOtp({ shouldCreateUser: false })` | Mặc định cho người chưa đặt mật khẩu |
| **Email + mật khẩu** | `signInWithPassword` | Mật khẩu tối thiểu 8 ký tự, có chữ và số; Supabase lưu băm (bcrypt), Team Lead không xem được |
| **Đăng nhập bằng Google** | OAuth provider Google | Tạo 1 OAuth Client miễn phí trên Google Cloud Console; chỉ xin quyền `email`, `profile` (không cần Google duyệt ứng dụng) |

**Chỉ người được mời mới vào được (giữ nguyên nguyên tắc cũ):**
- **Tắt đăng ký tự do** trên Supabase Auth. Tài khoản chỉ được tạo khi Team Lead mời (Edge Function `invite-user`).
- Đăng nhập Google bằng một Gmail **trùng với email được mời** thì Supabase tự gắn vào đúng tài khoản đó. Gmail lạ bị từ chối, thêm một lớp chặn bằng Auth Hook "trước khi tạo user".
- Tài khoản bị khóa thì cả 3 cách đều không vào được, mọi phiên bị hủy ngay.

**Luồng nhận lời mời:**
```
Email mời → bấm link → trang "Kích hoạt tài khoản": xác nhận tên
   → chọn 1 trong 3: Đặt mật khẩu ngay · Liên kết Google · Bỏ qua (dùng OTP)
   → vào app, chọn kênh thông báo
```

**Bên trong app, trang "Cài đặt của tôi → Bảo mật":**
- **Đặt mật khẩu** (người chưa có, ví dụ trước giờ dùng OTP/Google): đã đăng nhập thì đặt thẳng.
- **Đổi mật khẩu**: nhập mật khẩu hiện tại + mật khẩu mới.
- **Liên kết / hủy liên kết Google** (`linkIdentity` / `unlinkIdentity`); không cho hủy cách đăng nhập cuối cùng còn lại.
- **Đăng xuất mọi thiết bị** (giữ như cũ).

**Quên mật khẩu (ở trang đăng nhập):** "Quên mật khẩu?" → nhập email → nhận link đặt lại (hết hạn sau 1 giờ) → trang đặt mật khẩu mới → đăng nhập. Email lạ vẫn nhận thông báo chung, không lộ ai là thành viên. Người dùng cũng luôn có thể vào bằng OTP rồi đặt lại mật khẩu bên trong.

**Team Lead** (trang Thành viên) thấy mỗi người đang dùng cách đăng nhập nào và lần đăng nhập gần nhất; có nút "Gửi email đặt lại mật khẩu" cho thành viên. Lead **không** đặt hộ hay xem mật khẩu.

---

## 3. Kế thừa chức năng: ánh xạ từ source cũ sang bản mới

| Source cũ | Chức năng | Bản mới | Mức thay đổi |
|---|---|---|---|
| `Auth.gs` | OTP 6 số, phiên 7 ngày, đăng xuất mọi thiết bị, giới hạn 5 lần/giờ | Supabase Auth: OTP + **mật khẩu + Google** (mục 2.6); thời hạn phiên, giới hạn tần suất đặt trong Dashboard; đăng xuất mọi nơi = `signOut({scope:'global'})` | Viết lại, thêm 2 cách đăng nhập |
| `UserService.gs` | Mời, gửi lại, thu hồi, đổi vai trò, khóa/mở, quyền tự duyệt, cài đặt cá nhân | Bảng `profiles` + Edge Function `invite-user`; khóa = `status=LOCKED` + ban user trong Auth (hủy mọi phiên ngay) | Chuyển logic |
| `TaskService.gs` | Tạo/sửa/xóa nháp, sinh mã `DTP-xxxx`, quyền xem/sửa, lọc/tìm kiếm, upload | `sequence` sinh mã; RLS thay `canView`; hàm SQL `task_save()`; tìm kiếm toàn văn tiếng Việt bằng `unaccent` + index trigram | Chuyển logic |
| `WorkflowService.gs` | 12 bước chuyển, `version` chống ghi đè, StatusLog, cộng giờ theo bucket, SLA, task con, xác nhận hàng loạt | Hàm SQL `task_transition()` / `task_transition_bulk()`; bảng `transitions` giữ nguyên dữ liệu seed | Chuyển 1-1 sang PL/pgSQL |
| `WorkTime.gs` | Giờ hành chính, ngày làm việc, ngày lễ, `addWorkDays` | Hàm SQL `work_hours(from,to)` và `add_work_days()` đọc `config` + `holidays`; bản TypeScript dùng cho client và test | Chuyển 1-1 |
| `ReportService.gs` | Dashboard, báo cáo thời gian DEV/BA (TB, trung vị, tỷ lệ đạt lần đầu…) | View/hàm SQL `report_dashboard()`, `report_time()` | Viết lại bằng SQL (nhanh hơn) |
| `NotifyService.gs` | Hàng đợi, sự kiện theo người, digest, ngưỡng, nhắc 1 lần | Trigger DB ghi `notify_queue` khi có `status_log`/comment; `pg_cron` + Edge Functions gửi | Chuyển logic |
| `TelegramService.gs` | Lưu token bot, liên kết chat_id, gửi thử, hủy liên kết | Edge Function `telegram-webhook` + secrets | Chuyển logic, đổi poll → webhook |
| `Mailer.gs` | Mẫu email OTP, mời | Mẫu email trong Supabase Auth + mẫu HTML trong Edge Function | Chép lại mẫu |
| `ExportService.gs` | Xuất Excel/PDF danh sách và báo cáo tháng | Xuất ngay trên trình duyệt bằng SheetJS; PDF bằng chức năng in của trình duyệt | Viết lại phía client |
| `FeedbackService.gs` | Góp ý/báo lỗi UAT | Bảng `feedback` + RLS | Chuyển logic |
| `AdminService.gs` | Units, Templates, Holidays, Config | Trang Admin ghi thẳng bảng (RLS chỉ cho LEAD) | Chuyển logic |
| `OpsService.gs` | Backup Sheet hằng đêm, giám sát lỗi | GitHub Actions `pg_dump` hằng đêm; bảng `app_logs` + email báo Lead khi lỗi lặp lại | Thay thế |
| `ArchiveService.gs` | Chuyển task cũ sang file khác để giữ tốc độ | **Bỏ**: Postgres xử lý hàng trăm nghìn dòng; chỉ giữ chức năng dọn `notify_queue`/`app_logs` cũ bằng `pg_cron` | Bỏ |
| `Repo.gs` (cache, snapshot, lock) | Lớp truy cập Sheet | **Bỏ** hoàn toàn | Bỏ |
| `Setup.gs`, menu Sheet, `onEdit` | Tạo sheet, menu quản trị | File migration SQL (`supabase/migrations`) + seed | Thay thế |
| `Migration.gs` | Chuyển task còn mở từ file Excel cũ (rà soát Y/N, chuẩn hóa đơn vị/người/ngày, quy đổi trạng thái, tách ghi chú thành comment) | Chuyển nguyên logic sang script Node `migrate-from-excel.ts`, đọc thẳng file `.xlsx` (mục 7) | Chuyển logic |
| `LoadTest.gs` | Sinh dữ liệu thử 5.000 task, đo tốc độ | Script `seed-loadtest.ts` sinh 5.000–20.000 task giả lập (thay cho 5.000 dòng test trong Sheet); chạy trên project trước go-live rồi xóa sạch, sau go-live chỉ chạy trên Supabase cục bộ | Chuyển logic |
| `App.js.html`, `Styles.html` | Toàn bộ giao diện Vue | **Thiết kế lại hoàn toàn** (mục 2.5); chỉ tham khảo nghiệp vụ và văn bản từ bản cũ | Viết mới |
| `tests/*.js` | Test nghiệp vụ, workflow, tuần 4–6 | Chuyển sang **Vitest** (logic TS) + test SQL cho hàm workflow/RLS | Chuyển |

**Những gì giữ nguyên tuyệt đối:** 9 trạng thái (màu có thể tinh chỉnh theo giao diện mới), 12 bước chuyển, danh sách 25 đơn vị và bí danh, loại task, phân hệ, ưu tiên, SLA, ngưỡng, sự kiện thông báo, bảng phân quyền (mục 6 kế hoạch cũ), mã task `DTP-xxxx` (giữ nguyên số đã cấp).

---

## 4. Thiết kế CSDL (PostgreSQL)

Mỗi sheet thành một bảng. Tên cột giữ như cũ để chuyển dữ liệu dễ và đối chiếu được.

| Bảng | Từ sheet | Thay đổi chính |
|---|---|---|
| `profiles` | Users | `id uuid` = `auth.users.id`; `email`, `name`, `avatar_url`, `role` (enum LEAD/BA/DEV), `status`, `can_self_approve bool`, cài đặt thông báo, `telegram_chat_id`, `theme` (sáng/tối). Mật khẩu và liên kết Google nằm trong `auth.users` / `auth.identities` của Supabase, không lưu ở bảng app |
| `notifications` | (mới) | Thông báo trong app (chuông): `user_id`, `task_id`, `event`, `read_at` |
| `invites` | Invites | Giữ để theo dõi lời mời, gửi lại, thu hồi, hết hạn |
| ~~Sessions~~ | Sessions | **Bỏ**: Supabase Auth quản lý phiên |
| `tasks` | Tasks | `id text PK` (`DTP-0001`), `unit_codes text[]`, `labels text[]`, ngày giờ là `timestamptz`, `due_date date`, `version int`, `is_deleted bool`, `search tsvector` |
| `status_log` | StatusLog | FK `task_id`, index `(task_id, at)` |
| `comments` | Comments | FK, index `(task_id, created_at)` |
| `history` | History | FK, index `(task_id, at)` |
| `attachments` | Attachments | `storage_path` (Supabase Storage) thay `drive_file_id`; vẫn hỗ trợ link ngoài cho file cũ |
| `notify_queue` | NotifyQueue | Giữ nguyên cấu trúc, thêm index `sent_at IS NULL` |
| `units`, `templates`, `statuses`, `transitions`, `holidays`, `sprints`, `filters`, `config`, `feedback` | Cùng tên | Giữ nguyên |
| `app_logs` | Logs | Đổi tên |

**Index chính:** `tasks(status)`, `tasks(assignee)`, `tasks(reporter)`, `tasks(updated_at desc)`, GIN trên `unit_codes` và `search`.

**RLS (thay `canView` / `canEdit`):**
- LEAD: thấy mọi task trừ Nháp của người khác.
- BA: thấy task từ TODO trở đi, cộng task mình tạo hoặc mình là tester.
- DEV: thấy task từ TODO trở đi, cộng Bug nội bộ mình tạo.
- Không ai `UPDATE` thẳng bảng `tasks`/`status_log`. Mọi thay đổi đi qua hàm SQL (có kiểm tra quyền và ghi `history`).
- Người dùng `LOCKED` hoặc chưa ACTIVE: mọi policy trả rỗng.

**File đính kèm:** bucket `attachments` **riêng tư**, đường dẫn `task_id/uuid-tênfile`, xem bằng signed URL có hạn. Ảnh được **nén ngay trên trình duyệt** (cạnh dài tối đa 1600 px, WebP) trước khi tải lên, để 1 GB miễn phí đủ dùng lâu. Giữ nguyên quy định che thông tin bệnh nhân.

---

## 5. Hiệu năng: cách bản mới nhanh hơn

1. **File giao diện tĩnh qua CDN**, có cache trình duyệt; không còn bước `doGet` dựng trang.
2. **Danh sách phân trang trên server** (50 dòng/trang), chỉ lấy các cột cần hiển thị, lọc và sắp xếp bằng index.
3. **Board** chỉ tải task chưa DONE, cộng DONE trong 14 ngày gần nhất (cấu hình được).
4. **Chi tiết task:** 1 lần gọi RPC trả về task, comments, history, status_log, attachments.
5. **Ghi:** khóa đúng 1 dòng (`SELECT … FOR UPDATE`) thay vì khóa toàn hệ thống; kiểm tra `version` để báo xung đột như cũ.
6. **Realtime:** board và danh sách tự cập nhật khi người khác chuyển trạng thái, nên giảm thao tác tải lại và giảm xung đột.
7. **Optimistic UI** + `vue-query` (hiện dữ liệu lần trước ngay, rồi cập nhật ngầm).
8. **Đo kiểm:** sinh 20.000 task giả lập (gấp 4 mục tiêu cũ) để đo trước go-live.

---

## 6. Bảo mật

- Khóa `anon` đặt trong biến môi trường lúc build (công khai theo thiết kế của Supabase). Khóa `service_role`, token Telegram và mật khẩu SMTP **chỉ nằm trong Supabase secrets / GitHub Secrets**.
- Chỉ người được mời mới đăng nhập được, bằng cả 3 cách (tắt đăng ký tự do + Auth Hook chặn Gmail lạ). Email lạ vẫn nhận thông báo chung như hiện tại, không lộ ai là thành viên.
- Giới hạn tần suất OTP, gửi email đặt lại mật khẩu và số lần nhập sai: cấu hình trong Supabase Auth. Bật kiểm tra mật khẩu đã bị lộ (leaked password protection) nếu gói Free hỗ trợ.
- Google OAuth chỉ cho phép quay về đúng `https://yeucauhisdongthap.pages.dev` (Redirect URL whitelist), cộng `localhost` cho máy phát triển.
- Mọi thay đổi ghi `history` / `status_log`, không xóa cứng (giữ `is_deleted`).
- Webhook Telegram kiểm tra `secret_token`.
- Region Supabase: **Singapore** (gần VN nhất).

---

## 7. Dữ liệu: dữ liệu test và chuyển dữ liệu thật

Bản Apps Script hiện chỉ có **~5.000 dòng dữ liệu test tải** (sinh bởi `LoadTest.gs`), nên **không chuyển task từ Sheet**. Cách làm:

**7.1 Dữ liệu test cho bản mới**
- Script `seed-loadtest.ts` sinh dữ liệu giả lập theo đúng logic `LoadTest.gs`: task đi qua đủ các nhánh workflow, có `status_log`, comment, history, giờ làm việc hợp lệ.
- **Trước go-live** (project còn trống): chạy thẳng trên project với 5.000 task (như bản cũ) và 20.000 task (đo chỉ tiêu mục 1.3). Mọi dòng test được đánh dấu (`legacy_ref = 'LOADTEST'`, email `@test.local`).
- **Ngay trước go-live:** script `reset-before-golive.ts` xóa sạch dữ liệu test (task, nhật ký, file, tài khoản `@test.local`), chỉ giữ danh mục và cấu hình; báo cáo số dòng còn lại = 0. **Sau go-live không chạy dữ liệu test trên production.**

**7.2 Danh mục và cấu hình:** chép từ Sheet sang (Units kèm bí danh, Templates, Holidays, Config đã chỉnh), hoặc dùng seed mặc định nếu Sheet chưa chỉnh gì.

**7.3 Thành viên:** Team Lead mời lại trên app mới (chỉ ~10–20 người). Không chuyển phiên hay OTP cũ.

**7.4 Task thật từ file Excel cũ** (`Xử lý lỗi phiếu in, báo cáo OS DTP.xlsx`, kế thừa mục 7.1 kế hoạch cũ: chỉ chuyển task còn mở, ~283 ứng viên):
1. Script `migrate-from-excel.ts` đọc thẳng file `.xlsx`, chuyển nguyên logic `Migration.gs`: gộp dòng trùng, chuẩn hóa đơn vị theo bí danh, chuẩn hóa ngày, quy đổi trạng thái, tách ghi chú `dd/MM/yyyy: …` thành comment, ghi `legacy_ref`.
2. **Rà soát:** script xuất file `RaSoat_Migration.xlsx` có cột "Chuyển? (Y/N)" (dưới 6 tháng mặc định Y, trên 6 tháng mặc định N). BA đánh dấu, bạn chốt.
3. Chạy thử (dry-run: chỉ xuất báo cáo, không ghi) → chạy thử thật rồi xóa → báo cáo đối soát → chạy chính thức ngay sau khi dọn dữ liệu test, trước go-live (sau khi đã mời đủ thành viên, để ánh xạ tên → tài khoản).
4. Bước tùy chọn: nạp danh sách mẫu phiếu/RPT code từ các task đã hoàn thành vào `templates`.

> Nếu trên Sheet Apps Script có lẫn dữ liệu thật (task tạo tay khi UAT) cần giữ, báo lại để thêm script chuyển riêng phần đó.

---

## 8. Vận hành

| Việc | Cách làm |
|---|---|
| Môi trường | **Một project Supabase production** (`jfxvzzegmbqavrrrkmgq`). Trước go-live: phát triển và chạy dữ liệu test thẳng trên đó, dọn sạch trước go-live. Sau go-live: migration chạy thử trên Supabase cục bộ (`npx supabase start`, cần Docker Desktop), sao lưu, rồi mới `db push`. Nhánh `main` deploy production; nhánh khác có link Preview chỉ để xem giao diện |
| Thay đổi CSDL | File migration trong `supabase/migrations`, áp dụng bằng Supabase CLI; không sửa tay trên production |
| Sao lưu | GitHub Actions 23h mỗi ngày: `pg_dump` → mã hóa → lưu artifact/branch riêng tư (giữ 30 bản, như `BACKUP_KEEP` cũ). File đính kèm sao lưu hằng tuần |
| Giữ project hoạt động | GitHub Actions gọi API mỗi ngày |
| Giám sát | `app_logs` + Edge Function gửi email cho Lead khi lỗi lặp lại (kế thừa `OpsService.monitor`); xem log trên Supabase Dashboard |
| Theo dõi hạn mức | Trang Admin hiện dung lượng DB, Storage, số email đã gửi trong ngày |

**Cấu trúc repo đề xuất:**
```
/web                 Vue 3 + Vite + TS + Tailwind + shadcn-vue
  src/api/           supabase client, các hàm gọi (thay google.script.run)
  src/components/ui/ component của design system
  src/views/         Login, AcceptInvite, ResetPassword, Home, TaskList, TaskDetail, TaskForm,
                     Board, LeadQueue, Dashboard, TimeReport, Admin, Members, Settings
                     (gồm Bảo mật), Feedback, Help
  src/lib/worktime.ts, workflow.ts (dùng chung cho UI và test)
/supabase
  migrations/        schema, RLS, hàm SQL, seed danh mục
  functions/         invite-user, before-user-created (hook), notify-dispatch,
                     telegram-webhook, daily-digest, threshold-check
/scripts             migrate-from-excel.ts, seed-loadtest.ts, backup
/tests               Vitest + test SQL
/.github/workflows   deploy.yml, backup.yml, keepalive.yml
/src, /tests         bản Apps Script cũ, giữ nguyên chỗ để clasp (.clasp.json rootDir=src) vẫn chạy; chỉ tham chiếu
```

---

## 9. Lộ trình (1 người phát triển với AI hỗ trợ, khoảng 6 tuần)

| Tuần | Công việc | Kết quả bàn giao |
|---|---|---|
| **0** (2–3 ngày) | Tạo repo GitHub riêng tư, 1 project Supabase production (Singapore), kết nối Cloudflare Pages; App Password Gmail + SMTP; OAuth Client Google; khởi tạo Vite + Tailwind + shadcn-vue; **kiểm tra mạng bệnh viện truy cập được `*.pages.dev` / `*.supabase.co`** | URL web chạy được, CI xanh, gửi được email thử |
| **1** | **Thiết kế giao diện:** design system + bản mẫu bấm thử được (Đăng nhập, Việc của tôi, Danh sách, Board, Chi tiết task, Form, Hàng chờ Lead, Dashboard, Cài đặt) với dữ liệu giả. Song song: schema + index + RLS + seed danh mục, hàm `work_hours`/`add_work_days` | **Bạn duyệt bản mẫu giao diện**; CSDL dựng xong trên Supabase |
| **2** | Đăng nhập 3 cách (OTP, mật khẩu, Google) + Auth Hook chặn Gmail lạ; mời / kích hoạt tài khoản; quên mật khẩu; trang Bảo mật (đặt / đổi mật khẩu, liên kết Google, đăng xuất mọi nơi); Thành viên; Cài đặt; khung app (thanh bên, Ctrl+K, chuông) | Mời được thành viên, đăng nhập được bằng cả 3 cách, **trình duyệt nhiều tài khoản Google vẫn chạy** |
| **3** | Danh sách (phân trang, lọc chip, lưu bộ lọc, tìm kiếm), Form tạo/sửa, Chi tiết task (ngăn kéo), đính kèm (dán Ctrl+V, nén ảnh), bình luận @, lịch sử; `seed-loadtest.ts` | Tạo và tra cứu task trên 5.000 task test |
| **4** | Hàm `task_transition` (12 bước, quyền, version, SLA, task con, bucket giờ), xác nhận hàng loạt; Board Kanban + Realtime; Hàng chờ Team Lead; timeline thời gian; Trang chủ "Việc của tôi"; test workflow/RLS | Chạy hết vòng đời task, nhiều người thao tác đồng thời |
| **5** | Dashboard + báo cáo thời gian DEV/BA (SQL); xuất Excel; Admin; Góp ý; thông báo (hàng đợi, chuông trong app, Telegram webhook, digest 8h, cảnh báo ngưỡng bằng `pg_cron`); backup + keepalive; đo hiệu năng với 20.000 task | Đủ chức năng như bản Apps Script |
| **6** | `migrate-from-excel.ts` + rà soát với BA; UAT 2–3 người mỗi vai trò trên giao diện mới; sửa lỗi; trang Hướng dẫn mới; chuyển task Excel lên production; go-live | Go-live, khóa bản Apps Script và file Excel |

**Điều kiện go-live:** tất cả test workflow/RLS/đăng nhập qua; đạt chỉ tiêu hiệu năng mục 1.3 với 20.000 task; đối soát task chuyển từ Excel khớp; UAT không còn lỗi mức chặn.

---

## 10. Rủi ro và cách giảm

| Rủi ro | Giảm thiểu |
|---|---|
| Project Supabase Free bị tạm dừng sau 7 ngày không dùng | Job keepalive hằng ngày; nếu bị dừng thì bật lại bằng 1 nút trên Dashboard |
| Gói Free không có backup tải về | Tự `pg_dump` hằng đêm bằng GitHub Actions |
| Vượt 1 GB file đính kèm | Nén ảnh khi tải lên; Admin hiện dung lượng; nếu cần thì nâng gói hoặc chuyển file cũ sang lưu trữ khác |
| Email OTP vào Spam / Gmail chặn SMTP | Dùng App Password của tài khoản Lead; mẫu email đơn giản; hướng dẫn người dùng đánh dấu "Không phải spam"; dự phòng: nhận OTP qua Telegram cho người đã liên kết |
| Mạng bệnh viện chặn `*.supabase.co` hoặc `*.pages.dev` | Kiểm tra ngay **tuần 0** tại 1–2 đơn vị; dự phòng đổi host (GitHub Pages / Netlify) |
| Sai lệch khi chuyển logic workflow/giờ làm việc từ JS sang SQL | Chuyển nguyên test cũ (`workflow-tests`, `week4–6`) sang test mới, so kết quả 2 bản trên cùng dữ liệu |
| Sai lệch dữ liệu khi chuyển task từ Excel | Chạy thử (dry-run) nhiều lần, báo cáo đối soát, giữ file Excel chỉ đọc để tra cứu |
| Không có staging: lỗi migration hoặc thử nghiệm ảnh hưởng thẳng dữ liệu thật sau go-live | Sau go-live: thử migration trên Supabase cục bộ trước; sao lưu ngay trước mỗi lần `db push`; không chạy seed test; Preview chỉ để xem. Nếu cần môi trường thử sau này, tạo lại project thứ 2 (gói Free vẫn cho phép) |
| Còn sót dữ liệu test khi go-live | Dữ liệu test được đánh dấu; script dọn dẹp báo cáo số dòng còn lại; Team Lead kiểm tra trước khi mời thành viên |
| Người dùng đặt mật khẩu yếu, lộ mật khẩu | Chính sách mật khẩu tối thiểu; khuyến khích đăng nhập Google; Team Lead khóa tài khoản là hủy mọi phiên ngay |
| Đăng nhập Google bằng Gmail khác email được mời | Thông báo rõ "Gmail này chưa được mời, hãy dùng email X hoặc nhờ Team Lead đổi email"; Lead sửa email thành viên được |
| Giao diện mới làm người dùng bỡ ngỡ | Duyệt bản mẫu trước khi code; giữ tên gọi và nút bấm quen thuộc; trang Hướng dẫn và UAT trước go-live |
| Thời gian kéo dài do làm lại giao diện | Tuần 1 chỉ làm bản mẫu và chốt sớm; dùng component có sẵn của shadcn-vue thay vì tự viết |
| Phụ thuộc dịch vụ bên thứ ba | Dữ liệu là PostgreSQL chuẩn: `pg_dump` mang sang bất kỳ máy chủ Postgres nào |
| Lộ dữ liệu bệnh nhân trong ảnh | Bucket riêng tư + signed URL; giữ quy định che thông tin |

---

## 11. Quyết định

**Đã chốt (18/12/2026):**

| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Nơi chạy web | **Cloudflare Pages**, repo GitHub **riêng tư** |
| 2 | CSDL | **Supabase**, region Singapore |
| 3 | Email OTP / lời mời / đặt lại mật khẩu / digest | **Gmail `hohuunhandt@gmail.com`** qua SMTP + App Password (đổi từ `hohuunhandt1` ngày 18/12/2026) |
| 4 | Dữ liệu bản Apps Script | Chỉ ~5.000 dòng test tải: **không chuyển**, sinh lại dữ liệu test (dọn sạch trước go-live); task thật lấy từ file Excel (mục 7.4) |
| 5 | Giao diện | **Thiết kế lại toàn bộ**, có bản mẫu để duyệt trước (mục 2.5) |
| 6 | Đăng nhập | **OTP + email/mật khẩu + Google**; tự đặt, đổi, quên mật khẩu; chỉ người được mời (mục 2.6) |

| 7 | Địa chỉ web | **`https://yeucauhisdongthap.pages.dev`** (tên project Cloudflare Pages: `yeucauhisdongthap`; nếu tên đã có người dùng thì báo lại trước khi chọn tên khác) |
| 8 | Tài khoản đứng tên | **Tài khoản của Team Lead** sở hữu repo GitHub, Cloudflare, project Supabase, OAuth Client Google và SMTP Gmail |
| 10 | Môi trường | **Chỉ production**, không staging (project `jfxvzzegmbqavrrrkmgq`); quy tắc thử nghiệm an toàn ở mục 7.1 và 8 |
| 9 | Tông màu | **Xanh nước biển theo logo VNPT** (mục 2.5) |

Mọi điểm đã chốt. Bắt đầu từ **Tuần 0** khi bạn duyệt bản kế hoạch này.
