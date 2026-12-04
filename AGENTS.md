# TutorNearMe — Codex guardrails (không phải prompt giao việc)

**Nghiệp vụ:** prompt người dùng mới nhất → [API Spec Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Source/DB/tests chỉ chứng minh trạng thái triển khai, không đặt luật mới. Mục cố ý để trống không được tự bịa.

## Giới hạn đọc context — áp dụng cho mọi subagent
- Bắt đầu với **file này, prompt hiện tại, git status**. Không mặc định mở README, `codextask.txt` lưu từ phiên cũ, mọi `*.md`, full OpenAPI, reports hay log dài.
- Tìm **tên file/route/hàm** trước; đọc đúng file/**đoạn liên quan**, giới hạn/paginate kết quả. Với IE-Farm search phải giới hạn **`path`/`glob`**; connector có thể bỏ qua `.rgignore`. Không dump/log hoặc quét toàn bộ nội dung repo khi không cần.
- Mỗi worker nhận **mục tiêu + trích đoạn đặc tả cần thiết + file ownership + tests**. Không lặp lại toàn bộ Google Docs hoặc đọc lại kết quả của mọi agent; handoff ngắn gọn.
- Mặc định bỏ qua `.agents/`, `tmp/`, `artifacts/`, `test-results/` và các báo cáo `docs/api/*REPORT*.md`, `*STAGING*.md`. **Ngoại lệ:** cần bằng chứng để điều tra bug/audit; mở đúng tài liệu cần thiết.
- Khi user yêu cầu **audit toàn hệ thống**, phải đọc đầy đủ phạm vi cần thiết và không bỏ sót API; chia module theo agent để giảm đọc trùng. Không hy sinh độ đúng vì giới hạn token. Nếu không đọc được đặc tả, báo thiếu nguồn.

## Hàng rào an toàn
- Giữ mọi thay đổi chưa commit; không reset/clean, ghi đè tác vụ khác hoặc tự commit/push/deploy.
- Bảo vệ auth, ownership/RBAC, RLS, privacy, escrow/ledger, concurrency, transactions và idempotency. Không làm giả test/production PASS.
- Không đổi Production DB/migration/grants/provider tiền thật khi chưa được phép; KYC/CCCD/NFC/face ngoài scope nếu user không giao.
- Multi-agent: **một writer/file**, review và kiểm thử tích hợp; báo DONE/FAIL/BLOCKED đúng bằng chứng.

## Web redesign vNext — active design only (2026-11-02)
- For any web UI redesign, after this safety file read root DESIGN.md, docs/design/WEB_REDESIGN_BLUEPRINT.md, docs/design/FEATURE_PRESERVATION.md and the 54-route baseline. Actual code/tests remain the functional truth.
- Historic Figma/Stitch/static mockups and older DESIGN.md plus old API-task prompt are archived under docs/archive/legacy-ui-2026-11-02/: NON-AUTHORITATIVE, do not scan by default. Recover a specific useful layout/behavior only when necessary.
- User authorizes a visually radical redesign and new supported features, NOT feature removals, API/data/security changes, or losing the protected timetable and class-post interactions. All current uncommitted work remains protected.

## Clean-As-You-Code UI Hygiene (2026-11-28)
- UI copy is strictly end-user product copy: NEVER surface spec IDs (`API x.y`, `AUTH V5`), internal audit codes (`LC-AUD-*`), raw schema fields (`schoolId`, `qualifiedAt`), draft status notes (`INTERNAL_DRAFT_NOTICE`, `chờ duyệt production`), or noisy `Demo`/`Sandbox`/`TEST MONEY` wallpaper in visible UI. Keep traceability IDs in `data-*` attributes, comments, or tests only.
- NEVER pre-render validation or compliance error alerts (`role="alert"`) on initial page load before the user actually triggers an invalid action; use subtle 1-line inline hints for disabled options.
- Avoid duplicate cards/sections on the same screen or duplicating the full Legal Center articles inside subpages—link once to `/policies`. Keep regression guard `LGC-06` passing in `apps/web/tests/legal-compliance-ui.test.js`.

## Domain Flow & Content Audit (2026-11-30)
- Whenever auditing or editing multi-step learner/tutor flows (`Lớp của tôi` → `Chi tiết lớp` → `Thời khóa biểu`), load and follow `C:\Users\dquoc\.gemini\config\skills\domain-flow-audit\SKILL.md`.
- Never stop at layout or CSS checks: open 100% of visible classes/sessions, verify `DF-01..DF-06` (no tutor/sessions on `open` posts, monotonic session dates/statuses, Demo ↔ API completion & rating parity, separate `Báo vắng` vs `Kháng cáo`, identical counts/badges across pages).
