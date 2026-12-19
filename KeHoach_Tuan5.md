# Kế hoạch chi tiết Tuần 5: đủ chức năng như bản Apps Script (báo cáo, thông báo, quản trị, xuất Excel, góp ý, sao lưu)

**Trạng thái:** đã duyệt (19/12/2026, theo đề xuất mục 5), đang làm trên nhánh `tuan5-baocao-thongbao`, gộp `main` khi bạn thử xong. Số migration dời thành `0016_reports`, `0017_notify`, `0018_admin` (0015 đã dùng cho đính kèm khi test).

**Căn cứ:** `KeHoach_NangCap_Web_Supabase.md` mục 2.3 (email, Telegram), 3 (ánh xạ `ReportService`, `NotifyService`, `TelegramService`, `ExportService`, `FeedbackService`, `AdminService`, `OpsService`), 8 (vận hành), 9 (lộ trình Tuần 5). Bản cũ: `src/ReportService.gs` (Dashboard, báo cáo thời gian), `src/NotifyService.gs` (sự kiện, nhắc ngưỡng / hạn, email 8h), `src/TelegramService.gs`, `src/ExportService.gs`, `src/FeedbackService.gs`, `src/AdminService.gs`, `src/OpsService.gs` (giám sát lỗi), `src/Config.gs` (`NOTIFY_EVENTS`, `FEEDBACK_KINDS`, các khóa cấu hình).

**Điều kiện bắt đầu (đã đủ):**
- Tuần 4 đã lên site chính: 12 bước chuyển trạng thái ghi `status_log` (có số giờ từng chặng), cảnh báo ngưỡng tính trên máy chủ, Realtime.
- CSDL đã có sẵn bảng `notifications` (chuông), `notify_queue` (nhật ký gửi), `feedback`, `app_logs`.
- Hồ sơ người dùng đã có cột cài đặt thông báo; trang Cài đặt → Thông báo đã lưu được các lựa chọn này, nhưng hiện chưa có gì gửi đi.

---

## 1. Mục tiêu và kết quả bàn giao

Cuối Tuần 5, trên `https://yeucauhisdongthap.pages.dev`, mọi chức năng của bản Apps Script đều có ở bản mới:

