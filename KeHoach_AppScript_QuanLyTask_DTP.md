# Kế hoạch xây dựng hệ thống quản lý task kiểu Jira bằng Google Apps Script

**Phạm vi:** Quản lý yêu cầu chỉnh sửa phiếu in và báo cáo HIS tại các CSYT Đồng Tháp (đội Triển khai và đội Outsource)
**Nền tảng:** Google Apps Script (Web App) với dữ liệu lưu trên Google Sheet của tài khoản Gmail cá nhân
**Nguồn phân tích:** `Xử lý lỗi phiếu in, báo cáo OS DTP.xlsx`
**Ngày lập:** 17/12/2026 (cập nhật lần 5 – đã chốt các điểm đặc tả)

---

## 1. Phân tích file Excel hiện tại

### 1.1 Cấu trúc file

| Sheet | Số task | Vai trò thực tế |
|---|---|---|
| Tiếp nhận yêu cầu | 140 | Giai đoạn đầu (09/2025 đến 12/2025), có thêm cột RPT Code, mã cũ/mới |
| Xử lý yêu cầu | 285 | Sheet đang dùng chính (12/2025 đến nay), cao điểm 10/2026 với 75 task/tháng |
| Đang xử lý | 53 | Task đang làm, cột "Ưu tiên" bị dùng để ghi "EMR" |
| Hoàn thành | 337 | Task đã đóng, được chuyển tay từ các sheet khác sang |
| Đạt (Phiếu in-BC) | – | Ảnh chụp kết quả nghiệm thu theo từng mục |
| Danhmuc | – | Danh mục: 24 đơn vị, 10 trạng thái, phân hệ, loại, người |
| Nhân sự OS | – | Outsource (Trường, Nhân, An, Thành, Tâm, Nguyên, Minh Bùi, Quốc) và BA/Triển khai (Bùi Minh, Triết, Đạt, Đăng, Phúc, Nga, Thành) |
| Báo cáo (Đang xử lý/Hoàn thành) | – | Bảng đếm task theo người, tính bằng tay |

Tổng cộng có khoảng **815 dòng**, nhưng chỉ khoảng **600 tiêu đề khác nhau**. Có 47 tiêu đề xuất hiện ở nhiều sheet, do task bị chép qua lại giữa các sheet hoặc do cùng một mẫu phiếu được nhiều đơn vị yêu cầu.

### 1.2 Mô hình dữ liệu đang dùng (ngầm định)

`Nội dung` · `Chi tiết` (thường có dạng *Tình huống phát sinh / Mong muốn*) · `Ưu tiên` · `Đơn vị` · `Trạng thái` · `Người tạo` (Triển khai) · `Ngày tạo` · `Người thực hiện` (Outsource) · `Ngày HT` · `Ghi chú` (đường dẫn menu, tên Dreport/Jasper, nhật ký trao đổi có ghi ngày) · `Hình kèm theo` (link Drive) · `RPT Code`

### 1.3 Luồng công việc mới

Có ba vai trò: **Team Lead** (bạn), **BA** (đội Triển khai) và **DEV** (đội Outsource).

```
                    ┌─ "Gửi Team Lead duyệt" ─► Chờ duyệt (Lead) ─┬─ Duyệt ─────────┐
 BA lưu nháp ──────►┤                               ▲            └─ Không duyệt ──► Cần bổ sung (BA)
                    │                               └──────── BA bổ sung, gửi lại ◄──┘
                    └─ "Tự duyệt & giao DEV" (BA tự chịu trách nhiệm) ─────────────┐
                                                                                  ▼
 TODO ──DEV bấm Thực hiện──► Đang thực hiện ──DEV xong + upcode──► Chờ BA test (site chính)
                                  ▲                                     │            │
                                  └──DEV bấm Nhận fix── Kiểm tra chưa OK ◄┘ chưa đạt  │ đạt
                                                                                     ▼
                                              Kiểm tra OK ──Team Lead bấm Xác nhận──► Hoàn thành
```

Chi tiết trạng thái và quy tắc chuyển nằm ở mục 4.3.

Vai trò trong luồng:
- **BA:** tạo yêu cầu tại đơn vị, sau đó **tự quyết định** cho từng yêu cầu:
  - **Gửi Team Lead duyệt:** dùng cho yêu cầu lớn, chưa rõ, hoặc cần Lead phân công.
  - **Tự duyệt và giao DEV:** dùng khi BA đã làm việc trực tiếp với DEV và tự chịu trách nhiệm về task. Cách này cũng thay cho việc ủy quyền khi Team Lead vắng.

  Sau khi DEV upcode, BA **test trên site chính**.
- **Team Lead (bạn):** duyệt những yêu cầu BA gửi lên, theo dõi các task BA tự duyệt, và **luôn là người cuối cùng bấm Hoàn thành** cho mọi task.
- **DEV:** chỉ thấy các task đã được duyệt (Lead duyệt hoặc BA tự duyệt). DEV bấm nhận thực hiện, sửa report (Jasper/Dreport), **upcode lên site chính** rồi chuyển BA test. Khi bị trả lỗi, DEV bấm nhận fix.
- Đã bỏ các trạng thái cũ "Đổi task", "Không thực hiện", "Đã có trên HIS", "Sai số liệu trên site chính", "Đã thực hiện xong", "Chờ upcode", "Upcode lỗi", "Fix bug".

**Liên kết yêu cầu BA → DEV:** mỗi task ghi lại đủ chuỗi *BA tạo → (Lead duyệt hoặc BA tự duyệt) → DEV thực hiện và upcode → BA test trên site chính → Lead xác nhận hoàn thành*. Hệ thống lưu ai duyệt, duyệt theo cách nào (`approval_mode` = `LEAD`/`SELF`) và lúc nào. Một yêu cầu cần nhiều phần việc thì được tách thành **task con** cho từng DEV, các task con liên kết về yêu cầu gốc.

### 1.4 Vấn đề của cách quản lý hiện tại

