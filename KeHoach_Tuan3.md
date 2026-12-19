# Kế hoạch chi tiết Tuần 3: task thật (tạo, sửa, tra cứu, chi tiết, đính kèm, bình luận)

**Trạng thái:** **đã duyệt 19/12/2026**, đồng ý cả 6 đề xuất mục 5; file đính kèm lưu trên **Google Drive** của `hohuunhandt1@gmail.com` (phương án B), giới hạn 10 MB/file. Đang làm trên nhánh `tuan3-task`.

**Căn cứ:** `KeHoach_NangCap_Web_Supabase.md` mục 3 (ánh xạ `TaskService.gs`), 4 (CSDL, file đính kèm), 5 (hiệu năng), 7.1 (dữ liệu test), 9 (lộ trình Tuần 3); bản cũ `src/TaskService.gs`, `src/WorkflowService.gs` (phần bình luận), `src/LoadTest.gs`.
**Điều kiện bắt đầu (đã đủ):** CSDL Tuần 1 (bảng `tasks`, `comments`, `history`, `attachments`, `filters`, RLS chỉ đọc, index tìm kiếm) đã chạy; đăng nhập thật Tuần 2 đã gộp `main`; giao diện Danh sách / Form / Chi tiết đã có ở bản mẫu (đang chạy dữ liệu giả).

---

## 1. Mục tiêu và kết quả bàn giao

Cuối Tuần 3, trên `https://yeucauhisdongthap.pages.dev`:

| # | Kết quả | Cách kiểm tra |
|---|---|---|
| 1 | **Tạo task** thật, mã tự cấp `DTP-xxxx`, lưu vào CSDL; DEV tạo thì tự là Bug nội bộ | Tạo vài task bằng tài khoản Team Lead và BA thử |
| 2 | **Sửa task** đúng quyền như bản cũ (BA sửa task mình tới khi DEV nhận việc, DEV sửa Bug mình ở Nháp / Cần bổ sung, Team Lead sửa mọi task chưa xong); **xóa Nháp** của mình | Thử sửa bằng từng vai trò; nút Sửa / Xóa chỉ hiện khi được phép |
| 3 | **Hai người sửa cùng lúc** không ghi đè nhau: người lưu sau nhận thông báo "Task vừa được người khác cập nhật" | Mở cùng task trên 2 trình duyệt, lưu lần lượt |
| 4 | **Danh sách** thật: phân trang trên máy chủ (50 dòng/trang), lọc bằng chip (trạng thái, đơn vị, loại, phân hệ, ưu tiên, người thực hiện, người tạo, khoảng ngày), lọc nhanh như bản cũ (Việc tôi tạo, Giao cho tôi, Quá hạn…), sắp xếp, **tìm kiếm không dấu** theo mã / tiêu đề / nội dung / RPT / đường dẫn menu | Gõ "phieu in" tìm ra "Phiếu in…"; gõ "DTP-0123" ra đúng task |
| 5 | **Lưu bộ lọc** đặt tên, dùng lại; Team Lead chia sẻ bộ lọc cho cả nhóm | Lưu, tải lại trang, chọn lại |
| 6 | **Chi tiết task** (ngăn kéo bên phải từ Danh sách, hoặc trang riêng `/tasks/DTP-xxxx` để gửi link): thông tin, file, bình luận, lịch sử thay đổi; **tải trong 1 lần gọi** | Bấm một dòng, ngăn kéo mở ngay |
| 7 | **Đính kèm file**: chọn file, kéo thả, hoặc **dán ảnh chụp màn hình bằng Ctrl+V**; ảnh tự nén trước khi tải lên; xem / tải về bằng link có hạn; xóa file của mình (Team Lead xóa được mọi file) | Dán một ảnh chụp 3–4 MB, file lưu lại còn vài trăm KB |
| 8 | **Bình luận** có **nhắc tên @**: gõ `@` hiện danh sách người xem được task; xóa bình luận của mình (Team Lead xóa được mọi bình luận) | Nhắc tên một BA, bình luận hiện tên được tô đậm |
| 9 | **Lịch sử**: mọi lần tạo / sửa trường / thêm, xóa file / xóa nháp đều ghi lại ai, lúc nào, giá trị cũ → mới | Sửa 2 trường, xem tab Lịch sử |
| 10 | **5.000 task dữ liệu test** trên CSDL, các trang task chạy nhanh: mở danh sách, lọc, tìm kiếm **dưới 0,5 giây** (chỉ tiêu mục 1.3 kế hoạch tổng) | Đo trên trình duyệt và bằng `EXPLAIN ANALYZE`; ghi kết quả vào mục 10 |

