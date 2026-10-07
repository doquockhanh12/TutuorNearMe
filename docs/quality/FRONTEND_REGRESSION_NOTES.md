# Frontend Regression Notes

## ADM-REG-005 — Mobile table actions clipped inside cells

### Symptom
At 390px, some Tutor approval/suspension controls were partly clipped even with no page overflow.
### Root cause
Mobile enlarged buttons to 44px, but their nowrap flex row no longer fit the fixed table column; td overflow hidden clipped actions.
### Invariant
Every action button fits within its cell and remains independently usable after horizontal table scrolling. Keep tap target size; wrap actions instead of hiding/shrinking them.
### Regression test
`tests/e2e/admin-improvements.spec.js` — `ADM-REG-005 mobile table action buttons stay inside their cell`: RED CONFIRMED (button bounds exceeded cell); green after allowing row wrap. Connected-screen QA checks the same bounds in every Admin table.
### Files affected
`features/admin/admin.css`.
### Prevention
Check button bounds against their clipped cell, not just viewport bounds. Scroll to the final table columns during visual review.
### Date / context
2026-10-05 — Admin QA; no commit.

## ADM-REG-004 — Dashboard totals incorrectly displayed zero

### Symptom
The dashboard showed zero reviews/issues despite populated lists.
### Root cause
UI requested totalReviews/totalIssues that selectAdminStats did not return, and silently fell back to zero.
### Invariant
Functional summary values derive from shared collection counts; missing selector output must not masquerade as a legitimate empty collection.
### Regression test
`tests/adminReviewMetrics.test.js` — `ADM-REG-004 dashboard totals match the shared review and issue collections`: RED CONFIRMED (undefined versus 6); passed after fix. `tests/e2e/admin-improvements.spec.js` — `ADM-REG-004 visible dashboard metrics match shared records`: browser green verification added after prerequisite fix; no independent browser red claimed.
### Files affected
`features/domain/useAdminDomain.js`.
### Prevention
Compare summary totals with list data during QA, not merely the presence of metric cards.
### Date / context
2026-10-05 — Admin QA; no commit.

## ADM-REG-003 — Admin Dashboard mobile grid overflow

### Symptom
390px viewport rendered a 637px-wide dashboard; summary/table headers and actions were outside the visible page.
### Root cause
The single `1fr` track retained its automatic minimum from an unbounded subgrid; nonwrapping header actions inflated that minimum. A nowrap review excerpt also exceeded its column after the real font loaded.
### Invariant
Dashboard sections fit the page; wide tables scroll inside their region. Header/title/count/links reflow without hiding controls.
### Regression test
`tests/e2e/admin-improvements.spec.js` — `ADM-REG-003 mobile dashboard stays within the viewport without clipping header actions`. RED CONFIRMED: scrollWidth 637 at 390px; a font-ready rerun exposed remaining width 624px. Both passed after bounding the grid and excerpt.
### Files affected
`features/admin/admin.css`.
### Prevention
Use minmax(0,1fr) and bounded inner grids/excerpts; wait for document.fonts.ready before measuring. Inspect section headers and both columns after real data/copy is added. Wait for drawer motion to finish before measuring its bounds. Do not accept a screenshot whose canvas silently expanded past the test viewport.
### Date / context
2026-10-05 — Admin QA; no commit.

## ADM-REG-002 — Comparison cards in a narrow drawer

### Symptom
At 1440px, two account cards were squeezed into the 520px detail drawer; identity/contact/history text had insufficient room.
### Root cause
Two equal columns were chosen using page width even though their container remained narrow.
### Invariant
Comparison must adapt to the drawer's usable width; full-page overflow checks do not prove the inner cards are readable.
### Regression test
`apps/web/tests/e2e/admin-improvements.spec.js` — `ADM-REG-002 desktop comparison preserves readable party cards in the narrow drawer`. RED CONFIRMED: card width 219px, below 260px; green after stacking in this drawer.
### Files affected
`features/admin/admin.css`.
### Prevention
Review inner container widths and long Vietnamese text at every breakpoint; do not choose columns only from viewport width.
### Date / context
2026-10-05 — Admin reports/appeals batch; no commit.

## ADM-REG-001 — Admin drawer keyboard boundary

### Symptom
Opening an Admin detail drawer left focus on the table behind the modal; keyboard users could operate obscured controls.
### Root cause
AdminSlideOver only handled ESC, with no focus capture, trap or return.
### Invariant
Every Admin drawer captures focus, traps Tab/Shift+Tab, closes with ESC and returns focus to its trigger; background scrolling is locked.
### Regression test
`apps/web/tests/e2e/admin-improvements.spec.js` — `ADM-REG-001 drawer traps keyboard focus and restores its trigger`. RED CONFIRMED: active element remained outside dialog; targeted test passed after reuse of useDialogFocus.
### Files affected
`features/admin/AdminSlideOver.jsx`.
### Prevention
Reuse the established dialog hook; role=dialog alone does not provide keyboard behavior. QA must exercise keyboard navigation, not just click/ESC.
### Date / context
2026-10-05 — Admin reports/appeals batch; no commit.

## Approved visual QA assessment — timetable/history reconciliation

### Why the previous review missed the defect
The previous suite reset demo state to 05–11/10/2026. The user's persisted session contained accepted lessons from 28/09–04/10/2026, then received absolute historical lessons. That combination was not covered. Page overflow assertions did not detect overlapping hit targets inside the timeline. Visual review did not inspect the evening content throughout the internally scrolling timetable. Completed lessons were not traced across the September/October boundary. Reporting broad visual confidence from that limited coverage was an agent review error.

### Required prevention checklist
- Test both fresh seed and older persisted state reconciled with new seed data, without resetting away the user's scenario.
- Scroll through the timetable's full time/day range; a page screenshot of the initial internal scroll position is insufficient.
- Assert rendered block/hit-target intersections, readable widths and independent clickability, not only document scrollWidth.
- Check collapsed and expanded hours at desktop/tablet/mobile sizes, including scrollable timeline content, alerts and modal bounds.
- Trace completed Lesson IDs, snapshot fees and lesson.date into Income; cover weeks crossing month/year boundaries and unknown fees.
- Report exactly which states/viewports were inspected. A green suite does not prove untested visual states are correct.