| # | Vấn đề | Dẫn chứng trong file | Hệ thống mới giải quyết bằng |
|---|---|---|---|
| 1 | Trạng thái được thể hiện bằng việc **chuyển dòng giữa các sheet** | 4 sheet task, 47 tiêu đề bị trùng | Dùng **một bảng Tasks duy nhất**, trạng thái chỉ là một trường |
| 2 | Không có mã task | Cột STT/BVĐ/F gần như trống hoặc ghi tùy ý (`01-BV2`, `39/BV2`) | Mã tự sinh **DTP-0001** |
| 3 | Tên đơn vị không thống nhất | "TTYT LVG", "TTYT Lai Vung", "TTYT LAI VUNG" và "Trung tâm Y tế khu vực Lai Vung" cùng chỉ một nơi; có ô ghi 2–3 đơn vị | Danh mục đơn vị có **mã + bí danh**, chọn được nhiều đơn vị |
| 4 | Trạng thái gõ không đồng nhất | "Đã xong chờ test " (thừa dấu cách), "Đã kiểm tra OK/Ok" | Danh mục trạng thái và quy tắc chuyển trạng thái cố định |
| 5 | **Hầu như không ghi ngày hoàn thành** | Chỉ 46/337 task hoàn thành có Ngày HT; ngày tạo lẫn kiểu chuỗi, `#VALUE!`, có cả năm 2015 | Hệ thống **tự ghi thời điểm** mỗi lần đổi trạng thái |
| 6 | Không đo được thời gian xử lý của DEV và BA | Lead time chỉ tính được trên 36 task (trung vị 5 ngày, P90 19 ngày); không biết thời gian đó nằm ở DEV hay ở BA | **Nhật ký trạng thái** tách thời gian theo từng bước và từng người (mục 4.4) |
| 7 | Cột Ưu tiên bị dùng sai mục đích | Ghi "EMR", hoặc để trống 100% | Tách thành **Ưu tiên** (Khẩn/Cao/TB/Thấp) và **Phân hệ/Loại** |
| 8 | Nhật ký trao đổi bị dồn vào ô Ghi chú | "05/02/2026: …; 18/05/2026: Kiểm tra chưa đúng…" | Có **Comments** và **History** riêng |
| 9 | Task chưa được giao | 55/285 task trong sheet Xử lý yêu cầu không có người thực hiện | Duyệt bắt buộc phải chọn DEV, kèm bộ lọc "Chưa có DEV nhận" |
| 10 | Không biết task đã bị trả lại bao nhiêu lần | Không có dữ liệu | Đếm **số lần reopen** (mỗi lần BA chuyển Kiểm tra chưa OK) |
| 11 | Danh sách người trong Data Validation bị lệch | Mỗi vùng ô có một danh sách người khác nhau | Bảng Users duy nhất, thành viên được **mời qua Gmail** |
| 12 | Cùng một mẫu phiếu bị sửa lặp lại ở nhiều đơn vị | Bảng kê, Đơn thuốc, Tờ điều trị… xuất hiện ở hơn 4 sheet hoặc đơn vị | **Danh mục mẫu phiếu/báo cáo** (RPT code) gắn với task để tái sử dụng |
| 13 | Không có bước kiểm soát đầu vào và đầu ra | BA ghi thẳng Người thực hiện; không ai xác nhận đóng task | BA chọn gửi Lead duyệt hoặc tự duyệt; **Team Lead luôn xác nhận hoàn thành** |

> ⚠️ **Lưu ý về dữ liệu bệnh nhân:** ảnh chụp phiếu in hoặc báo cáo có thể chứa thông tin bệnh nhân. File đính kèm sẽ lưu trên Drive cá nhân, vì vậy cần quy định **che hoặc làm mờ thông tin bệnh nhân** trước khi tải lên. Thư mục đính kèm không chia sẻ công khai; chỉ Web App (chạy dưới tài khoản của bạn) đọc và ghi.

---

## 2. Mục tiêu và phạm vi

- Một Web App duy nhất cho khoảng 10 người, gồm **Team Lead (bạn)**, **BA** và **DEV**. Bạn tự **mời thành viên qua Gmail** ngay trong app.
- Toàn bộ dữ liệu nằm trong **một Google Sheet thuộc tài khoản Gmail cá nhân của bạn**. Thành viên không cần và không có quyền mở Sheet.
- Có các tính năng cốt lõi của Jira: Issue, Workflow, Board Kanban, Filter, Comment, History, Attachment, Dashboard và Notification. Sprint/Đợt là tùy chọn.
- **Đo thời gian thực hiện** của từng DEV và từng BA một cách tự động.
- Thông báo qua **email và Telegram**, mỗi người tự chọn kênh. Zalo để sau, khi team có Zalo Official Account.
- Chỉ chuyển các **task còn đang mở** từ Excel sang, sau khi rà soát; file Excel cũ giữ lại để tra cứu (mục 7.1).
- Hiệu năng mục tiêu: mở board dưới 3 giây, lưu task dưới 2 giây với khoảng 5.000 task.

---

## 3. Kiến trúc kỹ thuật

```
┌────────────── Trình duyệt (SPA) ──────────────┐
│ Vue 3 (CDN) + CSS · Board · List · Detail ·    │
│ Dashboard (Chart.js) · cache phía client      │
└──────────────┬────────────────────────────────┘
               │ google.script.run (JSON)
┌──────────────▼────────────────────────────────┐
│ Apps Script (V8) – Web App (Execute as Me)    │
│ Auth/OTP · User/Invite · Task · Workflow ·    │
│ TimeTracking · Comment · Attachment ·         │
│ Dashboard · Notify · Migration                │
│ LockService · CacheService · Triggers         │
└──────┬───────────┬───────────┬────────────────┘
       │           │           │
  Google Sheet  Google Drive  Kênh thông báo
  (database)    (đính kèm)    Gmail · Telegram Bot
```

### 3.1 Đăng nhập với Gmail cá nhân (đã chốt)

Với Gmail cá nhân, Web App chạy dưới quyền chủ sở hữu **không lấy được email người dùng** (`Session.getActiveUser()` trả về chuỗi rỗng). Vì vậy hệ thống dùng cách sau:

- Deploy với **Execute as: Me**, **Who has access: Anyone**. Sheet và Drive vẫn riêng tư, chỉ script đọc và ghi.
- **Chỉ người đã được mời** (có trong sheet `Users` với trạng thái ACTIVE) mới đăng nhập được.
- Đăng nhập bằng **email + mã OTP 6 số** gửi qua Gmail:
  - OTP sống 10 phút; mỗi email xin tối đa 5 lần mỗi giờ.
  - Email lạ không nhận được OTP, và hệ thống không báo email đó có tồn tại hay không.
- Sau khi nhập đúng OTP, trình duyệt nhận một **token phiên**:
  - Server chỉ lưu bản băm của token trong sheet `Sessions`; token sống 7 ngày.
  - Có nút "Đăng xuất mọi thiết bị". Team Lead khóa một thành viên thì mọi phiên của người đó bị hủy ngay.

### 3.2 Mời thành viên qua Gmail

