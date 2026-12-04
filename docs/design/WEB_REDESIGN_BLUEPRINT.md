# TutorNearMe — Web Redesign Blueprint (vNext)

**Status:** active design/implementation contract, 2026-11-02.
**Mission:** rebuild the web interface to feel premium, playful, warm, coherent and tactile, while ensuring **100% functional parity or better**. Create a new design system, not a cosmetic patchwork. A great existing interaction may keep its anatomy; colors, typography, icons, motion, illustrations and polish can be completely renewed.

## 1. Authority and non-goals

This document works with root `DESIGN.md`, `FEATURE_PRESERVATION.md`, `WEB_REDESIGN_ROUTE_BASELINE.json`, the **current React implementation**, and the canonical business/API contract. It does not replace backend truth. Archive files are recovery references, not active rules.

- Product: a two-sided learning marketplace: Learner/parent role `learner`, Tutor, Admin, SuperAdmin, and public/auth pages.
- Frontend: React 19, Vite, React Router, CSS, Lucide. Keep production routing, data boundaries, permissions, accessible keyboard use and Vietnamese copy.
- Deliverable: a unified new look throughout the **web**; implement progressively so every role remains operational. Native mobile is a later explicit port, not an accidental shared-CSS change.
- Additional UI functionality is welcome if useful and technically supported; an idea without backend capability must be marked as a proposal, not a clickable fake.

## 2. Creative north star

**"A lively learning companion built with marketplace-grade trust."** The result should feel like a real TutorNearMe product, not a reskin of a known competitor. Expressive, dimensional, somewhat playful illustration; exceptionally crisp information hierarchy and credible professional content. Per-role difference is about density, not unrelated visual brands.

- 3D-inspired **Coral Bloom** icons are signature visual assets. Treat approved coral/peach/mint/yellow as heritage, not a prison; the next visual palette can evolve after reviewing a coherent complete screen.
- Adopt a consistent type scale and high-quality Vietnamese fonts, but don't inherit conflicting Nunito/Plus Jakarta/blue/indigo systems indiscriminately. Choose typography in a documented decision with full role readability.
- No infinite bouncing on every element. Bold key moments; calm task flows.
- No proprietary mascot, screen cloning or copying unique Duolingo, Airbnb, Zapier, Airtable artwork.
- Design for modest hardware and bandwidth. No mandatory WebGL, massive 3D runtimes, unbounded Lottie loops or excessive blur.

## 3. Inspiration distilled rather than copied

| Reference | Essence to borrow | TutorNearMe target |
|---|---|---|
| [Airbnb analysis](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/airbnb/DESIGN.md) | Search and compare, content-first listing, readable detail, clear trust/action hierarchy | Tutor/Offering discovery cards, selected offering view and scannable filters |
| [Zapier analysis](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/zapier/DESIGN.md) | Friendly warmth, illustration and narrative, approachable color accents | Landing, Learner onboarding, empty/loading/success, warm microcopy |
| [Airtable analysis](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/airtable/DESIGN.md) | Efficient structured records, statuses, dense operational information | Tutor dashboard/classes, requests, moderation/admin, timetable, finance |
| Existing TutorNearMe React | Known user journeys, detailed timetable, class-post anatomy, real state | Preserve and restyle interactions instead of forcing new layouts |

Third-party analysis and older Stitch/Figma prototypes are NOT normative style systems. Old CSS colors or hardcoded design tokens must not override the new scoped design system. Do not start by copying archived HTML or screenshots.

## 4. Design system and token decisions

Create a **single web token layer**, with role-scoped density and layout tokens, and isolated Admin critical styles until visually and functionally reviewed.

| Area | Design contract |
|---|---|
| Color | Balanced neutral canvas, a small controlled set of vivid brand hues, readable status colors; test WCAG AA combinations; do not invent verified/success from decorative mint |
| Typography | 4–6 purposeful hierarchical sizes with separate data/helper roles; Vietnamese accents must never clip or truncate essential values |
| Spacing | 4px base system with 8/12/16/24/32/48/64 scales; flexible page container; preserve data-heavy density |
| Shapes | Refined rounded/tactile cards, clear actionable buttons, consistent field and chip shapes; avoid giant rounded tables |
| Depth | Light layers, soft shadows, measured button tactility, solid contrast in disabled/pressed; no paint-heavy all-over blur |
| Layout | Clearly distinct headers, sidebars, tab bars, card grids, forms, split panels and full-screen/detail views |
| Responsive | At least 320/390/768/1024/1440px; safe areas, touch targets ≥44px, scrollable dense timelines/tables |
| Access | semantic heading hierarchy, field labels, focus-visible, keyboard dialogs, screen-reader status announcements, reduced motion |
| Semantics | Separate brand/decorative color from success/warning/danger/finance/KYC/permission status tokens |

