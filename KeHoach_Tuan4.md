# Kế hoạch chi tiết Tuần 4: chạy hết vòng đời task (chuyển trạng thái, Hàng chờ, Board, Việc của tôi)

**Trạng thái:** đã duyệt (19/12/2026), đã làm xong và thử xong trên nhánh `tuan4-workflow`; chờ bạn đồng ý gộp `main`. Kết quả ở mục 9.

**Căn cứ:** `KeHoach_NangCap_Web_Supabase.md` mục 3 (ánh xạ `WorkflowService.gs`, `WorkTime.gs`), 5 (hiệu năng, Realtime), 9 (lộ trình Tuần 4); bản cũ `src/WorkflowService.gs` (12 bước chuyển, cộng giờ, xác nhận hàng loạt, Board, cảnh báo ngưỡng), `src/Config.gs` (`TRANSITION_SEED`, `SLA_DAYS`, ngưỡng); bản mẫu giao diện Tuần 1 đã duyệt (Board, Hàng chờ, Việc của tôi; lấy lại từ lịch sử git).
**Điều kiện bắt đầu (đã đủ):** Tuần 3 đã gộp `main` (tạo / sửa / tra cứu task thật, bình luận, file Drive); CSDL đã có sẵn đủ cột cho vòng đời task (`submitted_at`, `approved_at`, `dev_hours`, `ba_test_hours`, `lead_wait_hours`…), bảng `transitions` (12 bước), `status_log`, hàm `work_hours` / `add_work_days`.

---

## 1. Mục tiêu và kết quả bàn giao

Cuối Tuần 4, trên `https://yeucauhisdongthap.pages.dev`:

| # | Kết quả | Cách kiểm tra |
|---|---|---|
| 1 | **Đủ 12 bước chuyển** như bản cũ, nút hiện đúng người đúng lúc: BA **Gửi Team Lead duyệt** hoặc **Tự duyệt & giao DEV** (người có quyền tự duyệt); Team Lead **Duyệt** (chọn DEV, ưu tiên, hạn) / **Không duyệt** (bắt buộc lý do); DEV **Thực hiện** → **Đã xong & upcode** (bắt buộc RPT code + đường dẫn chức năng); BA **Kiểm tra OK / chưa OK** (chưa OK bắt buộc mô tả lỗi); DEV **Nhận fix**; Team Lead **Xác nhận hoàn thành** hoặc **trả về DEV** (bắt buộc lý do) | Đi một task từ Nháp tới Hoàn thành bằng 3 tài khoản BA, Team Lead, DEV |
| 2 | **Đo giờ làm việc theo bước** như bản cũ: thời gian ở mỗi trạng thái cộng vào giờ chờ Team Lead / giờ DEV / giờ BA test (chỉ tính 07:30–11:30, 13:30–17:00, thứ 2–6, trừ ngày lễ); hiện ở khối "Thời gian theo bước" và dòng thời gian trong chi tiết task | Chuyển vài bước, xem số giờ từng bên |
| 3 | **Hạn tự tính theo SLA** khi duyệt mà để trống hạn (Khẩn 1, Cao 3, Trung bình 5, Thấp 10 ngày làm việc) | Duyệt task ưu tiên Cao, hạn = +3 ngày làm việc |
| 4 | **Không ghi đè nhau**: 2 người bấm chuyển cùng lúc, người sau nhận "Task vừa được người khác cập nhật" | Mở cùng task ở 2 trình duyệt |
| 5 | **Hàng chờ Team Lead**: 2 nhóm "Chờ duyệt" và "Chờ xác nhận hoàn thành"; **xác nhận nhiều task cùng lúc** (tối đa 100), task nào lỗi báo riêng task đó | Chọn 3 task Chờ xác nhận, bấm Xác nhận |
| 6 | **Board Kanban** 9 cột trạng thái: task đang mở + task hoàn thành trong 14 ngày; **kéo thả** sang cột được phép (bước cần nhập thêm thì mở hộp thoại); lọc theo đơn vị, DEV, "việc của tôi", tìm nhanh; cảnh báo cột Đang làm vượt giới hạn 8 task | Kéo task từ Chờ DEV sang Đang làm bằng tài khoản DEV |
| 7 | **Tự cập nhật (Realtime)**: người khác chuyển trạng thái / sửa task thì Board, Danh sách, Hàng chờ, chi tiết đang mở tự đổi theo, không phải tải lại | 2 trình duyệt cạnh nhau |
| 8 | **Việc của tôi** (trang chủ) bằng dữ liệu thật theo giao diện đã duyệt Tuần 1: các ô đếm (Team Lead: Chờ tôi duyệt, Chờ tôi xác nhận; mọi người: Bị trả lỗi / Cần bổ sung, Quá hạn, Vượt ngưỡng), danh sách "Việc ưu tiên của tôi" (task đang chờ chính mình xử lý, kèm việc phải làm), "Hoạt động gần đây của nhóm" | Đăng nhập từng vai trò, số đếm khớp với Danh sách |
| 9 | **Cảnh báo ngưỡng** như bản cũ: DEV chưa nhận việc quá 3 ngày làm việc ("Quá hạn nhận"), BA chưa test quá 1 ngày ("Quá hạn test"); hiện nhãn trên Board, Danh sách, Việc của tôi | Kiểm bằng test SQL (giả lập thời gian) |
| 10 | **Tốc độ** với 5.000 task: mở Board, Việc của tôi, Hàng chờ **dưới 0,5 giây**; chuyển trạng thái **dưới 0,3 giây** (chỉ tiêu mục 1.3 kế hoạch tổng) | `EXPLAIN ANALYZE` + đo trên trình duyệt, ghi vào mục 9 |