```
Team Lead: Thành viên → "Mời" (tên, email Gmail, vai trò: Team Lead / BA / DEV)
   → hệ thống tạo lời mời (token ngẫu nhiên, hết hạn sau 7 ngày) và gửi email có link
   → người được mời bấm link → xác nhận tên → nhận OTP qua email → nhập OTP
   → tài khoản ACTIVE → chọn kênh thông báo (email / Telegram)
```

- Team Lead có thể **gửi lại**, **thu hồi** lời mời, **đổi vai trò**, **khóa** hoặc **mở khóa** thành viên.
- Không xóa thành viên, chỉ khóa, để lịch sử task vẫn hiện đúng tên người làm.
- Mỗi người có **một vai trò**. Nếu một người vừa làm BA vừa làm DEV (trong file có "Thành", "Minh Bùi" ở cả hai danh sách) thì chọn vai trò chính. Team Lead có quyền của cả hai.
- Với BA có thêm tùy chọn **"Được tự duyệt"** (mặc định: bật), để Team Lead tắt quyền tự duyệt với BA mới vào.

### 3.3 Cấu trúc mã nguồn (phát triển bằng `clasp` và git trên máy)

```
/src
  appsscript.json
  Code.gs               doGet() (trang app, link mời), doPost() (webhook Telegram), router API
  Config.gs             hằng số, tên sheet, cột, giờ làm việc
  Auth.gs               OTP, token phiên, kiểm tra quyền theo vai trò
  UserService.gs        mời, chấp nhận lời mời, đổi vai trò, khóa, cấu hình thông báo cá nhân
  Repo.gs               DAO dùng chung: đọc/ghi Sheet theo header, cache, lock
  TaskService.gs        tạo, sửa, tìm, lọc, sinh mã DTP-xxxx, task con
  WorkflowService.gs    kiểm tra chuyển trạng thái, ghi StatusLog và timestamp
  TimeTrackingService.gs tính thời gian theo bước và theo người, quy về giờ làm việc
  CommentService.gs
  AttachmentService.gs  upload base64 lên Drive, phân thư mục theo task
  DashboardService.gs   số liệu tổng hợp
  NotifyService.gs      hàng đợi thông báo, digest; adapter Email · Telegram (thiết kế dạng adapter để thêm Zalo sau)
  Migration.gs          import và chuẩn hóa dữ liệu từ file Excel cũ
  Setup.gs              tạo sheet, header, danh mục mặc định, trigger
  Backup.gs             sao lưu Sheet hằng đêm
/src/ui
  Index.html  Styles.html  App.js.html
  components/ Login, Board, TaskList, TaskDetail, TaskForm, LeadQueue,
              Dashboard, TimeReport, Members, MySettings, Admin
```

### 3.4 Nguyên tắc kỹ thuật

- **Đọc theo lô:** đọc toàn bộ sheet Tasks bằng một lệnh `getValues()`, sau đó lọc trên server hoặc client. Không đọc từng ô.
- **Ghi an toàn:** dùng `LockService.getScriptLock()` khi sinh mã và khi ghi. Mỗi task có cột `version`; nếu người khác đã sửa trước thì báo xung đột thay vì ghi đè.
- **Cache:** danh mục (Users, Units, Status) lưu trong CacheService. Danh sách task được cache 60 giây và xóa cache khi có ghi.
- **Không xóa cứng:** chỉ đặt cờ `is_deleted`. Mọi thay đổi đều ghi vào History.
- **Thông báo không làm chậm thao tác:** mỗi sự kiện được ghi vào `NotifyQueue`. Một trigger chạy mỗi phút gửi đi, gửi lỗi thì thử lại tối đa 3 lần.
- **Hạn mức của Apps Script** với Gmail cá nhân: 6 phút mỗi lần chạy, **khoảng 100 người nhận email mỗi ngày**, 20.000 UrlFetch mỗi ngày, 10 triệu ô mỗi Sheet.
  - Email dành cho OTP, lời mời và **digest hằng ngày**.
  - Thông báo tức thời nên đi qua Telegram (dùng UrlFetch, không tốn hạn mức email).

---

## 4. Thiết kế dữ liệu (các sheet trong Google Sheet)

### 4.1 `Tasks`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| id | text | `DTP-0001` (prefix cấu hình được) |
| title | text | Nội dung |
| description | long text | Tình huống phát sinh / Mong muốn (form có sẵn mẫu) |
| type | enum | Phiếu in · Báo cáo · Bảng kê · Form động · Bệnh án/EMR · Bug · Khác |
| module | enum | Phân hệ: Điều trị nội trú, Khám ngoại trú, Dược-VT, Tài chính, XN, CĐHA, PTTT, Giám định BHXH, BC Sở YT, TT22… |
| unit_codes | text (CSV) | Một hoặc nhiều mã đơn vị |
| priority | enum | Khẩn cấp · Cao · Trung bình · Thấp |
| status | enum | Theo bảng Statuses |
| reporter | email | BA tạo yêu cầu |
| assignee | email | DEV thực hiện |
| tester | email | Mặc định là reporter |
| approval_mode | enum | `LEAD` (Team Lead duyệt) · `SELF` (BA tự duyệt) |
| approver | email | Người duyệt: Team Lead, hoặc chính BA nếu tự duyệt |
| return_reason | long text | Lý do Team Lead trả về gần nhất (lịch sử đầy đủ nằm trong Comments) |
| return_count | number | Số lần bị trả về BA bổ sung thông tin |
| reopen_count | number | Số lần BA test chưa đạt |
| parent_id | text | Yêu cầu gốc, nếu đây là task con |
| template_id | text | Liên kết tới danh mục mẫu phiếu/báo cáo |
| menu_path | text | Báo cáo và tra cứu → … |
| rpt_code | text | Tên file Jasper/Dreport, mã cũ → mã mới |
| due_date | date | Tự tính theo SLA của mức ưu tiên, sửa tay được |
| sprint_id | text | Đợt hoặc tuần (tùy chọn) |
| labels | text | Nhãn tự do |
| links | text | Task liên quan / trùng / tách từ |
| created_at, submitted_at, approved_at, started_at, dev_done_at, test_ok_at, confirmed_at | datetime | Mốc thời gian chính (lần gần nhất); chi tiết từng lượt nằm trong `StatusLog` |
| confirmed_by | email | Team Lead xác nhận hoàn thành |
| dev_hours, ba_test_hours, lead_wait_hours, total_hours | number | Tổng thời gian theo từng bên, tự tính lại mỗi lần chuyển trạng thái (giờ làm việc) |
| updated_at, updated_by, version, is_deleted | | Hệ thống |
| legacy_ref | text | Sheet và dòng gốc khi chuyển dữ liệu cũ |

