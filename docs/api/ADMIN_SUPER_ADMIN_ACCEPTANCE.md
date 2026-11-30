# Nghiệm thu phân quyền Admin và Super Admin

Môi trường nghiệm thu ngày 01/12/2026 theo giờ Việt Nam. Nhánh `rebuildallsrouce` có SHA gốc `9db010d9dcd5cec389ff947e3e29b0303ee29d46`. Các thay đổi phân quyền nằm trong working tree cùng những thay đổi Tutor Rewards có từ trước. Staging là `gxplhjprdiomwdrmjwge`. Backend nghiệm thu chạy local. [Commit gốc](https://github.com/doquockhanh12/TutuorNearMe/commit/9db010d9dcd5cec389ff947e3e29b0303ee29d46)

**QA độc lập chấm 99/100.** Hai migration đã áp dụng và khớp nội dung trên Supabase Staging. Web, API và database thống nhất về vai trò, trường được phép sửa và nguồn phí. Kiểm chứng trên trình duyệt và kiểm chứng API với Staging được thực hiện qua hai lượt riêng.

## Nguồn nghiệp vụ

| Nguồn Drive | Phần áp dụng | Tiền tố revision đã đọc |
|---|---|---|
| [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) | 3.1, 4.12, 4.13.3 | `AHj4eMTkxshtbOgQG` |
| [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) | K, các mốc snapshot và đối soát | `AHj4eMQqQRPKA7CMP` |
| [Security Specification](https://docs.google.com/document/d/1VTlnDO_VdpvKZc_IQ_RnoFznE0gP9GSGYLUK8vxVg4o/edit) | Phân quyền, quyền xem evidence | `AHj4eMSAU6U-8qaOn` |
| [Authentication V5.0](https://docs.google.com/document/d/1Vxa74mgNXzPyTBm1TXIqhF834UWwzEfkKKtCco66F2o/edit) | Quyền theo tài khoản ứng dụng và phiên hiện hành | `AHj4eMT96XnRSvL6` |
| [Terms & Policies](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit) | E, cảnh cáo và phí đã công bố | `AHj4eMQzkrPBrRoP` |
| [Hiện trạng source](https://docs.google.com/document/d/1PjFUBNjBgt5FER91FMImKY4GuAOauB2lv1dao8JPbvI/edit) | ADM-01 đến ADM-05 | `AHj4eMRfZkU8OAjT` |

## Hợp đồng đã triển khai

| API | Quyền và hành vi |
|---|---|
| `GET /api/admin/users`, `GET /api/admin/users/{id}`, `GET /api/admin/users/{id}/history`, `PATCH /api/admin/users/{id}/status` | Admin quản lý Learner/Tutor. SQL áp role trước khi trả dòng hoặc tính tổng. Target ngoài phạm vi trả 404. |
| `GET/POST /api/super-admin/admins`, `PATCH /api/super-admin/admins/{id}/lock`, `PATCH /api/super-admin/admins/{id}/unlock` | Super Admin quản lý Admin. Danh sách revalidate phiên khi đọc. Thao tác trạng thái kiểm tra role đích. |
| `GET/PATCH /api/super-admin/settings` | Super Admin đọc và cập nhật `platformFeeBps` nguyên trong khoảng 0–10.000. PATCH yêu cầu `revision` và lý do 10–500 ký tự. Revision cũ trả 409. |
| `GET /api/super-admin/audit` | Super Admin đọc nhật ký theo người thực hiện, role, hành động, đối tượng, thời gian và phân trang. Dữ liệu trả về được chọn theo danh sách trường cho phép. |
| `GET /api/admin/audit` | Đã thu hồi tuyến cũ. Nhật ký từng hồ sơ vẫn phục vụ Admin qua các tuyến tương ứng. |
| `GET /api/admin/finance`, `GET /api/admin/finance/class-reconciliation` | Admin Finance đọc phí hiện hành và snapshot phí đi cùng hàng đợi đối soát lớp. |

Phí đọc từ `public.platform_settings` key `platform_fee_bps`. Lock trên cấp hàng và revision kiểm soát hai yêu cầu cạnh tranh. Bản ghi phí và audit trước/sau commit trong cùng giao dịch. Thay đổi phí đi vào bước chốt điều kiện mới qua hàm snapshot hiện hành. Cài đặt cảnh cáo và an toàn tài khoản hiển thị chỉ đọc vì API §4.12 chưa xác định trường được phép chỉnh. Các ngưỡng, công thức và luồng hạn chế tài khoản tiếp tục dùng chính sách hiện hành.

Web giữ ba tuyến `/super-admin`, `/super-admin/settings`, `/super-admin/logs`. Phí và nhật ký lấy từ API. Web chỉ xác nhận lưu sau phản hồi Backend. Admin tiếp tục dùng khu vực vận hành và các trang hồ sơ. Hai tuyến Web Admin cũ dẫn về Dashboard đã giới hạn role.

## File và migration

| Nhóm | Đường dẫn |
|---|---|
| API Super Admin | `apps/api/src/super-admin/super-admin.controller.ts`, `super-admin.module.ts`, `super-admin.service.ts`, `super-admin-system.service.ts`, `dto/super-admin-system.dto.ts` |
| API Admin | `apps/api/src/admin/admin-records.controller.ts`, `admin-data.service.ts`, `users/admin-users.service.ts`, `finance/admin-finance.service.ts` |
| Web | `apps/web/src/App.jsx`, `features/super-admin/SuperAdminDashboard.jsx`, `features/super-admin/super-admin.css`, `features/admin/AdminApiWorkspace.jsx`, `AdminSettingsPage.jsx`, `AdminLogsPage.jsx`, `AdminUsersPage.jsx` |
| Hợp đồng | `apps/api/test/export-openapi.mjs`, `openapi-responses.mjs`, `docs/api/openapi.json`, `docs/api/full-api-conformance.json` |
| Migration chính | `20261201090000_admin_super_admin_boundaries.sql` |
| Migration đọc snapshot phí | `20261201090100_admin_finance_fee_snapshot_read.sql` |

Thay đổi database gồm RPC, trigger, constraint và grants trên quan hệ hiện hành. Kiểu dữ liệu và quan hệ bảng trong Prisma/ERD không phát sinh thay đổi.

## Ma trận SA-01 đến SA-20

| Mã | Kết quả và bằng chứng |
|---|---|
| SA-01 | PASS Staging HTTP. Admin nhận danh sách chỉ Learner/Tutor. Test local xác nhận predicate dùng chung trước phân trang và tính tổng. |
| SA-02 | PASS Staging HTTP. Tìm bằng email Admin trả danh sách rỗng và tổng 0. |
| SA-03 | PASS Staging HTTP. Admin đọc trực tiếp ID Super Admin nhận 404. |
| SA-04 | PASS Staging HTTP. Admin cập nhật trạng thái Admin khác nhận 404. |
| SA-05 | PASS Staging HTTP qua Supabase Auth. Tạo một Admin fixture, khóa, mở khóa và kết thúc fixture ở trạng thái suspended. ID `9558bb26-94f8-43ea-a8ec-dd053a1bc548`. |
| SA-06 | PASS Staging HTTP. Super Admin không thể khóa Tutor qua công cụ quản lý Admin. |
| SA-07 | PASS Staging HTTP. Admin không cập nhật được phí. |
| SA-08 | PASS Staging SQL và HTTP. Giao dịch rollback kiểm phí mới, audit trước/sau và giá trị cũ sau rollback. Race HTTP ghi đúng một audit với mức phí giữ nguyên. PGlite kiểm rollback cả phí khi audit lỗi. |
| SA-09 | PASS Staging SQL. Dấu kiểm tra 14 snapshot không đổi sau thử phí. Với phiên Admin thật, RPC trả 1.000 bps của lớp Tutor fixture trong giao dịch có dòng thử ở hàng đợi. Dòng thử đã rollback. PGlite chạy trigger chốt lớp cũ 1.000 bps và lớp mới 2.000 bps. |
| SA-10 | PASS Staging HTTP. Hai yêu cầu cùng revision cho đúng một 200 và một 409. Hai phiên DB cũng chứng minh tranh chấp khóa. |
| SA-11 | PASS Staging HTTP. Admin không có quyền cập nhật thiết lập cảnh cáo. |
| SA-12 | PASS Staging HTTP. Trường `autoSuspendThreshold` bị từ chối với Super Admin. |
| SA-13 | PASS Staging HTTP. `GET /api/admin/audit` trả 404. SQL đã từ chối nhánh lịch sử toàn hệ thống cho Admin. |
| SA-14 | PASS Staging HTTP. Super Admin đọc được audit và lọc đúng sự kiện fee. Tập trường trước/sau chỉ gồm phí và revision. |
| SA-15 | PASS Staging HTTP. PATCH và DELETE audit trả 404. ACL thu hồi thao tác sửa/xóa qua các role vận hành. |
| SA-16 | PASS Staging HTTP. Admin đọc lịch sử tài khoản Tutor đúng phạm vi. |
| SA-17 | PASS Staging HTTP. Learner/Tutor bị từ chối tại các tuyến Super Admin. |
| SA-18 | PASS Staging HTTP. Request thiếu phiên nhận 401. Phiên Super Admin vừa logout cũng nhận 401. |
| SA-19 | PASS catalog Staging và SQL PGlite. Client không đọc trực tiếp bảng quản trị hay gọi RPC. SQL kiểm actor, role, object scope và session. |
| SA-20 | PASS hồi quy độc lập cục bộ 49/49 ca vòng đời lớp và tài chính. Áp migration giữ 14 snapshot phí, 3 quyết toán lớp và 25 giao dịch posted trong lần đối chiếu ban đầu. |

## Dấu kiểm nghiệm thu

- `super-admin-staging-migration.mjs --preflight`, `--apply`, `--verify` thực thi đúng migration đã chọn và kiểm tra lịch sử theo nội dung SQL. Migration `20261201090000` đã áp lúc 02:43:02. SHA-256 của nội dung ghi vào Supabase là `70c57238fd160ae360993eb77fc5495d1829dce31b9547ed41a059fad52ee7c7`.
- Migration `20261201090100` đã áp lúc 02:46:56, đọc lại đúng nội dung lúc 02:48:04. SHA-256 `9ab8cfdb422d177f93fb75ce7a01be0382fc1866930ba898893dc09f25bdef06`. Phí vẫn 1.000 bps, 14 snapshot, 3 quyết toán lớp và 25 giao dịch posted. RPC đọc snapshot cấp `EXECUTE` cho `tnm_backend` qua hàm đối soát đã xác thực. Role client không được cấp quyền.
- `super-admin-staging-http.mjs --provision-fixture` đạt lúc 02:44:26 qua API local và tài khoản Staging thật. Lần race HTTP giữ mức phí 1.000 bps và để lại một audit cùng revision mới. Ca giá trị phí khác đã rollback. Công cụ chỉ thu hồi phiên Super Admin vừa tạo cho ca kiểm thử.
- Lượt API local cuối `super-admin-staging-http.mjs` đạt lúc 02:50:14. Tuyến hàng đợi đối soát HTTP trả 200 với 0 dòng tự nhiên. Ca SQL cùng Staging dùng phiên Admin thật và một dòng hàng đợi thử, đọc đúng 1.000 bps đã chốt rồi xác nhận dòng thử biến mất sau rollback.
- Vitest tại `apps/api` đạt 59/59 cho nhóm Admin Users, scoped Admin data, Super Admin service và HTTP. Kiểm tra HTTP độc lập đạt 11/11 với Nest guard thật và adapter Auth/DB kiểm thử. Bộ auth/session liên quan đạt 32/32. Migration chính đạt 6/6 trong PGlite. Các lượt này có phần giao và không được cộng thành tổng ca duy nhất.
- `test/admin-finance-fee-snapshot.qa.spec.ts` đạt 1/1 trên PGlite khi tải cả RPC đối soát hiện hành và bản mở rộng. Đã kiểm hàng đợi có bản ghi trả đúng 1.000 bps, bản thiếu snapshot trả `null`, kiểm phân trang và từ chối role Super Admin. `test/openapi.spec.ts` chạy cùng kiểm thử Finance đạt 32/32.
- Web build thành công. `node --test tests/super-admin-system-ui.test.js` tại `apps/web` chạy Chromium 1/1 trên bản build Vite với API fixture. Ca gồm tải phí, xử lý revision cũ, lưu hợp lệ, tải lại, lọc và phân trang audit, điều hướng theo role và kích thước 390 px. 69 bài Node về role, phiên và Admin UI đạt. Ca Chromium không sử dụng Supabase Staging.

## Thang điểm và giới hạn nghiệm thu

Mỗi ca SA có tối đa 5 điểm. QA chấm SA-01 đến SA-19 đạt 95/95 và SA-20 đạt 4/5. Điểm trừ là chưa chạy một phiên Chromium dùng đồng thời Web build, API local và database Staging thật. Kết quả Chromium với API fixture và kết quả HTTP dùng phiên Supabase Auth thật đã được xác nhận riêng. Cài đặt cảnh cáo chỉ đọc là hành vi đúng theo chính sách hiện hành. Source chưa được commit hoặc push. Chưa triển khai ứng dụng lên môi trường ngoài local.
