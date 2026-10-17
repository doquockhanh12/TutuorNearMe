# API conventions & contract gate

## Phase 1–2 current contract

New creation/note/completion mutations use UUIDv4 operationId and actor/path/payload receipts. Private note content is excluded from receipt responses and generic lesson projection. Notes require expectedRevision; completion uses DB time and never moves money. [Current contract and exact verification](PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Source presence does not imply Cloud/live completion.

## Implementation record — 2026-10-13

Current errors retain statusCode/error/message and add code/requestId; unknown server errors are sanitized. UUIDv4 operationId creation receipts include actor and resource path. Existing successful response envelopes are preserved. Cookie writes require allowed Origin and CSRF. OpenAPI is versioned as current source, not a deployed release. See [current production report](PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> **PROPOSED** conventions for future routes; existing NestJS routes may currently return their own shapes. Do not silently break existing consumers.

## HTTP, URL và response

- [x] Hiện `app.setGlobalPrefix('api')` nên route hiển thị bắt đầu `/api/`. Versioning tương lai phải được thống nhất riêng, không tự thêm `/v1`.
- [ ] Sử dụng `GET` read-only; `POST` tạo/state transition; `PATCH` partial update; `PUT` thay thế tài nguyên xác định; `DELETE` idempotent removal.
- [ ] `201` create; `200` data; `202` async KYC/refund; `204` no body. Chọn nhất quán theo endpoint.
- [ ] Thống nhất success envelope (`{data, meta}` hay raw object) và error shape trên toàn app **trước khi xây API mới**.
- [x] Runtime error body hiện hành flat `{statusCode,error,message,code,requestId}`; đối chiếu schema/test, không sử dụng envelope lồng nhau của tài liệu cũ. Không đưa SQL/stack/secret vào lỗi.
- [ ] Pagination: giới hạn `limit` (VD <=50), cursor ổn định, filter/sort allowlisted, thứ tự deterministic.
- [ ] JSON body only cho nghiệp vụ; upload CCCD/file qua signed URLs ngắn hạn + private storage, không base64 trong JSON.

## Input schema, value semantics

- [ ] Mỗi endpoint ghi chính xác field required/optional, type, enum, giới hạn chiều dài, validators (`class-validator`) và unknown-field rejection.
- [ ] UUID theo Prisma, timestamp ISO 8601 kèm offset/UTC; hiển thị timezone qua `public_users.timezone` mặc định Asia/Ho_Chi_Minh.
- [x] **D-07:** Direct Tutor offering chọn nguyên slot rảnh chung đủ dài, lesson bắt đầu đầu slot theo duration offering; Learner-created class đặt thời gian riêng, Tutor apply không cần khớp chính xác biên slot; xác nhận mới invalidate toàn bộ slot ảnh hưởng, không tự chia dư. Xem `USER_APPROVED_RULES.md`.
- [ ] `*_minor` là BigInt/đơn vị tiền nhỏ nhất trong DB; serialized JSON phải dùng **decimal string** khi vượt phạm vi JS Number; không dùng float tính tiền. Chốt currency code.
- [x] Price snapshot dùng `class_listing_prices`: người tạo lớp đặt giá lúc tạo lớp; applicant không chọn giá. Request/Lesson giữ snapshot bất biến; `tutor_offerings.fee_minor` và giá môn/hồ sơ không còn là price authority. Xem [Class Tuition](modules/CLASS_TUITION.md).
- [ ] `role` và `userId` nhận từ verified `request.auth`, không nhận từ body/query.

## Bảo mật và vòng đời phiên

- [x] Source hiện có Global Guards: `ThrottlerGuard`, `SupabaseAuthGuard`, `CsrfGuard`, `RolesGuard` và JWT qua Supabase JWKS; role từ `public_users`.
- [x] `@Public()` hiện bypass access JWT, **không** bypass CSRF trên unsafe methods.
- [ ] Tất cả write API cookie-auth cần Origin allowlist và signed CSRF; webhook có chữ ký provider là ngoại lệ được rà soát riêng.
- [ ] JWT phải xác minh chữ ký/issuer/audience/exp. `@Roles` chỉ hạn chế vai trò; service/DB phải kiểm object ownership & trạng thái.
- [ ] Cookies `HttpOnly`,`Secure` khi production, SameSite; không lưu access/refresh token trong localStorage hoặc response JSON.
- [ ] CSRF anonymous/session và refresh multi-tab vẫn cần cải thiện; GET `/csrf` có thể thay nonce. Test browser và race.
- [ ] Rate limiting trên login, KYC, password recovery, payouts, webhook và admin writes; phân tán cần store dùng chung.
- [ ] Log/audit che email/phone nếu không cần, CCCD number, document content, access/refresh token, secret keys.

## Mutation safety, dependencies, review

- [ ] Mọi create/accept/cancel/payment/refund/settle/payout có idempotency policy, transaction isolation, conflict handling và replay tests.
- [ ] External provider response/webhook không phải sự thật nếu signature/reconciliation chưa xác nhận.
- [ ] Check frontend role/demo route không thay backend authority; không import demo fixtures vào API production.
- [ ] Gate DONE: source build, lint, unit, HTTP, DB integration, E2E staging, contract approved, log+commit trace.

## Contract mẫu (điền vào trước khi code)

```yaml
id: REQ-01
status: PROPOSED
method: POST
path: /api/requests
role: learner
ownership: authenticated learner from request.auth
input: { offeringId: 'uuid', availabilitySlotIds: ['uuid'], goal: 'string' }
response: { id: 'uuid', status: 'pending', feePerSessionMinor: 'decimal-string' }
errorCodes: [INVALID_SLOT, SLOT_UNAVAILABLE, PROFILE_NOT_APPROVED, CONFLICT]
idempotency: decision-pending
db: [tutoring_requests, request_schedule_slots, tutor_availability_slots]
verification: [unit, http, database, concurrent]
```

Các field trong YAML là ví dụ **chưa chốt**; không tự dùng để generate DTO production.