### 4.2 Các sheet còn lại

| Sheet | Cột chính |
|---|---|
| `Users` | email, name, role (`LEAD`/`BA`/`DEV`), status (`INVITED`/`ACTIVE`/`LOCKED`), can_self_approve (Y/N, chỉ với BA), invited_by, invited_at, joined_at, notify_email (Y/N), notify_telegram (Y/N), telegram_chat_id, notify_events (JSON: chọn sự kiện nhận thông báo), digest_time |
| `Invites` | token_hash, email, name, role, invited_by, created_at, expires_at, used_at, revoked |
| `Sessions` | token_hash, email, created_at, expires_at, user_agent, revoked |
| `StatusLog` | id, task_id, from_status, to_status, by, at, actor_role, assignee_at_time, duration_in_from_hours (giờ làm việc) |
| `Comments` | id, task_id, author, created_at, body, kind (`COMMENT`/`RETURN_REASON`/`TEST_FAIL`) |
| `History` | id, task_id, field, old_value, new_value, by, at |
| `Attachments` | id, task_id, drive_file_id, name, mime, url, by, at |
| `NotifyQueue` | id, to_email, channel, event, task_id, payload, created_at, sent_at, retry, error |
| `Units` | code (BVDKT, CLY, LVG…), full_name, short_name, aliases (để chuẩn hóa), area, owner_email (BA phụ trách) |
| `Templates` | id, name (vd. "Bảng kê 6556"), type, module, rpt_code, units_applied, note. Danh mục mẫu phiếu/báo cáo |
| `Statuses` | code, name, category (APPROVAL/TODO/IN_PROGRESS/TESTING/VERIFY/DONE), order, color, wip_limit |
| `Transitions` | from, to, button_label, allowed_roles, condition, require_comment (Y/N) |
| `Holidays` | date, name. Ngày nghỉ, ngày lễ, ngày nghỉ bù; không tính vào thời gian thực hiện |
| `RaSoat_Migration` | Chỉ dùng một lần khi chuyển dữ liệu: dòng gốc, trạng thái cũ, trạng thái mới dự kiến, "Chuyển? (Y/N)", người rà soát |
| `Sprints` | id, name, start, end, goal, state |
| `Filters` | id, owner, name, json_query, shared |
| `Config` | key, value (khung giờ hành chính, ngưỡng cảnh báo DEV 3 ngày / BA 1 ngày, SLA, ID thư mục Drive, token Telegram bot, prefix mã…) |

### 4.3 Workflow chuẩn hóa

| Mã | Tên hiển thị | Nhóm (cột board) | Ai chuyển sang | Trạng thái cũ tương ứng (khi chuyển dữ liệu, xem 7.1) |
|---|---|---|---|---|
| DRAFT | Nháp | APPROVAL | BA lưu, chưa gửi | Mới tạo yêu cầu / chưa có người thực hiện |
| PENDING_APPROVAL | Chờ Team Lead duyệt | APPROVAL | BA bấm **Gửi Team Lead duyệt** | – |
| NEED_INFO | Cần bổ sung thông tin | APPROVAL | Team Lead **không duyệt** (bắt buộc ghi lý do) | – |
| TODO | Đã duyệt – chờ DEV thực hiện | TODO | Team Lead **duyệt**, hoặc BA **tự duyệt & giao DEV** | Mới tạo yêu cầu (đã có người thực hiện) |
| IN_PROGRESS | Đang thực hiện | IN_PROGRESS | DEV bấm **Thực hiện** hoặc **Nhận fix** | Đang thực hiện, Chờ upcode |
| READY_TEST | Chờ BA test (đã upcode site chính) | TESTING | DEV bấm **Đã xong & upcode** | Đã xong chờ test, Đã thực hiện xong |
| TEST_FAIL | Kiểm tra chưa OK | TESTING | BA test trên site chính chưa đạt, hoặc Team Lead không xác nhận (bắt buộc ghi lý do) | Kiểm tra chưa OK |
| TEST_OK | Kiểm tra OK – chờ Team Lead xác nhận | VERIFY | BA test đạt | (không chuyển) |
| DONE | Hoàn thành | DONE | **Chỉ Team Lead** bấm **Xác nhận hoàn thành** | (không chuyển; task đã xong nằm lại trong Excel) |

Các bước chuyển trạng thái được phép (sheet `Transitions`). Ngoài các bước này, hệ thống không cho chuyển:

| Từ | Sang | Nút bấm | Ai được bấm | Bắt buộc |
|---|---|---|---|---|
| DRAFT | PENDING_APPROVAL | Gửi Team Lead duyệt | BA (người tạo) | Đủ trường bắt buộc: tiêu đề, đơn vị, loại, mô tả |
| DRAFT | TODO | Tự duyệt & giao DEV | BA (người tạo) có `can_self_approve` = Y; Team Lead | Đủ trường bắt buộc, chọn DEV, ưu tiên, hạn |
| PENDING_APPROVAL | TODO | Duyệt | Team Lead | Chọn DEV, ưu tiên, hạn |
| PENDING_APPROVAL | NEED_INFO | Không duyệt | Team Lead | Lý do |
| NEED_INFO | PENDING_APPROVAL | Gửi duyệt lại | BA (người tạo) | Có chỉnh sửa hoặc comment bổ sung |
| TODO | IN_PROGRESS | Thực hiện | DEV được giao | – |
| IN_PROGRESS | READY_TEST | Đã xong & upcode | DEV được giao | Ghi tên report/RPT code và đường dẫn chức năng trên site chính |
| READY_TEST | TEST_FAIL | Kiểm tra chưa OK | BA (tester) | Mô tả lỗi |
| READY_TEST | TEST_OK | Kiểm tra OK | BA (tester) | – |
| TEST_FAIL | IN_PROGRESS | Nhận fix | DEV được giao | – |
| TEST_OK | DONE | Xác nhận hoàn thành | **Chỉ Team Lead** | – |
| TEST_OK | TEST_FAIL | Không xác nhận, trả về DEV | **Chỉ Team Lead** | **Lý do** (bắt buộc) |
| DRAFT | (xóa) | Xóa nháp | BA (người tạo), Team Lead | Xóa mềm, vẫn còn trong History |

Quy tắc:
- **BA quyết định đường duyệt** ngay lúc gửi: *Gửi Team Lead duyệt* hoặc *Tự duyệt & giao DEV*.
  - Task tự duyệt có nhãn **"BA tự duyệt"** trên board.
  - Team Lead có một tab riêng để theo dõi các task tự duyệt, nhưng không phải thao tác gì với chúng.