### Approval / context
2026-10-04 — user explicitly approved recording this assessment after reviewing the preceding report. No commit created.

## SCHED-003 — Historical reconciliation leaves occupied availability
### Symptom
The Friday IELTS lesson overlapped saved free time in the older demo session.
### Root cause
restoreDemoState appended historical lessons without subtracting their occupied intervals from existing availability.
### Invariant
Reconciliation preserves runtime Lessons and free portions of availability, but occupied time cannot remain advertised or rendered as free. Restore is idempotent.
### Regression test
`apps/web/tests/demoDomain.test.js` — `SCHED-003 historical reconciliation removes occupied time from legacy availability without losing runtime lessons` (RED CONFIRMED).
`apps/web/tests/e2e/timetable-history.spec.js` — `SCHED-003 restoring the previous demo week cuts IELTS out of saved Friday availability` (RED CONFIRMED; split ranges and reload verified).
### Files affected
demoDomain.js; demoDomain.test.js; timetable-history.spec.js; demoHelpers.js.
### Prevention
Whenever seed reconciliation introduces booked/completed Lessons, recheck the same runtime availability boundary; do not only update the Lesson collection.
### Date / context
2026-10-04 — approved review and note; targeted and full suites passed before this demo cleanup batch.

## SCHED-004 — Persisted overlapping Lessons cover each other
### Symptom
Thursday English / Nguyễn Minh Anh covered Math grade 8 / Phụ huynh bé An; one class could obscure the other.
### Root cause
Timeline rendered all blocks at full day-column width, with no collision lanes or warning for conflicting persisted Lesson times.
### Invariant
Conflicting records remain independently readable/clickable and explicitly reported. Layout metadata must not change domain dates/IDs. Minimum-height blocks and expanded hours must also avoid rendered collisions.
### Regression test
`apps/web/src/features/scheduling/timelineGeometry.test.js` — `SCHED-004 collision lanes preserve every block and handle chains, adjacent times and short rendered blocks`.
`apps/web/tests/e2e/timetable-history.spec.js` — `SCHED-004 persisted overlapping lessons remain separately readable and clickable at 1440px` (browser RED CONFIRMED), plus 1024px/390px coverage, expanded hours, alert layout and console checks.
### Files affected
WeeklyTimeline.jsx; timelineGeometry.js/tests; weekly-timeline.css; TutorTimetable.jsx; timetable.css; timetable-history.spec.js.
### Prevention
Never treat page-level overflow checks as proof that calendar contents do not overlap. Keep collision regression coverage even after curated demo conflicts are removed.
### Date / context
2026-10-04 — user approved removing only the conflicting Thursday demo Math occurrence in the subsequent cleanup; other overlapping runtime data must still use the protected renderer.

## INCOME-002 — Completed Lesson lacks visible accounting context
### Symptom
Completed Math / N.M.A on 29/09 was mistaken for missing October income. The modal omitted the year, fee and accounting month.
### Root cause
The modal exposed insufficient context for cross-screen reconciliation. The Income calculation itself correctly used lesson.date: the real session's September total was 1,320,000, including two completed operational Math Lessons; October remained 660,000.
### Invariant
Completed finite-fee Lessons contribute to their lesson-date month. Explain that month and snapshot fee in detail; never move September income into October or use current profile price as fallback.
### Regression test
`apps/web/tests/e2e/timetable-history.spec.js` — `INCOME-002 completed legacy Lesson explains its fee and accounting month without appearing in the wrong month` (RED CONFIRMED for missing full date/context; no claim of an arithmetic RED). The isolated test completes one September operational Lesson, so September is 1,100,000 and October remains 660,000.
### Files affected
LessonDetailModal.jsx; timetable-history.spec.js.
### Prevention
Distinguish missing income from a month-filter mismatch using the same Lesson ID/date/fee before changing calculations.
### Date / context
2026-10-04 — reviewed and approved; note recorded only after user approval.

## SCHED-005 — User-approved dated demo cleanup
### Symptom / decision
User approved removing only the Math grade 8 / Phụ huynh bé An occurrence on 01/10/2026 and the free ranges surrounding IELTS on 02/10/2026. Thursday English and Friday IELTS must remain.
### Root cause / scope
This is an explicit demo-data correction after SCHED-003/004, not a new general Lesson lifecycle or a fabricated regression claim.
### Invariant
Correction is limited to the canonical Tutor, dated request occurrence and Friday evening free intervals. Keep Tuesday's Math Lesson, historical fees, other dates/accounts and unrelated state. Remove the deleted occurrence's proposal from its accepted Request. Record appliedDemoCleanups in the existing domain state, so subsequent user edits are not repeatedly erased. Never reset demo state or modify the user's fixture to perform this cleanup.
### Regression test
`apps/web/tests/demoDomain.test.js` — `SCHED-005 approved demo cleanup removes only Thursday Math and Friday evening free ranges once` (failed before the new correction; passes including idempotence and later edits).
`apps/web/tests/e2e/timetable-history.spec.js` — `SCHED-005 approved cleanup keeps Thursday English and Friday IELTS across reload`.
### Files affected
demoDomain.js; demoDomain.test.js; timetable-history.spec.js.
### Prevention
Keep SCHED-004's deliberately conflicting test scenario after curated demo data is cleaned. A clean example does not remove the renderer's obligation to handle other persisted conflicts. Dated cleanup must not become a recurring Thursday/Friday deletion rule.
### Date / context
2026-10-04 — explicitly user-approved cleanup; uncommitted.

## INCOME-001 — Accepted Lesson loses its fee snapshot

