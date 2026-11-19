# Handoff Report: Data Workflows Motion Restraint & Reduced Motion Compliance

**Explorer**: M3_3 (Data Workflows Accessibility Explorer)  
**Date**: 2026-11-02T21:30:00Z  
**Target Milestone**: Milestone 3 — Motion & Page Transitions (Restraint in Data-Dense Views & WCAG Compliance)  
**Recipient**: Worker M3_1 / Orchestrator  

---

## 1. Observation

### 1.1 WeeklyTimeline & Timetable Views (`apps/web/src/features/tutor/TutorTimetable.jsx`, `apps/web/src/features/scheduling/WeeklyTimeline.jsx`)
- **Container markup & parent section**:
  In `apps/web/src/features/tutor/TutorTimetable.jsx:74`:
  ```jsx
  <section className="teaching-timetable" aria-label="Thời khóa biểu giảng dạy chính thức">
  ```
  The weekly timetable is mounted on line 197 inside this `<section>`:
  ```jsx
  <WeeklyTimeline
    dates={dates}
    blocks={blocks}
    showLeadInHour
    editable={false}
    readOnly
    label="Lịch dạy chính thức của gia sư"
  />
  ```
- **Framer Motion vs CSS hover conflict**:
  In `TutorTimetable.jsx:78, 90, 102, 114`, each timetable summary card uses `<Interactive3DCard maxTilt={4} liftPx={12} className="timetable-kpi-card">`.
  Concurrently, `apps/web/src/features/tutor/timetable.css:30-34` declares:
  ```css
  .timetable-kpi-card:hover {
    transform: translateY(-8px) scale(1.018);
    box-shadow: 0 20px 42px -10px rgba(53, 37, 205, 0.18), 0 0 0 1.5px rgba(99, 102, 241, 0.32);
    border-color: rgba(99, 102, 241, 0.45);
  }
  ```
  This creates dual transform ownership: CSS `:hover` attempts to translate `-8px` and scale `1.018`, while Framer Motion's spring values (`rotateX, rotateY, y, scale`) write inline styles, causing stutter on pointer enter/leave.
- **Continuous ambient bobbing in data headers**:
  In `TutorTimetable.jsx:92`: `<TNMIcon name="lesson_in_progress" size={68} animated motion="float" />` triggers `tnm-soft-float 2.8s ease-in-out infinite alternate` in `iconAnimations.css:130`.
  In `TutorTimetable.jsx:209`: `<TNMIcon name="empty_timetable" size={68} animated motion="float" />` also runs an infinite float loop.
- **Unprotected container section from scroll-reveal**:
  In `apps/web/src/design-system/motion/MotionSystem.jsx:378`, `REVEAL_SELECTORS` includes `'main section'`.
  In `MotionSystem.jsx:434`, `isExcludedFromMotion` only checks `el.closest('.weekly-timeline')`.
  Because `.weekly-timeline` is a child, the parent `<section className="teaching-timetable">` evaluates `isExcludedFromMotion` as `false`, receives `data-scroll-reveal="ready"`, and is subjected to `translate3d(0, 12px, 0)` and opacity fade upon scroll in `motion-3d.css:90-93`.
- **Pixel-level geometry fragility**:
  In `apps/web/tests/e2e/timetable-regressions.spec.js:54-61`:
  ```js
  const box600 = await page.locator('.weekly-timeline-axis-main span').first().boundingBox();
  const boxBtn = await page.locator('.weekly-timeline-axis-main button').first().boundingBox();
  const box605 = await page.locator('.weekly-timeline-minor-label').first().boundingBox();
  expect(box600.x + box600.width).toBeLessThan(boxBtn.x + 5);
  expect(box605.y - (boxBtn.y + boxBtn.height)).toBeGreaterThanOrEqual(0);
  ```
  Any transform applied to `.weekly-timeline` or its parent alters `getBoundingClientRect()`, causing regression test failure.