- **Yêu cầu đã bị Team Lead trả về thì phải gửi lại cho Team Lead**, không được chuyển sang tự duyệt. Như vậy BA không thể vòng qua quyết định của Lead.
- **DEV chỉ thấy task từ trạng thái TODO trở đi.** Task ở nhóm APPROVAL không hiện trên board của DEV.
- **Vòng sửa lỗi:** *Đang thực hiện → Chờ BA test → Kiểm tra chưa OK → Nhận fix → Đang thực hiện* lặp lại đến khi BA kiểm tra đạt. Mỗi lần BA chuyển *Kiểm tra chưa OK*, `reopen_count` tăng thêm 1.
- **DEV phải upcode lên site chính trước khi chuyển BA test**, vì BA kiểm tra trực tiếp trên site chính.
- **Team Lead không xác nhận thì trả thẳng về DEV.** Lý do là bắt buộc và được lưu vào Comments; DEV và BA cùng nhận thông báo. `reopen_count` tăng thêm 1, nhưng lượt này được đánh dấu "Lead trả về" để tách khỏi lỗi do BA phát hiện. DEV bấm *Nhận fix*, sửa xong thì task đi lại vòng BA test, rồi mới đến Team Lead xác nhận.
- **Chỉ Team Lead chuyển được sang Hoàn thành**, kể cả với task BA tự duyệt. Hàng chờ của Team Lead gồm:
  - *Chờ duyệt* (đầu vào);
  - *Chờ xác nhận hoàn thành* (đầu ra), có thể xác nhận nhiều task cùng lúc;
  - *BA tự duyệt* (chỉ theo dõi).
- Mỗi lần Team Lead không duyệt, `return_count` tăng thêm 1, lý do được lưu vào Comments và BA nhận thông báo. Khi BA gửi lại, Team Lead xem được phần BA đã sửa.
- Một yêu cầu có thể tách thành nhiều **task con** giao cho từng DEV. Yêu cầu gốc chỉ được xác nhận hoàn thành khi mọi task con đã DONE.
- Mỗi bước chuyển đều ghi một dòng vào `StatusLog`, cập nhật thời gian theo từng bên, gửi thông báo cho người cần xử lý tiếp và ghi vào History.
- Không có trạng thái hủy. Yêu cầu không hợp lệ (đã có trên HIS, trùng, sai phạm vi…) được trả về BA ở bước duyệt kèm lý do. Với task BA tự duyệt, BA tự xử lý và ghi chú lại.

### 4.4 Theo dõi thời gian thực hiện của DEV và BA

**Cách đo:** thời gian được tính **tự động**, không cần ai nhập tay.
- Mỗi lần chuyển trạng thái, `StatusLog` ghi lại thời điểm. Khoảng thời gian task nằm ở một trạng thái được tính cho **người đang phải xử lý** ở trạng thái đó.
- **Giờ làm việc (đã chốt):** chỉ tính **giờ hành chính từ thứ 2 đến thứ 6**. Không tính thứ 7, chủ nhật, ngày nghỉ và ngày lễ (Team Lead nhập vào sheet `Holidays`, kể cả ngày nghỉ bù). Như vậy task nhận chiều thứ 6 không bị tính hai ngày cuối tuần.
  - Khung giờ hành chính lưu trong `Config`, mặc định 7:30–11:30 và 13:30–17:00, tức 7,5 giờ mỗi ngày.
  - **1 ngày làm việc = 7,5 giờ làm việc.** Báo cáo hiển thị cả số giờ và số ngày làm việc.

| Chỉ số | Trạng thái được tính | Tính cho | Ý nghĩa |
|---|---|---|---|
| Thời gian chờ duyệt | PENDING_APPROVAL | Team Lead | Lead duyệt nhanh hay chậm |
| Thời gian bổ sung thông tin | NEED_INFO | BA | BA phản hồi khi bị trả về |
| **Thời gian nhận việc** | TODO | DEV | Từ lúc được giao đến lúc DEV bấm Thực hiện |
| **Thời gian thực hiện** | IN_PROGRESS (lượt đầu) | DEV | Thời gian làm và upcode lần đầu |
| **Thời gian sửa lỗi** | IN_PROGRESS (các lượt sau) và TEST_FAIL | DEV | Tổng thời gian nhận fix và sửa |
| **Thời gian test** | READY_TEST (mọi lượt) | BA | Từ lúc DEV upcode đến lúc BA trả kết quả |
| Thời gian chờ xác nhận | TEST_OK | Team Lead | Không tính vào DEV và BA |
| Tổng thời gian xử lý | Từ lúc gửi duyệt / tự duyệt đến DONE | Cả task | Lead time toàn trình |

**Báo cáo "Thời gian thực hiện"** (Dashboard), lọc theo tháng, đơn vị, loại:
- **Theo DEV:**
  - số task nhận, số task hoàn thành;
  - thời gian nhận việc, thời gian thực hiện và thời gian sửa lỗi, tính trung bình và trung vị;
  - **tỷ lệ đạt ngay lần test đầu**, số vòng sửa lỗi trung bình;
  - task đang giữ lâu nhất.
- **Theo BA:**
  - số yêu cầu tạo;
  - tỷ lệ tự duyệt so với gửi Lead, tỷ lệ bị Lead trả về;
  - **thời gian test trung bình**, thời gian bổ sung thông tin;
  - số task đang chờ BA test.
- **Trên từng task:** thanh thời gian (timeline) thể hiện task đã nằm bao lâu ở mỗi bước và trong tay ai.
- **Cảnh báo theo ngưỡng (đã chốt, sửa được trong `Config`):**

| Ngưỡng | Đo từ … đến … | Khi vượt ngưỡng |
|---|---|---|
| **DEV chưa nhận việc sau 3 ngày làm việc** | Task vào TODO (hoặc TEST_FAIL) → DEV bấm *Thực hiện* (hoặc *Nhận fix*) | Nhắc DEV; task gắn nhãn đỏ "Quá hạn nhận"; báo Team Lead và BA |
| **BA chưa test sau 1 ngày làm việc** | DEV bấm *Đã xong & upcode* → BA bấm *Kiểm tra OK/chưa OK* | Nhắc BA; task gắn nhãn đỏ "Quá hạn test"; báo Team Lead |

  Một trigger chạy mỗi giờ trong giờ hành chính để kiểm tra. Mỗi lần vượt ngưỡng chỉ nhắc một lần, sau đó gom vào digest sáng hôm sau.