**Chưa làm trong Tuần 4 (để Tuần 5):** chuông thông báo trong app, email / Telegram khi chuyển trạng thái hoặc được nhắc tên, email tổng hợp 8h, Dashboard và báo cáo thời gian, xuất Excel, trang Quản trị (ngày lễ, mẫu phiếu, cấu hình), đo với 20.000 task. Tuần này các sự kiện cần báo **vẫn được ghi lại** (`status_log`, bình luận) để Tuần 5 chỉ việc gửi.

---

## 2. Thiết kế phía máy chủ

### 2.1 Nguyên tắc (giữ như Tuần 3)

- Mọi thao tác ghi qua **hàm SQL** `security definer`, `search_path = ''`; kiểm quyền trong hàm, máy chủ là nơi chặn, web chỉ ẩn / hiện nút. Đọc qua RLS.
- Lỗi trả mã `VALIDATION` / `FORBIDDEN` / `NOT_FOUND` / `CONFLICT` kèm câu tiếng Việt như bản cũ.
- Một migration mới: `supabase/migrations/20261221000013_workflow.sql`, áp qua SQL Editor như các tuần trước.

### 2.2 Các hàm SQL

| Hàm | Việc | Chuyển từ |
|---|---|---|
| `task_actions(task)` | Danh sách nút người đang đăng nhập được bấm: đọc bảng `transitions` (vai trò + điều kiện người tạo / DEV được giao / người test / quyền tự duyệt), kèm trường phải nhập và có bắt buộc lý do không. Trả trong `task_detail`, Board, Hàng chờ | `actionsFor`, `allowed_` |
| `task_transition(id, to, version, input)` | Chuyển 1 task: khóa đúng 1 dòng, so `version`, kiểm quyền, kiểm điều kiện từng bước (mục 2.3), cộng giờ làm việc ở trạng thái cũ vào đúng bên, ghi các mốc thời gian, `status_log`, `history`, bình luận lý do; tăng `version` | `doTransition_` |
| `task_transition_bulk(items, to, comment)` | Chuyển nhiều task (Hàng chờ: xác nhận hoàn thành / duyệt), mỗi task chạy riêng, trả `{ok: [...], failed: [{id, message}]}`; tối đa 100 | `bulk` |
| `board_tasks(q)` | Task đang mở + hoàn thành trong `BOARD_DONE_DAYS` ngày; chỉ cột cần cho thẻ; kèm số giờ đã nằm ở trạng thái hiện tại và cảnh báo ngưỡng; lọc đơn vị / DEV / của tôi / chữ | `board`, `ageInfo` |
| `my_work()` | Một lần gọi cho trang Việc của tôi: các số đếm, danh sách task đang chờ chính mình (theo bảng "ai đang phải xử lý" của bản cũ), 20 hoạt động gần đây của nhóm (chỉ task mình xem được) | `WAITING`, `waitingFor_` |
| `task_detail` (sửa) | Thêm: nút chuyển, "đang chờ ai làm gì", số giờ ở trạng thái hiện tại, dòng thời gian từ `status_log` | `decorate` |
| `task_search` (sửa) | Thêm nhãn cảnh báo ngưỡng vào mỗi dòng; lọc nhanh "Vượt ngưỡng" | |