| # | Chức năng | Người dùng thấy gì |
|---|---|---|
| 1 | **Dashboard** | Thẻ số tổng: đang mở, xong trong tháng, tạo trong tháng, quá hạn, vượt ngưỡng. Biểu đồ task theo trạng thái. Bảng theo DEV, theo BA, theo đơn vị. Danh sách vượt ngưỡng và quá hạn (50 task lâu nhất). Lọc theo đơn vị. DEV chỉ thấy task của mình |
| 2 | **Báo cáo thời gian** (tab trong Dashboard) | Chọn tháng, đơn vị, loại. **DEV:** nhận, xong, đang giữ, thời gian nhận việc / thực hiện / sửa lỗi (trung bình, trung vị, lớn nhất), tỷ lệ đạt ngay lần test đầu, số vòng sửa trung bình, task đang giữ lâu nhất. **BA:** tạo, tự duyệt / gửi Lead, bị trả về (tỷ lệ), thời gian test, thời gian bổ sung, đang chờ test. **Team Lead:** thời gian duyệt, thời gian xác nhận |
| 3 | **Xuất Excel** | Nút ở Danh sách: xuất đúng bộ lọc đang xem (không giới hạn 100 dòng / trang). Nút ở Báo cáo: xuất báo cáo tháng (nhiều sheet). In PDF bằng chức năng in của trình duyệt (trang in gọn) |
| 4 | **Chuông thông báo trong app** | Số chưa đọc trên chuông, danh sách thông báo, bấm mở task, "Đánh dấu đã đọc hết". Có ngay lập tức nhờ Realtime |
| 5 | **Email** | Email tức thời theo sự kiện (người dùng bật / tắt). Email tổng hợp buổi sáng theo giờ từng người chọn: việc chờ mình, vượt ngưỡng, quá hạn. Email nhắc vượt ngưỡng / sắp đến hạn / quá hạn, mỗi mốc chỉ nhắc 1 lần |
| 6 | **Telegram** | Cài đặt → Thông báo → "Kết nối Telegram": bấm link mở bot, bấm Start là xong; "Gửi thử"; "Hủy kết nối". Nhận tin ngay khi có sự kiện |
| 7 | **Quản trị** (Team Lead, trong Cài đặt) | Thêm / sửa / ngừng dùng đơn vị (kèm bí danh). Thêm / xóa ngày lễ (nhập nhanh nhiều ngày). Mẫu phiếu / RPT code. Cấu hình chung lưu thật (giờ làm việc, ngưỡng, SLA, giờ email…). Xem hạn mức: dung lượng CSDL, số email đã gửi hôm nay, lỗi gần đây |
| 8 | **Góp ý / báo lỗi** | Nút "Góp ý" ở thanh bên: chọn Báo lỗi / Góp ý / Hỏi cách dùng, tự kèm trang đang xem và task đang mở. Người gửi xem lại góp ý của mình và câu trả lời. Team Lead có trang danh sách để đổi trạng thái và trả lời (người gửi nhận thông báo) |
| 9 | **Giám sát và dọn dẹp** | Lỗi phía web và máy chủ ghi vào `app_logs`. Mỗi giờ gom lỗi và góp ý mới, email cho Team Lead nếu có. Dọn nhật ký gửi thông báo và log cũ mỗi đêm |
| 10 | **Sao lưu** | Mỗi đêm 23h, GitHub Actions sao lưu toàn bộ CSDL, mã hóa, giữ 30 bản. Có hướng dẫn khôi phục và đã thử khôi phục 1 lần |
| 11 | **Đo tốc độ 20.000 task** | Nạp 20.000 task test, đo mọi trang theo chỉ tiêu mục 1.3 kế hoạch tổng, rồi xóa sạch |

**Ngoài phạm vi (Tuần 6):** chuyển task thật từ file Excel cũ, UAT nhiều người, trang Hướng dẫn, go-live.

---

## 2. Thiết kế phía máy chủ

### 2.1 Nguyên tắc (giữ như Tuần 3–4)

- Hàm ghi dữ liệu là `SECURITY DEFINER`, tự kiểm tra quyền, báo lỗi tiếng Việt qua `_fail`.
- Hàm đọc là `SECURITY INVOKER`: RLS tự giới hạn task người dùng được xem, nên Dashboard / báo cáo không bao giờ lộ task ngoài quyền.
- Mọi tính giờ dùng lại `_wh` / `_work_ctx` của Tuần 4 (đã nhanh và đã kiểm chứng khớp bản cũ).

### 2.2 Báo cáo (migration `0016_reports`)

| Hàm | Làm gì |
|---|---|
| `report_dashboard(q)` | Chép nguyên logic `ReportService.dashboard`: tổng, theo trạng thái, theo DEV / BA / đơn vị, 50 task vượt ngưỡng, 50 task quá hạn. Một lần gọi trả đủ JSON cho cả trang |
| `report_time(q)` | Chép nguyên `ReportService.timeReport`. Đọc `status_log` (đã có `hours` và người giữ từng chặng). Lượt "Đang làm" đầu tiên tính là thời gian thực hiện, các lượt sau tính là sửa lỗi; tỷ lệ đạt lần đầu, số vòng sửa. Thống kê trung bình / trung vị / lớn nhất bằng `percentile_cont` |
| `report_months()` | Danh sách tháng có dữ liệu, cho ô chọn tháng |
| `export_tasks(q)` | Giống `task_search` nhưng không phân trang (tối đa 20.000 dòng), trả thêm tên đơn vị, người, giờ từng chặng, để xuất Excel |

Thêm index cho `status_log (at)` nếu đo thấy cần.