### Symptom
An accepted Request had sessionFee but its generated Lessons did not, preventing completed Lessons from contributing their agreed fee to Income.
### Root cause
proposedLessons copied scheduling/identity fields without request.sessionFee.
### Invariant
Every newly accepted Lesson snapshots request.sessionFee. Unknown Request fee stays unknown; current profile price is never a historical Income fallback. Income is a derived shared Lesson projection, not another store.
### Regression test
`apps/web/tests/demoDomain.test.js` — `INCOME-001 accepted request snapshots its fee into each Lesson without profile fallback`: RED CONFIRMED (180000 was lost), then green for known and unknown fee.
`apps/web/tests/e2e/income.spec.js` — `INCOME-001 accepting and completing a Request uses its snapshot fee in both Income and Dashboard`: green, including reload persistence. The Income page itself is new feature work; no independent regression RED is claimed for its initial absence.
### Files affected
data/tutorSchedule.js; Income selectors/hooks/UI and their tests.
### Prevention
Preserve the agreed fee on Lesson creation, alongside concrete proposals and stable IDs. Do not derive historical Lesson income from mutable TutorProfile.price or read legacy dashboardIncome in functional screens.
### Date / context
2026-10-04 — approved Tutor Income batch, uncommitted. Historical lessons are seed-only and merge into canonical state.lessons by stable ID during create/restore; existing runtime history wins. Legacy seed fees hydrate only a missing/null field from the matching lessonTemplate. The earlier Phase-B illustration notes below describe that prior batch, not the current functional Income source.

## BUG-014 — Lesson completion eligibility
### Symptom
Pending Lesson cũng có nút Complete và domain action không guard status.
### Root cause
UI chỉ loại completed/cancelled, action mutate mọi lesson ID.
### Invariant
Chỉ confirmed/upcoming → completed, thuộc đúng Tutor. Pending/completed/cancelled không có transition này. Notes vẫn editable. Completed block muted gray.
### Regression test
`tests/demoDomain.test.js` — `BUG-014 only confirmed/upcoming lessons belonging to the tutor can complete`.
`tests/e2e/domain-regressions.spec.js` — pending + hai eligible N.M.A/P.K tests (pending red; sau fix 3 green, notes/reload/ESC/gray class).
### Files affected
demoDomain, DemoDomainContext, LessonDetailModal.
### Prevention
UI và action dùng cùng canCompleteLesson; không coi mọi status chưa terminal là confirmed.
### Date / commit context
2026-10-04 — approved eligibility decision; chưa commit. Compact block không hiển thị learner text, test dùng accessible name để giữ gray assertion, không bỏ assertion.

## BUG-013 — Duplicate domain seeds/catalogs
### Symptom
Tutor directory/profile/auth/catalogs có seed rời; new requests không được discovery nhận vì thiếu ID metadata.
### Root cause
Hard-coded metadata map cùng data copies trong nhiều modules.
### Invariant
Canonical fixture định nghĩa domain seed một lần; old modules chỉ projection/compatibility. New requests carry own fee/subjects/proposals, không cần ID whitelist.
### Regression test
`src/data/tutorClassSearch.test.js` — `BUG-013 a learner-created request can be discovered without an ID-specific metadata entry` (red empty result; green).
`tests/demoDomain.test.js` — `BUG-013 directory is a canonical fixture projection rather than another identity seed` (red/green).
`tests/e2e/domain-regressions.spec.js` BUG-001 kiểm tra new request hiện cả find-students trước accept (green).
### Files affected
data projection modules, RegistrationPage, TutorClassSearch, canonical fixture.
### Prevention
Không thêm parallel seed; seedLessons/requestProposals cũng project fixture. Không invent normalized subject metadata: req-* metadata giữ Toán/Vật lý từ source cũ.
### Date / commit context
2026-10-04 — Phase B, chưa commit. Giữ old decorative/compatibility exports khi cần, không bulk-delete. `BUG-013 public filter options represent the canonical directory without another catalog seed` pass trước/sau derive options (behavior giống nhau, không có red). Search options derive live profiles để edits không bị stale catalog. quoc-bao duration seed 45 giữ current workspace default; old static duration lưu legacyDuration, không dùng làm active setting. Optional request area/subject phải filter Boolean trước render choices để tránh React key warning.

## BUG-012 — Tutor profile propagation
### Symptom
Tutor edits persist nhưng Learner đọc static public profile; levels chỉ snapshot legacy storage một lần.
### Root cause
Public/profile/dashboard selectors không dùng cùng mutable canonical profile.
### Invariant
Name/subjects/levels/location/price/sessionMinutes/intro đọc cùng profile ID. Save editor cập nhật domain và auth display name; reload vẫn giữ.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-012 tutor edits propagate to learner profile search and saved dashboard` (red old public name; green 7 fields, saved dashboard và reload).
### Files affected
DemoDomainContext, TutorProfilePage, LearnerDashboard, LearnerPages, TutorPages.
### Prevention
Không đọc static imports hoặc localStorage trực tiếp để render mutable profile; dùng hooks.
### Date / commit context
2026-10-04 — Phase B, chưa commit. Test edits lấy values từ existing approved Tutor fixture, không thêm seed data.

## BUG-011 — Private Learner state ownership
### Symptom
Saved Tutors được persist bằng global key, account khác thấy cùng danh sách.
### Root cause
Global saved storage không có account ID; requests cũng từng dùng global store.
### Invariant
Saved state keyed account ID, request lookup filter learnerId. Anonymous saves chỉ transient, không lấy danh sách của account đã logout.
### Regression test
`tests/e2e/account-scoping.spec.js` — `BUG-011 private saved tutors and requests are scoped by account ID` (red leaked saved Tutor; green saved/list/detail).
### Files affected
DemoDomainContext, LearnerSearch/Profile/Dashboard, public Home/LearnerLanding saved hooks.
### Prevention
Legacy global keys chỉ migrate cho known demo-learner. Không gán private data cũ cho account đang đăng nhập bất kỳ.
### Date / commit context
2026-10-04 — test synthetic ownership ID chỉ dùng setup, identity fields lấy fixture; không thêm domain identity vào seed. Additional `BUG-011 newly registered tutor owns profile schedule and no canonical tutor lessons` trong account-scoping.spec.js đã red vì chưa có public profile/schedule theo account mới, green sau tạo runtime profile từ đúng registration fields và dùng current tutorId. Không invent rating/formats/levels; Tutor mới cần tự chọn levels/lịch, teaching format vẫn UNKNOWN vì registration chưa có field đó.

## BUG-010 — Past learner sessions
### Symptom
Past-week sessions và buổi đã kết thúc hôm nay vẫn selectable.
### Root cause
Geometry validation kiểm tra containment/duration nhưng không kiểm tra clock.
### Invariant
Learner chỉ chọn buổi chưa bắt đầu, nằm trọn saved availability và đúng 45/90 phút; submit rechecks clock.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-010 learner cannot select past-week or ended-today sessions` (red 23 enabled past-week sessions; green).
`tests/profileSelection.test.js` — `BUG-010 concrete sessions reject past dates and elapsed starts with a fixed local clock`.
`tests/demoDomain.test.js` — `BUG-010 submit rechecks the clock and rejects stale selections without changing state` (red missing guarded action; green validates creation and elapsed selection).
### Files affected
tutorSchedule, ProfileCalendar, TutorWorkspaceState, demoDomain.addLearnerRequest, TutorRequestForm.
### Prevention
Không trộn geometry helper với Date.now mặc định; giữ time validation riêng để test fixed clock.
### Date / commit context
2026-10-04 — Phase B, chưa commit.

