# Kết quả S0 · Build và kiểm tra readiness

Build được đối chiếu với HEAD và fingerprint trong [candidate.json](candidate.json). Kiểm tra HTTP và browser dùng loopback hoặc fixture.

| Hạng mục | Kết quả | Bằng chứng |
|---|---|---|
| API build | PASS, Nest CLI exit 0 | [api-build.log](api-build.log) |
| Web build | PASS, Vite production exit 0 | [web-build.log](web-build.log) |
| Kiểm tra bàn giao Web | FAIL, Astryx doctor tại rule `built-astryx-usage` | [web-doctor.log](web-doctor.log) |
| Health với phiên test và SQL fixture | `/api`, `/api/health`, `/api/health/db` đều `200`; readiness 20/20 request song song. Chưa chạy với PostgreSQL test thật | [health-probe.json](health-probe.json) |
| Health khi mất kết nối DB | FAIL TF-OPS-02. `/api/health/db` trả `500 INTERNAL_ERROR`; V4.2 yêu cầu `503`. Liveness vẫn `200` và JSON lỗi có request ID | [health-probe.json](health-probe.json) |
| Reset/seed DB | BLOCKED. Kiểm tra cổng loopback: 5432 ECONNREFUSED, 54322 ECONNREFUSED, 54321 ECONNREFUSED. Cấu hình chỉ tới supabase/seed.sql, file chưa có. Chưa có hai lượt reset/seed để so fingerprint | BASE-02 và TF-OPS-05 giữ false |
| Clock API | PASS, 61/61 ca chọn lọc | [api-clock.log](api-clock.log) |
| Clock trình duyệt | PASS, Edge đặt mốc và tiến 24h đúng bằng fixture | [browser-clock.log](browser-clock.log) |
| Clock liên tầng | BLOCKED. Chưa chứng minh cùng clock giữa API, DB worker và browser; các SQL worker được rà dùng `clock_timestamp()` | TF-OPS-05, C-10 và E12-READINESS giữ false |

Bằng chứng build kèm định danh và SHA-256: [build-artifacts.json](build-artifacts.json). Ngày chạy theo giờ Việt Nam: 07/12/2026.

## Kiểm trình duyệt bổ sung cho WEB-038

Trên bản Web Vite API mode đã hash, Edge dùng fixture phiên qua loopback và mô phỏng /api/auth/me trễ 120 ms. Hai ca guest đúng. Tám ca bốn vai trò đăng nhập ở viewport 1440 và 390 mở /messages?thread=legacy về / thay vì dashboard tương ứng. Không ghi nhận lỗi JavaScript hoặc request chat. Giữ WEB-038 và C-05 false. [Chi tiết 10 lượt](web-messages-fixture.json)

Probe health có thể chạy lại với artifact API đã biên dịch. [Script](health-probe.mjs)