Hàng chờ Team Lead dùng lại `task_search` với 2 lọc nhanh đã có (`myApproval`, `myConfirm`).

### 2.3 Quy tắc từng bước (giữ nguyên bản cũ)

- **Gửi duyệt / Tự duyệt:** phải đủ tiêu đề, mô tả; BA và Team Lead phải có loại, đơn vị. Thiếu thì báo "Hãy bấm Sửa để bổ sung: …".
- **Gửi duyệt lại** (sau Cần bổ sung): phải có chỉnh sửa hoặc bình luận mới kể từ lúc bị trả về.
- **Duyệt / Tự duyệt:** bắt buộc chọn DEV (đang hoạt động) và ưu tiên; để trống hạn thì tự tính theo SLA; ghi người duyệt và cách duyệt (Team Lead / tự duyệt). Người test mặc định là người tạo.
- **Không duyệt:** bắt buộc lý do, lưu vào "lý do trả về", tăng số lần trả về.
- **Đã xong & upcode:** bắt buộc RPT code / tên report và đường dẫn chức năng trên site chính (nhập ngay trong hộp thoại).
- **Kiểm tra chưa OK / Team Lead trả về DEV:** bắt buộc mô tả, tăng số lần mở lại.
- **Xác nhận hoàn thành:** chặn nếu còn task con chưa xong.
- **Cộng giờ:** giờ ở Chờ duyệt và Chờ xác nhận → giờ chờ Team Lead; Chờ DEV, Đang làm, Chưa OK → giờ DEV; Chờ test → giờ BA test. Thời gian ở Nháp không tính.
- **Kiểm tra quyền:** Team Lead test thay được mọi task; BA test task mình là người test hoặc người tạo; DEV chỉ bấm task giao cho mình.

### 2.4 Realtime

Bật Supabase Realtime cho bảng `tasks` (Realtime tự áp RLS: ai không xem được task thì không nhận thay đổi). Web nghe thay đổi rồi làm mới đúng phần đang hiện (Board, Danh sách, Hàng chờ, chi tiết). Gói Free cho 200 kết nối đồng thời, đủ cho nhóm 10–20 người.

### 2.5 Dữ liệu để thử

- **Nạp lại 5.000 task test** (`loadtest_seed.sql`) để đo tốc độ Board / Việc của tôi / Hàng chờ, rồi **xóa ngay cuối tuần** bằng `loadtest_reset.sql` (bạn không muốn thấy dữ liệu test lâu).
- Thử vòng đời bằng vài task tiêu đề bắt đầu bằng `[THỬ]`, xóa sau khi xong; bộ đếm mã task đặt lại như lần trước.
- Task **DTP-0001 "test phiếu"** bạn tạo bằng BA: giữ để bạn thử tiếp, xóa trước go-live.

---

## 3. Phía web

