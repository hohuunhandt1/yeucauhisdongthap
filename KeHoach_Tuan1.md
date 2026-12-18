# Kế hoạch chi tiết Tuần 1: bản mẫu giao diện + dựng CSDL

**Trạng thái:** **đã duyệt 18/12/2026**: đồng ý cả 5 đề xuất mục 6; tài khoản Team Lead trên app mới là **`hohuunhandt@gmail.com`**. Làm Phần A (giao diện) trước.

**Kết quả (18/12/2026):**
- Phần A: bản mẫu đã duyệt, gộp vào `main`.
- Phần B: 9 migration đã chạy trên Supabase (thêm `0009_grants`: project mới không tự cấp quyền bảng). Test SQL 33/33 đạt, test Vitest giờ làm việc 17/17 đạt.
- Thay đổi so với kế hoạch: Supabase CLI bị Windows Smart App Control chặn, nên migration được chạy bằng SQL Editor (phương án dự phòng mục 7). Việc sinh kiểu TypeScript (`supabase gen types`) dời sang Tuần 2, chạy bằng GitHub Actions.
**Căn cứ:** `KeHoach_NangCap_Web_Supabase.md` (mục 2.5, 3, 4, 9) và cấu hình bản cũ `src/Config.gs`
**Điều kiện bắt đầu (đã đủ):** repo GitHub, Supabase Singapore `jfxvzzegmbqavrrrkmgq`, Cloudflare Pages `yeucauhisdongthap.pages.dev`, CI và keepalive chạy xanh.

---

## 1. Mục tiêu và kết quả bàn giao

Tuần 1 chạy **2 phần song song**:

| Phần | Kết quả bàn giao | Cách bạn kiểm tra |
|---|---|---|
| **A. Bản mẫu giao diện** | Bản mẫu bấm thử được cho 9 màn hình + khung app, dùng dữ liệu giả, chạy được cả trên điện thoại và chế độ tối | Mở link xem trước trên máy tính và điện thoại, bấm thử, góp ý; **bạn duyệt** thì Tuần 2 mới lập trình thật |
| **B. CSDL trên Supabase** | Toàn bộ bảng, index, RLS, danh mục ban đầu (seed), hàm tính giờ làm việc | Tôi báo cáo danh sách bảng + kết quả test; bạn mở **Table Editor** trên Supabase thấy đủ bảng và 9 trạng thái, 12 bước chuyển, 25 đơn vị |

**Không làm trong Tuần 1:** đăng nhập thật (Tuần 2), lưu/sửa task thật, chuyển trạng thái thật (Tuần 3–4), đính kèm, thông báo, báo cáo (Tuần 3–5).

---

## 2. Phần A: Bản mẫu giao diện

### 2.1 Cách làm bản mẫu

- Bản mẫu được viết **bằng chính Vue 3 + Tailwind** trong thư mục `web/`, không vẽ bằng công cụ thiết kế rời. Khi bạn duyệt, giao diện này được giữ lại và nối dữ liệu thật ở các tuần sau, không phải làm lại.
- Làm trên **nhánh Git riêng `tuan1-ban-mau`**. Cloudflare tự tạo link xem trước:
  `https://tuan1-ban-mau.yeucauhisdongthap.pages.dev`
  Trang chính `yeucauhisdongthap.pages.dev` **không bị ảnh hưởng**.
- **Dữ liệu giả** nằm trong code, không ghi vào Supabase: khoảng 60 task trải đủ 9 trạng thái, 8 người giả (1 Team Lead, 3 BA, 4 DEV), 25 đơn vị thật, bình luận và lịch sử mẫu. Không có thông tin bệnh nhân.
- **Nút đổi vai trò** (chỉ có trong bản mẫu): chuyển qua lại Team Lead / BA / DEV để xem mỗi vai trò thấy gì.
- Bấm nút chuyển trạng thái trong bản mẫu sẽ **chạy thử đúng 12 bước chuyển** (đúng vai trò, đúng điều kiện, bắt nhập lý do khi cần), nhưng chỉ lưu tạm trên trình duyệt; tải lại trang là về dữ liệu ban đầu.

### 2.2 Bộ thiết kế (design system)

