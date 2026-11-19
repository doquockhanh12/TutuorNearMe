# TutorNearMe vNext — Test Infrastructure & Feature Coverage Matrix

Author: E2E Test Writer (`teamwork_test_writer_e2e_1`)  
Status: Active  
Applicable Targets: `apps/web` (React 19, Vite 8, React Router v7, Framer Motion, Playwright, Node Test Runner)  
Authoritative Sources: `ORIGINAL_REQUEST.md`, `PROJECT.md`, `tokens.css`, `motion-3d.css`, `AGENTS.md`

---

## 1. System Overview & Testing Philosophy

The TutorNearMe vNext Web UI refinement focuses on elevating visual aesthetics, eliminating legacy indigo defaults, stabilizing 3D physics on interactive elements, integrating 130 Coral Bloom illustrations seamlessly, and optimizing bundle and animation performance across 54 web routes.

### Core Testing Tenets:
1. **Opaque-Box Verification**: Tests validate observable contracts—computed styles, DOM attributes, layout bounding boxes, network asset loading, and interaction physics—independent of internal implementation details.
2. **Authoritative Specification Derivation**: Expected values (e.g., brand color `#e0483a`, neutral demo badge `#64748b`, card lift <= 10px, zero horizontal overflow) are directly derived from `PROJECT.md` interface contracts and `ORIGINAL_REQUEST.md`.
3. **Multi-Viewport Guarantee**: Layout integrity is verified at three standard viewports:
   - Desktop: `1440 × 900`
   - Tablet: `768 × 1024`
   - Mobile: `390 × 844`
4. **Adversarial & Boundary Verification**: Stress tests for rapid viewport resizing, continuous hovering, asset missing fallbacks, fast scrolling without flicker, and `prefers-reduced-motion` compliance.
5. **Separation of Concerns**: Test code lives exclusively in `apps/web/tests/` and `tests/e2e/`. No business logic, database migrations, or server backend files are altered by test writers.

---

## 2. Feature Inventory: 4-Tier Test Coverage Framework

| Tier | Focus | Scope | Verification Methods |
|---|---|---|---|
| **Tier 1** | **Feature Coverage** | Isolated unit and component behaviors for all 16 features in `PROJECT.md` | Computed CSS inspection, DOM queries, element presence, token inheritance |
| **Tier 2** | **Boundaries & Extremes** | Viewport transitions, edge limits, missing assets, zero-states, reduced motion | Responsive boundary test (`scrollWidth <= clientWidth`), 404 image intercepts, media query simulation |
| **Tier 3** | **Cross-Feature Roles** | Multi-role thematic consistency, Framer Motion vs CSS animation ownership | Role switching (Public, Learner, Tutor, Admin, SuperAdmin), style cascading, transform conflict checks |
| **Tier 4** | **Real-World Journeys** | End-to-end user workflows, navigation, and state preservation | Full user flows: search tutors, hover 3D cards, view classes, switch dashboards, verify no state resets |

---

### Detailed Tier Breakdown

#### Tier 1: Core Feature Coverage
- **F1: Semantic Token System**:
  - Assert `:root` defines `--brand-primary: #e0483a` (Warm Coral 600), `--brand-dark: #18213b` (Midnight Obsidian), and `--surface-page: #faf8f6` (Warm Alabaster).
  - Verify semantic status tokens (`--status-success`, `--status-kyc`, `--status-warning`, `--status-danger`, `--status-escrow`, `--status-neutral`).
- **F2: Deprecate Legacy Indigo Defaults**:
  - Assert buttons, primary links, focus rings, and active tab highlights do not compute to `#2563eb` or `rgb(37, 99, 235)`.
  - Confirm backwards compatibility aliases (`--brand-tutor-blue`, `--color-brand`) map to `--brand-primary`.
- **F3: Role Theme Unification**:
  - Verify consistent header, footer, navigation highlights, and surface tokens across `/`, `/learner/*`, `/tutor/*`, and `/admin/*`.