| Phần | Việc |
|---|---|
| Lớp gọi dữ liệu | `api/workflow.ts`: chuyển 1 task, chuyển nhiều task, Board, Việc của tôi; nghe Realtime rồi làm mới vue-query |
| Hộp thoại chuyển bước (dùng chung) | Một hộp thoại cho mọi nơi (chi tiết, Board, Hàng chờ): bước Duyệt hiện chọn DEV / ưu tiên / hạn (gợi ý hạn SLA); Đã xong hiện RPT code / đường dẫn; bước bắt buộc lý do có ô lý do; bước không cần nhập gì thì chuyển luôn. Lấy lại giao diện bản mẫu đã duyệt |
| Chi tiết task | Thay khung "có ở Tuần 4" bằng **các nút chuyển thật** + dòng "Đang chờ: DEV Nguyễn A – bấm Thực hiện"; khối thời gian theo bước chạy bằng số thật; tab Lịch sử thêm dòng thời gian chuyển trạng thái (ai, lúc nào, ở bước trước bao lâu, lý do) |
| Board (`/board`) | 9 cột, thẻ gọn (mã, tiêu đề, đơn vị, ưu tiên, DEV, hạn, nhãn cảnh báo); kéo thả chỉ sang cột hợp lệ (cột không hợp lệ mờ đi khi đang kéo); điện thoại cuộn ngang từng cột; bấm thẻ mở ngăn chi tiết |
| Hàng chờ (`/hang-cho`, chỉ Team Lead) | 2 tab Chờ duyệt / Chờ xác nhận; Duyệt / Không duyệt từng task; tick nhiều task rồi Xác nhận hoàn thành một lần; số đếm trên thanh bên |
| Việc của tôi (`/`) | Ô đếm, Việc ưu tiên của tôi, Hoạt động gần đây theo bản mẫu Tuần 1 |
| Danh sách | Nhãn "Quá hạn nhận / Quá hạn test"; lọc nhanh "Vượt ngưỡng"; tự cập nhật |
| Chuông thông báo | Vẫn trống, sửa dòng chữ thành "có ở **Tuần 5**" cho đúng kế hoạch tổng (hiện đang ghi nhầm Tuần 4) |

---

## 4. Việc cần bạn làm

| Khi nào | Việc | Ghi chú |
|---|---|---|
| Đầu tuần | Đăng nhập Supabase Dashboard và web trong trình duyệt của app (Ctrl+Shift+B) | Để tôi áp migration, triển khai hàm Drive còn tồn từ Tuần 3, nạp dữ liệu test |
| Ngày 2 | **Mời 1 tài khoản DEV** để thử (một Gmail khác bạn dùng được) ở Cài đặt → Thành viên | Thiếu DEV thì không đi hết vòng đời được: chỉ DEV bấm được Thực hiện / Đã xong |
| Ngày 5 | Đi một vòng task bằng 3 tài khoản (BA tạo → Team Lead duyệt → DEV làm → BA test → Team Lead xác nhận), thử trên điện thoại | |
| Ngày 6 | Thử tổng, duyệt gộp `main` | |

---

## 5. Quyết định cần bạn chốt

| # | Câu hỏi | Đề xuất của tôi |
|---|---|---|
| 1 | Phạm vi tuần | **Đúng như mục 1**; thông báo (chuông, email, Telegram) để Tuần 5 như kế hoạch tổng |
| 2 | Kéo thả trên Board | **Cho kéo thả**, chỉ thả được vào cột hợp lệ với người đang kéo; bước cần nhập thêm (duyệt, lý do, RPT) thì mở hộp thoại trước khi chuyển |
| 3 | Giới hạn cột Đang làm (8 task) | **Chỉ cảnh báo** (số đếm cột chuyển đỏ), không chặn, giống bản cũ |
| 4 | Hạn hoàn thành | **Tự tính theo SLA khi duyệt nếu để trống**, Team Lead sửa được trong hộp thoại Duyệt. Lưu ý: bảng ngày lễ đang trống nên hạn chưa trừ ngày lễ cho tới khi nhập ngày lễ (Tuần 5, hoặc bạn gửi danh sách ngày lễ 2027 để tôi nạp sớm) |
| 5 | Dữ liệu test | **Nạp lại 5.000 task để đo tốc độ, xóa ngay cuối tuần** |
| 6 | Tài khoản DEV để thử | **Bạn mời 1 Gmail làm DEV** (ví dụ một Gmail cá nhân khác); thu hồi sau UAT như tài khoản BA thử |

---

## 6. Lịch làm việc dự kiến