| Hạng mục | Đề xuất |
|---|---|
| Màu chính | Xanh VNPT, tạm `#0072BC`. Có file logo chính thức thì lấy mã chính xác rồi sinh lại dải 50–950 |
| Màu 9 trạng thái | Giữ ý nghĩa cũ (xám = Nháp, vàng = chờ duyệt, đỏ = trả về/chưa OK, xanh dương = đã duyệt/đang làm, xanh ngọc = chờ test, xanh lá = OK/hoàn thành), tinh chỉnh để hợp tông xanh và đạt độ tương phản WCAG AA |
| Phông chữ | **Be Vietnam Pro** (thiết kế cho tiếng Việt, dấu rõ). Đóng gói kèm web, không tải từ Google, để mạng bệnh viện chặn Google Fonts vẫn hiển thị đúng |
| Thư viện component | **shadcn-vue** (nút, ô nhập, hộp chọn, bảng, hộp thoại, ngăn kéo, tab, thông báo nổi…), biểu tượng **Lucide** |
| Chế độ | Sáng / tối, tự theo máy hoặc chọn tay |
| Kích thước | Máy tính ≥ 1280 px là chính; điện thoại 375 px dùng được đầy đủ cho BA test tại đơn vị |

Kèm một trang **"Bộ thiết kế"** trong bản mẫu: bảng màu, chữ, nút, nhãn trạng thái, ô nhập… để bạn duyệt tổng thể một lần.

### 2.3 Các màn hình trong bản mẫu

| # | Màn hình | Nội dung chính trong bản mẫu |
|---|---|---|
| 0 | **Khung app** | Thanh bên trái thu gọn được; thanh trên có ô tìm kiếm, **Ctrl+K** (gõ `DTP-0012` để mở task, gõ tên trang để chuyển), chuông thông báo, ảnh đại diện + menu cá nhân; trên điện thoại thanh bên thành menu trượt |
| 1 | **Đăng nhập** | 3 cách: OTP 6 số qua email · email + mật khẩu · nút "Đăng nhập bằng Google"; link "Quên mật khẩu?"; kèm trang Kích hoạt tài khoản (nhận lời mời) và Đặt lại mật khẩu (chỉ giao diện) |
| 2 | **Việc của tôi** (trang chủ) | Thẻ đếm theo vai trò (Chờ tôi duyệt, Chờ tôi test, Việc mới giao, Bị trả lỗi, Quá hạn); danh sách việc ưu tiên; hoạt động gần đây của team |
| 3 | **Danh sách task** | Bảng nhiều cột, chọn cột hiển thị, lọc dạng "chip" (trạng thái, loại, đơn vị, người, ưu tiên, hạn), lưu bộ lọc, chọn nhiều dòng, phân trang |
| 4 | **Board Kanban** | 9 cột theo trạng thái; kéo thả chỉ vào cột hợp lệ (cột không hợp lệ mờ đi); nhóm theo DEV / BA / đơn vị; giới hạn WIP |
| 5 | **Chi tiết task** | Ngăn kéo bên phải (mở từ danh sách/board) hoặc trang riêng; trái: nội dung, bình luận có nhắc tên @, lịch sử; phải: thuộc tính, nút chuyển trạng thái theo vai trò, **dòng thời gian theo bước** (giờ DEV, giờ BA test, giờ chờ Lead) |
| 6 | **Tạo / sửa task** | Form "Tình huống phát sinh / Mong muốn"; loại, phân hệ, đơn vị (chọn nhiều), ưu tiên, mẫu phiếu/RPT code, đường dẫn menu; ô dán ảnh Ctrl+V; gợi ý "mẫu này đã từng sửa" khi gõ tiêu đề |
| 7 | **Hàng chờ Team Lead** | 3 tab như bản cũ (Chờ duyệt · Chờ xác nhận hoàn thành · Bị trả về/quá hạn); duyệt nhanh trong hộp thoại; xác nhận hàng loạt |
| 8 | **Dashboard** | Thẻ số liệu, biểu đồ theo trạng thái / đơn vị / tháng, bảng thời gian DEV/BA; bộ lọc tháng, đơn vị, loại |
| 9 | **Cài đặt** | Cài đặt của tôi: hồ sơ, kênh thông báo, giao diện, **Bảo mật** (đặt/đổi mật khẩu, liên kết Google, đăng xuất mọi nơi); Thành viên (Lead): danh sách, mời, đổi vai trò, khóa; Admin (Lead): đơn vị, ngày lễ, cấu hình |

