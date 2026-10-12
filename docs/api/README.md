# TutorNearMe — API Specification V2 (Modular Markdown)

> **Ngày:** 10/10/2026 · **Nguồn thực tế:** NestJS `apps/api/src` và Prisma V3 `apps/api/prisma/schema.prisma` từ IE106, đối chiếu UI `docs/planning/PRODUCT_SPEC.md`. **Chỉ tạo tài liệu, không chỉnh source/migrations/UI.**

## Snapshot hiện hành — 2026-10-12

[Core API Phase 1/2 report](CORE_API_PHASE12_REPORT.md) ghi contract đã triển khai, endpoint inventory, model routing và evidence Unit/HTTP/DB. Auth provisioning là tạo hồ sơ sau Supabase Auth, không phải password signup. Tutor chưa KYC được setup; detail/teaching mutations được gate theo nghiệp vụ. Learner/Tutor đều tạo lớp với giá cố định và UUIDv4 operationId bắt buộc. Discovery visibility đã chốt active + verified + approved; area filter giữ BLOCKED theo user. Migration mới chỉ được áp dụng vào Docker synthetic, chưa Cloud/live. Các số liệu và backlog bên dưới là snapshot 10/10, không thay thế báo cáo hiện hành.

## Điểm khác biệt so với checklist V1

1. **Learner/Phụ huynh:** cùng role/flow `learner`, không có API/role phụ huynh riêng.
2. **Không có thương lượng:** người tạo lớp đặt giá cố định cho từng lớp; applicant chấp nhận đúng giá và slot đã niêm yết. Commercial invitation không cho chọn giá riêng. [Creator-owned tuition contract](modules/CLASS_TUITION.md).
3. **Gia sư xác minh CCCD lúc đăng ký:** upload riêng tư, OCR prefills/readonly, verification thật, khóa field đã verified và flow correction.
4. Đánh dấu rõ **source implemented** so với **proposed**, ghi chú legacy Prisma V3 không còn nằm trong API scope nhưng **chưa xóa bảng**.
5. Tách checklist, hợp đồng, quyền, trạng thái, mapping DB và module files để dễ giao việc và theo dõi.

## Tiến độ snapshot lịch sử — 2026-10-10

| Nhóm | Số lượng |
|---|---:|
| Route có trong Controller NestJS | **21** |
| API đề xuất/blocked, chưa có route | **56** |
| Tổng trong bộ tài liệu | **77** |

**Không đánh đồng số API với độ hoàn thiện.** Một số backlog tăng do quy trình CCCD, payout, đổi lịch ngoại lệ và quản trị danh mục; tất cả đều ở `PROPOSED`.

Snapshot lịch sử: Batch GET 2026-10-10 đã triển khai 9 endpoints hồ sơ/request/lesson/wallet/notification. Tutor public detail còn BLOCKED vì visibility policy; credentialed live verification vẫn pending. Contract và bằng chứng kiểm thử: [READ_ONLY_API_CONTRACTS.md](READ_ONLY_API_CONTRACTS.md).

## Thứ tự đọc bắt buộc khi giao agent

1. [USER_APPROVED_RULES.md](USER_APPROVED_RULES.md) — quyết định nghiệp vụ đã chốt, cao hơn frontend demo/schema lịch sử.
2. [DECISIONS_PENDING.md](DECISIONS_PENDING.md) — điểm chưa chốt, **không tự đoán**.
3. [API_CHECKLIST.md](API_CHECKLIST.md) — index trạng thái từng route.
4. [API_CONVENTIONS.md](API_CONVENTIONS.md) — HTTP/JSON/error/CSRF/idempotency.
5. [RBAC_MATRIX.md](RBAC_MATRIX.md) — vai trò và ownership.
6. [STATE_MACHINES.md](STATE_MACHINES.md) — trạng thái và transaction.
7. [DATABASE_MAPPING.md](DATABASE_MAPPING.md) — Prisma V3, legacy; đối chiếu SQL trước khi migration.
8. [modules/](modules/) — API cụ thể theo nhóm chức năng.

## File module

- [AUTH.md](modules/AUTH.md) — 13 API (P0).
- [IDENTITY_VERIFICATION.md](modules/IDENTITY_VERIFICATION.md) — 7 API (P0).
- [USERS.md](modules/USERS.md) — 5 API (P1).
- [TUTORS.md](modules/TUTORS.md) — 6 API (P0).
- [REQUESTS.md](modules/REQUESTS.md) — 6 API (P0).
- [SCHEDULING.md](modules/SCHEDULING.md) — 6 API (P0).
- [REVIEWS.md](modules/REVIEWS.md) — 2 API (P1).
- [PAYMENTS.md](modules/PAYMENTS.md) — 7 API (P1).
- [MESSAGING.md](modules/MESSAGING.md) — 5 API (P2).
- [ADMIN.md](modules/ADMIN.md) — 14 API (P1).
- [CATALOG_HEALTH.md](modules/CATALOG_HEALTH.md) — 6 API (P1).

## Định nghĩa trạng thái

- `IMPLEMENTED_IN_SOURCE`: NestJS đã khai báo route; chưa suy ra test thật hay sẵn sàng production.
- `PROPOSED`: tên/contract dự kiến; cần approval/schema/DTO/test trước khi tạo route.
- `DONE`: chỉ khi checklist, test logs, review và acceptance criteria đều hoàn tất.

## Cách áp dụng

Giải nén từ gốc repo `D:\IE106_tutor_near_me`, thư mục đến là `docs/api/`. Nếu đã có `docs/api`, backup hoặc merge thủ công; tài liệu này không ghi đè `apps/api/` hay `apps/web/`.

## Điều kiện chấp nhận trước khi code batch mới

- [ ] Đọc RULES + PENDING + module liên quan.
- [ ] Chốt nguồn DB, DTO, quyền và invariants.
- [ ] Thêm contract tests trước khi thay UI từ demo thành API thật.
- [ ] Ghi lại log build/lint/test, commit, kết quả negative/security tests.

**Ràng buộc bảo mật CCCD:** Không đưa ảnh/số CCCD thật, private token hay dữ liệu cá nhân vào issue, test fixture, source code, logs hoặc câu hỏi trong chat.