Use a documented decision record listing proposed colors, why they work with Coral Bloom art, precise color roles, text contrast, typography choices and screenshot evidence. Define tokens before per-page CSS. Avoid blanket global selectors affecting unrelated roles.

## 5. Reusable UI component library (new visuals, preserved behavior)

Inventory existing implementations before adding new abstractions. Design variants must not erase existing features.

- **Navigation:** role-aware active state, breadcrumbs where useful, nav collapse/drawer, account actions, back behavior, current-route persistence.
- **Buttons/CTAs:** primary/secondary/tertiary/danger/icon, disabled/loading/success/error, visual/touch feedback without duplicate submit.
- **Cards:** discovery TutorCard vs OfferingCard vs ClassCard vs status/ledger/summary; data-first info and contextual CTA; avoid fake price/rating badges.
- **Forms:** compact labels and explanatory copy, helper/validation, review/confirmation, fixed-fee display, draft/pending/error and keyboard flow.
- **Filter UI:** query, sorting, quick chips, advanced filter dialog, apply/reset, correct controlled state, empty-result recovery.
- **Data UI:** timelines, tables, skeletons, lists, pagination, empty/failure/offline, number/date/fee alignment, long Vietnamese words.
- **Overlays:** dialog, confirmation, toast, drawer, tooltip, focus trap/restore, Escape and route exit conditions.
- **Communications:** thread list, unread states, attachment availability, send pending/failure, mobile conversation view.
- **Trust/finance:** factual KYC status, receipt/invoice, escrow/ledger and payment statuses only when supported by API/demo truth.

Each component requires role variants, accessibility description, loading/empty/error/disabled examples and a stable visual test case.

## 6. Screen family design direction

| Area | New character | Critical function to keep |
|---|---|---|
| Public + auth | High-quality welcoming first impression, direct education marketplace story, clear conversion, accessible registration | All real login/register/reset and redirects; no fake provider flow |
| Learner Search + Tutor/Offering detail | Rich editorial discovery but fast filtering and comparison; 3D subject motifs | Separate Tutor profile and offering-specific action; real data, KYC gates, filters |
| Learner posting + request lifecycle | Beautiful progressive structured form; visible preview and schedule | Subject/grade/format, duration, fixed VND fee, schedule, consent, validated submission |
| Learner dashboard/classes/schedule | Warm overview and delightful evidence-backed progress | Class status, applications, explicit dates, readonly vs edit rules, historical fees |
| Tutor dashboard/search/posting/offerings | Polished productive workspace with playful accents used selectively | Offering ownership, application states, accepted classes, requests, teaching constraints |
| Tutor official timetable | Minimal interference with weekly grid; elegant subtle highlighting | 05:00 visual header, 06:00→24:00, seven weekdays, read-only, no overlap, scrolling |
| Wallet, payouts, dispute and notifications | Low-decoration high-readability layouts | Exact amounts and ledger logic, pending/failed/confirmed states, notifications for the intended account |
| Admin and SuperAdmin | Modern dense command center, professional clarity, carefully staged redesign | RBAC, moderation, user controls, class/finance issues, audit, SuperAdmin isolation |

Public/Auth/Admin may be redesigned *visually* as part of this new all-web mandate, but only after role-specific baseline screenshots and regression tests. Do not apply a generic Learner CSS override globally.

## 7. Protected masterpieces: schedule and create-class

The **implementation's interaction anatomy** is valuable source material. Enhance visually instead of replacing logic with simpler mock controls.

### Shared timetable preservation
- Canonical `apps/web/src/features/scheduling/WeeklyTimeline.jsx` + `timelineGeometry.js` + `weeklySchedule.js` + `weekly-timeline.css`. It is shared by Learner/Tutor post-class, Learner Schedule and Tutor official timetable.
- Keep the 7-day grid, synchronized hour gutter, narrow-screen horizontal overflow, independently scrollable outer modal, expandable hours, clickable/readonly states and block collision lanes.
- Visual **05:00 lead-in** matches axis/day columns but is non-interactive; actual selectable hours start at **06:00** and the grid ends at **24:00**. Never enable 05:xx by accident.
- Preserve expand/collapse hour geometry and 5/10-minute snaps, lesson display and history logic, bounds, collision rejection, adjacency acceptance and multi-lane readability.
- Tutor official timetable stays read-only: no + actions, no free-time editing, no drag/delete, no lesson editor via schedule click.
- Preserve user-developed outside-scroll behavior: wheel over grid scrolls the modal to the full 24:00 end while the inner grid retains independent horizontal scroll.
- Gold visual recovery: `artifacts/tutor-timetable-restored/desktop.jpg`, `mobile-320.jpg`. Legacy original timetable prototype will remain *archived* with restore path in the archive manifest.