Màn hình Báo cáo thời gian, Góp ý, Hướng dẫn: chưa làm bản mẫu, dùng chung bố cục đã duyệt ở Tuần 5.

### 2.4 Quy trình duyệt

1. **Giữa tuần:** gửi link bản mẫu đợt 1 gồm khung app, Bộ thiết kế, Việc của tôi, Danh sách, Chi tiết task. Bạn góp ý sớm về màu sắc, bố cục, cách đặt nút.
2. **Cuối tuần:** đợt 2 đủ 9 màn hình, đã sửa theo góp ý đợt 1.
3. Bạn duyệt (hoặc góp ý thêm một vòng). Bản đã duyệt được gộp vào nhánh `main`.

Cách góp ý: ghi thẳng trong chat, kèm tên màn hình; chụp màn hình khoanh chỗ cần sửa nếu tiện.

---

## 3. Phần B: Dựng CSDL trên Supabase

### 3.1 Cách đưa CSDL lên

- Mọi thay đổi viết thành **file migration SQL** trong `supabase/migrations/`, áp dụng bằng Supabase CLI (`npx supabase db push`). Không tạo bảng bằng tay trên Dashboard.
- Project còn trống, chưa có dữ liệu thật, nên chưa cần sao lưu trước khi đẩy.
- Sau khi đẩy, sinh **kiểu TypeScript** từ CSDL (`supabase gen types`) vào `web/src/types/db.ts` để code giao diện các tuần sau gọi đúng tên cột.

### 3.2 Các file migration

| File | Nội dung |
|---|---|
| `0001_extensions_enums.sql` | Bật `unaccent`, `pg_trgm`; kiểu liệt kê: vai trò (LEAD/BA/DEV), trạng thái người dùng, ưu tiên |
| `0002_catalog.sql` | Bảng danh mục: `statuses`, `transitions`, `units`, `task_types`, `task_modules`, `priorities`, `templates`, `holidays`, `config`, `sprints` |
| `0003_people.sql` | `profiles` (gắn với `auth.users`), `invites`, `notifications` |
| `0004_tasks.sql` | `tasks`, `status_log`, `comments`, `history`, `attachments`, `filters`, `feedback`, `notify_queue`, `app_logs`; sequence cấp mã `DTP-xxxx`; cột tìm kiếm không dấu |
| `0005_indexes.sql` | Index theo mục 4 kế hoạch tổng: `tasks(status)`, `(assignee)`, `(reporter)`, `(updated_at desc)`, GIN trên `unit_codes` và cột tìm kiếm; index trigram cho tìm tiêu đề |
| `0006_worktime.sql` | Hàm `work_hours(từ, đến)` và `add_work_days(ngày, n)` đọc `config` + `holidays` |
| `0007_rls.sql` | Bật RLS mọi bảng; hàm trợ giúp lấy vai trò người đang đăng nhập; policy theo mục 3.4 |
| `0008_seed.sql` | Dữ liệu danh mục ban đầu (mục 3.5) |

### 3.3 Bảng chính (giữ tên cột như bản cũ để đối chiếu)

- **`tasks`**: giữ đủ 41 cột của sheet Tasks (`id` dạng `DTP-0001`, tiêu đề, mô tả, loại, phân hệ, đơn vị, ưu tiên, trạng thái, người tạo/DEV/BA test, chế độ duyệt, lý do trả, số lần trả/mở lại, task cha, mẫu, đường dẫn menu, RPT code, hạn, sprint, nhãn, các mốc thời gian, giờ DEV/BA/chờ Lead, `version`, `is_deleted`, `legacy_ref`).
  Đổi kiểu: đơn vị và nhãn thành mảng; ngày giờ thành `timestamptz`; người thành khóa ngoại tới `profiles` (lưu id, hiển thị tên).
