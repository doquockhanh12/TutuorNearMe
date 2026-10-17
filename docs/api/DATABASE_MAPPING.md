# Database V3 ↔ API — đối chiếu Prisma 7 source

> Prisma mapping snapshot: 10/10/2026; Core API Phase 1/2 SQL behavior updated 12/10/2026. **Không** phải toàn bộ DB CHECK constraints/SQL RLS. Nhiều model được Prisma introspect có comments yêu cầu xử lý migration/check thủ công. See [Core API Phase 1/2 report](CORE_API_PHASE12_REPORT.md). The Phase 1/2 migration is local-only and was applied only to synthetic local Docker; Cloud state must be rechecked live; migration presence alone is not deployment verification.

| API module | Model Prisma liên quan | Vai trò |
|---|---|---|
| Auth & Users | `auth_users` (schema auth), `public_users`, `learner_profiles`, `user_addresses` | Auth identity + app role/status/profile |
| Core API provisioning/retries | role-specific public user/profile rows; raw SQL `core_api_mutation_receipts` | Provision minimal learner/tutor profiles from verified Auth principal; atomic operation receipts; receipt table is not represented in Prisma |
| CCCD | `user_identity_documents`, `user_identity_fingerprints`, `tutor_verification_documents`, `public_users` | Private document, fingerprint chống trùng, verification status |
| Tutor | `tutor_profiles`, `tutor_offerings`, `tutor_subjects`, `tutor_levels`, `tutor_formats`, `tutor_availability_slots` | Hồ sơ, giá niêm yết, lịch public |
| Requests | `tutoring_requests`, `request_schedule_slots`, `request_subjects`, `request_levels`, `request_formats` | Snapshot người tham gia, giờ/giá đã chọn |
| Lessons | `confirmed_schedule_slots`, `lessons`, `lesson_cancellations`, `lesson_reschedules`, `lesson_reviews` | Booking, completion, cancellation |
| Finance | `payment_intents`, `payment_provider_events`, `escrows`, `escrow_allocations`, `ledger_transactions`, `ledger_entries`, `financial_accounts`, `payout_requests`, `bank_accounts` | Provider events, payment, escrow, sổ cái |
| Messages | `conversations`, `conversation_participants`, `messages`, `notifications` | Participant-only communication |
| Admin | `appeals`, `appeal_evidence`, `issues`, `account_restrictions`, `audit_logs`, `platform_settings` | Moderation/audit/config |
| Catalog | `disciplines`, `subjects`, `education_levels`, `skill_levels`, `discipline_topics` | Danh mục tra cứu |

## Đối chiếu 3 quyết định mới

**D-01 Learner/Parent chung:** `public_users.role` là `String`; app dùng giá trị `learner`. Hai model `guardian_relationships` và `learner_dependents` **đang có trong V3** từ thiết kế trước, nhưng **không tạo endpoints mới sử dụng chúng**. Giữ nguyên cho đến khi có migration được duyệt; không tự xóa dữ liệu/bảng.

**D-02 Không đàm phán:** `commercial_offers`, `offer_session_slots`, `tutoring_requests.commercial_offer_id`, `escrows.offer_id` được bảo tồn. Theo task 11/10/2026, commercial invitation chỉ tham chiếu lớp có giá cố định trong `class_listing_prices`; không counter-offer/negotiation. Xem [Class Tuition](modules/CLASS_TUITION.md). Không drop legacy hoặc financial snapshots.

**D-03 CCCD:** V3 đã có:

- `user_identity_documents`: `storage_key`, `document_number_ciphertext`, `document_number_hash`, `document_number_last4`, `extracted_legal_name`, `extracted_date_of_birth`, `verification_status`, `verification_method`, `verified_by`, `verified_at`, `rejection_reason`, metadata file. Unique filtered constraint cho số CCCD pending/verified cần xác minh SQL.
- `public_users`: `legal_name`, `date_of_birth`, `identity_verification_status`, `identity_verified_at`, `display_name`. **Tuổi không có column**; suy ra từ DOB tùy ngày tham chiếu, không ghi age từ OCR như field bất biến.
- `tutor_verification_documents`: evidence gia sư riêng; không thay thế `user_identity_documents` cho CCCD nếu dùng chung identity pipeline.
- Có partial unique/index do Prisma introspection; cần đối chiếu migrations gốc.

## Ranh giới tiền và lịch

- `class_listing_prices` là nguồn học phí lớp chuẩn: một chủ Learner class hoặc Tutor offering, học phí dương VND và bất biến. `tutor_offerings.fee_minor`, giá hồ sơ/môn là legacy, không định nghĩa học phí. Request và Lesson lưu snapshot riêng.
- `tutoring_requests.fee_per_session_minor`, `lessons.fee_per_session_minor` là snapshot cho giao dịch; không đọc lại giá hiện tại để thay dữ liệu cũ.
- `tutor_availability_slots` có timestamps, legacy `session_minutes_snapshot`, `status`. **D-07 target:** mỗi slot tự chọn duration, tất cả offerings dùng chung slot pool; không ép snapshot duration khớp profile/offering. Khi Accept, invalidate toàn bộ original slot và giữ history; `request_schedule_slots` có `starts_at`/`ends_at`; `confirmed_schedule_slots` và `lessons` phải nhất quán qua transaction.
- Currency mặc định `VND`, các cột amount `BigInt` cần serialization và arithmetic chính xác.

## Core API Phase 1/2 migration boundary

`supabase/migrations/20261011220316_core_api_v1_provisioning_profiles.sql` adds backend-only insert/update grants with strict RLS, replaces broad Auth-row reads in profile validation with a private boolean contact-proof function, and adds forced-RLS `core_api_mutation_receipts` with backend select/insert only. These are SQL-only internal tables/functions; no Prisma model or generated client change was made. Receipt identity is actor + UUIDv4 operation ID; canonical payload hash and business write commit in one transaction. Same-key/same-payload retries replay; different kind or payload returns 409.

The migration has been applied and exercised only in synthetic local Docker. Runtime-role checks confirmed it cannot use admin privileges, forge verified status, or select Auth rows. Cloud migration state may have changed since the report; verify current migrations rather than assuming unapplied.

## Rủi ro bắt buộc đối chiếu

- [ ] SQL migrations/CHECK constraints, RLS policies, triggers, indexes, partial uniqueness từ Supabase V3, không chỉ `schema.prisma`.
- [ ] `public_users` onboarding role/status và identity verification có CHECK constraint phù hợp trạng thái đăng ký dở hay không.
- [ ] `auth_users` do Supabase quản lý, không trực tiếp sửa schema Auth bằng Prisma migration.
- [x] Học phí lấy từ `class_listing_prices`; lớp Learner là authority nếu flow đồng thời tham chiếu một Tutor offering. Session duration/availability constraints V3 phải được rà soát để khớp D-07 trước khi triển khai; không dùng giá môn/hồ sơ.
- [x] Core API acceptance rechecks current role/status/identity, locks participants in sorted user-ID order, then Tutor/class/relation rows; schedule checks and writes stay in one transaction. Existing overlap constraints/triggers remain authoritative. Production DB concurrency remains unverified.
- [ ] RLS test theo role, không dựa vào mỗi Guard. Prisma backend dùng DB pool/service credentials phải kiểm ownership chính xác.
- [ ] Tài liệu này **chỉ mapping**, không tự thay đổi DB V3.