### Create-class / offering workflow preservation
- Learner: `apps/web/src/features/learner/LearnerPostClass.jsx`.
- Tutor: `apps/web/src/features/tutor/TutorPostClass.jsx`; associated `TutorOfferingsSection.jsx`.
- Preserve screen **sections**, ordering based on user comprehension, preview, schedule edit dialog, selected day/time, subject/level choices, mode/fee/duration, error recovery, confirmation and consent.
- Keep fixed creator-owned price semantics, proposal generation, idempotency/op ID, permission gates and honest staging/demo/API modes.
- Enhancements allowed: clearer progress, progressive disclosure, improved inline labels and feedback; do NOT silently change the booking model, pricing rule, schedule validator or data payload.
- Where current product-specific form behavior has been reviewed and tested, treat it as the default interaction baseline rather than recreating a generic multi-step template.

## 8. Icons, illustration and genuine animation

**Reuse existing art** instead of generating parallel assets:
- 130 approved Coral Bloom PNG RGBA 512×512 icons, distributed in `apps/web/public/assets/icons/coral-bloom/static/`.
- `apps/web/src/design-system/iconRegistry.js`, `TNMIcon.jsx` and `icon-locations.json` are the only authorized catalog/path sources. Existing Lucide is for small utilitarian actions.
- Suggested art emphasis: subject 48–80px, empty state 96–160px, hero 160–280px if image quality supports it, compact utility 20–24px Lucide. Avoid blurring tiny 3D images through aggressive scaling.
- Asset status rules `requiresConfirmedState` ensure verified identity, payment and achievements never display prematurely.
- Do not preload all 130 icons on every page; lazy load only relevant assets with fixed aspect-ratio boxes.

### Motion stack
- **Framer Motion:** page changes, spring micro-interaction, modal/drawer, list reordering/entrances, icon-wrapper transforms, controlled celebrations.
- **Lottie React:** valid and locally available animation JSON only; loading/success/empty states as justified. No PNG→Lottie claim.
- **GIF/animated WebP:** can play real animation if *verified assets are copied to project*. The 6 celebration GIFs produced in prior chat are NOT yet confirmed as deployed.
- Keep one animation owner per visual (avoid CSS keyframe and Framer Motion competing for transforms).
- Time budgets: 90–180ms press, 150–260ms hover, 180–350ms route/modals, 600–1400ms one-shot successes. Purpose over decoration.
- Respect reduced-motion: replace distracting travel with static instant state, preserve focus, announcements and input responsiveness. Long loading animations only when actually waiting.
- No reward/success sequence triggered by mere button tap; wait for real confirmed state.

## 9. Design showcase before broad application

Construct a visually attractive, isolated **Motion & Component Showcase** with role preview (Learner/Tutor/Admin), token swatches, typography, navigation, buttons, cards, forms, empty/error/loading, icon gallery and real preview of transitions. No production route or API writes. Make design variants directly comparable at 390/1440px and under reduced motion.

**Pilot screens:** (1) Learner Search (rich and open), (2) Tutor Dashboard (dense and effective), (3) shared timetable in read-only and posting-dialog mode, (4) Learner create class. Validate feature parity before propagating. Then public/auth, class detail, notifications, wallet, and Admin/SuperAdmin at their own acceptance gates. Internal messaging is deferred to the later MVP with AI Core V2, per API Specification §4.3.

## 10. Engineering, review and quality gates

1. Record pre-change route inventory and functional baselines; preserve current dirty work.
2. Use branch/worktree or scoped files so new design work does not overwrite API/migration tasks; never force reset/clean.
3. Create tokens and scalable components before mass edits. Avoid simultaneous conflicting writers on the same file.
4. Keep old CSS only while a route still needs it; remove **after verified parity**, not before. Unused styles can be archived then.
5. Run build/unit tests and relevant Playwright tests for each vertical slice; confirm navigation, forms, wallet, timetable, notifications and admin flows.
6. Compare browser screenshots on 320, 390, 768, 1024, 1440px; verify accessibility, focus and keyboard.
7. Check both low-end CPU and mobile scroll FPS, first-load bundle size, image sizes and reduced motion.
8. Do not consider a pretty screenshot sufficient acceptance. Every existing action, disabled state, data source, error path, role permission and route must remain available.

## 11. Acceptance standard

- A coherent **new** interface with intentional creative decisions, not the old Stitch/indigo surfaces pasted beside Coral Bloom.
- Every baseline route remains reachable (or backward-compatible redirect). Every functional scenario still works after redesign.
- Shared timetable and class-post form are preserved or visibly improved with all existing interactions.
- 130 icons used selectively and correctly, new motion feels joyful without harming legibility or task success.
- No backend/migration/provider or sensitive Admin permission drift from a visual task.
- Responsive visual review and complete test evidence, including negative states, not just demos.

**Do not infer that the current UI has already been redesigned by the existence of this document.**