### 2.3 Thông báo (migration `0017_notify`)

**Sinh sự kiện ngay trong CSDL**, không phụ thuộc web:
- Trigger trên `status_log` (mỗi lần chuyển bước) và trên `comments` sinh sự kiện theo đúng bảng `NOTIFY_EVENTS` cũ: chờ duyệt → Team Lead; trả về → BA; giao việc → DEV; chờ test → BA test; chưa OK / Lead trả về → DEV; test OK → Team Lead; hoàn thành → BA, DEV, BA test; bình luận → người tạo, DEV, BA test và người được nhắc `@tên` (chỉ người có quyền xem task).
- Người gây ra sự kiện không nhận thông báo của chính mình; người tắt sự kiện đó trong Cài đặt thì bỏ qua.
- Mỗi sự kiện ghi:
  - 1 dòng `notifications` (chuông, hiện tức thì nhờ Realtime);
  - 1 dòng `notify_queue` cho mỗi kênh người đó bật (EMAIL nếu bật email tức thời, TELEGRAM nếu đã kết nối).
- Chuyển hàng loạt 30 task không gửi 30 email: email / Telegram cho cùng 1 người trong cùng 1 phút được gom thành 1 tin.

**Gửi đi bằng Edge Function `notify-dispatch`:**
- `pg_cron` gọi hàm mỗi phút (qua `pg_net`).
- Hàm lấy các dòng `notify_queue` chưa gửi, gom theo người, gửi email qua SMTP Gmail và Telegram qua Bot API, ghi `sent_at` hoặc `error`; lỗi thì thử lại tối đa 3 lần.
- Khóa nội bộ giữa `pg_cron` và hàm được tự sinh và lưu trong Supabase Vault: không ai phải nhập hay biết khóa này.

**Việc theo giờ (cũng bằng `pg_cron`, gọi cùng hàm với tham số khác):**

| Việc | Khi nào | Nội dung |
|---|---|---|
| Nhắc ngưỡng / hạn | Mỗi giờ, chỉ trong giờ làm việc | Task vượt ngưỡng DEV nhận việc / BA test, sắp đến hạn (`DUE_SOON_DAYS`), quá hạn. Mỗi mốc chỉ nhắc 1 lần (khóa `trạng thái@thời điểm vào bước` như bản cũ). Gom 1 email / 1 tin Telegram cho mỗi người. Theo `NOTIFY_THRESHOLD_EMAIL` |
| Email tổng hợp | Mỗi giờ, gửi cho người có `digest_hour` = giờ hiện tại, chỉ ngày làm việc | Đúng mẫu `digestFor` cũ: việc chờ mình theo nhóm trạng thái, vượt ngưỡng, quá hạn, nút "Mở ứng dụng". Không có gì thì không gửi |
| Giám sát | Mỗi giờ | Gom lỗi `app_logs` và góp ý mới từ lần trước, email Team Lead nếu có (như `OpsService.monitor`) |
| Dọn dẹp | 2h sáng | Xóa `notify_queue` cũ hơn `NOTIFY_KEEP_DAYS` (60), `app_logs` cũ hơn `LOG_KEEP_DAYS`, thông báo đã đọc cũ hơn 90 ngày |

**Email:**
- Gửi từ `hohuunhandt@gmail.com` qua SMTP Gmail, dùng App Password như Supabase Auth đang dùng.
- Edge Function không đọc được mật khẩu đã lưu trong Auth, nên **bạn dán lại App Password vào Secrets của Edge Functions** (mục 4). Tôi không nhìn thấy và không nhập mật khẩu này.
- Gmail giới hạn khoảng 500 người nhận / ngày. Với khoảng 20 người dùng, mỗi người 1 email sáng + vài email nhắc, dư sức. Trang Quản trị hiện số email đã gửi hôm nay.

### 2.4 Telegram (Edge Function `telegram-webhook`)

