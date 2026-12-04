# TutorNearMe — Web UI vNext (single design authority)

**Mandate — 2026-11-02:** Redesign the ENTIRE website's visual experience to a materially higher quality. A new layout system, polished motion, delightful 3D illustrations, better interactions and *additional* useful capabilities are welcome. **Not one existing functional capability, route, permission, business rule or user journey may disappear or regress.** Existing layout and interaction patterns proven useful (particularly the schedule and posting flows) should be reused and upgraded, not thrown away for novelty.

## Read only these active design sources first
1. This file — authoritative direction and scope.
2. `docs/design/WEB_REDESIGN_BLUEPRINT.md` — visual/motion ambition, component and rollout contracts.
3. `docs/design/FEATURE_PRESERVATION.md` + `docs/design/WEB_REDESIGN_ROUTE_BASELINE.json` — functional parity floor (54 distinct existing web URLs).
4. The **actual** route/component being modified, its CSS and relevant tests; `apps/web/src/design-system/iconRegistry.js` for the 130 installed illustrations.
5. For business logic: approved API specification (linked in `AGENTS.md`) and actual API contracts. Do not conflate demo data with real behavior.

**Old references are NOT design instructions.** Historical Stitch/Figma/static examples and outdated design specifications live in `docs/archive/legacy-ui-2026-11-02/` and/or historical evidence under `artifacts/`. Open an archived item only to recover a specific *valuable interaction or layout detail*, never to restore an outdated palette/font or to copy a template wholesale.

## Non-negotiable preservation

- **Phân kỳ 04/12/2026:** Core V1 dùng thông báo hệ thống và màn nghiệp vụ cho kết nối, phản hồi yêu cầu, giữ học phí và gia hạn. Nhắn tin nội bộ, chat hỗ trợ và lời mời qua chat chuyển sang MVP sau cùng đợt AI Core V2 theo Bản đặc tả API 4.3. URL cũ `/messages` chuyển hướng về trang phù hợp với vai trò.
- Preserve all web roles, permissions, links, workflows, edge states and data integrity. Do not change APIs, DB schemas, backend, auth, escrow, KYC or payment behavior merely to accomplish a visual redesign.
- The reusable `WeeklyTimeline`, official read-only Tutor timetable, 05:00 visual lead-in, 06:00–24:00 operational time range, overlap prevention, full modal scrolling and existing schedule/post-class interaction are **protected UX assets**.
- Preserve Learner and Tutor post-class forms, fee and validation semantics, selected offering / tutor identity distinction, message and wallet accuracy, moderation, admin workflows, responsive and keyboard interactions.
- Visual styling is replaceable. Functional behavior is not. Source code may be refactored only with tested parity, staged review and rollback.
- Across web: public/auth, Learner, Tutor, Admin and SuperAdmin must all remain functional. Redesign role-by-role; sensitive Admin/SuperAdmin flows need independent parity/visual review, not a global CSS sweep.
- New features are permitted after specifying data/permission/API support and coverage. Never fabricate rankings, verified identity, completed payment, rewards or availability.

## Design freedom with coherence
- Keep TutorNearMe identity and the approved 130 original Coral Bloom 3D-style icons. Recompose colors/typography and improve layouts if they yield a stronger coherent brand; no mandatory carryover of blue/indigo/dated Stitch tokens.
- Combine the *principles* of welcoming illustration, clean marketplace discovery and dense operational clarity without cloning Airbnb, Zapier, Airtable, Duolingo or historical mocks.
- Use installed Antigravity UI/UX Pro Max, Web Animation Skills and Framer Motion Skills. The React/Vite frontend already declares `framer-motion` and `lottie-react`; their use must remain accessible and performant. Skills are references, not license to change business logic.
- Motion conveys intent: tactile feedback, page transitions, real loading states, error recovery and confirmed celebrations. Honor reduced motion and modest devices. Static PNG movement is not an independently animated 3D rig.
- A better interface should be **joyful without making time-sensitive, safety or money-related tasks hard to use**.

## Execution and acceptance
Inventory → capture current baseline → create role-scoped design system and interactive showcase → implement vertical-slice pilots → compare route/function parity and tests → progressively redesign remaining screens. The mandate authorizes a redesign *process*, not unreviewed deletion or replacement of all screens in one destructive edit.

Run `npm --prefix apps/web run build`, `npm --prefix apps/web test`, relevant Playwright E2E and `node apps/web/scripts/verify-redesign-routes.mjs` (when installed), plus responsive, reduced-motion and Admin reviews. Report what actually passed. Do not reset/clean other uncommitted work or alter evidence.

**Agent start:** `AGENTS.md` still governs workspace safety; this `DESIGN.md` replaces historical visual guidance.

