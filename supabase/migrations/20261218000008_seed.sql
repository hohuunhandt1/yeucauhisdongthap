-- 0008: dữ liệu danh mục ban đầu – chép nguyên từ src/Config.gs (STATUS_SEED, TRANSITION_SEED, UNIT_SEED,
-- TASK_TYPES, TASK_MODULES, PRIORITIES, CONFIG_DEFAULTS). Màu trạng thái theo bộ thiết kế đã duyệt (web/src/style.css).

insert into public.statuses (code, name, short_name, category, sort_order, color, wip_limit) values
  ('DRAFT',            'Nháp',                                 'Nháp',         'APPROVAL',    1, '#64748b', null),
  ('PENDING_APPROVAL', 'Chờ Team Lead duyệt',                  'Chờ duyệt',    'APPROVAL',    2, '#d97706', null),
  ('NEED_INFO',        'Cần bổ sung thông tin',                'Cần bổ sung',  'APPROVAL',    3, '#ea580c', null),
  ('TODO',             'Đã duyệt – chờ DEV thực hiện',         'Chờ DEV',      'TODO',        4, '#2563eb', null),
  ('IN_PROGRESS',      'Đang thực hiện',                       'Đang làm',     'IN_PROGRESS', 5, '#4f46e5', 8),
  ('READY_TEST',       'Chờ BA test (đã upcode site chính)',   'Chờ test',     'TESTING',     6, '#0891b2', null),
  ('TEST_FAIL',        'Kiểm tra chưa OK',                     'Chưa OK',      'TESTING',     7, '#dc2626', null),
  ('TEST_OK',          'Kiểm tra OK – chờ Team Lead xác nhận', 'Chờ xác nhận', 'VERIFY',      8, '#16a34a', null),
  ('DONE',             'Hoàn thành',                           'Hoàn thành',   'DONE',        9, '#047857', null);

insert into public.transitions (from_status, to_status, button_label, allowed_roles, conditions, require_comment) values
  ('DRAFT',            'PENDING_APPROVAL', 'Gửi Team Lead duyệt',        '{BA,LEAD,DEV}', '{REPORTER}',              false),
  ('DRAFT',            'TODO',             'Tự duyệt & giao DEV',        '{BA,LEAD}',     '{REPORTER,SELF_APPROVE}', false),
  ('PENDING_APPROVAL', 'TODO',             'Duyệt',                      '{LEAD}',        '{}',                      false),
  ('PENDING_APPROVAL', 'NEED_INFO',        'Không duyệt',                '{LEAD}',        '{}',                      true),
  ('NEED_INFO',        'PENDING_APPROVAL', 'Gửi duyệt lại',              '{BA,LEAD,DEV}', '{REPORTER}',              false),
  ('TODO',             'IN_PROGRESS',      'Thực hiện',                  '{DEV}',         '{ASSIGNEE}',              false),
  ('IN_PROGRESS',      'READY_TEST',       'Đã xong & upcode',           '{DEV}',         '{ASSIGNEE}',              false),
  ('READY_TEST',       'TEST_FAIL',        'Kiểm tra chưa OK',           '{BA,LEAD}',     '{TESTER}',                true),
  ('READY_TEST',       'TEST_OK',          'Kiểm tra OK',                '{BA,LEAD}',     '{TESTER}',                false),
  ('TEST_FAIL',        'IN_PROGRESS',      'Nhận fix',                   '{DEV}',         '{ASSIGNEE}',              false),
  ('TEST_OK',          'DONE',             'Xác nhận hoàn thành',        '{LEAD}',        '{}',                      false),
  ('TEST_OK',          'TEST_FAIL',        'Không xác nhận, trả về DEV', '{LEAD}',        '{}',                      true);