- Bạn tạo bot với @BotFather (1 phút), dán token vào Secrets của Supabase (mục 4). Tôi không nhìn thấy token.
- Người dùng bấm "Kết nối Telegram": web tạo mã dùng 1 lần và mở `t.me/<bot>?start=<mã>`; bấm Start trong Telegram thì Telegram gọi webhook, hàm ghép `chat_id` vào hồ sơ người đó.
- Thay cơ chế `poll()` của bản cũ bằng webhook: liên kết xong ngay, không phải chờ.
- Gửi thử, hủy kết nối. Tin nhắn có mã task, tiêu đề, việc vừa xảy ra, người làm, link "Mở task".

### 2.5 Quản trị, góp ý, log (migration `0018_admin`)

| Hàm / quyền | Làm gì |
|---|---|
| `admin_save_unit`, `admin_save_holidays`, `admin_delete_holiday`, `admin_save_template`, `admin_save_config` | Chỉ Team Lead. Kiểm tra dữ liệu như `AdminService.cleanConfig_` (giờ làm việc đúng dạng, ngưỡng là số dương, SLA đủ 4 mức…). Đơn vị đã có task thì chỉ "ngừng dùng", không xóa. Ghi `history` ai sửa gì |
| `admin_usage()` | Dung lượng CSDL, số task, số email đã gửi hôm nay, số lỗi 24h qua |
| `feedback_add`, `feedback_reply` | Gửi góp ý; Team Lead đổi trạng thái / trả lời, người gửi nhận thông báo |
| `log_client_error(action, message, stack)` | Web ghi lỗi không bắt được. Mỗi người tối đa 30 lỗi / giờ để tránh ghi tràn |

Sau khi đổi giờ làm việc hoặc ngày lễ, giờ chặng **đã ghi** trong `status_log` giữ nguyên (như bản cũ); chỉ các lần tính sau dùng thông số mới.

### 2.6 Sao lưu (GitHub Actions `backup.yml`)

- 23h mỗi ngày: `pg_dump` toàn bộ CSDL, nén, mã hóa bằng một mật khẩu sao lưu, lưu thành artifact riêng tư của repo, giữ 30 bản như `BACKUP_KEEP`.
- Cần 2 GitHub secret do **bạn tự nhập** (mục 4): chuỗi kết nối CSDL (chứa mật khẩu CSDL) và mật khẩu mã hóa bản sao lưu. Tôi không nhìn thấy cả hai.
- File đính kèm nằm trên Google Drive 5 TB của bạn nên không cần sao lưu thêm.
- Viết `HuongDan_SaoLuu_KhoiPhuc.md` và thử khôi phục 1 bản vào Supabase cục bộ hoặc một schema tạm để chắc bản sao lưu dùng được.

---

## 3. Phía web

| Phần | Nội dung |
|---|---|
| `views/DashboardView.vue` | Tab "Tổng quan" và "Thời gian xử lý". Biểu đồ đơn giản (thanh ngang / cột) vẽ bằng SVG, không thêm thư viện biểu đồ nặng; có bảng số kèm theo. Bấm một con số thì mở Danh sách đã lọc sẵn |
| Xuất Excel | Dùng **SheetJS** (bản chính thức từ `cdn.sheetjs.com`, không dùng gói `xlsx` cũ trên npm), chỉ tải khi bấm nút. Danh sách: đúng các cột đang hiện, ngày dạng `dd/mm/yyyy`, ô bắt đầu bằng `= + - @` ghi như chữ (chống chèn công thức, như `ExportService.cell_`). Báo cáo tháng: các sheet Tổng quan, DEV, BA, Task trong tháng |
| Chuông | Thay ô chuông hiện tại ("có ở Tuần 5") bằng danh sách thật, Realtime trên `notifications` |
| Cài đặt → Thông báo | Bật phần Telegram (kết nối, gửi thử, hủy) |
| Cài đặt → Quản trị (Team Lead) | Tab Đơn vị, Ngày lễ, Mẫu phiếu, Cấu hình chuyển từ "bản mẫu / chỉ xem" sang sửa được thật. Thêm tab Hạn mức & Lỗi |
| Góp ý | Nút ở thanh bên + hộp thoại; trang `/gop-y` (của tôi / tất cả nếu là Team Lead) |
| Ghi lỗi | `app.config.errorHandler` và `unhandledrejection` gọi `log_client_error` |
| Trang in | CSS `@media print` cho Dashboard và báo cáo để "In / Lưu PDF" gọn trên khổ A4 ngang |