## BUG-009 — Dashboard pending total
### Symptom
Dashboard chỉ đếm ref-* trong khi inbox/sidebar đếm cả tập requests.
### Root cause
Layout subset bị dùng như business count.
### Invariant
Count dùng toàn bộ owned pending requests; cards được giới hạn 3 nhưng total không giới hạn.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-009 dashboard pending total matches the same tutor inbox after decision` (red 3 vs 6; green trước/sau reject).
### Files affected
TutorDashboard.
### Prevention
Đếm trước khi slice layout; không filter bằng historical ID prefix.
### Date / commit context
2026-10-04 — Phase B, chưa commit.

## BUG-007 — Tutor geography
### Symptom
Functional dashboard/editor geography khác public canonical Tutor.
### Root cause
Historical dashboard profile và editor default được dùng như domain data.
### Invariant
Tutor geography lấy canonical location Thủ Đức. Request origins không tự đổi vì khác Tutor location.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-007 tutor geography and public profile agree without rewriting request origins`.
### Files affected
TutorDashboardSupport, TutorPages, domain profiles.
### Prevention
Không xoá mọi string Hà Nội bằng search/replace; phân biệt owner profile với Request geography.
### Date / commit context
2026-10-04 — cùng root cause BUG-006; đã fixed qua prerequisite trước test này; green, không có red độc lập.

## BUG-008 — Fee semantics
### Symptom
Tutor class filters/cards/dashboard dùng /giờ, Learner/editor dùng /buổi.
### Root cause
Legacy fee metadata hourly được giữ làm business source.
### Invariant
Functional fees/budgets là VNĐ / buổi. Numeric values không convert.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-008 functional tutor fees use session units and keep existing amounts` (red/green).
Existing `src/data/tutorClassSearch.test.js` giữ đủ 7 assertions/behaviors, pass. Dashboard card fee assertion đã red vì fee trống; green sau render canonical sessionFee. Test lấy amount từ fixture (req-1 = 180000); expectation 200000 ban đầu là lỗi test data, đã sửa theo source chứ không đổi/convert giá trị nghiệp vụ.
### Files affected
Fixture, tutorClassSearch, TutorClassSearch, canonical dashboard profile.
### Prevention
Chỉ một sessionFee value; không tạo hourlyRate song song để duy trì mock cũ.
### Date / commit context
2026-10-04 — approved fee decision; chưa commit.

## BUG-006 — Canonical Tutor identity
### Symptom
Header Gia Bảo nhưng dashboard/profile dùng các tên Minh Anh từ historical visual mock.
### Root cause
Auth/public/editor/dashboard lấy identity từ bốn seed độc lập.
### Invariant
`demo-tutor` / `giabao` / `quoc-bao` là cùng Tutor; functional identity dùng canonical profile/account.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-006 tutor identity stays consistent across header dashboard profile and public profile` (red dashboard greeting; green cả bốn nơi).
### Files affected
DemoAuthContext, DemoDomainContext, TutorPages, TutorDashboard, TutorDashboardSupport.
### Prevention
Reference visual mock không được override identity. Auth seed/payload cũng import fixture thay vì duplicate.
### Date / commit context
2026-10-04 — Phase B, chưa commit.

## Canonical Demo Data Rules

1. Không invent domain data trong component; dữ liệu seed nằm trong `apps/web/src/data/demoReferenceData.js`.
2. `demo-tutor` / `giabao` chỉ map public Tutor `quoc-bao`; không duplicate identity.
3. Learner và Tutor phải đọc cùng request ID từ domain provider; không tạo second request store.
4. Business status dùng code; display label chỉ dành cho presentation.
5. Fixture immutable là seed, không phải mutable store.
6. UI dùng hooks/selectors, không đọc localStorage trực tiếp khi domain provider đã cung cấp dữ liệu.
7. Backend integration sau này phải preserve entity IDs và state boundary.
8. Thay đổi cross-role state luôn cần E2E regression.

## BUG-001 — Shared Learner/Tutor requests

### Symptom
Learner tạo request nhưng Tutor inbox không thấy nó.

### Root cause
Hai role persist request trong `tnm.learnerRequests` và `tnm.tutor.workspace.v3` độc lập.

### Invariant
Cả hai role resolve cùng entity ID từ `tnm.demo.domain.v1`. Proposals giữ concrete date/time từ lúc tạo/seed; Accept không tính lại tuần. Legacy keys chỉ migrate một lần; không bị xóa.

### Regression test
`apps/web/tests/e2e/domain-regressions.spec.js` — `BUG-001 learner-created request appears for the canonical tutor and decision returns to learner` (red: Tutor không có request; green: toàn flow).
`apps/web/tests/demoDomain.test.js` — hai test BUG-001 kiểm tra seed immutable và migration.

### Files affected
`features/domain/`, `features/tutor/TutorWorkspaceState.jsx`, `features/learner/TutorRequestForm.jsx`, `features/learner/LearnerPages.jsx`, canonical fixture, E2E reset helper.

### Prevention
Không thêm persistence riêng theo role. Selector trả array stable cho effect consumers; timetable draft không được reset vòng lặp do array identity mới ở mỗi render.

### Date / commit context
2026-10-04 — approved Phase B; chưa commit. Fixture/migration assertions bổ sung sau foundation; cross-role test đã red trước fix.