- **F4: Neutral Demo Profile Badge**:
  - Inspect `.coral-badge-3d--neutral` or non-verified badges on `.tutor-card`.
  - Assert "Hồ sơ minh họa" has neutral slate text/background (not green / `#059669` / `#047857`) and does NOT contain `certificate_verified` icon.
- **F5 & F6: Resolve Animation Conflicts & Eliminate Hover Jitter**:
  - Inspect `motion-3d.css` and `.interactive-3d-card`: no `transform: ... !important` overriding Framer Motion.
  - No `@keyframes tnm-card-hover-float` continuous oscillation during hover.
  - Hover translation `translateY` or `translate3d` stabilizes between 8px and 12px (not excessive 15px+ or infinite bobbing).
- **F7 & F8: TutorCard Layout & Dashboard KPI Sizing**:
  - Tutor card height is balanced (~390px - 440px max), intro text clamped to 2 lines, Coral Bloom subject icon sized 36–40px (or properly scaled without bloated 88x88 box).
  - Dashboard KPI icons measure 36–52px without overflowing pedestals or baseline shifts.
- **F9: Coral Bloom Asset Sizing & Pedestals**:
  - 130 PNG icons load cleanly (HTTP status 200, naturalWidth > 0).
  - Badge icons: 28–40px; card icons: 36–64px; hero icons: >= 112px.
- **F10: Coordinated Page Transitions**:
  - Route navigation between views uses smooth fade/scale transitions without blank flashing or loss of scroll position.
- **F11: Scroll Reveal Optimization**:
  - Scroll observer applies `once: true`; elements stay in view once scrolled past without oscillating re-triggers.
  - No jarring blur filter transition (blur <= 0px or removed).
- **F12: State & Workflow Restraint**:
  - Data tables, `WeeklyTimeline`, financial ledgers, and Admin forms do not have excessive distracting 3D tilt or floating animations.
- **F13: Route-Level Code Splitting**:
  - Main bundle size reduction via dynamic imports / `React.lazy`.
- **F14: CSS Pruning**:
  - Legacy overrides and unused font declarations removed from production bundle.
- **F15: Prefers-Reduced-Motion Tiering**:
  - Under `prefers-reduced-motion: reduce`, transforms and transitions are disabled or softened (`transition-duration: 0.01ms` or `transform: none`).
- **F16: E2E Regression & Playwright Verification**:
  - Automated test suite runs cleanly across all required routes with zero console errors and zero horizontal overflow.

---

#### Tier 2: Boundary & Edge Case Testing
- **B1: Viewport Extreme Boundaries**:
  - Viewports tested:
    * Desktop Wide: `1440 × 900`
    * Tablet Portrait: `768 × 1024`
    * Mobile Compact: `390 × 844`
  - Condition: `document.documentElement.scrollWidth <= window.innerWidth` across all viewports.
- **B2: Asset Loading Resiliency**:
  - Intercept image requests: simulate 404 or verify all Coral Bloom paths resolve correctly.
  - Verify avatar fallbacks (initials, SVG placeholder) render without layout collapse.
- **B3: Zero-Data & Boundary States**:
  - Tutors with 0 reviews display "Chưa có đánh giá" without NaN rating calculations.
  - Long tutor names and descriptions properly truncate/clamp with ellipsis.
- **B4: Accessibility & Motion Preferences**:
  - Emulate `@media (prefers-reduced-motion: reduce)`: assert cards do not tilt or bob, transitions execute instantly without disorientation.

---

#### Tier 3: Cross-Feature Roles & Structural Compatibility
- **C1: Thematic Role Consistency**:
  - Public (`/`, `/about`, `/help`)
  - Learner (`/learner/search`, `/learner/dashboard`, `/learner/classes`)
  - Tutor (`/tutor/dashboard`, `/tutor/timetable`, `/tutor/income`)
  - Admin (`/admin/dashboard`, `/admin/finance`, `/admin/verification`)
  - Verify that while role-specific accent tags exist (e.g., student purple vs tutor coral), the foundational brand anchor (`--brand-primary`), canvas (`--surface-page`), and text hierarchy remain unified.