---

## 4. Việc cần bạn làm

| Khi nào | Việc | Ghi chú |
|---|---|---|
| Đầu tuần | Đăng nhập Supabase Dashboard và web trong trình duyệt của app (Ctrl+Shift+B) | Để tôi áp migration, bật `pg_cron` / `pg_net`, triển khai Edge Function |
| Ngày 1 | **Thêm GitHub secret `SUPABASE_ACCESS_TOKEN`** (tạo ở supabase.com → Account → Access Tokens) | Việc còn tồn từ trước. Có nó thì Edge Function tự triển khai khi gộp `main`; không có thì tôi dán code vào Dashboard như hàm Drive |
| Ngày 2 | **Dán App Password Gmail vào Supabase:** Edge Functions → Secrets → `SMTP_PASS` | Dùng lại App Password đang dùng cho SMTP Auth, hoặc tạo App Password mới. Tôi điền sẵn các secret không bí mật (`SMTP_USER`, `SMTP_HOST`) |
| Ngày 3 | **Tạo bot Telegram** với @BotFather, dán token vào Secrets `TELEGRAM_BOT_TOKEN`, báo tôi tên bot | Bỏ qua nếu chọn không làm Telegram ở mục 5 |
| Ngày 4 | **Thêm 2 GitHub secret cho sao lưu:** `BACKUP_DB_URL` (Supabase → Connect → Session pooler, đã điền mật khẩu CSDL) và `BACKUP_PASSPHRASE` (mật khẩu bạn tự đặt, **cất kỹ**: mất là không mở được bản sao lưu) | Tôi hướng dẫn từng bước, không nhìn thấy giá trị |
| Ngày 5 | Nhập ngày lễ 2027 ở Cài đặt → Ngày lễ (chức năng mới) | Bạn đã nói sẽ tự nhập |
| Ngày 5 | Thử: nhận chuông / email / Telegram khi task chuyển bước bằng 3 tài khoản; xem Dashboard, xuất Excel, gửi góp ý | |
| Ngày 6 | Duyệt kết quả, đồng ý gộp `main` | |

---

## 5. Quyết định cần bạn chốt

| # | Câu hỏi | Đề xuất của tôi |
|---|---|---|
| 1 | Phạm vi tuần khá lớn (11 phần) | **Làm đủ mục 1**, theo thứ tự ưu tiên: Dashboard + báo cáo + Excel → chuông + email → Quản trị + góp ý → Telegram → sao lưu → đo 20.000 task. Nếu trễ, Telegram và sao lưu lùi sang đầu Tuần 6 (trước go-live vẫn phải có sao lưu) |
| 2 | Telegram | **Làm** (bản cũ có, đổi sang webhook nên dùng nhanh hơn). Nếu nhóm không dùng Telegram thì bỏ, chỉ giữ chuông + email |
| 3 | Mặc định thông báo cho người mới | **Chuông: mọi sự kiện. Email tức thời: tắt. Email tổng hợp 8h: bật.** Bản cũ mặc định bật email tức thời; tôi đề xuất tắt để tránh nhiều email, vì đã có chuông và Telegram. Người dùng tự bật lại trong Cài đặt |
| 4 | Email nhắc ngưỡng ngay khi vượt | **Bật** (`NOTIFY_THRESHOLD_EMAIL = Y` như bản cũ), mỗi mốc chỉ 1 lần |
| 5 | Ai xem Dashboard | **Như bản cũ:** Team Lead và BA xem toàn bộ trong phạm vi được xem; DEV chỉ thấy số liệu task của mình và bảng DEV của mình |
| 6 | Sao lưu ở đâu | **Artifact riêng tư của GitHub, giữ 30 bản**, đã mã hóa. Phương án khác: lưu vào Google Drive 5 TB (cần thêm quyền ghi Drive cho GitHub Actions, phức tạp hơn) |
| 7 | Dữ liệu test | **Nạp 20.000 task để đo, đo xong xóa ngay** như Tuần 4; script dọn giữ DTP-0001 |

