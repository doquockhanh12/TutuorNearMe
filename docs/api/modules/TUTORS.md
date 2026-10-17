# Tutors — API specification

## Phase 1–2 current contract

Explicit draft setup before KYC; publication and commerce require verified identity and independent approval. Discovery matches discipline/education/format on one offering and returns canonical class fee plus content/catalog names. [Current contract and exact verification](../PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Source presence does not imply Cloud/live completion.

## Implementation record — 2026-10-13

Own profile currently includes legacy session-duration coupling that **must be removed** for D-07. Professional fields otherwise validate formats, active education-level IDs and bounded experience without modifying KYC/approval. Availability retains revision and booking invariants. Owned applications/offerings reads and offering archive are implemented. See [current production report](../PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](../openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> Ưu tiên: **P0** · Trạng thái: discovery/detail/availability implemented in Core API Phase 2; cloud/live pending · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md) and [Core API Phase 1/2 report](../CORE_API_PHASE12_REPORT.md).

Người tạo từng lớp (Learner hoặc Tutor) đặt học phí cố định theo buổi; đăng ký môn dạy và hồ sơ Tutor không định nghĩa giá. Người ứng tuyển chấp nhận đúng giá lớp, không thương lượng. Giá đã công bố không được sửa; muốn giá khác phải tạo lớp khác. Xem [Class Tuition](CLASS_TUITION.md) cho source API và migration hiện hành.

> **Đọc đúng trạng thái:** Core API Phase 2 was verified against synthetic local Docker data. Cloud migration state must be checked live; production deployment and end-to-end behavior are not verified. Historical evidence remains in [read-only contract audit](../READ_ONLY_API_CONTRACTS.md).

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [TUT-01](#tut-01) | `GET /api/tutors` | Implemented; authenticated learner, no KYC gate |
| [TUT-02](#tut-02) | `GET /api/tutors/:tutorId` | Implemented; verified learner only |
| [TUT-03](#tut-03) | `GET /api/tutors/:tutorId/availability` | Implemented; verified learner only |
| [TUT-04](#tut-04) | `GET /api/tutors/me/profile` | Source implemented; live pending |
| [TUT-05](#tut-05) | `PATCH /api/tutors/me/profile` | Implemented |
| [TUT-06](#tut-06) | `PUT /api/tutors/me/availability` | Implemented |

## Chi tiết từng API

<a id="tut-01"></a>
### TUT-01 — `GET /api/tutors`
**Trạng thái:** `IMPLEMENTED` — local synthetic DB verified.

- **Access:** authenticated `learner`; no KYC gate. Learners with unverified, pending, or rejected identity status may list tutors. Tutor, admin, and anonymous callers are denied.
- **Visibility:** returns only active tutors whose identity is verified and Tutor profile is approved.
- **Search:** bounded, stable pagination; `q` searches display name only. Separate optional filters are `subjectId`, `disciplineId`, `educationLevelId`, and `format` (`online` or `in_person`). Area filtering is explicitly **BLOCKED** and no area field was added.
- **Response:** minimal public tutor cards; no biography, contact details, or private identity fields.
- Cloud/live behavior remains unverified.

---

<a id="tut-02"></a>
### TUT-02 — `GET /api/tutors/:tutorId`
**Trạng thái:** `IMPLEMENTED` — authenticated learner with exact verified identity status.

Returns the allowlisted public Tutor details for an active, verified, approved tutor. It does not expose contact or other private identity data. Missing or non-visible tutor IDs return not found. Cloud/live behavior remains unverified; see the dated read-only audit for the earlier blocked state.

---

<a id="tut-03"></a>
### TUT-03 — `GET /api/tutors/:tutorId/availability`
**Trạng thái:** `IMPLEMENTED` — authenticated learner with exact verified identity status.

Returns **one shared Tutor-level availability pool for all offerings**, without lesson IDs or learner personal data. Confirming any booking invalidates the entire affected original slot; no automatic residual slots. D-07 target is not yet fully implemented. Visibility uses the same verified-learner gate as tutor details. Cloud/live behavior remains unverified.

---

<a id="tut-04"></a>
### TUT-04 — `GET /api/tutors/me/profile`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Tải hồ sơ editable của tutor hiện tại.
- [ ] **Đúng quyền:** tutor.
- [ ] **Input:** access cookie.
- [ ] **Output:** 200 owned tutor profile.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** scope by authUserId -> userId; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="tut-05"></a>
### TUT-05 — `PATCH /api/tutors/me/profile`
**Trạng thái:** `IMPLEMENTED` — Tutor-owned profile update; allowlisted `UpdateTutorProfileDto` only.

- **Fields:** `displayName`, `bio`, `university`, `major`, `teachingApproach`, ; legacy `sessionMinutes` in profile must not constrain per-slot duration. Private address editing uses `addressLine`; identity correction fields are `dateOfBirth`, `requestedLegalName`, and `correctionReason`. The route does not accept area or fee fields, nor client-set verification/moderation state.
- **Identity correction:** DOB changes that touch recognized/verified evidence use the correction workflow, require document evidence and a reason, and do not directly overwrite verified legal identity.
- **Legacy source requiring remediation:** profile-level `sessionMinutes` and `SESSION_DURATION_HAS_AVAILABILITY` currently couple unrelated durations. D-07 requires arbitrary per-slot Tutor-entered start/end independent of offering duration. Preserve history, remove this coupling via targeted code/tests.
- Requires the authenticated Tutor principal and existing write CSRF/origin protections. Cloud/live behavior remains unverified.

---

<a id="tut-06"></a>
### TUT-06 — `PUT /api/tutors/me/availability`
**Trạng thái:** `IMPLEMENTED` — revision-checked replacement of saved availability slots.

- **Input:** `{ expectedRevision, from, to, slots: [{ startsAt, endsAt }] }`; datetimes require explicit timezone, range is at most 31 days, and at most 200 slots are accepted.
- **Validation:** slots must be future, within the replacement window, non-overlapping, and do not overlap confirmed lessons. **D-07 target removes the requirement that each slot equal Tutor profile or offering session duration.** Pending requests, active applications and boundary conflicts still need safe handling.
- **Concurrency/history:** stale `expectedRevision` returns `409 AVAILABILITY_REVISION_CONFLICT`; old available slots are cancelled and retained as history, while confirmed/invalidated records are not deleted. Success returns the new `availability_revision` and slots.
- Requires the authenticated Tutor principal and existing write CSRF/origin protections. Cloud/live behavior remains unverified.

---