insert into public.units (code, full_name, short_name, aliases) values
  ('BVDKT',    'Bệnh viện đa khoa Tỉnh',              'BVĐK Tỉnh',         '{"BVĐK Tỉnh","BV đa khoa Tỉnh"}'),
  ('BVSD',     'Bệnh viện đa khoa Sa Đéc',            'BVĐK Sa Đéc',       '{"BVĐK Sa Đéc"}'),
  ('BVHN',     'Bệnh viện ĐKKV Hồng Ngự',             'BVĐKKV Hồng Ngự',   '{"BV Hồng Ngự"}'),
  ('BVTMI',    'BVĐK Tháp Mười',                      'BVĐK Tháp Mười',    '{"BVĐK KV TMI","BVĐK TMI","BVĐK KV THÁP MƯỜI"}'),
  ('BVCL',     'BVĐK Cai Lậy',                        'BVĐK Cai Lậy',      '{"BVĐK KV Cai Lậy"}'),
  ('BVDL',     'Bệnh viện Da liễu',                   'BV Da liễu',        '{"BV DA LIỄU"}'),
  ('BVPHOI',   'Bệnh viện phổi',                      'BV Phổi',           '{}'),
  ('BVPHCN',   'Bệnh viện phục hồi chức năng',        'BV PHCN',           '{}'),
  ('BVTT',     'Bệnh viện Tâm Thần Đồng Tháp',        'BV Tâm thần',       '{}'),
  ('BVYHCT',   'Bệnh viện y học cổ truyền Đồng Tháp', 'BV YHCT',           '{}'),
  ('BVQDY',    'Bệnh viện Quân dân y',                'BV QDY',            '{"BV QDY"}'),
  ('BVMQD',    'Bệnh viện Mắt Quang Đức',             'BV Mắt Quang Đức',  '{"Bệnh viện Măt Quang Đức"}'),
  ('PKSGTT',   'Phòng khám ĐK Sài Gòn Tân Thành',     'PKĐK SG Tân Thành', '{"PKĐK Sài Gòn Tân Thành","Phòng Khám ĐK SG Tân Thành"}'),
  ('TTYT_SD1', 'Trung tâm Y tế khu vực Sa Đéc 1',     'TTYT Sa Đéc 1',     '{}'),
  ('TTYT_SD2', 'Trung tâm Y tế khu vực Sa Đéc 2',     'TTYT Sa Đéc 2',     '{}'),
  ('TTYT_CL1', 'Trung tâm Y tế khu vực Cao Lãnh 1',   'TTYT Cao Lãnh 1',   '{}'),
  ('TTYT_CL2', 'Trung tâm Y tế khu vực Cao Lãnh 2',   'TTYT Cao Lãnh 2',   '{}'),
  ('TTYT_LV',  'Trung tâm Y tế khu vực Lai Vung',     'TTYT Lai Vung',     '{"TTYT LVG","TTYT Lai Vung","TTYT LAI VUNG"}'),
  ('TTYT_LVO', 'Trung tâm Y tế khu vực Lấp Vò',       'TTYT Lấp Vò',       '{"TTYT Lấp Vò"}'),
  ('TTYT_TN',  'Trung tâm Y tế khu vực Tam Nông',     'TTYT Tam Nông',     '{"TTYT Tam Nông","TTYT TAM NÔNG","TTYT KV TAM NÔNG","TTYT TNG"}'),
  ('TTYT_TH',  'Trung tâm Y tế khu vực Tân Hồng',     'TTYT Tân Hồng',     '{}'),
  ('TTYT_HN1', 'Trung tâm Y tế khu vực Hồng Ngự 1',   'TTYT Hồng Ngự 1',   '{}'),
  ('TTYT_HN2', 'Trung tâm Y tế khu vực Hồng Ngự 2',   'TTYT Hồng Ngự 2',   '{}'),
  ('TTYT_TB',  'Trung tâm Y tế khu vực Thanh Bình',   'TTYT Thanh Bình',   '{}'),
  ('TTYT_TM',  'Trung tâm Y tế khu vực Tháp Mười',    'TTYT Tháp Mười',    '{}');

insert into public.task_types (code, name, sort_order) values
  ('PRINT', 'Phiếu in', 1), ('REPORT', 'Báo cáo', 2), ('LIST', 'Bảng kê', 3), ('FORM', 'Form động', 4),
  ('EMR', 'Bệnh án/EMR', 5), ('BUG', 'Bug', 6), ('OTHER', 'Khác', 7);