---

## 6. Lịch làm việc dự kiến

| Ngày | Việc |
|---|---|
| 1 | Migration `0016_reports`: `report_dashboard`, `report_time`, `report_months`, `export_tasks`; test SQL so khớp số liệu với cách tính bản cũ |
| 2 | Web: Dashboard 2 tab, biểu đồ, bấm số mở Danh sách; xuất Excel Danh sách và báo cáo tháng |
| 3 | Migration `0017_notify`: trigger sinh sự kiện, chuông; Edge Function `notify-dispatch` (email tức thời, gom tin), `pg_cron`; chuông trên web |
| 4 | Nhắc ngưỡng / hạn, email tổng hợp, giám sát, dọn dẹp; Telegram (webhook, kết nối, gửi thử) |
| 5 | Migration `0018_admin`: Quản trị, góp ý, ghi lỗi; web các tab Quản trị và Góp ý; `backup.yml` + thử khôi phục |
| 6 | Nạp 20.000 task, đo tốc độ, sửa chỗ chậm; thử 3 vai trò; xóa dữ liệu test; ghi kết quả mục 9; bạn duyệt, gộp `main` |

---

## 7. Test

| Loại | Nội dung |
|---|---|
| SQL (`supabase/tests/tuan5_test.sql`, tự hoàn tác) | Dashboard / báo cáo: số liệu đúng trên bộ dữ liệu dựng sẵn (lượt làm đầu và lượt sửa, tỷ lệ đạt lần đầu, trung vị); DEV không thấy số của người khác. Thông báo: mỗi bước chuyển sinh đúng người nhận; người gây ra không nhận; người tắt sự kiện không nhận; `@tên` chỉ báo người có quyền xem; nhắc ngưỡng không lặp lại. Quản trị: chỉ Team Lead sửa được, dữ liệu sai bị chặn, đơn vị đang dùng không xóa được. Góp ý: người khác không đọc được góp ý của mình |
| Vitest | Dựng file Excel (cột, định dạng ngày, chặn công thức); gom thông báo; nội dung email tổng hợp |
| Đo tốc độ (20.000 task) | Danh sách, tìm kiếm, chi tiết, Board, Việc của tôi, Hàng chờ, Dashboard, báo cáo thời gian, chuyển trạng thái, xuất Excel; so với chỉ tiêu mục 1.3 kế hoạch tổng |
| Thử tay | Chuông / email / Telegram khi chuyển bước bằng 3 tài khoản; email tổng hợp gửi thử ngay (nút "Gửi thử cho tôi"); Dashboard 3 vai trò; mở file Excel bằng Excel thật; thêm ngày lễ rồi thấy hạn và giờ thay đổi; gửi và trả lời góp ý; khôi phục 1 bản sao lưu |

---