| Ngày | Việc |
|---|---|
| 1 | Việc tồn Tuần 3 (triển khai hàm Drive, đẩy phần đổi tên bộ lọc); migration `0013_workflow`: `task_actions`, `task_transition`, `task_transition_bulk`; test SQL |
| 2 | `board_tasks`, `my_work`, sửa `task_detail` / `task_search`; bật Realtime; nạp 5.000 task, đo tốc độ, thêm index nếu cần |
| 3 | Web: hộp thoại chuyển bước, nút trong chi tiết, dòng thời gian; Hàng chờ Team Lead + xác nhận hàng loạt |
| 4 | Web: Board kéo thả, Việc của tôi, nhãn ngưỡng, tự cập nhật |
| 5 | Thử 3 vai trò, 2 người thao tác cùng lúc, điện thoại, chế độ tối; sửa lỗi; bạn thử một vòng |
| 6 | Xóa dữ liệu test, ghi kết quả mục 9, bạn duyệt, gộp `main` |

---

## 7. Test

| Loại | Nội dung |
|---|---|
| SQL (`supabase/tests/tuan4_test.sql`, tự hoàn tác) | Đủ 12 bước: đúng vai trò bấm được, sai vai trò / sai người bị chặn; tự duyệt chỉ người có quyền; bước bắt buộc lý do; duyệt thiếu DEV; hạn SLA; Đã xong thiếu RPT; gửi lại không sửa gì bị chặn; task con chưa xong chặn xác nhận; xung đột `version`; cộng giờ đúng bên; `status_log` / `history` ghi đúng; chuyển hàng loạt có task lỗi; người bị khóa không chuyển được; `board_tasks` / `my_work` không lộ task người đó không được xem; cảnh báo ngưỡng |
| Vitest | Ai đang phải xử lý task; cột nào thả được khi kéo; hộp thoại chuyển bước hiện đúng trường cần nhập |
| Đo tốc độ (5.000 task) | `EXPLAIN ANALYZE` cho `board_tasks`, `my_work`, Hàng chờ, `task_transition`; đo trên trình duyệt ở trang chính |
| Thử tay | Một vòng đời đủ bằng 3 tài khoản; vòng sửa lỗi (chưa OK → nhận fix → test lại); Team Lead trả về DEV; kéo thả; 2 trình duyệt tự cập nhật; điện thoại 375 px; chế độ tối |

---

## 8. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| Quy tắc chuyển bước lệch bản cũ | Test SQL lấy đúng các ca của `WorkflowService.gs`; điều kiện đọc từ bảng `transitions` đã chép nguyên `TRANSITION_SEED` |
| Giờ làm việc tính sai (qua đêm, cuối tuần, giờ nghỉ trưa) | Dùng chung hàm `work_hours` đã test ở Tuần 1; thêm ca chuyển bước qua đêm / qua cuối tuần |
| Chưa có ngày lễ nên hạn và giờ chưa trừ ngày lễ | Ghi rõ trong mục 5; nhập ngày lễ trước go-live (Tuần 5) |
| Kéo thả trên điện thoại khó dùng | Trên điện thoại dùng nút trong thẻ / ngăn chi tiết, kéo thả chỉ là cách nhanh trên máy tính |
| Realtime bị chặn ở mạng bệnh viện (WebSocket) | Không có Realtime vẫn dùng được: trang tự làm mới khi quay lại tab và sau mỗi thao tác; thử từ máy ở bệnh viện |
| Thiếu tài khoản DEV để thử | Test SQL giả lập đủ vai trò; thử tay cần bạn mời 1 DEV (mục 4) |

## 9. Kết quả

### 9.1 Đã bàn giao

