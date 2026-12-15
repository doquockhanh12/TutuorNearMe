# Kiểm tra luồng học viên và gia sư trên máy Windows

Ngày 15/12/2026 · rebuildallsrouce · 9e7d360. Bản dựng ứng dụng gồm cả thay đổi local chưa commit. Mỗi nhóm dùng dữ liệu thử riêng. Không gộp các lần chạy lại thành một lượt kiểm thử xuyên suốt.

## Đọc kết quả

- Bản xem thử dùng web ở chế độ API, Nest và PostgreSQL tạm. Có hai tài khoản mẫu. Dữ liệu được dọn khi tắt. Chạy từ thư mục gốc bằng PowerShell 7 với lệnh `pwsh -NoProfile -File tools/local/preview-desktop.ps1`.
- Hai vai trò đăng ký, kích hoạt và đăng nhập thành công với OTP thử và dữ liệu xác minh giả lập. Danh mục lớp, đăng tin, chọn gia sư và lịch bốn buổi dùng dữ liệu cục bộ. Ca ghép lớp gửi hồ sơ ứng tuyển qua API, sau đó chọn gia sư trên giao diện.
- Các ca tải ảnh và chứng chỉ dùng kho tệp mô phỏng. Ca buổi học kiểm tra tài liệu, bài nộp, điểm, báo cáo, xác nhận và trạng thái giữ học phí. Có kiểm tra riêng đánh giá lớp sau quyết toán.
- Lượt flow01 có hai lỗi. Ca tìm lại danh sách lớp bị quá thời gian ở bước đăng nhập, chạy riêng retry01 đạt. Ca xác nhận buổi học gặp hai ô chọn. Đã chọn theo nhãn chính xác và chạy lại cả online lẫn trực tiếp. Mọi điều kiện nghiệp vụ được giữ nguyên.
- Chưa xác nhận OTP, Regula, HERE hoặc kho tệp cloud hoạt động với môi trường thật. Cấu hình Supabase mặc định trên máy chưa kết nối thành công ở lần kiểm tra trước.

## Kết quả từng nhóm

### flow01 · 8/10 đạt

- LRN-15 a committed class survives a lost response, F5, and retry from a second desktop tab
- T-API-075 WEB-LIVE and T-API-076 WEB-LIVE keep owned posts and the tutor catalog scoped after a real desktop submission
- T-API-221 T-API-157 reject invalid inputs and keep create replay and stale text edits consistent
- T-API-004 desktop cancellation validates scope and safely retries after losing the response
- T-API-075-WEB-LIVE shows a request code when the list source fails
- T-API-076-WEB-LIVE shows a request code when the detail source fails
- T-API-075-QUERY-EDGE applies actual filters and page order across the Tutor catalog
- Lỗi ở lượt này · T-API-075-WEB-LIVE Tutor sees a failed catalog read with its request ID and can search again
- TE-E04-01 desktop rejects B, selects A and binds one paid schedule
- Lỗi ở lượt này · TE-E05-01 online attendance, report and learner confirmation retain HOLD

### retry01 · 1/1 đạt

- T-API-075-WEB-LIVE Tutor sees a failed catalog read with its request ID and can search again

### confirm-online01 · 1/1 đạt

- TE-E05-01 online attendance, report and learner confirmation retain HOLD

### confirm-in_person01 · 1/1 đạt

- TE-E05-01 in_person attendance, report and learner confirmation retain HOLD

### signup-te01 · 2/2 đạt

- ok 1 tests\e2e\live-v4-e01.spec.js:215:3 › TE-E01-01 DV-01 DV-02 learner activates and enters business only with valid identity, profile and policies (24.2s)
- ok 2 tests\e2e\live-v4-e01.spec.js:215:3 › TE-E01-01 DV-01 DV-02 tutor activates and enters business only with valid identity, profile and policies (20.9s)

### requests01 · 10/10 đạt

- API-109 API-110 return the same pending request for both participants, validate queries and isolate the outsider
- API-274 writes one pending request and rejects caller-selected fees, invalid slots and repeat payload changes
- API-275 returns preliminary consent and a deadline without reserving tuition or creating lessons
- API-276 API-278 permit the related actors to end a pending request exactly once
- T-API-275-WEB-SYNC sends preliminary consent to the mounted accept action
- TF-REQUEST-01 TF-REQUEST-04 keep payment unavailable until Tutor consent and preserve it after desktop reload
- TF-REQUEST-04 T-API-276-WEB-SYNC T-API-278-WEB-SYNC show matching terminal decisions after reload on both desktop roles
- T-API-109-WEB-LIVE and T-API-110-WEB-LIVE distinguish source errors from missing data and recover in place
- TF-REQUEST-02 rejects late Tutor consent over real HTTP while retaining the pending request and zero obligations
- TF-REQUEST-03 concurrently consents and cancels, then replays without reopening or booking

### doc01 · 6/6 đạt

- T-API-204-WEB-SYNC browser fixture submits activation after provisioning and requires new login
- S1 SIGNUP browser fixture reads eKYC status and presents no Web start action
- API-287/285/006 enforces access, idempotency and validated credential bytes
- API-287/285/006 Tutor desktop confirms real bytes, previews, and retains deletion across reload
- TUT-08 desktop scopes exact filters, resets paging, shows HERE values and binds the reviewed class and Tutor application
- TUT-08 desktop reports unavailable HERE radius source and recovers after removing radius

### uploads01 · 7/7 đạt

- API-296 API-295 API-009 enforce valid upload, ownership, validation and one active avatar
- T-API-296-WEB-SYNC T-API-295-WEB-SYNC T-API-009-WEB-SYNC T-API-142-WEB-LIVE attach, recover and remove the desktop avatar
- T-API-141-WEB-LIVE keeps the metadata error distinct and retries within the Tutor profile
- T-API-139-SCOPE-ID T-API-140-SCOPE-ID distinguish absence, revoked access, and Storage outage for an authenticated viewer
- T-API-284-AUTH-CSRF T-API-284-DTO-400 T-API-284-SCOPE-OWN requires a current authorized public Offering
- T-API-284-MUTATION T-API-284-RACE-STATE leaves one report per actor and removes the hidden revision from discovery
- T-API-284-WEB-SYNC reports exactly the revision displayed, recovers after a source error and reacts to hiding

### settled01 · 1/1 đạt

- API-187 Finance opens a settled class and records the official assessment