- **C2: Animation Ownership Handshake**:
  - Framer Motion `motion.article` maintains continuous control of `transform` while CSS manages specular reflections (`::before`), shadow elevation (`box-shadow`), and border highlights.
- **C3: Form & Interactive State Preservation**:
  - Navigating back and forth across routes does not discard form inputs or reset tab selections.

---

#### Tier 4: Real-World User Flows & End-to-End Scenarios
- **R1: Learner Discovery Flow**:
  - Reset demo state -> Navigate to `/learner/search` -> Filter by subject -> Hover tutor card -> Verify 3D lift & Coral Bloom badge -> Click "Xem hồ sơ" -> Verify profile opens cleanly.
- **R2: Tutor Schedule & Workspace Flow**:
  - Login as tutor (`giabao`) -> Open `/tutor/timetable` -> Verify 18 timeline slots -> Verify stable timetable interaction without erratic 3D transforms.
- **R3: Admin Governance Flow**:
  - Login as admin (`quantri_vien`) -> Open `/admin/verification` -> Inspect tutor verification badges -> Confirm verified tutors display emerald/teal badge while unverified/demo profiles display neutral slate badge.
- **R4: Responsive Navigation & Overflow Audit**:
  - Cycle through all key pages across desktop, tablet, and mobile viewports; assert `scrollWidth <= clientWidth` on every page.

---

## 3. Test Runner & Execution Commands

### Unit & Domain Test Suite (Node Test Runner)
```bash
# Execute all web unit, component, and domain tests
npm --prefix apps/web test
```

### Playwright E2E Suite
```bash
# Execute full E2E test suite (Headless)
npm --prefix apps/web run test:e2e

# Execute specifically the vNext Refinement specification
npx --prefix apps/web playwright test tests/e2e/vnext-refinement.spec.js

# Execute with UI mode for visual debugging
npx --prefix apps/web playwright test tests/e2e/vnext-refinement.spec.js --ui

# Execute across all responsive viewports
npx --prefix apps/web playwright test tests/e2e/vnext-refinement.spec.js --project=chromium
```

---

## 4. Expected Output Derivation Table

| Metric / Assertion | Authoritative Source | Expected Value | Variance / Tolerance |
|---|---|---|---|
| `--brand-primary` token | `PROJECT.md` § Interface Contracts | `#e0483a` or `rgb(224, 72, 58)` | Primary warm coral hex |
| Legacy indigo absence | `ORIGINAL_REQUEST.md` § 1 | Neither `#2563eb` nor `rgb(37, 99, 235)` on primary elements | Must resolve to coral token |
| "Hồ sơ minh họa" badge text | `TutorCard.jsx` / `PROJECT.md` | Neutral slate text (`#64748b` / `rgb(100, 116, 139)`) | Never green (`#047857`, `#059669`) |
| "Hồ sơ minh họa" badge icon | `ORIGINAL_REQUEST.md` § 2 | Does NOT render `certificate_verified` | Renders `tutor_profile` or neutral icon |
| 3D Card Hover Lift | `PROJECT.md` § Feature 6 | Lift between 6px and 12px (translateY <= -6px) | Stable, no jitter |
| Card Hover Float Keyframe | `PROJECT.md` § Feature 5 | `animation-name` != `tnm-card-hover-float` | Eliminated or disabled |
| Horizontal Scroll Overflow | `ORIGINAL_REQUEST.md` § 6 | `document.documentElement.scrollWidth <= window.innerWidth` | Tolerance: +1px for subpixel rendering |
| Coral Bloom Image Status | `ORIGINAL_REQUEST.md` § 3 | HTTP 200, `naturalWidth > 0`, `naturalHeight > 0` | Zero 404 responses |

---