**Chưa làm trong Tuần 3 (để Tuần 4–5):** chuyển trạng thái (gửi duyệt, duyệt, nhận việc, chờ test…), Board Kanban, Hàng chờ Team Lead, trang chủ "Việc của tôi", tự cập nhật khi người khác sửa (Realtime), chuông thông báo và email / Telegram, Dashboard, xuất Excel.
Vì vậy trong tuần này task mới tạo **đứng ở trạng thái Nháp**; các nút chuyển trạng thái trên task thật hiện mờ kèm dòng "Có ở Tuần 4". Các trang Board, Hàng chờ, Việc của tôi, Dashboard **vẫn chạy dữ liệu giả** với dải "Dữ liệu mẫu" như hiện nay.

---

## 2. Thiết kế phía máy chủ

### 2.1 Nguyên tắc

- Giữ nguyên quyết định Tuần 1: **không ai ghi thẳng** vào `tasks`, `comments`, `history`, `attachments`. Mọi thao tác ghi đi qua **hàm SQL** (`security definer`, `search_path = ''`), trong hàm kiểm tra quyền như `TaskService.gs`, rồi mới ghi và ghi `history`.
- Đọc vẫn đi qua **RLS** đã có (ai thấy task nào giữ đúng như bản cũ). Hàm đọc chạy với quyền người gọi (`security invoker`) nên RLS tự áp dụng, không viết lại logic quyền xem.
- Lỗi trả về theo mã như bản cũ (`VALIDATION`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`) kèm câu tiếng Việt; web hiện thẳng câu đó.
- Một migration mới: `supabase/migrations/20261220000012_task_crud.sql`, áp dụng qua SQL Editor như Tuần 2 và ghi vào bảng lịch sử migration.

### 2.2 Các hàm SQL

| Hàm | Việc | Chuyển từ |
|---|---|---|
| `task_perms(task)` | Trả về `{edit, delete, attach, comment}` cho người đang đăng nhập; dùng chung trong mọi hàm ghi và trả cho web để ẩn / hiện nút | `canEdit`, `canDelete`, `canAttach` |
| `task_save(p jsonb)` | Không có `id` → **tạo** (mã từ `next_task_id()`, trạng thái Nháp, người tạo = người test = mình). Có `id` → **sửa**: khóa đúng 1 dòng (`for update`), so `version`, chỉ ghi trường thực sự đổi, mỗi trường đổi ghi 1 dòng `history`, tăng `version` | `create`, `update`, `cleanFields_`, `applyFields_` |
| `task_delete_draft(id)` | Xóa mềm (`is_deleted = true`) task Nháp của mình (Team Lead: mọi Nháp mình thấy); ghi `history` | `remove` |
| `task_search(q jsonb)` | Lọc + lọc nhanh + tìm kiếm + sắp xếp + phân trang trên máy chủ, trả về `{total, items}` chỉ gồm các cột hiển thị trên danh sách | `list`, `filterRows_`, `QUICK` |
| `task_detail(id)` | Một lần gọi trả về: task, quyền, file, bình luận, lịch sử (200 dòng mới nhất), nhật ký trạng thái; tên người đã ghép sẵn | `get` |
| `comment_add(task_id, body, mentions)` | Thêm bình luận; chỉ nhận người được nhắc **xem được task**; dài tối đa 5.000 ký tự | `addComment` |
| `comment_delete(id)` | Xóa mềm; chỉ tác giả hoặc Team Lead, chỉ bình luận thường (không xóa lý do trả về / ghi chú hệ thống) | `removeComment` |
| `attachment_add(...)` / `attachment_remove(id)` | Ghi / xóa mềm bản ghi file sau khi web tải file lên Storage; ghi `history` | `upload`, `removeAttachment` |

**Kiểm tra dữ liệu nhập (giữ như bản cũ):** tiêu đề bắt buộc, tối đa 300 ký tự (gộp khoảng trắng); nội dung tối đa 20.000; loại / phân hệ / ưu tiên / đơn vị phải có trong danh mục; người thực hiện phải là **DEV đang hoạt động**; DEV không được chọn người thực hiện; sau khi duyệt chỉ Team Lead (hoặc BA ở task mình tự duyệt) được đổi DEV và không được bỏ trống.

**Tìm kiếm:** chữ gõ vào được bỏ dấu, tách từ, mỗi từ khớp **đầu từ** trong cột `search` đã có index (gõ "phie" ra "Phiếu"); gõ đúng dạng mã `DTP-123` thì tìm thẳng theo mã. Tiêu đề có thêm index trigram cho trường hợp gõ giữa từ.

### 2.3 File đính kèm: lưu ở đâu, giới hạn bao nhiêu

**Hai nơi có thể lưu** (bạn chọn ở quyết định 4, mục 5):

| | **A. Supabase Storage** (kế hoạch tổng) | **B. Google Drive của `hohuunhandt1@gmail.com`** (5 TB) |
|---|---|---|
| Dung lượng tổng | **1 GB** (gói Free); lên gói Pro 25 USD/tháng được 100 GB | **5 TB** đã có sẵn, không tốn thêm |
| Giới hạn 1 file | Gói Free tối đa **50 MB/file** | Thực tế không giới hạn (Drive nhận file tới 5 TB, 750 GB/ngày) |
| Lượng tải xuống | Khoảng **5 GB/tháng** ở gói Free | Không giới hạn đáng kể |
| Ước tính đủ dùng | Ảnh đã nén ~300 KB, khoảng 2–3 file/task: **khoảng 1 năm** rồi đầy (ước tính, phụ thuộc thói quen đính kèm) | Rất nhiều năm |
| Phân quyền xem file | Tự động theo đúng quyền xem task (RLS), link có hạn 10 phút | File để **riêng tư** trên Drive, không chia sẻ link; web xem file qua một Edge Function kiểm tra quyền xem task rồi mới chuyển file về |
| Tốc độ | Nhanh nhất (cùng máy chủ Singapore) | Tải lên thẳng từ trình duyệt lên Google; xem file chậm hơn một chút vì đi qua Edge Function |
| Công làm thêm | Không | **Khoảng 1,5 ngày**: nút "Kết nối Google Drive" ở Cài đặt cho Team Lead (đăng nhập `hohuunhandt1` một lần, chỉ cấp quyền `drive.file` = app chỉ thấy file do chính app tạo, không đọc được file khác trong Drive), Edge Function `drive-files` (tạo phiên tải lên, xem / tải file, xóa) |
| Phụ thuộc | Supabase | Tài khoản `hohuunhandt1` phải còn hoạt động; đổi mật khẩu / gỡ quyền app thì phải bấm "Kết nối" lại (file vẫn còn nguyên trên Drive) |
| Giống bản cũ | Khác | **Giống**: bản Apps Script cũng lưu file trên Drive của Team Lead, không chia sẻ công khai |

Với phương án B, bạn **tự dán Client Secret của Google** vào Supabase → Edge Functions → Secrets (tôi không xem), dùng lại OAuth Client đã tạo ở Tuần 2. Mã cấp quyền lâu dài (refresh token) của Drive do Edge Function tự lưu trong bảng riêng chỉ máy chủ đọc được, không ai phải chép tay.

**Giới hạn dung lượng mỗi file do app đặt** (`MAX_UPLOAD_MB` trong Cấu hình, Team Lead đổi được ở trang Admin): đề xuất **10 MB/file** cho cả hai phương án (bản cũ là 5 MB, chặn ở mức ~50 MB vì Drive cũng phải đi qua trình duyệt của người dùng ở mạng bệnh viện). Ảnh luôn được nén trước nên hầu như không chạm giới hạn này; giới hạn chủ yếu cho PDF, Word, Excel.

Các quy tắc dưới đây áp dụng cho cả hai phương án (với B, "bucket" và "Storage" hiểu là thư mục `YeuCauHIS_DongThap - File dinh kem (web)` trên Drive):

- Bucket **riêng tư** `attachments`, đường dẫn `DTP-0123/<uuid>-<tên file>`.
- Chính sách Storage: **tải lên** khi xem được task và task chưa Hoàn thành (`task_perms.attach`); **xem** khi xem được task. Không ai có link công khai: web xin **link có hạn 10 phút** mỗi lần mở.
- Giới hạn **10 MB/file** (đọc `MAX_UPLOAD_MB` trong cấu hình, hiện là 5 như bản cũ, sẽ đổi thành 10 nếu bạn đồng ý), loại cho phép: ảnh (PNG, JPG, GIF, WEBP), PDF, Word, Excel, TXT. Kiểm tra ở cả web và Storage (bucket đặt sẵn giới hạn dung lượng và loại file).
- **Nén ảnh trên trình duyệt** trước khi tải: cạnh dài tối đa 1.600 px, chuyển WebP chất lượng 0,8 (ảnh GIF và ảnh đã nhỏ hơn 300 KB giữ nguyên). Ảnh chụp màn hình 3–4 MB thường còn 150–400 KB, để 1 GB miễn phí dùng được lâu.
- Xóa file = **xóa mềm** bản ghi (ẩn khỏi task, ghi lịch sử), file vẫn nằm trong Storage để khôi phục khi cần; việc dọn file đã xóa quá 30 ngày đưa vào lịch dọn tự động ở Tuần 5.
- Giữ dòng nhắc cũ trên khung tải file: **"Che thông tin bệnh nhân trước khi đính kèm."**

### 2.4 Dữ liệu test 5.000 task

Kế hoạch tổng ghi script Node `seed-loadtest.ts`, nhưng script đó cần **khóa `service_role`** chạy trên máy, mà ta đã thống nhất tôi không cầm khóa này (và Supabase CLI đang bị Smart App Control chặn). Nên đổi cách làm, kết quả giữ nguyên:

- Hai file SQL **không phải migration**, đặt ở `supabase/scripts/`, tôi chạy trong **SQL Editor** như các tuần trước:
  - `loadtest_seed.sql`: tạo 9 người thử (3 BA, 6 DEV, email `@test.local`, **không đăng nhập được**: không mật khẩu, bị khóa sẵn), rồi sinh **5.000 task** theo đúng tỷ lệ của `LoadTest.gs`: trải 36 tháng, phần lớn đã Hoàn thành, đủ 9 trạng thái, đủ đơn vị / loại / phân hệ; kèm nhật ký trạng thái, bình luận, lịch sử và giờ làm việc hợp lệ (tính bằng `work_hours`). Mọi dòng gắn `legacy_ref = 'LOADTEST'`. Chạy lại không tạo trùng.
  - `loadtest_reset.sql`: xóa sạch mọi thứ gắn `LOADTEST` và 9 người `@test.local`, in ra số dòng còn lại (phải bằng 0). Chạy trước go-live (Tuần 6), như kế hoạch tổng mục 7.1.
- Mã task test **không chiếm số thật**: sau khi xóa, chạy lại bộ đếm để task thật đầu tiên vẫn là `DTP-0001` (hoặc nối tiếp số cuối của file Excel khi chuyển dữ liệu ở Tuần 6).
- Task test hiện cho Team Lead như task thật (để đo tốc độ đúng thực tế); dòng test có nhãn nhỏ "Dữ liệu test" để không lẫn.
- Bản 20.000 task để đo lần cuối ở Tuần 5 như kế hoạch tổng.

---

## 3. Phía web

| Phần | Việc |
|---|---|
| Lớp gọi dữ liệu `web/src/api/tasks.ts` | Gọi các hàm SQL ở mục 2.2; đổi mã lỗi sang câu tiếng Việt; dùng chung kiểu sinh từ CSDL |
| Bộ nhớ đệm | Dùng **TanStack Query (vue-query)**: mở lại trang hiện ngay dữ liệu lần trước rồi cập nhật ngầm; lưu xong tự làm mới danh sách và chi tiết |
| Danh sách (`TaskListView`) | Thay dữ liệu giả bằng `task_search`; bộ lọc giữ trên thanh địa chỉ (`?status=TODO&unit=…`) để gửi link được và bấm Quay lại không mất lọc; ô tìm kiếm chờ 300 ms sau khi ngừng gõ mới gọi; điện thoại hiện dạng thẻ |
| Bộ lọc đã lưu | Menu "Bộ lọc của tôi": Lưu bộ lọc hiện tại, đổi tên, xóa; Team Lead có thêm ô "Chia sẻ cho cả nhóm" (bảng `filters` đã có RLS) |
| Form tạo / sửa (`TaskFormView`) | Lưu thật bằng `task_save`; chọn đơn vị nhiều mục có tìm theo bí danh; chọn mẫu phiếu (`templates`) điền sẵn đường dẫn menu / RPT; báo lỗi ngay dưới ô sai; rời trang khi chưa lưu thì hỏi lại; gặp xung đột `version` thì hiện nút "Tải bản mới nhất" |
| Chi tiết (`TaskDetail`) | Dữ liệu từ `task_detail`; 3 tab Bình luận / File / Lịch sử; nút Sửa, Xóa nháp theo quyền; khối chuyển trạng thái giữ giao diện nhưng mờ ("Có ở Tuần 4") |
| Đính kèm | Vùng kéo thả + nút chọn file + **dán Ctrl+V** khi ngăn kéo đang mở; thanh tiến trình; ảnh hiện thu nhỏ, bấm xem lớn; PDF / Word / Excel mở link có hạn |
| Bình luận | Ô soạn có gợi ý `@tên`; Ctrl+Enter để gửi; hiện tên được nhắc tô màu; xóa có hỏi lại |
| Ctrl+K | Tìm task thật theo mã / tiêu đề (dùng `task_search`, 8 kết quả) |
| Dải "Dữ liệu mẫu" | Gỡ khỏi Danh sách / Chi tiết / Form; giữ ở Board, Hàng chờ, Việc của tôi, Dashboard |

Làm trên nhánh `tuan3-task`, có link xem trước của Cloudflare. **Lưu ý:** link xem trước dùng **chung CSDL thật** (chỉ có 1 project production), nên task tạo khi thử ở link xem trước cũng nằm trên CSDL; tôi sẽ tạo task thử có tiêu đề bắt đầu bằng `[THỬ]` và xóa đi sau khi xong.

---

## 4. Việc cần bạn làm

| Khi nào | Việc | Ghi chú |
|---|---|---|
| Đầu tuần | Đăng nhập Supabase Dashboard trong trình duyệt của app (nếu phiên đã hết hạn) | Để tôi áp migration, tạo bucket, chạy dữ liệu test |
| Ngày 2 (chỉ khi chọn Drive) | **Tự dán Client Secret Google** vào Supabase → Edge Functions → Secrets; rồi bấm "Kết nối Google Drive" ở Cài đặt, đăng nhập `hohuunhandt1@gmail.com` và tự bấm cho phép | Tôi không xem Client Secret, không bấm cấp quyền thay bạn |
| Ngày 4 | Thử bằng tài khoản BA `hohuunhandt1@gmail.com`: tạo, sửa, đính kèm ảnh bằng Ctrl+V, nhắc tên `@` | Nên thử cả trên điện thoại |
| Ngày 5 | Thử tổng, góp ý, duyệt gộp `main` | |

Nếu chọn Supabase Storage thì không cần bạn tạo khóa hay mật khẩu nào trong tuần này.

---

## 5. Quyết định cần bạn chốt

| # | Câu hỏi | Đề xuất của tôi |
|---|---|---|
| 1 | Phạm vi tuần | **Đúng như mục 1**: task thật ở Danh sách / Form / Chi tiết; chuyển trạng thái, Board, Hàng chờ, Việc của tôi để Tuần 4 (task mới đứng ở Nháp trong tuần này) |
| 2 | Dữ liệu test 5.000 task | **Chạy thẳng trên CSDL thật ngay tuần này** (app chưa go-live), gắn nhãn `LOADTEST`, xóa sạch trước go-live; sinh bằng **SQL trong SQL Editor** thay cho script Node (mục 2.4) |
| 3 | Bộ lọc đã lưu | Mỗi người lưu bộ lọc riêng; **chỉ Team Lead** được chia sẻ bộ lọc cho cả nhóm |
| 4 | File đính kèm lưu ở đâu, giới hạn bao nhiêu (so sánh ở mục 2.3) | **Lưu trên Google Drive của `hohuunhandt1` (phương án B)**: 5 TB đủ dùng nhiều năm, không tốn phí, giống cách bản cũ đang làm; đổi lại thêm khoảng 1,5 ngày công. Giới hạn **10 MB/file** (Team Lead đổi được); ảnh **tự nén** sang WebP 1.600 px; loại file như bản cũ; xóa là **xóa mềm** (khôi phục được 30 ngày). Nếu muốn đơn giản và nhanh nhất thì chọn A (Supabase Storage, 1 GB), khi gần đầy sẽ nâng gói hoặc chuyển file cũ sang Drive |
| 5 | Nhắc tên `@` | Chỉ gợi ý **người xem được task** (tránh nhắc DEV vào task Nháp mà DEV không thấy). Báo cho người được nhắc làm ở Tuần 5 cùng chuông thông báo; tuần này chỉ lưu lại ai được nhắc |
| 6 | Sửa bình luận | **Không cho sửa**, chỉ xóa rồi viết lại (giống bản cũ, giữ lịch sử trao đổi rõ ràng) |

---

## 6. Lịch làm việc dự kiến

| Ngày | Việc |
|---|---|
| 1 | Migration `0012_task_crud`: `task_perms`, `task_save`, `task_delete_draft`, `task_search`, `task_detail`; test SQL; áp lên Supabase |
| 2 | Bình luận, đính kèm (hàm SQL + bucket + chính sách Storage); `loadtest_seed.sql` chạy 5.000 task; đo tốc độ, thêm index nếu cần |
| 3 | Web: lớp gọi dữ liệu + vue-query; Danh sách thật (lọc, tìm, phân trang, bộ lọc đã lưu); Ctrl+K |
| 4 | Web: Form tạo / sửa; Chi tiết (bình luận @, file, dán Ctrl+V, nén ảnh, lịch sử); thử bằng tài khoản BA (cần bạn) |
| 5 (+1,5 ngày nếu chọn Drive) | Edge Function `drive-files`, nút "Kết nối Google Drive", xem file qua Edge Function |
| 6 | Thử 3 vai trò, điện thoại, chế độ tối, 2 người sửa cùng lúc; đo tốc độ trên trang thật; sửa lỗi; **bạn thử và duyệt**; gộp `main` |

---

## 7. Test

| Loại | Nội dung |
|---|---|
| SQL (`supabase/tests/tuan3_test.sql`, tự hoàn tác như Tuần 1–2) | Quyền sửa / xóa theo vai trò và trạng thái (đủ ca như `canEdit` / `canDelete` cũ); kiểm tra dữ liệu nhập (tiêu đề trống, đơn vị lạ, người thực hiện không phải DEV, DEV chọn người thực hiện); xung đột `version`; mỗi trường đổi ghi đúng 1 dòng lịch sử, không đổi gì thì không tăng `version`; `task_search` không trả task người đó không được xem; tìm không dấu và tìm theo mã; bình luận nhắc người không xem được task bị loại; xóa bình luận / file đúng người; người bị khóa không gọi được hàm nào |
| Vitest | Dựng tham số lọc từ thanh địa chỉ và ngược lại; tính kích thước ảnh khi nén; tách `@tên` trong bình luận; kiểm tra loại / dung lượng file; đổi mã lỗi sang câu tiếng Việt |
| Đo tốc độ (5.000 task) | `EXPLAIN ANALYZE` cho trang 1 danh sách, lọc theo trạng thái + đơn vị, tìm 2 từ, mở chi tiết; đo thời gian thật trên trình duyệt ở trang chính. Mục tiêu dưới 0,5 giây |
| Thử tay trên trình duyệt | Tạo / sửa / xóa nháp bằng 3 vai trò; 2 người sửa cùng task; dán ảnh Ctrl+V; file quá 10 MB bị từ chối; link file hết hạn sau 10 phút; điện thoại 375 px; chế độ tối |

---

## 8. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Hàm quyền SQL lệch với bản cũ, người dùng thấy / sửa được task không nên | Test SQL lấy đúng các ca của `TaskService.gs`; web chỉ ẩn nút, máy chủ mới là nơi chặn |
| Tìm kiếm chậm khi dữ liệu lớn | Đã có index toàn văn và trigram từ Tuần 1; đo bằng `EXPLAIN ANALYZE` với 5.000 task ngay ngày 2, thêm index nếu cần |
| Tải file lên xong nhưng ghi bản ghi lỗi, để lại file mồ côi | Ghi bản ghi ngay sau khi tải; lỗi thì web tự xóa file vừa tải; lịch dọn Tuần 5 quét thêm file không có bản ghi |
| Ảnh chụp có thông tin bệnh nhân | Giữ dòng nhắc che thông tin; Team Lead xóa được mọi file |
| Dữ liệu test lẫn với dữ liệu thật trước go-live | Mọi dòng test gắn `LOADTEST` và nhãn "Dữ liệu test"; script xóa in số dòng còn lại; chạy xóa là điều kiện go-live |
| Mạng bệnh viện chặn tải file lên `*.supabase.co` | Thử tải file từ máy ở bệnh viện trong tuần; nếu bị chặn, báo để tính phương án (ví dụ qua tên miền riêng) |

## 9. Kết quả (cập nhật 19/12/2026)

### 9.1 Đã xong, đã kiểm tra

| Phần | Kết quả |
|---|---|
| CSDL (migration `20261220000012_task_crud.sql`) | Đã chạy trên production. Test SQL `tuan3_test.sql`: **15/15 đạt** |
| Edge Function `drive-files` | Đã triển khai. Gọi khi chưa đăng nhập bị chặn; link quay về sai bị chặn |
| Dữ liệu test 5.000 task | Đã nạp (task gắn nhãn "Dữ liệu test"); xóa bằng `loadtest_reset.sql` trước khi chạy chính thức |
| Tốc độ (Team Lead, 5.000 task) | Trang 1: 21 ms · lọc trạng thái + đơn vị: 2 ms · tìm "phieu in": 31 ms · tìm mã: 38 ms · trang 50: 41 ms · chi tiết: 4 ms. Đều dưới mục tiêu 500 ms |
| Test web (Vitest) | **59/59 đạt** (thêm `tests/tuan3.test.ts`: bộ lọc ↔ URL, kiểm tra file, thu nhỏ ảnh, nhắc tên @, đổi lỗi sang tiếng Việt) |

Thử trên trình duyệt bằng tài khoản Team Lead (bản chạy trên máy):

- Danh sách: 4.971 task (Team Lead không thấy 29 nháp của người khác, đúng quy tắc); lọc nhanh "Đang mở" 471; tìm "phieu in" 175; BVĐK Tỉnh + Hoàn thành 228 task, 5 trang; bộ lọc nằm trên URL; lưu / áp dụng / xóa bộ lọc đã lưu.
- Chi tiết: thông tin, giờ theo bước, lịch sử chuyển trạng thái và sửa thông tin hiện đúng tên người.
- Bình luận: gợi ý @ chỉ gồm người xem được task (tài khoản thử tải đã khóa không hiện); gửi bằng Ctrl+Enter; tên được nhắc tô màu; xóa bình luận.
- Tạo task: báo đủ 4 lỗi khi để trống; tìm đơn vị bằng bí danh "TTYT TNG"; lưu ra DTP-5016 (Nháp).
- Sửa: đổi ưu tiên ghi lịch sử "Trung bình → Cao"; rời trang khi chưa lưu thì hỏi lại; giả lập người khác sửa cùng lúc → báo xung đột, nút "Tải bản mới nhất" tải đúng bản mới.
- Xóa nháp DTP-5016: có hỏi lại, xóa xong đóng ngăn chi tiết.
- Ctrl+K: đứng ở Board gõ "467" mở DTP-0467 thật.
- Cài đặt → Lưu file: hiện "Chưa kết nối" và nút "Kết nối Google Drive".

Lỗi tìm ra khi thử và đã sửa: bộ lọc đã lưu không sáng khi đang dùng; dòng lịch sử dính chữ; chọn tên @ xong mất con trỏ nên Ctrl+Enter không gửi; nút xóa bình luận ẩn hẳn (điện thoại không bấm được); Ctrl+K gõ số trơn không ra task.

### 9.2 Google Drive (đã kết nối 19/12/2026)

- Thiết lập: thêm địa chỉ chuyển hướng `.../functions/v1/drive-files` vào OAuth client; lưu `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` trong Supabase Secrets; **bật Google Drive API** cho dự án `yeucauhisdongthap` (thiếu bước này thì cấp quyền xong vẫn báo "Không tạo được thư mục"); kết nối bằng `hohuunhandt1@gmail.com`.
- Thử trên task nháp DTP-5017 (đã xóa sau khi thử): ảnh PNG 339 KB tự nén thành WebP 198 KB, 1.600×1.067 px; file TXT tải lên; xem và tải về đúng nội dung, đúng dung lượng; ảnh xem trước hiện; gỡ file (ghi lịch sử `_detach`); máy chủ chặn file 11 MB ("File quá lớn") và file .exe.
- Sửa thêm: lỗi tạo thư mục Drive giờ đưa về Cài đặt kèm lý do thay vì hiện chữ thô.
- Thư mục của web trên Drive đã đổi tên thành "YeuCauHIS_DongThap - File dinh kem (web)" (19/12) để không trùng với thư mục "QuanLyTask_DTP - File dinh kem" của bản Apps Script cũ; web nhận thư mục theo mã nên đổi tên không ảnh hưởng.
- Chưa thử: dán ảnh Ctrl+V và kéo thả (công cụ thử không làm được, cần bạn thử tay).

### 9.3 Chưa thử được, chờ bạn

- **Đăng nhập bằng BA / DEV**: kiểm tra BA không thấy nháp của người khác, DEV chỉ tạo được Bug.

### 9.4 Ghi chú

- Dữ liệu test đã xóa 19/12/2026 bằng `loadtest_reset.sql` (5.000 task LOADTEST, 9 tài khoản thử, các nháp thử đã xóa mềm DTP-5016..5018). CSDL còn 0 task, task thật đầu tiên sẽ là DTP-0001. File thử trên Drive (DTP-5017, DTP-5018) vẫn còn trong thư mục, xóa tay nếu muốn.
- Đã bỏ toàn bộ dữ liệu mẫu trong code (19/12): Việc của tôi, Board, Hàng chờ (Tuần 4) và Dashboard (Tuần 5) tạm hiện trang "có ở Tuần …"; chuông thông báo trống đến Tuần 4; mục Ngày lễ đọc bảng `holidays` thật (hiện chưa có ngày nào, nhập ở Tuần 5).