| Phần | Nội dung |
|---|---|
| CSDL – migration `20261221000013_workflow.sql` | `task_transition` (12 bước, kiểm tra vai trò / người / phiên bản, bắt buộc lý do, DEV khi duyệt, RPT + đường dẫn khi xong, gửi lại phải có sửa / bình luận, task con chặn xác nhận, cộng giờ 3 chặng, hạn SLA khi để trống), `task_transition_bulk` (≤ 100, task lỗi báo riêng), `task_actions`, `board_tasks`, `my_work`, `task_search` thêm lọc `threshold` + nhãn cảnh báo, `task_detail` thêm nút / đang chờ ai / giờ ở bước / cảnh báo; bình luận loại `NOTE`; Realtime trên bảng `tasks` |
| CSDL – migration `20261221000014_workflow_speed.sql` | Tách phần tính giờ thành `_wh(...)` thuần + `_work_ctx()`: danh sách nhiều task chỉ đọc khung giờ / ngày lễ 1 lần; Board tính nút cả bảng 1 lần. `work_hours` giữ nguyên kết quả (so 3.000 cặp thời điểm ngẫu nhiên với bản cũ: khớp hết) |
| Web | `api/workflow.ts`, `stores/workflow.ts`, hộp thoại chuyển bước dùng chung; Chi tiết task có nút thật, "đang chờ ai làm gì", giờ ở bước hiện tại, lý do trả về / chưa OK, số lần bị trả về; Hàng chờ Team Lead (2 tab, xác nhận hàng loạt); Board 9 cột kéo thả (chỉ thả được cột hợp lệ, hỏi lại khi vượt WIP 8, nhóm theo DEV / BA test / đơn vị); Việc của tôi (thẻ đếm theo vai trò, việc đang chờ mình, hoạt động gần đây); lọc nhanh "Vượt ngưỡng", "Tôi cần fix"; số đếm trên menu; Realtime tự làm mới; chuông ghi "có ở Tuần 5" |
| Script | `loadtest_measure.sql` thêm Board / Việc của tôi / Hàng chờ / Vượt ngưỡng; `loadtest_measure_transition.sql` (đo chuyển trạng thái, tự hoàn tác); `loadtest_reset.sql` xóa thêm task tiêu đề `[THỬ]…` |

### 9.2 Test

| Loại | Kết quả |
|---|---|
| SQL | Tuần 1: 33/33 · Tuần 3: 15/15 · Tuần 4: 14/14 (chạy cả khi có 5.000 task test trong CSDL) |
| Vitest | 66/66 (thêm `tests/tuan4.test.ts`); `vue-tsc` và build đạt |
| Tốc độ (5.000 task, quyền Team Lead) | Board 1.064 → **77 ms** · Việc của tôi 529 → **44 ms** · Vượt ngưỡng 286 → **28 ms** · Hàng chờ **5 ms** · chuyển trạng thái trung bình **9 ms** (mục tiêu 500 / 300 ms) |
| Thử tay (19/12) | Đủ 12 bước trên giao diện bằng Team Lead, BA, DEV 1: gửi duyệt, duyệt (hạn tự tính theo ưu tiên), không duyệt (bắt buộc lý do), gửi lại khi chưa bổ sung bị chặn, thực hiện, đã xong (bắt buộc RPT + đường dẫn, lần sau điền sẵn), kiểm tra chưa OK, nhận fix, kiểm tra OK, xác nhận hoàn thành, Team Lead trả về DEV, xác nhận hàng loạt 2 task. Realtime: tab thứ hai tự cập nhật Board. Điện thoại 375 px và chế độ tối hiển thị đúng |
| Lỗi tìm ra khi thử tay, đã sửa | Lý do "Kiểm tra chưa OK" không hiện; nút chính sai khi nút trả về đứng đầu; lịch sử in mã `LEAD_RETURN` |

### 9.3 Chưa làm / lưu ý

- Kéo thả trên Board chưa thử bằng tay (công cụ tự động không giả lập được thao tác kéo); logic thả dùng chung với nút đã thử.
- Giờ làm việc chưa trừ ngày lễ vì bảng ngày lễ còn trống – bạn nhập ở Cài đặt trước go-live.
- Các tab cùng một trình duyệt dùng chung phiên đăng nhập; thử nhiều vai trò cùng lúc cần 2 trình duyệt (hoặc cửa sổ ẩn danh).
- BA 1 đang được bật quyền tự duyệt (thấy nút "Tự duyệt & giao DEV").

### 9.4 Dữ liệu

- Đã nạp 5.000 task test để đo, rồi xóa bằng `loadtest_reset.sql` cùng 2 task thử DTP-5034, DTP-5035. CSDL còn đúng DTP-0001 "test phiếu" (Nháp, giữ đến go-live).