## 8. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Gmail chặn hoặc giới hạn khi gửi nhiều | Gom tin theo người; mặc định tắt email tức thời; đếm số email / ngày trên trang Quản trị; vượt 400 / ngày thì tạm chỉ gửi chuông + Telegram và báo Team Lead |
| Gửi trùng hoặc gửi sót | Mỗi dòng `notify_queue` khóa khi đang gửi (`for update skip locked`), ghi `sent_at`; lỗi thử lại 3 lần rồi để lại kèm lý do, xem được ở Quản trị |
| `pg_cron` không chạy (project tạm dừng, hàm lỗi) | Keepalive đã có; giám sát mỗi giờ email Team Lead khi có lỗi; trang Quản trị hiện lần chạy gần nhất |
| Số liệu báo cáo lệch bản cũ | Test SQL dựng đúng các tình huống của `ReportService.timeReport`; ghi rõ cách tính dưới mỗi bảng |
| Báo cáo chậm khi dữ liệu lớn | Một hàm SQL trả cả trang, tính giờ bằng `_wh`; đo với 20.000 task; thêm index `status_log (at)` nếu cần |
| Mạng bệnh viện chặn Telegram | Telegram chỉ là kênh thêm; chuông và email vẫn đủ |
| Mất mật khẩu mã hóa sao lưu | Ghi rõ trong hướng dẫn; bạn cất mật khẩu ở nơi an toàn ngoài máy tính |
| Chưa có `SUPABASE_ACCESS_TOKEN` | Triển khai Edge Function bằng cách dán code vào Dashboard như Tuần 3 |

---

## 9. Kết quả

### 9.1 Đã bàn giao

| Phần | Nội dung |
|---|---|
| CSDL – `0016_reports` | `report_dashboard` (thẻ đếm, theo trạng thái / đơn vị / loại, xu hướng 12 tháng, task lâu nhất), `report_time` (bảng DEV, BA, Team Lead tính bằng giờ làm việc, lọc tháng / đơn vị / loại, cách tính giống `ReportService.timeReport` bản cũ) |
| CSDL – `0017_notify` | Sự kiện chuyển bước / bình luận / giao việc → chuông trong app (`notifications`) + hàng đợi email / Telegram theo cài đặt từng người; `my_notifications`, đánh dấu đã đọc; task chuyển từ dữ liệu cũ (`legacy_ref`) không phát thông báo |
| CSDL – `0018_admin` | Đơn vị, ngày lễ, mẫu phiếu, cấu hình chỉ sửa qua hàm `admin_*` (kiểm tra dữ liệu, ghi nhật ký; ghi thẳng vào bảng bị từ chối); hạn mức; góp ý + Team Lead trả lời có thông báo; ghi lỗi web lên `app_logs` (tối đa 30 / giờ / người) |
| CSDL – `0019_jobs` | `pg_cron` + `pg_net`: gửi tin mỗi phút (chỉ gọi khi có tin chờ), mỗi giờ nhắc vượt ngưỡng / sắp hạn / quá hạn (giờ làm việc, mỗi mốc 1 lần – bảng `alert_sent`), email tổng hợp theo giờ từng người chọn (ngày làm việc, bỏ qua khi trống), giám sát lỗi gửi Team Lead; dọn dẹp 2:00 hằng đêm. Khóa máy chủ `jobs_key` tự sinh trong Vault |
| CSDL – `0020_task_id_fix` | Mã task từ số 10.000 trở đi: trước đây `lpad(...,4)` cắt thành `DTP-1000` (trùng), nay là `DTP-10000` |
| Edge Function `notify-dispatch` | Gửi email qua SMTP Gmail (giới hạn 400 / ngày, quá thì tạm dừng email, chuông + Telegram vẫn chạy), gửi Telegram, gom nhiều tin của 1 người thành 1 thư, email tổng hợp, email giám sát; thiếu secret thì giữ tin chờ chứ không tính lỗi |
| Edge Function `telegram` | Webhook (kiểm tra mã bí mật), `/start <mã>` để liên kết, `/stop` để hủy; Team Lead thiết lập bot từ web; gửi thử. Bot: `@task_his_dtp_bot` |
| Web | Dashboard (Tổng quan, Thời gian xử lý, In / PDF A4 ngang, xuất Excel báo cáo); xuất Excel danh sách task; chuông thông báo (Realtime); Cài đặt → Thông báo: kênh email / Telegram, giờ email tổng hợp, "Gửi thử email tổng hợp", thẻ kết nối Telegram; Quản trị: Đơn vị, Ngày lễ (nhập nhanh nhiều dòng), Mẫu phiếu, Cấu hình, Hạn mức & lỗi; Góp ý (nút ở thanh bên, trang `/gop-y`) |
| Sao lưu | `.github/workflows/backup.yml` (2:00 hằng đêm giờ VN, `pg_dump` mã hóa AES256, giữ 30 ngày) + `HuongDan_SaoLuu_KhoiPhuc.md` |
| Script | `loadtest_measure.sql` thêm Dashboard, báo cáo thời gian, xuất Excel, chuông, email tổng hợp, nhắc ngưỡng |

