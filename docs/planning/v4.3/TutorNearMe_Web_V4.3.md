# TutorNearMe Website V4.3

Phát hành ngày 07/12/2026. V4.3 thay baseline nghiệm thu V4.2. Mười file V4.2 và khóa SHA-256 được giữ nguyên để đối chiếu.

- Mọi xác thực thành công của Học viên và Gia sư dùng chung bước chọn vai trò, kể cả UID có một vai trò. Email chính, số điện thoại chính, username và OAuth là cách chứng minh UID. Backend kiểm grant khi mở vai trò.
- Đăng ký hỏi người dùng đã có tài khoản ngay cả khi truy cập URL cũ. Nhánh mới yêu cầu chọn liên hệ khác nếu bị trùng. Nhánh đã có tài khoản xác thực rồi hiện các vai trò đã có và tuỳ chọn tạo vai trò còn thiếu.
- API-307 xác thực lại trong flow chọn vai trò, chỉ tái sử dụng dữ liệu chính và eKYC còn hiệu lực. Hồ sơ nghiệp vụ, phương thức, chấp thuận, ví và lớp giữ riêng theo account. Database bảo đảm duy nhất UID và vai trò.
- Mã 401 dành cho phiên thiếu, hết hạn hoặc bằng chứng sai định dạng. Mã 409 báo context của phiên hợp lệ đã đổi hoặc lệch. Mã 403 dùng cho người đã xác thực nhưng sai quyền.
- Giữ các kiểm tra S0–S6, ưu tiên test-first và evidence cùng build. Mốc E03 của S3, E07 của S5, 12 bộ E2E, 290 Legacy Web, 15 cổng và rollback ở S6 tiếp tục bắt buộc.

Khi đối chiếu Auth, dùng [manifest V4.3](integration-manifest.json) và [bộ ca V4.3](TutorNearMe_Web_V4.3.xlsx). Kế hoạch và fixture các lát theo [kế hoạch V4.2](../v4/TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.md) khi không có thay đổi trong V4.3.

## Điều kiện bàn giao các lát

### S0 · Khóa hợp đồng, Hạ tầng kiểm thử & Lớp keo FE–BE

Điều kiện vào. Chốt nhánh rebuildallsrouce và revision đặc tả; xác định working tree của lượt chạy; DB test PostgreSQL cô lập, build API/Web và cấu hình thử nghiệm có thể tái lập.

Điều kiện ra. C-02/C-13 so khớp 266/266 Web Core với OpenAPI theo cặp METHOD + path, bỏ route legacy và giữ ranh giới V2. Chạy gate S0, build, health, reset/seed và kiểm soát clock. Kiểm transport C-14 ở S0; trình duyệt chạy ở S6. Chưa đóng E12 toàn bộ ở S0.

### S1 · Auth V5, Onboarding, Policy, Multi-Role & Thông báo SSE

Điều kiện vào. Slice S0 ĐẠT; Supabase Auth local/sandbox + Mailpit/OTP stub sẵn sàng; Google/Facebook OAuth sandbox mock.

Điều kiện ra. Khóa Auth V5 theo từng phương thức và vai trò: activate trả reloginRequired, phiên onboarding không truy cập nghiệp vụ; kiểm ngày sinh theo giờ Việt Nam, receipt policy theo account, refresh/CSRF, role switch và SSE. Web chỉ đọc eKYC status; OTP và OAuth chạy fixture/stub.

### S2 · Public, Khám phá, Hồ sơ Tutor/Offering, Tin lớp, Ứng tuyển & Yêu cầu học

Điều kiện vào. Slice S1 ĐẠT; Seed danh mục trường/môn/cấp học, tọa độ HERE sandbox, fixture chứng chỉ PNG/PDF & video MP4 hợp lệ.

Điều kiện ra. Chốt Public, tìm kiếm, hồ sơ, Offering, media, đăng tin/ứng tuyển và direct request đến trạng thái sẵn sàng ghép. Kiểm quyền, revision và consent bằng API thật; dùng fixture duyệt cho tin thử nghiệm. Ghép BIND và lịch chạy ở S3; hành trình Admin kiểm duyệt nối lại ở S6.

### S3 · Lịch chính thức, Ghép lớp Micro-batch, Điểm danh 4 bước, Bài tập & Đánh giá

Điều kiện vào. S2 ĐẠT. Seed số dư hợp lệ vào DB/ledger test để chạy giữ học phí thật và BIND, độc lập với nạp/rút ở S4. Clock kiểm mốc buổi gốc và classCloseoutAt.

Điều kiện ra. Xếp lịch nguyên tử theo micro-batch, giữ tiền trước BIND, không trùng lịch; điểm danh theo hình thức học, khóa phiên bản bài nộp và xác nhận buổi theo deadline gốc. Chứng minh tiền vẫn HOLD sau xác nhận buổi. Chạy E03 đầy đủ, phần ghép lớp E04 và DF áp dụng tại S3; điểm sao sau quyết toán và DF-04 chạy tích hợp ở S4–S6.

### S4 · Ví, Sổ cái Ledger, Escrow, Nạp Sandbox/PayOS, Rút tiền & Tutor Rewards

Điều kiện vào. S3 ĐẠT; ví Staging/test dùng /process hoặc provider simulator với fixture ký. PayOS tắt trong profile chính; kiểm hợp đồng PayOS bằng mock nội bộ cô lập, không chạm dịch vụ tiền thật.

Điều kiện ra. Chứng minh nạp mô phỏng ghi có một lần, đường quyết toán không tranh chấp, thu nhập posted đủ điều kiện rút, snapshot phí và T+D+P=F theo từng chu kỳ. Kiểm số dư Quỹ từ VND posted qua phiên nghiệp vụ. Đóng TE-E07-01,02,04 và TE-E11-04.

### S5 · Báo vắng, Chấm dứt lớp, Tranh chấp 24h & Kháng cáo hậu quyết toán

Điều kiện vào. Slice S3 & S4 ĐẠT; Worker clock tua được qua mốc classCloseoutAt + 24h.

Điều kiện ra. Tách báo vắng và kháng cáo (DF-04); kiểm đúng các đồng hồ báo vắng, chấm dứt, hoàn thành và claim. Đối với tranh chấp trong 24h từ classCloseoutAt, khóa khoản liên quan và khoản phụ thuộc đến khi hồ sơ đóng hợp lệ; chạy nhánh chấp thuận hai bên, hết hạn và xem xét lại. Chạy E06 trọn bộ và E07 hồi quy đủ 4 ca.

### S6 · Admin Blind Review 15m, Kiểm duyệt, SuperAdmin, FilePolicy T1–T5 & Release Gate

Điều kiện vào. S0–S5 hoàn thành điều kiện theo từng lát; tập hợp kết quả và fixture theo bản build ứng viên; xác định profile T5 và giải quyết mục OPEN ảnh hưởng release.

Điều kiện ra. Nghiệm thu Admin và SuperAdmin bằng ma trận quyền, Blind Review, FilePolicy theo từng route/profile, browser C-14, DF-01..06 và LGC-06. Chạy đủ các ca Web áp dụng, 12 bộ E2E, 15 cổng và rollback N/N−1 trong môi trường cô lập trước khi ký phát hành.

## Kiểm chứng

Chạy `node docs/planning/v4.3/verify-v4.3.mjs` để kiểm tài liệu đã khóa. Chạy `node docs/planning/v4.3/track-v4.3.mjs` để xem tiến độ. Cờ `done` chỉ cập nhật qua `--complete` sau đủ bằng chứng PASS.