- **`status_log`, `comments`, `history`, `attachments`**: như sheet cũ, thêm khóa ngoại tới `tasks`. `attachments` dùng đường dẫn Supabase Storage thay ID file Drive.
- **`profiles`**: email, tên, vai trò, trạng thái, quyền tự duyệt, cài đặt thông báo (kênh, sự kiện, giờ digest), Telegram chat id, giao diện sáng/tối. **Không** lưu mật khẩu (Supabase Auth giữ).
- **Bỏ**: `Sessions` (Supabase Auth quản lý phiên); các khóa config chỉ dành cho Apps Script (`SESSION_DAYS`, `OTP_*`, `WEBAPP_URL`, `DRIVE_FOLDER_ID`, `BACKUP_FOLDER_ID`, `ARCHIVE_*`, `MIGRATION_SOURCE_ID`, `LAST_TASK_NO`).

### 3.4 Phân quyền theo dòng (RLS), đúng như bản cũ

| Ai | Được xem task | Được sửa |
|---|---|---|
| Team Lead | Mọi task, trừ Nháp của người khác | Chỉ qua hàm SQL (Tuần 3–4) |
| BA | Task từ "Đã duyệt" trở đi, cộng task mình tạo hoặc mình là người test | Chỉ qua hàm SQL |
| DEV | Task từ "Đã duyệt" trở đi, cộng Bug nội bộ mình tạo | Chỉ qua hàm SQL |
| Người bị khóa / chưa kích hoạt | Không thấy gì | Không |

- Danh mục (đơn vị, trạng thái…): ai đăng nhập cũng đọc được, chỉ Team Lead sửa.
- Không ai được sửa thẳng `tasks` / `status_log`; Tuần 1 chưa có hàm ghi nên chưa ai ghi được task (đúng ý đồ).
- Test RLS bằng SQL: giả lập lần lượt Lead / BA / DEV / người bị khóa, kiểm tra số dòng nhìn thấy.

### 3.5 Dữ liệu danh mục ban đầu (seed)

Chép nguyên từ `src/Config.gs`:
- **9 trạng thái**: mã, tên, nhóm, thứ tự, màu (màu cập nhật theo bộ thiết kế đã duyệt).
- **12 bước chuyển**: từ → đến, nhãn nút, vai trò được phép, điều kiện (REPORTER / ASSIGNEE / TESTER / SELF_APPROVE), bắt nhập lý do.
- **25 đơn vị** kèm bí danh (dùng cho tìm kiếm và chuyển dữ liệu Excel).
- **7 loại task**, **11 phân hệ**, **4 mức ưu tiên**.
- **Cấu hình**: `TASK_PREFIX=DTP`, giờ hành chính `07:30-11:30,13:30-17:00`, ngày làm việc Thứ 2–6, ngưỡng DEV 3 ngày / BA 1 ngày, giờ digest 8, SLA `URGENT:1,HIGH:3,MEDIUM:5,LOW:10`, sắp đến hạn 1 ngày, dung lượng file 5 MB, giữ nhật ký 60/90 ngày, giữ 30 bản sao lưu.
- **Ngày lễ**: chép từ sheet Holidays của bản Apps Script nếu bạn đã nhập (xem mục 5); nếu chưa, để trống, Team Lead nhập ở trang Admin.

### 3.6 Hàm tính giờ làm việc

- `work_hours(từ, đến)`: chỉ tính trong khung giờ hành chính, bỏ thứ 7, chủ nhật và ngày lễ; giờ Việt Nam UTC+7. Dùng để tính giờ DEV, giờ BA test, giờ chờ Lead.
- `add_work_days(ngày, n)`: cộng n ngày làm việc, dùng tính hạn SLA và ngưỡng cảnh báo.
- Viết thêm **bản TypeScript** cùng logic (`web/src/lib/worktime.ts`) cho giao diện hiển thị ngay không cần gọi server.
- **Test đối chiếu**: chuyển các ca test tính giờ của bản cũ sang Vitest; chạy cùng bộ ca cho cả hàm SQL và bản TypeScript, kết quả phải khớp nhau và khớp bản Apps Script.

---

## 4. Lịch làm việc dự kiến