## BUG-002 — Learner cannot complete a Request
### Symptom
Accepted Request có nút “Đánh dấu đã học xong” dành cho Learner.
### Root cause
Learner detail trực tiếp mutate display status thành Hoàn tất.
### Invariant
Learner chỉ cancel pending request; completion được derive từ related Lessons do Tutor hoàn tất. Embedded review chỉ ghi khi hoàn tất.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-002 learner cannot complete an accepted request` (red: button count 1; green: 0).
`tests/demoDomain.test.js` — `BUG-002 learner updates cannot complete requests or edit another owner`.
### Files affected
LearnerPages, demoDomain, DemoDomainContext.
### Prevention
Không expose generic request mutation cho Learner. Domain action phải allowlist transition/fields/owner.
### Date / commit context
2026-10-04 — Phase B, chưa commit.

## BUG-005 — Tutor reject feedback
### Symptom
Sau từ chối, feedback vẫn dùng màu success.
### Root cause
Accepted/rejected cùng class flow-success.
### Invariant
Decision feedback phải cùng semantic với request status; rejected/cancelled danger.
### Regression test
`tests/e2e/domain-regressions.spec.js` — hai `BUG-005 tutor ... decision feedback uses correct semantics` (rejected red trước fix; cả hai green sau fix).
### Files affected
TutorPages, scoped tutor flow-error CSS.
### Prevention
Không dùng success như một class “action đã chạy”; màu phải mô tả kết quả nghiệp vụ.
### Date / commit context
2026-10-04 — Phase B, chưa commit.

## BUG-003 — Canonical request status codes
### Symptom
Learner dùng Vietnamese labels làm business state trong storage/filter/actions.
### Root cause
Presentation và domain state dùng cùng field.
### Invariant
Request status chỉ pending/accepted/rejected/cancelled. Completed là related-Lesson presentation, accepted code không bị đổi.
### Regression test
`tests/demoDomain.test.js` — `BUG-003 persisted requests use codes and completed lessons do not change accepted code`.
`tests/e2e/domain-regressions.spec.js` — `BUG-003 learner filters use canonical states with separate completed lesson presentation`; `BUG-003 tutor sees learner cancellation as cancelled rather than rejected` kiểm tra cross-role cancellation, badge danger và không có Accept.
### Files affected
demoDomain, DemoDomainContext, statusMetadata, LearnerPages, LearnerDashboard.
### Prevention
Không compare display label trong actions/filter. Labels derive từ shared metadata.
### Date / commit context
2026-10-04 — cancellation UI regression bổ sung đã red (Đã từ chối thay vì Đã hủy), rồi green qua shared metadata. Prerequisite BUG-001 đã normalize persisted status; test BUG-003 không có red độc lập sau prerequisite. UI filter test pass trước và sau chuyển UI sang codes; không tuyên bố red.

## BUG-004 — Learner status semantics
### Symptom
Các request statuses dùng một blue treatment.
### Root cause
`.flow-status` không derive semantic tone.
### Invariant
Pending warning, accepted success, completed Lesson info, rejected/cancelled danger; luôn có text label.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-004 learner request badges expose distinct semantic tones` (red/green browser).
### Files affected
statusMetadata, LearnerPages, LearnerDashboard.
### Prevention
Reuse Badge + requestTone; không tự hard-code màu cho status ở từng màn.
### Date / commit context
2026-10-04 — Phase B, chưa commit.

## BUG-015 — Deterministic Playwright regression infrastructure