- **Không có khai giờ công.** Mọi số liệu thời gian đều lấy tự động từ `StatusLog`.

### 4.5 Thông báo theo cấu hình của từng người

Mỗi người vào **"Cài đặt của tôi"** để bật hoặc tắt từng kênh và chọn sự kiện muốn nhận.

| Kênh | Cách kết nối | Chi phí / điều kiện | Ghi chú |
|---|---|---|---|
| **Email** | Có sẵn (email Gmail được mời) | Miễn phí; hạn mức khoảng 100 người nhận/ngày cho toàn hệ thống | Khuyến nghị dùng cho **digest 8h sáng**. Thông báo tức thời chỉ dành cho sự kiện quan trọng |
| **Telegram** | Team Lead tạo 1 bot (BotFather) một lần. Mỗi người bấm "Kết nối Telegram" → mở bot → bấm Start. Webhook `doPost` nhận mã liên kết và lưu `chat_id` | Miễn phí, không giới hạn thực tế | **Khuyến nghị cho thông báo tức thời.** Có thể thêm một nhóm Telegram chung của team |
| ~~Zalo~~ | **Chưa làm** vì team chưa có Zalo Official Account | Zalo cá nhân không có API gửi tin. Khi có OA thì thêm một adapter mới vào `NotifyService`, không phải sửa phần khác | Để sau |

Các sự kiện gửi thông báo:

| Sự kiện | Người nhận |
|---|---|
| Có yêu cầu chờ duyệt | Team Lead |
| Bị trả về cần bổ sung | BA |
| Được giao task (Lead duyệt hoặc BA tự duyệt) | DEV |
| DEV đã upcode, chờ test | BA |
| Kiểm tra chưa OK | DEV |
| Kiểm tra OK, chờ xác nhận | Team Lead |
| Đã hoàn thành | BA, DEV |
| Có comment hoặc nhắc tên (@) | Người liên quan |
| Quá hạn hoặc vượt ngưỡng thời gian | Người đang giữ task, Team Lead |

---

## 5. Danh sách tính năng (theo mức ưu tiên)

### Giai đoạn 1 – MVP (thay được file Excel)

1. **Quản lý thành viên:** Team Lead mời qua Gmail (tên, email, vai trò Team Lead/BA/DEV), gửi lại hoặc thu hồi lời mời, đổi vai trò, khóa tài khoản, bật/tắt quyền tự duyệt của BA.
2. **Đăng nhập OTP qua email** và phân quyền theo 3 vai trò (mục 6).
3. **Tạo và sửa task:**
   - form có mẫu mô tả "Tình huống phát sinh / Mong muốn / Đường dẫn chức năng / File mẫu";
   - chọn nhiều đơn vị;
   - **dán ảnh bằng Ctrl+V** hoặc kéo thả để đính kèm lên Drive;
   - hai nút gửi: **Gửi Team Lead duyệt** và **Tự duyệt & giao DEV**.
4. **Danh sách (List view):** tìm kiếm toàn văn; lọc theo trạng thái, đơn vị, người, loại, phân hệ, ưu tiên, cách duyệt, khoảng ngày; sắp xếp; phân trang.
5. **Bộ lọc nhanh có sẵn:**
   - Team Lead: *Chờ tôi duyệt*, *Chờ tôi xác nhận*, *BA tự duyệt*;
   - BA: *Bị trả về cần bổ sung*, *Chờ tôi test*;
   - DEV: *Việc mới giao cho tôi*, *Bị trả lỗi*;
   - chung: *Quá hạn*, *Bị trả lại hơn 2 lần*, *Theo đơn vị X*.
6. **Hàng chờ của Team Lead** gồm 3 tab:
   - *Chờ duyệt*: nút **Duyệt** (chọn DEV, ưu tiên, hạn, tách task con) và **Không duyệt** (bắt buộc ghi lý do). Hệ thống cảnh báo khi có yêu cầu trùng mẫu đang mở ở đơn vị khác.
   - *Chờ xác nhận hoàn thành*: xem nhanh kết quả BA test, xác nhận nhiều task cùng lúc.
   - *BA tự duyệt*: chỉ theo dõi.
7. **Board Kanban:** các cột theo trạng thái; kéo thả theo đúng quy tắc chuyển trạng thái; gom nhóm (swimlane) theo DEV, BA hoặc đơn vị.
8. **Chi tiết task:** tab Comment, History và Attachment; **timeline thời gian theo từng bước**; liên kết task liên quan hoặc trùng; nút chuyển trạng thái theo quy tắc.
9. **Ghi nhận thời gian tự động** (`StatusLog`) ngay từ ngày đầu, để có dữ liệu cho báo cáo thời gian.
10. **Dashboard cơ bản:** số task theo trạng thái, theo người (thay sheet "Báo cáo"), theo đơn vị; task quá hạn; **báo cáo thời gian thực hiện DEV/BA** (mục 4.4).
11. **Thông báo email cơ bản:** lời mời, OTP và digest 8h sáng.
12. **Chuyển dữ liệu cũ** (mục 7.1).
13. **Trang Admin:** quản lý Units, Templates, Holidays, giờ làm việc, ngưỡng thời gian, Config.

### Giai đoạn 2 – Điều phối và thông báo đa kênh

14. **Thông báo Telegram** và trang **"Cài đặt của tôi"**: chọn kênh và chọn sự kiện nhận thông báo.
15. **SLA và cảnh báo:** hạn tự tính theo mức ưu tiên; ngưỡng thời gian cho từng bước; nhắc trước hạn; tô đỏ khi quá hạn.
16. **Thao tác hàng loạt:** giao việc, đổi DEV, gắn đợt, xác nhận hoàn thành cho nhiều task cùng lúc.
17. **Danh mục mẫu phiếu/báo cáo:** khi tạo task, hệ thống gợi ý "mẫu này đã từng sửa ở đơn vị khác (DTP-0123)" để tái sử dụng report.
18. **Xuất báo cáo:** xuất Excel/PDF báo cáo tuần hoặc tháng; báo cáo nghiệm thu Outsource gồm task DONE theo DEV, thời gian thực hiện và số vòng sửa lỗi.
19. **Sprint/Đợt:** gom task theo tuần hoặc đợt upcode; theo dõi tiến độ đợt.

### Giai đoạn 3 – Phân tích và tối ưu