- **Missing reduced motion in timetable**:
  `apps/web/src/features/scheduling/weekly-timeline.css` contains zero `@media (prefers-reduced-motion: reduce)` rules.

### 1.2 Data Tables & Financial Ledgers (`TutorWallet.jsx`, `LearnerWallet.jsx`, `FinanceDisputesPanel.jsx`)
- **Class selector mismatch**:
  In `apps/web/src/features/tutor/TutorWallet.jsx:290`:
  The outer container is `<div className="tutor-wallet-stitch">`.
  There is NO element with class `tutor-wallet` in the entire file or anywhere in JSX.
  However, in `apps/web/src/design-system/motion/motion-3d.css:330-333`:
  ```css
  .tutor-wallet [data-3d-surface="true"]:not(.stitch-wallet-chart),
  .tutor-wallet [data-3d-surface="true"]:not(.stitch-wallet-chart):hover,
  .tutor-wallet .interactive-3d-card,
  .tutor-wallet .interactive-3d-card.is-3d-hovered {
    transform: none !important;
    transition: none !important;
  }
  ```
  And in `MotionSystem.jsx:238` & `MotionSystem.jsx:437`:
  `cardRef.current.closest('..., .tutor-wallet, ...')`
  `el.closest('.tutor-wallet')`
  Because the class is `.tutor-wallet-stitch`, these exclusion rules NEVER match!
- **Continuous icon bobbing on balance cards**:
  In `TutorWallet.jsx:307`: `<TNMIcon name="earnings_wallet" size={68} animated motion="float" />` (continuous 2.8s float).
  In `TutorWallet.jsx:351`: `<TNMIcon name="escrow_held" size={68} animated motion="pulse" />` (continuous 3.2s bob).
- **Excessive stagger on financial transaction history**:
  In `TutorWallet.jsx:465-470`:
  ```jsx
  <StaggerGroup as="ul" className="tutor-wallet-ledger">
    {filteredLedger.map((tx) => (
      <StaggerItem as="li" key={tx.id}>
  ```
  Every time a user switches between tabs ("Tất cả", "Thù lao dạy", "Đền bù hủy lịch", "Rút tiền", "Nạp tiền"), all transaction items undergo a delayed vertical entrance animation (`opacity: 0.12, y: 10 -> opacity: 1, y: 0`), introducing visual latency when reviewing account ledger rows.
- **Finance Disputes Panel**:
  In `apps/web/src/features/admin/FinanceDisputesPanel.jsx:61, 91`:
  `<section className="admin-section finance-disputes-panel">`
  `<article key={d.id} className="finance-dispute-card">`
  Neither `.finance-disputes-panel` nor `.finance-dispute-card` is included in `MotionSystem.jsx`'s `isExcludedFromMotion` check.

### 1.3 Admin Workflows & Forms (`admin.css`, `AdminPages`, `AdminSlideOver`)
- **Missing class names in exclusion selectors**:
  In `MotionSystem.jsx:238`, `MotionSystem.jsx:440-445`, and `motion-3d.css:337-341`, the exclusion list targets:
  `.admin-appeals`, `.admin-issues`, `.admin-reviews`, `.admin-identity`, `.admin-logs`.
  Comparing against the actual component JSX:
  * `AdminAppealsPage.jsx:149, 151`: Container is `<section className="admin-section admin-table-section">`, table is `<table className="admin-table admin-table--appeals">`. Class `.admin-appeals` does not exist on the page.
  * `AdminIdentityReviewPage.jsx:77`: Container is `<section className="admin-section identity-review">`. Class `.admin-identity` does not exist anywhere in JSX.
  * `AdminLogsPage.jsx:101, 102`: Container is `<div className="admin-table-container admin-table-scroll">`, table is `<table className="admin-table admin-table--logs">`. Class `.admin-logs` does not exist in JSX.
  * `AdminReviewsPage.jsx:136, 138`: Container is `<div className="admin-section admin-table-section">`, table is `<table className="admin-table admin-table--reviews">`. Class `.admin-reviews` does not exist in JSX.
  * `AdminIssuesPage.jsx:200, 202`: Container is `<div className="admin-section admin-table-section">`, table is `<table className="admin-table admin-table--issues">`. Class `.admin-issues` does not exist on the page (it only exists on a dashboard sub-section).