### 9.2 Test

| Loại | Kết quả |
|---|---|
| SQL (chạy lại toàn bộ 19/12, trên CSDL thật, tự hoàn tác) | Tuần 1: 33/33 · Tuần 2: 16/16 · Tuần 3: 15/15 · Tuần 4: 14/14 · Đính kèm khi test: 4/4 · Tuần 5 báo cáo 6/6 · thông báo 6/6 · quản trị 6/6 · việc nền 9/9 — **tổng 113/113** |
| Vitest | 84/84 (thêm test dựng nội dung email / gom tin); `vue-tsc` đạt |
| Gửi thật | Email tổng hợp thử và email giao việc tới hộp thư Team Lead (bạn đã xác nhận nhận được); pg_cron tự đẩy hàng đợi mỗi phút; Telegram: thiết lập bot, liên kết tài khoản Team Lead, gửi thử thành công; 0 tin lỗi |
| Thử tay (Team Lead) | Ngày lễ, Mẫu phiếu (thêm → thấy trong ô chọn khi tạo task → xóa), Dashboard 2 tab, Cài đặt, Thông báo, Telegram; không có lỗi console |
| Tốc độ 20.000 task | **Bỏ qua theo yêu cầu của bạn.** Lần thử nạp phát hiện lỗi mã task ≥ 10.000 (đã sửa bằng `0020`); nạp 20.000 task vượt giới hạn thời gian của SQL Editor nên tự hoàn tác, không để lại dữ liệu |
| Lỗi tìm ra, đã sửa | Mã task trùng từ số 10.000; test Tuần 1 ghi thẳng vào bảng danh mục (nay đi qua `admin_*`) |

### 9.3 Chưa làm / lưu ý

- Chưa đo tốc độ với 20.000 task (Tuần 4 đo 5.000 task: mọi màn hình dưới 100 ms). Muốn đo thì giảm `n_target` hoặc nạp nhiều lần 5.000.
- Sao lưu chưa chạy: bạn cần thêm 2 secret `BACKUP_DB_URL`, `BACKUP_PASSPHRASE` trên GitHub (xem `HuongDan_SaoLuu_KhoiPhuc.md`).
- Khi chuyển dữ liệu cũ (Tuần 6): ghi sẵn `alert_sent` cho task cũ để không bắn một loạt nhắc việc ngay lần chạy đầu.
- Edge Function triển khai bằng Dashboard (chưa có `SUPABASE_ACCESS_TOKEN`), nên workflow `supabase.yml` có thể báo lỗi khi gộp `main`.
- Thử BA / DEV trên giao diện Tuần 5 chưa làm riêng (các tab cùng trình duyệt dùng chung phiên Team Lead); quyền của BA / DEV đã có test SQL kiểm tra.
- Tên Edge Function thực tế là `telegram` (mục 2.4 ghi `telegram-webhook`).

### 9.4 Dữ liệu

- CSDL còn đúng DTP-0001 "test phiếu" và DTP-0010 "Test phiếu 02" của bạn; không còn task / người thử tải; task mới tiếp theo là DTP-0011.
- Ngày lễ 2027 bạn đã nhập giữ nguyên; dữ liệu thử `[THỬ]` (ngày lễ, mẫu phiếu) đã xóa.