20. Dashboard nâng cao: xu hướng thời gian theo tháng, biểu đồ CFD/burndown, khối lượng việc (workload) theo người, điểm nghẽn theo bước.
21. Timeline/Gantt theo đơn vị.
22. Form công khai để đầu mối bệnh viện tự gửi yêu cầu (tùy chọn). Yêu cầu sẽ vào dạng Nháp cho BA phụ trách đơn vị.

---

## 6. Phân quyền

| Chức năng | Team Lead (bạn) | BA | DEV |
|---|---|---|---|
| Mời, đổi vai trò, khóa thành viên; bật/tắt quyền tự duyệt | ✔ | ✖ | ✖ |
| Tạo task | ✔ | ✔ | ✔ (loại Bug nội bộ, luôn gửi Team Lead duyệt) |
| Sửa nội dung task | ✔ | Task mình tạo (trước khi DEV nhận) | ✖ (chỉ comment) |
| Gửi Team Lead duyệt / gửi lại khi bị trả về | – | Task mình tạo | ✖ |
| **Tự duyệt & giao DEV** | ✔ | Task mình tạo, nếu được bật quyền tự duyệt | ✖ |
| **Duyệt / không duyệt** yêu cầu chờ duyệt | ✔ | ✖ | ✖ |
| Đổi DEV sau khi đã duyệt | ✔ | Task mình tự duyệt | ✖ |
| Thấy task chưa duyệt (Nháp, Chờ duyệt, Cần bổ sung) | ✔ (trừ Nháp của người khác) | Task mình tạo | ✖ |
| Thực hiện / Nhận fix / Đã xong & upcode | ✖ | ✖ | Task được giao |
| Kiểm tra OK / Kiểm tra chưa OK | ✔ | Task mình tạo hoặc được giao test | ✖ |
| **Xác nhận hoàn thành** | ✔ (duy nhất) | ✖ | ✖ |
| **Không xác nhận, trả về DEV** (bắt buộc ghi lý do) | ✔ (duy nhất) | ✖ | ✖ |
| Xóa task Nháp | ✔ | Nháp của mình | ✖ |
| Rà soát danh sách chuyển dữ liệu cũ | ✔ (chốt) | Đơn vị mình phụ trách | ✖ |
| Xem dashboard và báo cáo thời gian | ✔ (tất cả) | ✔ (tất cả) | Của mình |
| Cài đặt thông báo cá nhân | ✔ | ✔ | ✔ |
| Admin danh mục, Config | ✔ | ✖ | ✖ |

---

## 7. Lộ trình thực hiện (1 người phát triển với AI hỗ trợ, khoảng 6 tuần)

| Tuần | Công việc | Kết quả bàn giao |
|---|---|---|
| **0** (1–2 ngày) | Chốt mã đơn vị và danh sách ngày lễ năm 2027; tạo bot Telegram | Bản đặc tả đã duyệt |
| **1** | Cài clasp và git; `Setup.gs` tạo Sheet và danh mục; `Repo.gs`; **mời thành viên qua Gmail, đăng nhập OTP, phiên đăng nhập**; khung SPA | Bạn mời được thành viên và họ đăng nhập được |
| **2** | TaskService (tạo, sửa, đọc, sinh mã), List view, bộ lọc, form tạo task, upload ảnh | Tạo và tra cứu được task |
| **3** | Workflow và Transitions (gửi Lead duyệt / tự duyệt, vòng sửa lỗi, xác nhận hoàn thành), **StatusLog**, hàng chờ Team Lead, Board Kanban, trang chi tiết | Chạy được toàn bộ vòng đời task |
| **4** | Tạo sheet rà soát 283 task còn mở → BA đánh dấu → chuyển các task được chọn và đối soát; tính giờ làm việc và **cảnh báo ngưỡng DEV 3 ngày / BA 1 ngày**; Dashboard cơ bản; **báo cáo thời gian DEV/BA**; email digest; Admin danh mục | Dữ liệu cũ có trên hệ thống; có số liệu thời gian |
| **5** | UAT với 2–3 người mỗi vai trò; sửa lỗi; tài liệu hướng dẫn 1 trang; **chạy song song với Excel 1 tuần** | Go-live |
| **6** | Giai đoạn 2: **Telegram**, cài đặt thông báo cá nhân, SLA theo mức ưu tiên, xuất báo cáo, backup | Đóng băng file Excel cũ (chỉ đọc) |
| Sau đó | Giai đoạn 3 theo nhu cầu | |

### 7.1 Chuyển dữ liệu cũ (đã chốt: chỉ chuyển task còn đang mở)

**Migration** là việc chép task từ file Excel hiện tại sang app mới. Bạn đã chọn **chỉ chuyển các task còn đang mở**:
- Task đã xong nằm lại trong file Excel cũ. File này được **khóa ở chế độ chỉ đọc** và dùng để tra cứu lịch sử.
- Task chuyển sang không có dữ liệu thời gian theo bước, nên **không tính vào báo cáo thời gian DEV/BA**. Báo cáo thời gian chỉ tính các task phát sinh trong app.

**Phạm vi** (số liệu đếm thực tế trên file ngày 17/12/2026):

| | Số dòng |
|---|---|
| Ứng viên còn mở ở 3 sheet *Tiếp nhận yêu cầu*, *Xử lý yêu cầu*, *Đang xử lý* | **283** |
| — trong đó tạo **hơn 6 tháng trước** (trước 17/06/2026), có thể đã xong hoặc không còn nhu cầu | 159 |
| — trong đó tạo trong 6 tháng gần đây | 124 |

Các dòng không chuyển:
- mọi dòng trong sheet *Hoàn thành*;
- dòng có trạng thái "Đã kiểm tra Ok/OK" hoặc "Đổi task";
- 32 dòng trùng với task đã có trong sheet *Hoàn thành*.

**Các bước:**
1. Upload file xlsx lên Drive và mở bằng Google Sheets. Apps Script đọc trực tiếp từ file này.
2. **Rà soát trước khi chuyển.** Script tạo sheet `RaSoat_Migration` chứa 283 ứng viên, gộp các dòng trùng giữa 3 sheet (cùng tiêu đề và đơn vị). Sheet có cột **"Chuyển? (Y/N)"**:
   - dòng dưới 6 tháng mặc định **Y**;
   - dòng trên 6 tháng mặc định **N** và được tô vàng.
   
   BA phụ trách từng đơn vị đánh dấu lại trong 2–3 ngày, sau đó bạn chốt.
3. Lập 2 bảng ánh xạ:
   - **đơn vị:** các cách viết quy về 24 mã chuẩn;
   - **người:** tên quy về email. Người không còn trong nhóm được gán cho Team Lead và ghi tên cũ vào comment.
