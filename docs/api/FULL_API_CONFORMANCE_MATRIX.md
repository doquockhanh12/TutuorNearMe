# Full API conformance — 22/10/2026

**Kết luận: CHƯA NGHIỆM THU TOÀN BỘ / CHƯA STAGING READY.** Source, kiểm thử local và kiểm tra Cloud chỉ đọc là các mức bằng chứng riêng biệt. Không đánh dấu một nghiệp vụ PASS chỉ vì controller/OpenAPI hoặc test guard tồn tại.

Nguồn nghiệp vụ: [đặc tả hiện tại](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Đã đọc toàn bộ đặc tả và task đính kèm. Những mục chỉ có tiêu đề giữ hợp đồng hiện có; không tạo chính sách mới.

- 167 operation nguồn, 43 controller; **158 operation ngoài KYC**, 9 operation KYC được loại khỏi nghiệm thu.
- OpenAPI và inventory hiện khớp method/path; không có route trùng hoặc thiếu metadata.
- 148 route được kiểm tra HTTP phủ định bằng guard thật và adapter JWT/session/account được inject. Đây không phải 148 luồng nghiệp vụ đã chạy trên PostgreSQL Staging.
- Chi tiết DTO, call graph, SQL dependencies, frontend references và test candidates: [full-api-conformance.json](full-api-conformance.json). Danh sách caller/test theo cú pháp có giới hạn suy luận; không coi là bằng chứng runtime.

| Luồng | Kết quả source/local | Gate còn thiếu |
|---|---|---|
| Auth / Session / CSRF / RBAC | JWT crypto, revocation và guard HTTP regression pass; không nới quyền | Đăng nhập bằng account được duyệt trên Staging mới |
| Hồ sơ / catalog / discovery / saved offerings | Catalog tie ordering; bookmark Offering; private/public Offering route đã tách đúng | HTTP dữ liệu thật với account đủ điều kiện; dữ liệu đại diện để đo hiệu năng |
| Learner Class Post / Tutor Offering | API tạo riêng, học phí chuẩn, cấp học hợp lệ; draft cho phép chưa đủ nội dung | Migration contract, fixture được duyệt |
| Request / application / invitation | Funding toàn khóa; không tự debit khi tạo request; từ chối/hủy invitation dùng body rỗng đúng hợp đồng | DB-backed atomic acceptance/rollback/concurrency |
| Scheduling | Batch cố định, FCFS, exact bounded solver; HERE theo chiều/giờ khởi hành; commit revalidate vị trí/owner | Migration worker; cấu hình phương tiện; concurrent workers trên Cloud |
| Attendance / no-show / appeals | 11 route mới; ảnh riêng tư, quyết định append-only, revision/idempotency, audit | Migration adjudication; HTTP ảnh thật với các role hợp lệ |
| Completion / class teaching end | Tách hoàn thành giảng dạy khỏi settlement; chốt timestamp/deadline 24h bất biến | Replay đầy đủ migration và kiểm thử tài chính Staging |
| Wallet / escrow / payout | Tái sử dụng ledger hiện có; không dùng fixture/top-up làm thu nhập đủ rút; không mở P2P/provider tiền thật | E2E PostgreSQL thật, rollback, double-spend, settlement/dispute/payout races |
| Đánh giá từng lớp | Ngưỡng thời gian/điểm chính xác; denominator là toàn bộ lesson; warning theo lớp/5 ngày; no-show lần 5 chặn nghĩa vụ mới; policy khóa 4 tuần/reset chuỗi/hạ bậc theo quyết định mới | Migration/projection trên Cloud, chu kỳ thưởng 48 tuần gắn receipt và nguồn chi, posting phạt chính xác cho Learner, thời điểm khóa account sau nghĩa vụ |
| Admin / reports / messaging / notifications / Appeals | Mount AppealsModule; private/no-store; strict query, ownership/participant regression | Happy-path HTTP với account/fixture hợp lệ, thẩm quyền chi tiết chưa có trong đặc tả |
| KYC | EXCLUDED_KYC; bảo toàn sửa đổi đồng thời của chủ sở hữu | Không thuộc tác vụ này |

## Các thay đổi chính trong đợt này

Bổ sung theo quyết định mới nhất: xếp hạng có projection/lịch sử/audit theo kỳ 4 tuần, checkpoint dựa khóa đầu tiên đã dạy, khóa lệch mốc xét kỳ sau; API evaluation compose current facts + rank trong cùng transaction/receipt. Thưởng chuyển sang chu kỳ 48 tuần, không theo năm dương lịch; tiền phạt xác định Learner từ quan hệ Lesson. Chi thưởng/phạt vẫn chưa thực thi; không coi eligibility metadata là entitlement đã trả tiền. Migration mới `20261022032146` chưa apply Cloud. Bằng chứng batch này: [109 focused cases](conformance-course-rank-results.json).

- `apps/api/src/app.module.ts`: mount AppealsModule; static owner Offering route được mount trước public Tutor route.
- `apps/api/src/classes/classes.service.ts`: bắt buộc cấp học khi công bố/đăng lớp; admission restriction; routing snapshot gồm tọa độ/owner/revision và kiểm tra lại trước commit.
- `apps/api/src/scheduling/{scheduling.ts,scheduling.service.ts,scheduling.module.ts,scheduling-routing.service.ts}`: routing theo thời điểm thực, cache theo chiều/thời gian, giới hạn tài nguyên, timeout và fail-closed.
- `apps/api/src/common/here-location.service.ts`: giữ contract Search, thêm timed matrix trả giây chính xác cho Scheduling.
- `apps/api/src/lessons/tutor-evaluation*`, `lessons.module.ts`: adjudication, no-show, appeals, đánh giá lớp; toán xếp hạng/thưởng/phạt không tự chuyển tiền.
- `apps/api/src/messaging/invitation-lifecycle.controller.ts`: sửa regression do DTO acceptance bị dùng cho rejection/cancellation.
- `apps/api/src/{appeals,catalog,requests,notifications,messaging,admin/finance,learners}`: sửa lọc/contract/privacy hoặc bổ sung regression theo findings trong source.
- `apps/web/src/api/{tutorEvaluation.js,payments.js}`, `apps/web/src/features/wallet/{LessonAdjudicationPanel.jsx,LessonCompletionPanel.jsx}`: UI phản hồi/đánh giá, ảnh riêng tư, quyết định Admin và lỗi tiếng Việt; không giả thành công.
- Các test liên quan được thêm/cập nhật trong `apps/api/src/**.spec.ts`, `apps/api/test/` và `apps/web/tests/`; kết quả cụ thể ở [test evidence](FULL_API_TEST_EVIDENCE.md).
- OpenAPI exporter/response mappings, inventory/audit tools và các artifact bằng chứng đã cập nhật. Không tự commit/push.

Các file dirty có trước và các thay đổi Mobile/KYC đồng thời không bị reset hoặc ghi đè. Bảng route bên dưới thể hiện **gate nghiệm thu đầy đủ**, không phủ nhận các kiểm thử local đã pass.

## Endpoint matrix

<!-- ROUTE_MATRIX -->

| Method / Endpoint | Module | Roles | Frontend syntax references | Negative auth boundary | Full acceptance |
|---|---|---|---:|---|---|
| `GET /api` | app.controller.ts | Public/source guard | 15 | PASS local guard | BLOCKED |
| `GET /api/admin/appeals` | admin | admin | 4 | PASS local guard | BLOCKED |
| `GET /api/admin/audit` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/classes` | admin | admin | 2 | PASS local guard | BLOCKED |
| `GET /api/admin/dashboard` | admin | admin | 6 | PASS local guard | BLOCKED |
| `GET /api/admin/finance` | admin | admin | 2 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/disputes` | lessons | admin | 1 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/disputes/{id}` | lessons | admin | 1 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/disputes/{id}/evidence/{evidenceId}` | lessons | admin | 1 | PASS local guard | BLOCKED |
| `POST /api/admin/finance/disputes/{id}/resolve` | lessons | admin | 1 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/escrows` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/payouts` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/transactions` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/transactions/{id}` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/finance/transactions/{id}/entries` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/identity` | admin | admin | 2 | — | EXCLUDED_KYC |
| `GET /api/admin/identity/{id}` | admin | admin | 0 | — | EXCLUDED_KYC |
| `POST /api/admin/identity/{id}/approve` | admin | admin | 0 | — | EXCLUDED_KYC |
| `GET /api/admin/identity/{id}/history` | admin | admin | 0 | — | EXCLUDED_KYC |
| `POST /api/admin/identity/{id}/reject` | admin | admin | 0 | — | EXCLUDED_KYC |
| `GET /api/admin/identity/queue/next` | admin | admin | 0 | — | EXCLUDED_KYC |
| `GET /api/admin/lessons/{id}/attendance` | lessons | admin | 0 | PASS local guard | BLOCKED |
| `POST /api/admin/lessons/{id}/attendance/{eventId}/decisions` | lessons | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/lessons/{id}/attendance/{eventId}/evidence` | lessons | admin | 0 | PASS local guard | BLOCKED |
| `POST /api/admin/lessons/{id}/no-show/decisions` | lessons | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/lessons/{id}/no-show/evidence/{evidenceId}` | lessons | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/reports` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/reports/{id}` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/reports/{id}/history` | admin | admin | 0 | PASS local guard | BLOCKED |
| `PATCH /api/admin/reports/{id}/status` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/reviews` | admin | admin | 3 | PASS local guard | BLOCKED |
| `POST /api/admin/tutor-evaluations/classes/{requestId}/evaluate` | lessons | admin | 1 | PASS local guard | BLOCKED |
| `GET /api/admin/tutors` | admin | admin | 4 | PASS local guard | BLOCKED |
| `GET /api/admin/tutors/{id}` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/tutors/{id}/history` | admin | admin | 0 | PASS local guard | BLOCKED |
| `PATCH /api/admin/tutors/{id}/moderation` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/users` | admin | admin | 2 | PASS local guard | BLOCKED |
| `GET /api/admin/users/{id}` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/admin/users/{id}/history` | admin | admin | 0 | PASS local guard | BLOCKED |
| `PATCH /api/admin/users/{id}/status` | admin | admin | 0 | PASS local guard | BLOCKED |
| `GET /api/appeals` | appeals | learner, tutor | 8 | PASS local guard | BLOCKED |
| `POST /api/appeals` | appeals | learner, tutor | 8 | PASS local guard | BLOCKED |
| `GET /api/appeals/{id}` | appeals | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/appeals/{id}/responses` | appeals | learner, tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/appeals/issues` | appeals | learner, tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/auth/csrf` | auth | Public/source guard | 1 | — | BLOCKED |
| `GET /api/auth/csrf/session` | auth | Public/source guard | 1 | PASS local guard | BLOCKED |
| `POST /api/auth/email/verify` | auth | Public/source guard | 0 | — | BLOCKED |
| `POST /api/auth/login` | auth | Public/source guard | 2 | — | BLOCKED |
| `POST /api/auth/logout` | auth | Public/source guard | 1 | PASS local guard | BLOCKED |
| `POST /api/auth/logout-all` | auth | Public/source guard | 0 | PASS local guard | BLOCKED |
| `GET /api/auth/me` | auth | Public/source guard | 1 | PASS local guard | BLOCKED |
| `POST /api/auth/password/change` | auth | Public/source guard | 0 | PASS local guard | BLOCKED |
| `POST /api/auth/password/forgot` | auth | Public/source guard | 1 | — | BLOCKED |
| `POST /api/auth/password/reset` | auth | Public/source guard | 1 | — | BLOCKED |
| `POST /api/auth/refresh` | auth | Public/source guard | 1 | — | BLOCKED |
| `GET /api/auth/register/csrf` | auth | Public/source guard | 0 | — | BLOCKED |
| `POST /api/auth/register/learner` | auth | Public/source guard | 0 | — | BLOCKED |
| `POST /api/auth/register/tutor` | auth | Public/source guard | 0 | — | BLOCKED |
| `GET /api/catalog/disciplines` | catalog | Public/source guard | 2 | PASS local guard | BLOCKED |
| `GET /api/catalog/education-levels` | catalog | Public/source guard | 2 | PASS local guard | BLOCKED |
| `GET /api/catalog/skill-levels` | catalog | Public/source guard | 2 | PASS local guard | BLOCKED |
| `GET /api/classes` | classes | learner, tutor | 4 | PASS local guard | BLOCKED |
| `POST /api/classes` | classes | learner | 4 | PASS local guard | BLOCKED |
| `DELETE /api/classes/{classId}` | classes | learner | 4 | PASS local guard | BLOCKED |
| `GET /api/classes/{classId}` | classes | learner, tutor | 4 | PASS local guard | BLOCKED |
| `PATCH /api/classes/{classId}` | classes | learner | 4 | PASS local guard | BLOCKED |
| `GET /api/classes/{classId}/applications` | classes | learner, tutor | 4 | PASS local guard | BLOCKED |
| `POST /api/classes/{classId}/applications` | classes | tutor | 4 | PASS local guard | BLOCKED |
| `POST /api/classes/{classId}/applications/{applicationId}/accept` | classes | learner | 1 | PASS local guard | BLOCKED |
| `POST /api/classes/{classId}/applications/{applicationId}/reject` | classes | learner | 1 | PASS local guard | BLOCKED |
| `POST /api/classes/{classId}/applications/{applicationId}/withdraw` | classes | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/commercial-offers` | classes | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/commercial-offers/{id}/cancel` | messaging | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/commercial-offers/{id}/reject` | messaging | learner | 0 | PASS local guard | BLOCKED |
| `POST /api/commercial-offers/{offerId}/accept` | classes | learner | 0 | PASS local guard | BLOCKED |
| `GET /api/conversations` | messaging | learner, tutor | 1 | PASS local guard | BLOCKED |
| `POST /api/conversations` | messaging | learner, tutor | 1 | PASS local guard | BLOCKED |
| `POST /api/conversations/{id}/invitations` | messaging | tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/conversations/{id}/messages` | messaging | learner, tutor | 1 | PASS local guard | BLOCKED |
| `POST /api/conversations/{id}/messages` | messaging | learner, tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/health` | health | Public/source guard | 0 | PASS local guard | BLOCKED |
| `GET /api/health/db` | health | Public/source guard | 0 | PASS local guard | BLOCKED |
| `POST /api/identity/verification/start` | identity | learner, tutor | 0 | — | EXCLUDED_KYC |
| `GET /api/identity/verification/status` | identity | learner, tutor | 1 | — | EXCLUDED_KYC |
| `POST /api/identity/verification/submit` | identity | learner, tutor | 0 | — | EXCLUDED_KYC |
| `GET /api/learners/me/profile` | learners | learner | 1 | PASS local guard | BLOCKED |
| `PATCH /api/learners/me/profile` | learners | learner | 1 | PASS local guard | BLOCKED |
| `GET /api/lessons` | lessons | learner, tutor | 4 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/attendance` | lessons | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/attendance/{eventId}/appeals` | lessons | tutor, learner | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/attendance/evidence/upload-intent` | lessons | tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/lessons/{id}/completion` | lessons | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/completion-review` | lessons | learner | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/completion-submit` | lessons | tutor | 2 | PASS local guard | BLOCKED |
| `GET /api/lessons/{id}/disputes` | lessons | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/disputes` | lessons | learner | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/disputes/evidence` | lessons | learner | 0 | PASS local guard | BLOCKED |
| `GET /api/lessons/{id}/evidence/{evidenceId}` | lessons | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/evidence/{evidenceId}/content` | lessons | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/evidence/upload-intent` | lessons | learner, tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/lessons/{id}/no-show` | lessons | tutor, learner | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/no-show/appeals` | lessons | tutor, learner | 0 | PASS local guard | BLOCKED |
| `POST /api/lessons/{id}/no-show/evidence/upload-intent` | lessons | learner | 0 | PASS local guard | BLOCKED |
| `GET /api/lessons/{lessonId}` | lessons | learner, tutor | 3 | PASS local guard | BLOCKED |
| `POST /api/lessons/{lessonId}/complete` | lessons | tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/lessons/{lessonId}/notes` | lessons | tutor | 1 | PASS local guard | BLOCKED |
| `PATCH /api/lessons/{lessonId}/notes` | lessons | tutor | 1 | PASS local guard | BLOCKED |
| `POST /api/lessons/{lessonId}/review` | reviews | learner | 1 | PASS local guard | BLOCKED |
| `GET /api/notifications` | notifications | learner, tutor, admin | 1 | PASS local guard | BLOCKED |
| `PATCH /api/notifications/{id}/read` | notifications | learner, tutor, admin | 1 | PASS local guard | BLOCKED |
| `GET /api/payments/{id}` | payments | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/payments/{id}/process` | payments | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/payments/{id}/refund-request` | payments | learner | 0 | PASS local guard | BLOCKED |
| `GET /api/payments/intents` | payments | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/payments/intents` | payments | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/payments/webhooks/provider` | payments | Public/source guard | 0 | — | BLOCKED |
| `GET /api/payout-requests` | payments | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/payout-requests` | payments | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/payout-requests/{id}/cancel` | payments | tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/requests` | requests | learner, tutor | 12 | PASS local guard | BLOCKED |
| `POST /api/requests` | classes | learner | 12 | PASS local guard | BLOCKED |
| `GET /api/requests/{requestId}` | requests | learner, tutor | 8 | PASS local guard | BLOCKED |
| `POST /api/requests/{requestId}/accept` | classes | tutor | 2 | PASS local guard | BLOCKED |
| `POST /api/requests/{requestId}/cancel` | classes | learner | 1 | PASS local guard | BLOCKED |
| `POST /api/requests/{requestId}/fund` | classes | learner | 1 | PASS local guard | BLOCKED |
| `POST /api/requests/{requestId}/reject` | classes | tutor | 2 | PASS local guard | BLOCKED |
| `GET /api/requests/{requestId}/scheduling` | classes | learner, tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/super-admin/admins` | super-admin | super_admin | 1 | PASS local guard | BLOCKED |
| `POST /api/super-admin/admins` | super-admin | super_admin | 1 | PASS local guard | BLOCKED |
| `PATCH /api/super-admin/admins/{id}/lock` | super-admin | super_admin | 0 | PASS local guard | BLOCKED |
| `PATCH /api/super-admin/admins/{id}/unlock` | super-admin | super_admin | 0 | PASS local guard | BLOCKED |
| `GET /api/tutor/classes/{requestId}/evaluation` | lessons | tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/tutors` | tutors | learner | 1 | PASS local guard | BLOCKED |
| `GET /api/tutors/{tutorId}` | tutors | learner | 9 | PASS local guard | BLOCKED |
| `GET /api/tutors/{tutorId}/availability` | tutors | learner | 0 | PASS local guard | BLOCKED |
| `GET /api/tutors/{tutorId}/offerings/{offeringId}` | tutors | learner | 1 | PASS local guard | BLOCKED |
| `GET /api/tutors/{tutorId}/reviews` | reviews | learner | 1 | PASS local guard | BLOCKED |
| `GET /api/tutors/me/applications` | classes | tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/tutors/me/availability` | tutors | tutor | 2 | PASS local guard | BLOCKED |
| `PUT /api/tutors/me/availability` | tutors | tutor | 2 | PASS local guard | BLOCKED |
| `GET /api/tutors/me/offerings` | classes | tutor | 3 | PASS local guard | BLOCKED |
| `POST /api/tutors/me/offerings` | classes | tutor | 3 | PASS local guard | BLOCKED |
| `GET /api/tutors/me/offerings/{offeringId}` | offerings | tutor | 3 | PASS local guard | BLOCKED |
| `PATCH /api/tutors/me/offerings/{offeringId}` | offerings | tutor | 3 | PASS local guard | BLOCKED |
| `POST /api/tutors/me/offerings/{offeringId}/archive` | classes | tutor | 2 | PASS local guard | BLOCKED |
| `POST /api/tutors/me/offerings/{offeringId}/publish` | offerings | tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/tutors/me/profile` | tutors | tutor | 4 | PASS local guard | BLOCKED |
| `PATCH /api/tutors/me/profile` | tutors | tutor | 4 | PASS local guard | BLOCKED |
| `GET /api/tutors/me/reviews` | reviews | tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/tutors/me/subjects` | tutors | tutor | 0 | PASS local guard | BLOCKED |
| `DELETE /api/tutors/me/subjects/{subjectId}` | tutors | tutor | 0 | PASS local guard | BLOCKED |
| `PATCH /api/tutors/me/subjects/{subjectId}` | tutors | tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/users/me/profile` | users | learner, tutor, admin, super_admin | 1 | PASS local guard | BLOCKED |
| `GET /api/users/me/saved-offerings` | learners | learner | 1 | PASS local guard | BLOCKED |
| `DELETE /api/users/me/saved-offerings/{offeringId}` | learners | learner | 1 | PASS local guard | BLOCKED |
| `PUT /api/users/me/saved-offerings/{offeringId}` | learners | learner | 1 | PASS local guard | BLOCKED |
| `GET /api/users/me/saved-tutors` | learners | learner | 0 | PASS local guard | BLOCKED |
| `DELETE /api/users/me/saved-tutors/{tutorId}` | learners | learner | 0 | PASS local guard | BLOCKED |
| `PUT /api/users/me/saved-tutors/{tutorId}` | learners | learner | 0 | PASS local guard | BLOCKED |
| `GET /api/wallet/me` | wallet | learner, tutor | 3 | PASS local guard | BLOCKED |
| `GET /api/wallet/me/earnings` | wallet | tutor | 1 | PASS local guard | BLOCKED |
| `GET /api/wallet/me/escrows` | payments | learner, tutor | 0 | PASS local guard | BLOCKED |
| `POST /api/wallet/me/escrows` | payments | learner | 0 | PASS local guard | BLOCKED |
| `POST /api/wallet/me/escrows/{id}/settle` | payments | tutor | 0 | PASS local guard | BLOCKED |
| `GET /api/wallet/me/transactions` | wallet | learner, tutor | 3 | PASS local guard | BLOCKED |
| `GET /api/wallet/me/transactions/{id}` | wallet | learner, tutor | 1 | PASS local guard | BLOCKED |