- **Parent `<section>` scroll-reveal leakage**:
  Because `el.closest('table')` only checks ancestors of `el`, it protects elements *inside* `<table>`, but does NOT protect `<section className="admin-section admin-table-section">`. Thus, `scanDOM()` attaches `data-scroll-reveal="ready"` to the section containing the admin table, causing the table container to shift vertically by 12px on scroll.
- **AdminSlideOver**:
  `AdminSlideOver.jsx:21` has `role="dialog"`. In `MotionSystem.jsx:435`, `el.closest('[role="dialog"]')` correctly excludes slide-over interiors.
  In `admin.css:446`, `.admin-slideover__panel` has `animation: adminSlideInRight 280ms cubic-bezier(0.16, 1, 0.3, 1) forwards;`, which is properly neutralized under `prefers-reduced-motion` in `admin.css:1315`.

### 1.4 Global Accessibility & `@media (prefers-reduced-motion: reduce)`
- **Global safety net**:
  In `apps/web/src/styles/global.css:314-319`:
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
      scroll-behavior: auto !important;
    }
  }
  ```
  This safely speeds up animations without breaking JavaScript listeners waiting for `transitionend`.
- **Harmful over-correction kill switches in role stylesheets**:
  * In `apps/web/src/features/tutor/tutor-stitch.css:1307`:
    ```css
    @media (prefers-reduced-motion: reduce) {
      .tutor-stitch *, .tutor-stitch *::before, .tutor-stitch *::after {
        animation: none !important;
        transition: none !important;
        scroll-behavior: auto !important;
      }
    }
    ```
  * In `apps/web/src/features/learner/learner-classes.css:230`:
    ```css
    @media (prefers-reduced-motion: reduce) {
      .learner-class-page *, .learner-class-page *::before {
        scroll-behavior: auto;
        transition: none !important;
        animation: none !important;
      }
    }
    ```
  Setting `transition: none !important` indiscriminately wipes out Tier 3 transitions: button background-color hover states, focus rings, and status badges.
- **Programmatic compliance in `MotionSystem.jsx`**:
  `MotionSystem.jsx` has well-implemented hooks for `useReducedMotion()`:
  * `ScrollReveal:55-62`: Returns `<StaticTag>` immediately without Framer Motion animation.
  * `StaggerGroup:131-138` & `StaggerItem:173-180`: Return `<StaticTag>` without variants or stagger delays.
  * `Interactive3DCard:255, 299`: If `prefersReduced`, disables motion springs, pointer tilt, and glare element.
  * `ViewportMotionOrchestrator:426`: Immediately returns `undefined`, binding zero listeners.
  * `AnimatedRouteLayout:575`: Renders a static route wrapper without enter/exit translations.
- **Icon animations**:
  In `iconAnimations.css:202-214`: `@media (prefers-reduced-motion: reduce)` cleanly halts all ambient bobbing, floating, and pulse keyframe animations.

---

## 2. Logic Chain

1. **Premise 1**: The user specification (ORIGINAL_REQUEST §4 & §5) and project master contract (PROJECT.md Feature 12) strictly mandate:
   - "Restrain decorative animations in `WeeklyTimeline`, data tables, financial ledger, and Admin workflows."
   - "Give Framer Motion sole transform ownership on `Interactive3DCard`."
   - "Strict accessibility compliance with `prefers-reduced-motion` without breaking layout or essential cues."
2. **Step 2 (WeeklyTimeline)**:
   - In `TutorTimetable.jsx`, the parent is `<section className="teaching-timetable">`.
   - Because `isExcludedFromMotion` in `MotionSystem.jsx:434` only tests `.weekly-timeline` (the child element), the parent section matches `REVEAL_SELECTORS` (`main section`).
   - This subjects the whole timetable container to scroll-reveal vertical displacement (`translate3d(0, 12px, 0)`), which risks breaking the pixel-exact bounding box assertions in `timetable-regressions.spec.js`.
   - Therefore, `teaching-timetable`, `weekly-timeline-scroll`, and `.weekly-timeline` must be explicitly added to `isExcludedFromMotion` and have `transform: none !important; transition: none !important;` in `motion-3d.css`.
3. **Step 3 (Dual Transform Conflict)**:
   - In `timetable.css:30-34`, `.timetable-kpi-card:hover` declares `transform: translateY(-8px) scale(1.018);`.
   - The JSX at `TutorTimetable.jsx:78` wraps these exact cards in `<Interactive3DCard>`, which applies Framer Motion spring transforms.
   - Dual transform causes jitter. Therefore, CSS `transform` on `.timetable-kpi-card:hover` must be removed from `timetable.css`, allowing Framer Motion to be the sole transform owner.
4. **Step 4 (Selector Mismatch & Data Tables)**:
   - In `TutorWallet.jsx:290`, the class is `tutor-wallet-stitch`, not `tutor-wallet`.
   - In Admin pages, classes like `admin-identity`, `admin-appeals`, and `admin-logs` do not exist; the actual classes are `identity-review`, `admin-table-section`, and `admin-table--*`.
   - Consequently, the existing exclusion rules in `MotionSystem.jsx` and `motion-3d.css` are dead code and do not protect these components.
   - Updating `isExcludedFromMotion` and `motion-3d.css` with the actual DOM classes (`.tutor-wallet-stitch`, `.identity-review`, `.admin-table-section`, `.finance-disputes-panel`, `.wallet-table-wrap`) restores complete restraint.
5. **Step 5 (Continuous Floating & Stagger)**:
   - Financial ledger rows in `TutorWallet.jsx:465` do not benefit from a 0.05s delayed vertical slide on every tab switch. Removing `StaggerGroup`/`StaggerItem` around `tutor-wallet-ledger` makes ledger navigation instant and stable.
   - Ambient floating icons in timetable KPI cards (`lesson_in_progress`, `empty_timetable`) and wallet balance cards (`earnings_wallet`, `escrow_held`) should be subdued or made static on data screens via CSS rules targeting `.teaching-timetable`, `.tutor-wallet-ledger`, and `.admin-table`.
6. **Step 6 (Tiered Reduced Motion)**:
   - `tutor-stitch.css:1307` and `learner-classes.css:230` setting `* { transition: none !important; }` violates the WCAG / accessible-animation tiering principle by destroying button hover states and focus outlines.
   - Replacing blanket `*` resets with targeted Tier 1 resets (removing `transform`, `animation`) allows Tier 3 transitions (`background-color`, `border-color`, `box-shadow`) to persist smoothly.

---

## 3. Caveats

1. **Non-destructive KPI Motion**:
   The top 3 summary cards in `TutorWallet` (Available Balance, Escrow, Settled Earnings) and the 4 timetable KPI cards in `TutorTimetable` feature Coral Bloom illustrations. Restraining motion on the *data ledger / timetable grid* does NOT require removing 3D tilt from these summary cards; however, the dual CSS hover conflict in `timetable.css` must be resolved, and continuous looping bobs should be paused or removed.
2. **View Transitions API vs Framer Motion**:
   As discovered by Explorer M3_1, native `::view-transition` CSS rules in `motion-3d.css` do not activate in React Router's `<BrowserRouter>` without manual interception. The Framer Motion `FrozenRouteOutlet` pattern is the primary mechanism for page transitions.
3. **No source changes executed**:
   As an explorer, this investigation is 100% read-only. All changes below are proposed specifications for Worker M3_1.

---

## 4. Conclusion & Recommended Action Plan

### Target 1: `apps/web/src/design-system/motion/MotionSystem.jsx`
Update `isExcludedFromMotion` (lines 431-452) and `Interactive3DCard` restraint check (lines 235-243) to include actual JSX class names:

```js
// MotionSystem.jsx — Line 235-243
const isRestrainedTarget = Boolean(
  cardRef.current.closest(
    '.weekly-timeline, .teaching-timetable, .weekly-timeline-scroll, ' +
    '.tutor-wallet-stitch, .tutor-wallet, .tutor-wallet-ledger, .wallet-ledger-section, .wallet-table-wrap, ' +
    '.admin-table, .admin-table-section, .identity-review, .finance-disputes-panel, ' +
    '.admin-appeals, .admin-issues, .admin-reviews, .admin-identity, .admin-logs, ' +
    'table, .data-table, .income-table, .sa-table'
  )
);
if (isRestrainedTarget) setIsRestrained(true);
```

```js
// MotionSystem.jsx — Line 431-452
const isExcludedFromMotion = (el) => {
  if (!el || !(el instanceof HTMLElement)) return true;
  return Boolean(
    el.closest('.weekly-timeline') ||
    el.closest('.teaching-timetable') ||
    el.closest('.weekly-timeline-scroll') ||
    el.closest('[role="dialog"]') ||
    el.closest('.admin-slideover') ||
    el.closest('.learner-schedule-modal') ||
    el.closest('.tutor-wallet-stitch') ||
    el.closest('.tutor-wallet') ||
    el.closest('.tutor-wallet-ledger') ||
    el.closest('.wallet-ledger-section') ||
    el.closest('.wallet-table-wrap') ||
    el.closest('.stitch-wallet-table') ||
    el.closest('.admin-table') ||
    el.closest('.admin-table-section') ||
    el.closest('.identity-review') ||
    el.closest('.finance-disputes-panel') ||
    el.closest('.admin-appeals') ||
    el.closest('.admin-issues') ||
    el.closest('.admin-reviews') ||
    el.closest('.admin-identity') ||
    el.closest('.admin-logs') ||
    el.closest('table') ||
    el.closest('.data-table') ||
    el.closest('.income-table') ||
    el.closest('.sa-table')
  );
};
```

### Target 2: `apps/web/src/design-system/motion/motion-3d.css`
Update Section 6 (lines 324-358) to include the correct DOM classes:

```css
/* =====================================================================
 * 6. Motion Restraint on Core Business Views (WeeklyTimeline, Ledgers, Tables, Moderation)
 * ===================================================================== */