insert into public.task_modules (name, sort_order) values
  ('Điều trị nội trú', 1), ('Khám ngoại trú', 2), ('Dược - Vật tư', 3), ('Tài chính - Viện phí', 4),
  ('Xét nghiệm', 5), ('Chẩn đoán hình ảnh', 6), ('PTTT', 7), ('Giám định BHXH', 8), ('Báo cáo Sở Y tế', 9),
  ('TT22', 10), ('Khác', 11);

insert into public.priorities (code, name, sort_order) values
  ('URGENT', 'Khẩn cấp', 1), ('HIGH', 'Cao', 2), ('MEDIUM', 'Trung bình', 3), ('LOW', 'Thấp', 4);

-- Chỉ giữ các khóa còn dùng ở bản mới (bỏ khóa riêng của Apps Script: SESSION_DAYS, OTP_*, WEBAPP_URL,
-- DRIVE_FOLDER_ID, BACKUP_FOLDER_ID, ARCHIVE_*, MIGRATION_SOURCE_ID, LAST_TASK_NO).
insert into public.config (key, value, note) values
  ('TASK_PREFIX',               'DTP',                              'Tiền tố mã task, ví dụ DTP-0001'),
  ('WORK_HOURS',                '07:30-11:30,13:30-17:00',          'Khung giờ hành chính dùng để tính thời gian'),
  ('WORK_DAYS',                 '1,2,3,4,5',                        'Ngày làm việc trong tuần (1 = Thứ 2 … 7 = Chủ nhật)'),
  ('THRESHOLD_DEV_PICKUP_DAYS', '3',                                'Cảnh báo khi DEV chưa nhận việc sau N ngày làm việc'),
  ('THRESHOLD_BA_TEST_DAYS',    '1',                                'Cảnh báo khi BA chưa test sau N ngày làm việc'),
  ('INVITE_DAYS',               '7',                                'Số ngày lời mời còn hiệu lực'),
  ('DIGEST_HOUR',               '8',                                'Giờ gửi email tổng hợp hằng ngày (0–23)'),
  ('MAX_UPLOAD_MB',             '5',                                'Dung lượng tối đa mỗi file đính kèm (MB)'),
  ('NOTIFY_THRESHOLD_EMAIL',    'Y',                                'Y = gửi email ngay khi task vượt ngưỡng (mỗi lần vượt chỉ nhắc 1 lần); N = chỉ đưa vào email tổng hợp'),
  ('SLA_DAYS',                  'URGENT:1,HIGH:3,MEDIUM:5,LOW:10',  'Hạn hoàn thành tự tính khi duyệt (số ngày làm việc theo mức ưu tiên)'),
  ('DUE_SOON_DAYS',             '1',                                'Nhắc "sắp đến hạn" khi còn N ngày làm việc (0 = chỉ nhắc đúng ngày hạn)'),
  ('MIGRATION_RECENT_MONTHS',   '6',                                'Dòng tạo trong N tháng gần đây mặc định Chuyển = Y khi rà soát dữ liệu Excel'),
  ('BACKUP_KEEP',               '30',                               'Số bản sao lưu CSDL giữ lại'),
  ('BOARD_DONE_DAYS',           '14',                               'Board chỉ hiện task Hoàn thành trong N ngày gần nhất'),
  ('NOTIFY_KEEP_DAYS',          '60',                               'Dọn nhật ký: giữ lịch sử gửi thông báo N ngày'),
  ('LOG_KEEP_DAYS',             '90',                               'Dọn nhật ký: giữ nhật ký lỗi N ngày'),
  ('TELEGRAM_BOT_NAME',         '',                                 'Tên bot Telegram (tự điền khi Team Lead nhập token trên trang Admin)');

-- Team Lead của app mới (đã chốt 18/12/2026). Tài khoản đã được mời trong Supabase Auth ở Tuần 0.
insert into public.profiles (id, email, name, role, status, can_self_approve, invited_at, joined_at)
select u.id, u.email, 'Team Lead', 'LEAD', 'ACTIVE', true, u.created_at, now()
from auth.users u
where lower(u.email) = 'hohuunhandt@gmail.com'
on conflict (id) do update set role = 'LEAD', status = 'ACTIVE', can_self_approve = true;