### Symptom
Existing E2E không có cấu hình/script hoàn chỉnh và phụ thuộc browser state/ngày chạy; mobile logout nằm trong menu đóng.
### Root cause
Test setup không reset known demo storage/clock và chưa khởi động Vite tự động.
### Invariant
Mỗi test có context sạch, seed từ canonical fixture, fixed clock 2026-10-05 06:00 +07 và timezone Asia/Ho_Chi_Minh. Không sửa state giữa cross-role user journey; setup-only synthetic account IDs không thêm fixture identities.
### Regression test
playwright.config.js; tests/e2e/demoHelpers.js; toàn bộ tests/e2e/*.spec.js. Existing learner-tutor-interface.spec.js giữ assertions; bổ sung deterministic reset, mobile logout và vào timetable trước mở Lesson modal. Existing Maps smoke coverage giữ nguyên, không mở rộng Maps.
### Files affected
package.json/package-lock.json, playwright.config.js, .gitignore, demoHelpers và E2E specs.
### Prevention
Không chạy hai Playwright runner trên cùng test-results folder: runner cleanup gây ENOENT artifacts nếu chạy đồng thời. Không phụ thuộc thứ tự test hoặc ngày thật; không bỏ/skip assertions để đạt green. Console React/DOM/page errors phải fail QA; chỉ external Unsplash load failures được attach riêng như environment/asset limitation.
### Date / commit context
2026-10-04 — Phase B, chưa commit. Package @playwright/test 1.63.0; Chromium, một worker. NO_COLOR/FORCE_COLOR warning của runner chỉ ảnh hưởng màu terminal.

## AUTH-004 — Phone modal returns keyboard focus

### Symptom
ESC đóng Phone modal nhưng focus không quay về provider trigger.
### Root cause
Input autoFocus chạy trước hook capture previous focus, khiến hook nhớ input nằm trong modal đã đóng.
### Invariant
Capture trigger trước khi focus input; focus trap/ESC/return focus giữ nguyên qua phone → OTP.
### Regression test
`tests/e2e/auth-regressions.spec.js` — `AUTH-004 phone validation invalid OTP success and ESC close` (invalid phone/OTP, verification success và ESC return focus); return-focus assertion red trước fix, green sau fix.
### Files affected
features/auth/PhoneAuthModal.jsx.
### Prevention
Không dùng native autoFocus trước dialog focus hook; focus input sau capture bằng local effect theo open/step. Không thay shared dialog hook chỉ để xử lý một modal.
### Date / commit context
2026-10-04 — lỗi accessibility block QA của current screen, không mở rộng Auth scope.

## Legacy data classification

| Source | Classification | Boundary / reason retained |
|---|---|---|
| tutors.js, tutorProfiles.js, learner.js | Migrated / read-only projection | Seed lấy từ canonical fixture; runtime screens dùng hooks. Formatting helpers và illustrative reviews giữ. |
| tutorDashboard.js | Projection + decorative/legacy exports | initial profile/requests project fixture; unused historical income/weekly presentation không làm business source. |
| tutorDashboardReference.js | Projection + decorative layout support | Profile/requests project fixture; historical income/progress/scheduledCells chỉ reference, không override identity/domain. |
| tutorClassSearch metadata | Legacy compatibility projection | Derived fixture cho old callers; new Request tự có subjects/sessionFee/proposals. |
| requestProposals / weeklyScheduleRanges | Legacy compatibility / seed adapter | Old callers/tests có fallback; active seed resolves date một lần, mutable account Tutor đọc saved ranges. |
| Old localStorage keys | Legacy migration only | Read khi chưa có v1; giữ nguyên, không delete, không write như active store. |
| Public marketing copy/images | Decorative only | Không gom vào canonical fixture; không phải account/domain facts. |

Không bulk-delete old exports chỉ vì runtime không dùng: compatibility tests/reference vẫn có thể cần. Thay backend sau này giữ IDs/ownership/status/proposals và thay domain boundary, không bắt screens rewrite.

## BUG-013 — Missing data stays unknown in current screens

### Symptom
Legacy request Tại nhà không có areas lại hiển thị học online; Tutor mới chưa có rating nhưng dashboard/profile hiển thị rating trống với filled stars hoặc /5.
### Root cause
Absence bị dùng như một giá trị mặc định nghiệp vụ/visual thay vì kiểm tra field được cung cấp.
### Invariant
Chỉ nói không yêu cầu khu vực khi format thực sự chỉ Online. Missing area hiển thị Chưa có khu vực được gửi; missing rating hiển thị Chưa có đánh giá, không invent rating/contact/format.
### Regression test
`tests/e2e/domain-regressions.spec.js` — `BUG-013 missing legacy request areas do not imply an online lesson` (red false Online → green unknown).
`tests/e2e/account-scoping.spec.js` — `BUG-011 newly registered tutor owns profile schedule and no canonical tutor lessons` mở rộng assertions missing rating ở dashboard/public profile (red empty rating → green).
### Files affected
RequestSelectionDetails, TutorCard, TutorProfilePage, TutorDashboardSupport.
### Prevention
Không suy ra domain value từ falsy/missing field. Unknown không phải Online hoặc rating zero/five.
### Date / commit context
2026-10-04 — canonical data/current-screen QA; không thêm field/route.

## UI-QA-001 — Mobile Tutor request text width

### Symptom
390px Tutor inbox ép nội dung subject/learner còn khoảng 82px do badge margin và flex widths; nhiều từ xuống từng dòng.
### Root cause
Mobile badge margin-left 55px lấy thêm chỗ trong cùng row với title.
### Invariant
Subject/learner giữ đủ bề ngang đọc; badge xuống dòng riêng trên mobile, desktop giữ layout. Không ép font nhỏ hoặc giấu trạng thái.
### Regression test
`tests/e2e/responsive.spec.js` — `UI-QA-001 mobile Tutor request text retains readable width beside status` (red width 81.8px < 150px; green, badge visible và screenshot review).
### Files affected
styles/flows.css, scoped mobile .tutor-flow .flow-row.
### Prevention
Page overflow pass không đảm bảo content column đọc được; QA kiểm tra text width và xem screenshot ngoài page dimensions.
### Date / commit context
2026-10-04 — P4 responsive QA; không redesign shell hoặc thêm screen.

## Verification evidence — approved Phase B

Commands run from `apps/web` on 2026-10-04:

| Command | Result | Duration |
|---|---|---|
| `node --test` | 45 passed, 0 failed, 0 skipped; existing scheduling assertions retained | 2573.7527ms |
| `npm run build` | Exit 0; Vite 8.3.1, 1986 modules, no important build warning | 4.21s |
| `npm run test:e2e` | Exit 0; 34 passed, 0 failed, 0 skipped, one Chromium worker | 3.9m |
| `git diff --check` | Exit 0 | — |

Routes verified: shared Login/Register/Tutor Register; Learner Search/Dashboard/Tutor Profile/Request list/detail/new redirect; Tutor Dashboard/Profile/Timetable/Find Students/Request list/detail; legacy availability/lessons redirects. Public homepage/Learner/Tutor landing regression coverage retained. Existing Maps smoke tests retained without changing Maps implementation.

Responsive QA: 1440/1024/390px, phone/lesson modal bounds, no accidental page overflow, React/DOM/page-error checks. 67 ignored screenshot artifacts in `apps/web/test-results/`, with visual review of current screens and role-specific density. External Unsplash failures attached separately; they remain an asset/network limitation, not a successful image-load claim. NO_COLOR/FORCE_COLOR warning only affects terminal coloring.

Red evidence exists for cross-role inbox, Learner Complete button, status tone/reject feedback, identity, fee, pending count, past sessions, account isolation/profile propagation, metadata discovery, completion eligibility, missing-field presentation, phone focus and mobile request text width. BUG-003 code normalization and BUG-007 geography were already changed by prerequisites before their independent tests; those tests provide green regression coverage without an invented red result.

Known boundaries: legacy Requests/Lessons with unknown account ownership retain null rather than invented identities; illustrative review/income/progress data remains explicitly mock. Newly registered Tutor has no inferred teaching format/rating/experience; current registration lacks a teaching-format field, so full booking of that new profile is deferred rather than fabricating Online/Tại nhà. Saved availability stays date-specific and does not recur automatically into future weeks. No new screens/Admin/Maps expansion/backend work in this batch.

## Master completion — prevention rules (2026-10-06)

This later user-approved batch supersedes the earlier no-Admin/new-flow restriction, without replacing the approved fixture or scheduling/Income invariants. Per-ID observed RED/GREEN evidence is preserved in [Learner log](completion-learner-log.md), [Tutor log](completion-tutor-log.md), [Tutor completion verification](TUTOR_COMPLETION_VERIFICATION.md), [Admin log](completion-admin-log.md) and [configuration log](config-completion-log.md). These logs cover UI-COMP-L01–L18, T01–T10, A01–A11 and runtime configuration propagation; they are execution evidence, not new product authority.

- Private posts, schedules, threads, bids and direct notifications must be selected by actual account/participant IDs. A role match, anonymous fallback or historical display name grants no ownership.
- Offer acceptance requires concrete future sessions and funds before one atomic runtime update. Candidate selection alone must not book Lessons or debit a wallet. Cross-role browser tests must use the actual negotiation/deposit journey.
- Wallet IDs are account IDs; Lesson/availability/Income IDs are public Tutor IDs. Linked escrow allocations settle once, not the whole course when only one Lesson completes. No linked escrow means no invented financial compensation.
- Modal QA covers focus/ESC/return focus, title versus close-control bounds, every field and the internally scrolled bottom at all widths. Check widget hit targets and actual readable text/control bounds; document overflow alone is insufficient.
- UI cancellation preview uses the same Lesson date/time as the domain action. No separate preset hour control may claim a different refund from the applied result.
- Pure feature tests are not regression RED. Wrong role/label selection, historical-completed reschedule setup, ambiguous offer preview text, or HMR invalidation during an open modal are test/environment failures, not invented product regressions. Preserve meaningful assertions when correcting setup.
- Final browser acceptance runs on a built preview with source writes frozen. Development hot reload while a modal is open can invalidate its provider and must not be confused with stable runtime behavior.
- QR, SMS/GPS/SOS, room and share-trip UI must clearly disclose local simulation. Do not contact a bank, emergency hotline or external delivery service during QA.

## UI-COMP-D01 — Secondary Tutor escrow account mapping

### Symptom
A paid offer for an existing non-primary Tutor created an escrow with an undefined Tutor account ID.
### Root cause
Offer creation read profile.accountId directly although approved users can map their public profile through user.tutorProfileId.
### Invariant
Resolve both canonical account→profile and profile→account mappings; never create a duplicate profile or wallet to mask an absent direct field.
### Regression test
`apps/web/tests/completionCommerce.test.js` — `UI-COMP-D01 secondary Tutor offer preserves canonical wallet account mapping`. RED CONFIRMED: undefined versus user-tutor-active-2; targeted green observed. Browser account-scoping coverage remains required at final checkpoint.
### Files affected
commerce.js, DemoDomainContext.jsx.
### Prevention
Use the shared profileForTutor/accountForTutor resolution boundary for identity ownership and wallet settlement.
### Date / context
2026-10-06 — Master completion, no commit.

## UI-COMP-D02 — Missing reschedule selection

### Symptom
Confirming reschedule without a proposal could throw while reading proposal.date.
### Root cause
Date parsing ran before the domain validated that a selection existed.
### Invariant
Incomplete selections return a visible validation result without throwing or mutating Lesson/Request/escrow.
### Regression test
`apps/web/tests/completionCommerce.test.js` — `UI-COMP-D02 missing reschedule selection returns validation without throwing`. RED CONFIRMED TypeError; targeted green observed. The Learner flow suite separately verifies an actual reschedule preserves IDs/fee and updates the open detail.
### Files affected
learning.js.
### Prevention
Validate optional date/minute payloads before constructing scheduling projections.
### Date / context
2026-10-06 — Master completion, no commit.

## UI-COMP-A12 — Appeal review visibility

### Symptom
An accepted appeal hid a review in one status field while the Admin moderation projection still marked it approved.
### Root cause
The appeal action updated status but omitted moderationStatus.
### Invariant
Confirmed appeal actions update the same linked Review and preserve consistent status across moderation projections; unrelated reviews stay unchanged.
### Regression test
`apps/web/tests/appeals.test.js` — `UI-COMP-A12 confirmed appeal hides linked review consistently in moderation projections`; RED CONFIRMED approved versus hidden, green observed. Browser: `admin-completion-flows.spec.js` — `APPEAL-MASTER hide_review requires confirmation and changes only the linked entity`.
### Files affected
appeals.js.
### Prevention
Reuse the canonical moderation representation when another flow changes Review visibility.
### Date / context
2026-10-06 — user-approved confirmed demo reversal, no commit.

## UI-COMP-A13 — Empty table text clipped on mobile

### Symptom
The Kháng cáo empty-state sentence was cut off at 390px even though the page itself had no horizontal overflow.
### Root cause
The sentence occupied a colspan in an intentionally horizontally scrollable wide table.
### Invariant
An empty-state explanation is fully readable at the initial scroll position; it must not require scrolling an empty data table.
### Regression test
`apps/web/tests/e2e/admin-polish-completion.spec.js` — `UI-COMP-A13 mobile appeal empty state is readable without scrolling a blank table`; RED CONFIRMED right edge633>390, targeted green observed.
### Files affected
AdminAppealsPage.jsx.
### Prevention
Put table-level empty explanations in a bounded sibling outside the horizontal scroll surface. Review actual screenshots and text bounds, not only document.scrollWidth.
### Date / context
2026-10-06 — screenshot QA finding, no commit.

## UI-COMP-A14 — Warning feedback diverged from configuration

### Symptom
With suspension threshold1, a second warning correctly suspended the account but feedback still displayed2/3 and omitted the suspension outcome.
### Root cause
The domain consumed configuration while the UI hard-coded a threshold of3.
### Invariant
Warning feedback and enforcement derive from the same current configured threshold.
### Regression test
`apps/web/tests/e2e/admin-polish-completion.spec.js` — `UI-COMP-A14 warning feedback uses saved suspension threshold`; RED CONFIRMED2/3 versus expected suspension; targeted rerun 1 passed in 8.1s.
### Files affected
AdminIssuesPage.jsx, useAdminDomain.js.
### Prevention
Do not duplicate business thresholds in success/error copy or independent UI conditions.
### Date / context
2026-10-06 — Master configuration propagation, no commit.

## UI-COMP-S01 — Shared mobile notifications

### Symptom
The notification panel extended beyond the mobile viewport in Tutor/Admin. In Learner, clicking the bell inside the public mobile menu immediately hid the menu and its notification panel.
### Root cause
The absolutely positioned panel assumed a desktop trigger position. Public mobile navigation closed on every click, including non-navigation notification actions.
### Invariant
All three shells expose a readable, bounded notification panel. Menu dismissal follows navigation/logout, not every nested button action. ESC closes the panel and returns focus to its trigger.
### Regression test
`apps/web/tests/e2e/admin-polish-completion.spec.js` — `UI-COMP-S01 admin mobile notification panel stays inside viewport`, corresponding `giabao` and `minhanh` cases. RED CONFIRMED: negative left bounds in Admin/Tutor and hidden Learner panel on built preview. Final targeted preview run: 3 passed in 6.0s.
### Files affected
NotificationBell.jsx, PublicChrome.jsx.
### Prevention
Test shared popovers inside each actual role shell, including an opened mobile navigation menu. Clamp the panel to viewport bounds and keep nested interactive actions separate from navigation dismissal.
### Date / context
2026-10-06 — Master final browser review; no commit.

## UI-COMP-S02 — Floating widget covered part of a mobile action

### Symptom
The mobile chat launcher covered the upper-right part of the post-class Next control. The first follow-up only checked the button's horizontal middle line and passed, leaving the screenshot finding unresolved. Further browser checks reproduced intersections with footer links and readable wallet copy. Final screenshot review caught a31×42px intersection with the separate wallet fee badge even after the paragraph assertion passed.
### Root cause
A fixed launcher position intersected the form. A one-dimensional hit-target sample missed the button's upper area.
### Invariant
Important control areas accept their own clicks at initial render and after scrolling/changing steps. The closed launcher must also leave readable main text, explanatory badges and footer navigation unobscured. Modal overlays retain priority over the background launcher.
### Regression test
`apps/web/tests/e2e/floating-chat-layout.spec.js` — five cases covering the primary action, scrolling/changing form step, footer navigation and wallet paragraph/badge at390×844/900. Initial middle-line test: NO INDEPENDENT RED — not reproduced by that insufficient sample. Expanded two-dimensional sample: RED CONFIRMED, false hit-target result; footer and wallet intersections were subsequently observed RED. Earlier checkpoint:5 passed in37.0s. Final badge assertion independently observed RED on the built preview at390×900; after adding the explanatory badge to the placement boundary, all5 passed in17.8s. Logs: `apps/web/playwright-report/floating-badge-red.log`, `floating-badge-green.log`. The step assertion initially used an incorrect heading; corrected to the rendered text while preserving step completion and all hit-target assertions. Screenshots were reviewed in addition to geometric and click-target assertions.
### Files affected
FloatingChatWidget.jsx, chat.css, floating-chat-layout.spec.js.
### Prevention
Inspect screenshots and `elementFromPoint` across the top, middle and bottom of controls, including near their right edge. Check readable paragraphs, separately bounded explanatory badges and footer links, not only the primary action. A paragraph assertion does not cover its adjacent badge. On mobile, position the compact launcher clear of visible controls/text/badges and recompute when scrolling, resizing, fonts settle or content changes. Do not dismiss a visual overlap finding solely because the center remains clickable or page overflow passes.
### Date / context
2026-10-07 — final Master QA follow-up; no commit.

Final compiled verification after the badge fix: full Chromium suite190/190 passed in8.3m, including both390×844/900 badge assertions. The fresh390×900 screenshot measured0px overlap and a4px gap, with no console/page errors. [Final report](MASTER_UI_COMPLETION_REPORT.md) preserves the earlier incomplete visual coverage rather than hiding it behind the final green result.

## CANCEL-COMP-01 / CANCEL-COMP-02 — Cancellation rules follow Master and runtime configuration

### Symptom
Tutor cancellation at least 24 hours ahead added a warning; later cancellation warnings ignored the saved accumulated-warning suspension threshold.
### Root cause
The cancellation action applied an unconditional warning and only considered the under-two-hour suspension branch.
### Invariant
At least 24 hours ahead means no warning/suspension. Two to below 24 hours means one warning with the canonical configured threshold; below two hours suspends for reconciliation. Refund/compensation only settles the linked Lesson allocation once.
### Regression test
`apps/web/tests/cancellationCompletion.test.js` — `CANCEL-COMP-01 Tutor cancellation at least 24 hours ahead adds no warning or suspension` and `CANCEL-COMP-02 late Tutor cancellation applies the configured warning threshold`. Genuine RED warning count2 versus1 and active versus suspended; immediate targeted GREEN recorded in [cancellation log](cancellation-completion-log.md). `tests/e2e/cancellation-completion.spec.js` exercises both outcomes plus the new confirmed no-show flow. Own browser suite: 6 passed; affected checkbox/responsive rerun: 3 passed at1440/1024/390.
### Files affected
demoDomain.js, DemoDomainContext.jsx, LessonLearningRecord.jsx, TutorTimetable.jsx.
### Prevention
Keep cancellation timing, enforcement and the displayed preview at the same domain boundary. New no-show is an explicitly confirmed attendance action after the actual start; it must not fabricate completed-Lesson Income or money without linked escrow. Do not use new-feature test failures as fake regression RED.
### Date / context
2026-10-07 — user-approved Master completion; no commit.

## INCOME-COMP-003 — Income chart retained a decorative normal-point color

### Symptom
Normal Income chart points remained amber after the approved Master palette integration, although PRODUCT_SPEC requires Tutor blue; maximum/minimum points use their separate semantic treatments.
### Root cause
The normal-point CSS used a decorative accent token. The original browser test also hard-coded the historical amber/red RGB values, obscuring the distinction between a stale test expectation and the actual normal-point defect.
### Invariant
Normal points use current Tutor blue, maximum points use the current red token, and minimum points use success. Equal extrema remain normal. Palette updates must not change numeric Income projections or lesson eligibility.
### Regression test
`apps/web/tests/e2e/income.spec.js` — `INCOME-COMP-003 Tutor sidebar Income shows derived October summary, six-month values and exact eligible details`. Assertions resolve the approved semantic CSS tokens rather than historical RGB constants; all month/value/detail assertions remain intact. **RED CONFIRMED** after correcting the test to PRODUCT_SPEC: expected blue rgb(37,99,235), actual amber rgb(245,158,11). One-line CSS fix; related Income browser suite **7 passed in37.8s**. Evidence: `apps/web/playwright-report/income-semantic-red/` and `income-semantic-green/`.
### Files affected
features/tutor/income.css; tests/e2e/income.spec.js.
### Prevention
Check chart states against current semantic design roles, not only whether the chart renders. When a palette changes, prove stale test expectations against approved product/design requirements before updating them; never change amounts, fixtures or domain assertions to obtain green.
### Date / context
2026-10-07 — final Master full-suite follow-up; no commit.