.weekly-timeline [data-3d-surface="true"],
.weekly-timeline [data-3d-surface="true"]:hover,
.weekly-timeline .interactive-3d-card,
.weekly-timeline .interactive-3d-card.is-3d-hovered,
.teaching-timetable .weekly-timeline-scroll,
.teaching-timetable [data-scroll-reveal="ready"],
.tutor-wallet-stitch .tutor-wallet-ledger,
.tutor-wallet-stitch .tutor-wallet-ledger [data-3d-surface="true"],
.admin-table-section [data-scroll-reveal="ready"],
.admin-table [data-3d-surface="true"],
.admin-table [data-3d-surface="true"]:hover,
.admin-table .interactive-3d-card,
.identity-review [data-3d-surface="true"],
.finance-disputes-panel [data-3d-surface="true"],
.is-motion-restrained {
  transform: none !important;
  transition: none !important;
}

.weekly-timeline [data-3d-surface="true"]::before,
.weekly-timeline .interactive-3d-card::before,
.weekly-timeline .interactive-3d-card__glare,
.tutor-wallet-stitch .tutor-wallet-ledger::before,
.admin-table [data-3d-surface="true"]::before,
.admin-table .interactive-3d-card::before,
.is-motion-restrained::before,
.is-motion-restrained .interactive-3d-card__glare {
  display: none !important;
}
```

### Target 3: `apps/web/src/features/tutor/timetable.css`
Remove the competing CSS `:hover` `transform` on `.timetable-kpi-card:hover` (lines 30-34):

```css
/* Before: */
.timetable-kpi-card:hover {
  transform: translateY(-8px) scale(1.018);
  box-shadow: 0 20px 42px -10px rgba(53, 37, 205, 0.18), 0 0 0 1.5px rgba(99, 102, 241, 0.32);
  border-color: rgba(99, 102, 241, 0.45);
}