4. Chuẩn hóa ngày: xử lý chuỗi `dd/MM/yyyy`, dấu `'` ở đầu, `#VALUE!`. Năm sai thì lấy ngày chuyển và ghi chú lại.
5. Quy đổi trạng thái cho các dòng được chọn chuyển:

| Trạng thái cũ | Có người thực hiện | Trạng thái mới |
|---|---|---|
| Mới tạo yêu cầu / trống | Chưa | **DRAFT** (Nháp của BA tạo; BA tự quyết gửi Lead duyệt hay tự duyệt) |
| Mới tạo yêu cầu | Có | **TODO** (coi như đã duyệt, `approval_mode` = `SELF`) |
| Đang thực hiện | Có | **IN_PROGRESS** |
| Chờ upcode | Có | **IN_PROGRESS**, kèm comment "chờ upcode". DEV upcode xong thì bấm *Đã xong & upcode* |
| Đã xong chờ test, Đã thực hiện xong | Có | **READY_TEST** (BA test lại trên site chính) |
| Kiểm tra chưa OK | Có | **TEST_FAIL** |
| Bất kỳ trạng thái đang làm nào | Chưa | **DRAFT** |

6. Ghi chú có dạng "dd/MM/yyyy: …" được tách thành nhiều comment có ngày. Link trong cột "Hình kèm theo" được chuyển thành file đính kèm dạng liên kết. Mỗi task ghi lại `legacy_ref` (sheet và dòng gốc) để đối chiếu với Excel.
7. Xuất **báo cáo đối soát**: số ứng viên, số được chọn, số đã tạo, các dòng lỗi. Sau khi bạn duyệt thì khóa file Excel cũ ở chế độ chỉ đọc.
8. *(Tùy chọn, khoảng nửa ngày)* Nạp **danh sách tên mẫu phiếu/báo cáo và RPT code** từ các task đã hoàn thành vào sheet `Templates`. Không chuyển task cũ, chỉ lấy danh sách mẫu, để app vẫn gợi ý được "mẫu này đã từng sửa".

---

## 8. Kiểm thử và vận hành

- **Kiểm thử:** dùng một Sheet riêng cho môi trường thử nghiệm (copy từ bản chính); `Config` có cờ `ENV`. Test case viết theo vòng đời task (cả hai đường duyệt), theo phân quyền từng vai trò và theo cách tính giờ làm việc.
- **Deploy:** dùng *Manage deployments* với phiên bản cố định. Người dùng dùng URL /exec, còn bạn thử trước trên /dev.
- **Backup:** trigger lúc 23h mỗi ngày tạo bản copy Sheet vào thư mục `Backup/yyyy-MM-dd` và giữ 30 bản gần nhất.
- **Giám sát:** sheet `Logs` ghi lỗi server và lỗi gửi thông báo; email cho Team Lead khi có lỗi lặp lại.
- **Rủi ro chính:**

| Rủi ro | Giảm thiểu |
|---|---|
| Apps Script chậm (mỗi lệnh gọi 1–2 giây) | Gộp API, cache phía client, cập nhật lạc quan (optimistic UI) |
| Hai người sửa cùng lúc | LockService và cột version |
| Hết hạn mức email (khoảng 100/ngày với Gmail cá nhân) | Email chỉ cho OTP, lời mời, digest; thông báo tức thời qua Telegram |
| Có người không dùng Telegram | Vẫn nhận email digest 8h sáng và thấy bộ lọc "Việc của tôi" khi mở app; khi có Zalo OA thì bổ sung kênh Zalo |
| BA tự duyệt quá nhiều, chất lượng yêu cầu kém | Theo dõi tỷ lệ tự duyệt và tỷ lệ test chưa đạt theo BA; Team Lead tắt quyền tự duyệt từng người |
| Số liệu thời gian sai do quên bấm chuyển trạng thái | Nhắc trong digest; cảnh báo task nằm quá lâu một bước; DEV phải bấm "Thực hiện" thì mới được bấm "Đã xong & upcode" |
| Link Web App để chế độ "Anyone" | Bắt buộc đăng nhập OTP, chỉ người được mời mới vào được, giới hạn số lần gửi OTP |
| Phụ thuộc tài khoản cá nhân | Backup hằng ngày, tài liệu cài đặt, mã nguồn lưu trên git |
| Dữ liệu bệnh nhân trong ảnh | Quy định che thông tin; thư mục Drive không chia sẻ |
| Người dùng tiếp tục dùng Excel | Khóa file cũ ở chế độ chỉ đọc sau tuần chạy song song |

---

## 9. Tổng hợp quyết định đã chốt

| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Tài khoản và đăng nhập | Gmail cá nhân; đăng nhập bằng email + OTP; chỉ người được mời mới vào được |
| 2 | Thành viên | Team Lead mời qua Gmail trong app (tên, email, vai trò Team Lead / BA / DEV) |
| 3 | Duyệt yêu cầu | BA tự chọn *Gửi Team Lead duyệt* hoặc *Tự duyệt & giao DEV*; yêu cầu đã bị Lead trả về thì phải gửi lại Lead |
| 4 | Hoàn thành | Chỉ Team Lead bấm Hoàn thành; nếu chưa đạt thì **trả về DEV, bắt buộc ghi lý do** |
| 5 | Trạng thái | 9 trạng thái (mục 4.3); bỏ "Đã thực hiện xong" và các nhánh phụ cũ |
| 6 | Thông báo | Email (OTP, lời mời, digest 8h) và Telegram (tức thời), mỗi người tự cấu hình; **Zalo để sau** khi có Zalo OA |
| 7 | Giờ làm việc | Giờ hành chính thứ 2 đến thứ 6, trừ thứ 7, chủ nhật, ngày nghỉ, ngày lễ |
| 8 | Ngưỡng cảnh báo | **DEV: 3 ngày làm việc** chưa nhận việc; **BA: 1 ngày làm việc** chưa test |
| 9 | Giờ công | Không cần DEV khai; chỉ dùng thời gian đo tự động |
| 10 | Chuyển dữ liệu cũ | **Chỉ task còn đang mở** (283 ứng viên, rà soát trước khi chuyển); Excel cũ khóa ở chế độ chỉ đọc |

Còn 2 chi tiết nhỏ, có thể chốt ở tuần 0:
- Khung giờ hành chính chính xác. Mặc định 7:30–11:30 và 13:30–17:00; sửa được trong `Config`.
- Danh sách ngày nghỉ, ngày lễ năm 2027 để nhập vào `Holidays`.