| Ngày | Phần A: giao diện | Phần B: CSDL |
|---|---|---|
| 1 | Cài shadcn-vue, Lucide, phông Be Vietnam Pro; Bộ thiết kế; khung app | Thiết lập Supabase CLI (cần bạn, mục 5); migration 0001–0004 |
| 2 | Dữ liệu giả; Việc của tôi; Danh sách | Migration 0005–0006; test hàm giờ làm việc |
| 3 | Chi tiết task; Board → **gửi link đợt 1** | Migration 0007 (RLS) + test RLS |
| 4 | Sửa theo góp ý; Form; Hàng chờ Lead; Đăng nhập | Migration 0008 (seed); đẩy lên Supabase; sinh kiểu TypeScript |
| 5 | Dashboard; Cài đặt; kiểm tra điện thoại + chế độ tối → **gửi link đợt 2** | Báo cáo CSDL |

Cuối tuần: bạn duyệt bản mẫu. Gộp nhánh vào `main`, cập nhật kế hoạch tổng nếu có thay đổi.

---

## 5. Việc cần bạn làm

| Khi nào | Việc | Ghi chú |
|---|---|---|
| Ngày 1 | Trong Terminal: `npx supabase login` (mở trình duyệt để xác nhận), rồi `npx supabase link --project-ref jfxvzzegmbqavrrrkmgq` và **tự nhập mật khẩu Database** khi được hỏi | Tôi không xem hay nhập mật khẩu Database thay bạn. Tôi sẽ đưa lệnh cụ thể khi đến bước này |
| Đầu tuần | Gửi file **logo VNPT chính thức** (SVG hoặc PNG) nếu có | Không có thì giữ `#0072BC` |
| Đầu tuần | Cho biết sheet **Holidays** của bản Apps Script đã nhập ngày lễ chưa; nếu có, xuất ra để tôi chép | Không có thì Team Lead nhập sau trên trang Admin |
| Giữa tuần | Xem link đợt 1, góp ý | Nên mở cả trên điện thoại |
| Cuối tuần | Xem link đợt 2, **duyệt** | |
| Khi tiện | Nhờ đồng nghiệp ở bệnh viện mở `yeucauhisdongthap.pages.dev` | Việc còn lại của Tuần 0 |

---

## 6. Quyết định cần bạn chốt

| # | Câu hỏi | Đề xuất của tôi |
|---|---|---|
| 1 | Bản mẫu làm bằng code thật trên nhánh `tuan1-ban-mau` (link xem trước của Cloudflare) | **Đồng ý**: giữ lại được khi lập trình thật; link xem trước công khai nhưng chỉ có dữ liệu giả |
| 2 | Phông chữ Be Vietnam Pro, đóng gói kèm web | **Đồng ý** |
| 3 | Thư viện component shadcn-vue + biểu tượng Lucide | **Đồng ý** (đã nêu trong kế hoạch tổng) |
| 4 | Loại task, phân hệ, ưu tiên thành bảng danh mục (Team Lead thêm/sửa được ở Admin) thay vì cố định trong code như bản cũ | **Đồng ý**: thêm phân hệ mới không cần sửa code |
| 5 | Tài khoản Team Lead trên app mới là `hohuunhandt@gmail.com` hay `hohuunhandt1@gmail.com` | Cần bạn chọn trước Tuần 2; tài khoản còn lại tôi xóa khỏi Supabase |

---

## 7. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Góp ý giao diện kéo dài, trễ Tuần 2 | Duyệt theo 2 đợt; chi tiết nhỏ (khoảng cách, chữ) được sửa tiếp ở các tuần sau, chỉ cần chốt bố cục và luồng thao tác |
| Supabase CLI không liên kết được (mạng, mật khẩu) | Dự phòng: tôi gộp migration thành 1 file, bạn dán vào **SQL Editor** trên Dashboard để chạy, file vẫn lưu trong repo |
| Hàm giờ làm việc lệch với bản cũ | Test đối chiếu bằng cùng bộ ca của bản Apps Script trước khi dùng cho báo cáo |
| Link xem trước công khai | Chỉ chứa dữ liệu giả; nếu muốn, bật "Restrict previews" của Cloudflare để chỉ người được phép mới xem |