/* After (Framer Motion Interactive3DCard owns transform; CSS owns shadow and border): */
.timetable-kpi-card:hover {
  box-shadow: 0 20px 42px -10px rgba(53, 37, 205, 0.18), 0 0 0 1.5px rgba(99, 102, 241, 0.32);
  border-color: rgba(99, 102, 241, 0.45);
}
```

### Target 4: `apps/web/src/design-system/iconAnimations.css`
Add a data-dense workflow restraint rule so icons inside tables, ledgers, and timetable views don't continuously bob:

```css
/* Restrain continuous floating/bobbing icons in data-dense workflows */
.weekly-timeline .tnm-icon[data-motion] .tnm-icon__visual,
.teaching-timetable .weekly-timeline-scroll .tnm-icon[data-motion] .tnm-icon__visual,
.tutor-wallet-ledger .tnm-icon[data-motion] .tnm-icon__visual,
.admin-table .tnm-icon[data-motion] .tnm-icon__visual,
.data-table .tnm-icon[data-motion] .tnm-icon__visual,
table .tnm-icon[data-motion] .tnm-icon__visual {
  animation: none !important;
}
```

### Target 5: `apps/web/src/features/tutor/TutorWallet.jsx`
Simplify transaction ledger rendering (lines 465-470): remove `StaggerGroup` and `StaggerItem` wrapper from `filteredLedger.map()`, rendering standard `<ul className="tutor-wallet-ledger">` with `<li key={tx.id}>` to eliminate layout latency and visual stagger when switching filter tabs.

### Target 6: `tutor-stitch.css` and `learner-classes.css`
Replace destructive `* { transition: none !important; }` with tiered reduced motion:

```css
/* tutor-stitch.css — Line 1306-1308 */
@media (prefers-reduced-motion: reduce) {
  .tutor-stitch *, .tutor-stitch *::before, .tutor-stitch *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
  .tutor-stitch [data-3d-surface="true"],
  .tutor-stitch .interactive-3d-card,
  .tutor-stitch .tutor-stitch-card:hover,
  .tutor-stitch .tutor-stitch-kpi-card:hover {
    transform: none !important;
  }
}
```

---

## 5. Verification Method

To independently verify these conclusions and validate the Worker's implementation:

1. **Verify Timetable Geometry & Regressions**:
   Run the timetable Playwright E2E suites:
   ```powershell
   npx playwright test tests/e2e/official-timetable-five-oclock.spec.js tests/e2e/timetable-regressions.spec.js tests/e2e/motion-3d-verification.spec.js
   ```
   *Expectation*: All 18 plus buttons on the time axis (06:00 to 23:00) render with valid bounding boxes, expand/collapse works without overlap, and zero horizontal overflow occurs.
2. **Verify Financial Ledger & Income Contracts**:
   Run the income and wallet E2E specifications:
   ```powershell
   npx playwright test tests/e2e/income.spec.js tests/e2e/learner-wallet-completion.spec.js
   ```
   *Expectation*: Month switching, 3-section summary querying, and tabular rows render with zero animation delays.
3. **Verify Reduced Motion Simulation in Browser**:
   Run Playwright with `reducedMotion: 'reduce'`:
   ```powershell
   npx playwright test tests/e2e/motion-3d-verification.spec.js --project=chromium
   ```
   Check that `Interactive3DCard` computed style `transform` remains `none` and no continuous keyframe bobbing occurs on Coral Bloom icons.
4. **Invalidation Conditions**:
   - If `.weekly-timeline` or `.weekly-timeline-axis-main` has any active CSS `transform` during scroll.
   - If switching tabs in `TutorWallet` causes staggered transaction row shifts.
   - If buttons lose hover color transitions when `prefers-reduced-motion: reduce` is enabled.
