# Handoff Report: Reviewer M3_2 — Milestone 3 Review: Data Workflows & Accessibility

**Agent Archetype**: Reviewer M3_2 ("Data Workflows & Accessibility Reviewer")  
**Roles**: Reviewer, Adversarial Critic  
**Working Directory**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_reviewer_m3_2`  
**Report Path**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_reviewer_m3_2\handoff.md`  
**Target Milestone**: Milestone 3 — Motion System & Page Transitions  
**Date**: 2026-11-02T22:26:00Z  
**Verdict**: **`REQUEST_CHANGES`**  
**Integrity Assessment**: **NO INTEGRITY VIOLATION DETECTED** (Implementation is genuine without dummy facade or hardcoded bypasses, but an unhandled architectural exit-animation race condition was uncovered).

---

## 1. Observation

### 1.1 Single Transform Ownership on Timetable KPI Cards (`timetable.css`)
- In `apps/web/src/features/tutor/timetable.css`:
  - Lines 16-25: `.timetable-kpi-card` transition was modified from `transition: transform 0.2s ..., box-shadow 0.2s ease;` to `transition: box-shadow 380ms cubic-bezier(0.22, 1, 0.36, 1), border-color 240ms ease;`.
  - Lines 27-32: `.timetable-kpi-card:hover` removed `transform: translateY(-2px);` entirely, leaving only `box-shadow` and `border-color` modifications.
  - In `apps/web/src/features/tutor/TutorTimetable.jsx`: Lines 78, 90, 102, 114 wrap each KPI card in `<Interactive3DCard maxTilt={4} liftPx={12} className="timetable-kpi-card">`.
  - Framer Motion's `<Interactive3DCard>` now possesses exclusive ownership of inline transforms (`rotateX`, `rotateY`, `y`, `scale`) without CSS `transform` collision.

### 1.2 Ambient Bobbing Suppression on Data-Dense Tables/Ledgers (`iconAnimations.css`)
- In `apps/web/src/design-system/iconAnimations.css`:
  - Lines 150-163 added:
    ```css
    .weekly-timeline .tnm-icon[data-motion] .tnm-icon__visual,
    .teaching-timetable .weekly-timeline-scroll .tnm-icon[data-motion] .tnm-icon__visual,
    .tutor-wallet-ledger .tnm-icon[data-motion] .tnm-icon__visual,
    .admin-table .tnm-icon[data-motion] .tnm-icon__visual,
    .data-table .tnm-icon[data-motion] .tnm-icon__visual,
    .income-table .tnm-icon[data-motion] .tnm-icon__visual,
    table .tnm-icon[data-motion] .tnm-icon__visual {
      animation: none !important;
    }
    ```
  - This neutralizes continuous `@keyframes tnm-ambient-bob` and `tnm-soft-float` on icons situated inside tables, schedules, and ledgers, preventing visual drift and alignment distraction during data scanning.

### 1.3 Instant Tab Switching in Tutor Wallet (`TutorWallet.jsx`)
- In `apps/web/src/features/tutor/TutorWallet.jsx`:
  - Lines 465-510: The transaction ledger was simplified to native `<ul className="tutor-wallet-ledger">` and `<li key={tx.id}>`, eliminating `<StaggerGroup>` and `<StaggerItem>` wrappers from individual ledger entries.
  - Switching between history tabs ("Tất cả", "Thù lao dạy", "Đền bù hủy lịch", "Rút tiền", "Nạp tiền") executes synchronously in React DOM reconciliation without stagger entrance delay.
  - Lines 570, 580, 588: Income summary cards use `<Interactive3DCard as="section" ...>`, retaining semantic `<section>` tags required by Playwright locators (`summary.locator('section').nth(1)`).

### 1.4 Tiered Reduced Motion Conformance (`tutor-stitch.css`, `learner-classes.css`)
- In `apps/web/src/features/tutor/tutor-stitch.css` (lines 1307-1319) and `apps/web/src/features/learner/learner-classes.css` (lines 231-242):
  - Replaced legacy destructive `transition: none !important; animation: none !important;` with:
    ```css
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
  - Preserves Tier 3 transitions (`background-color`, `border-color`, `box-shadow`, and focus ring outlines) while neutralizing vestibular Tier 1 motion (3D displacement, transforms, and endless keyframe loops).

### 1.5 Build & Test Suite Execution
1. **Production Build**:
   - `npm --prefix apps/web run build`: **PASS** (0 errors, 2508 modules transformed in 2.33s).
2. **Unit Tests**:
   - `npm --prefix apps/web test`: **PASS** (375 of 375 tests passed in 10.65s).
3. **E2E Timetable Suite**:
   - `npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js`: **PASS** (4 of 4 tests passed across 1440x850 and 390x760 viewports).
4. **E2E Income Suite**:
   - `npm --prefix apps/web run test:e2e -- income.spec.js`: **FAIL** (4 passed, 3 failed).
     * Test 1 (INCOME-COMP-003): PASS (11.6s)
     * Test 2 (Clicking chart point switches table and exists in timetable): FAIL
     * Test 3 (Keyboard month selection): PASS (5.8s)
     * Test 4 (Income route preserves auth redirect): FAIL
     * Test 5 (Empty state): PASS (3.4s)
     * Test 6 (Tied extrema): PASS (22.7s)
     * Test 7 (INCOME-001 Request snapshot in Income & Dashboard): FAIL
5. **E2E Auth Suite**:
   - `npm --prefix apps/web run test:e2e -- auth-regressions.spec.js`: **FAIL** (3 passed, 4 failed).
     * `AUTH-001 protected navigation keeps redirect through shared login and registration`: FAIL (`Received string: "http://127.0.0.1:5174/login"`, expected `/\/login\?redirect=/`).
     * `AUTH-002 /tutor/register`: FAIL.

---

## 2. Logic Chain

### 2.1 Root Cause Analysis: Auth Redirect Query Stripping
1. In `apps/web/src/App.jsx`, all application routes are wrapped in `<Route element={<AnimatedRouteLayout />}>`.
2. `AnimatedRouteLayout` implements `<AnimatePresence mode="wait" initial={false}>` with `<motion.div key={location.pathname} ...><FrozenRouteOutlet outlet={outlet} /></motion.div>`.
3. When an unauthenticated visitor accesses a protected route (e.g. `/tutor/income` or `/tutors/quoc-bao`):
   - The route mounts `<ProtectedRoute role="tutor">`.
   - `ProtectedRoute` sees `!authenticated`, evaluates `target = /tutor/income`, and renders `<Navigate to="/login?redirect=%2Ftutor%2Fincome" replace />`.
   - React Router replaces the browser URL with `/login?redirect=%2Ftutor%2Fincome`.
4. Because the router's `location.pathname` changed from `/tutor/income` to `/login`, `AnimatedRouteLayout` triggers `AnimatePresence`.
5. Under `mode="wait"`, `AnimatePresence` keeps the **exiting** `<motion.div key="/tutor/income">` mounted in the DOM for the duration of the exit transition (220ms).
6. Inside the exiting element tree, `<FrozenRouteOutlet>` continues to render `<ProtectedRoute>`.
7. Although `<FrozenRouteOutlet>` stored `useState(outlet)`, the React components inside `outlet` continue to subscribe to the global `LocationContext` via the `useLocation()` hook.
8. As a result, `<ProtectedRoute>` re-renders during the exit animation. At this instant, `useLocation().pathname` is now `'/login'` and `location.search` is `'?redirect=%2Ftutor%2Fincome'`.
9. `<ProtectedRoute>` sees `!authenticated` again. It calculates `target = location.pathname + location.search` = `'/login?redirect=%2Ftutor%2Fincome'`.
10. `authPath('/login', target)` executes `safeRedirect(target)`. In `authUtils.js:6`:
    ```javascript
    if (/^\/(login|register|tutor\/register)(?:[?#]|$)/.test(value)) return null;
    ```
    `safeRedirect` detects that the target begins with `/login`, considers it an illegal self-redirect, and returns `null`.
11. `authPath` therefore returns plain `'/login'`.
12. `<ProtectedRoute>` renders `<Navigate to="/login" replace />`.
13. React Router immediately executes this second navigation, **overwriting `http://127.0.0.1:5174/login?redirect=%2Ftutor%2Fincome` with `http://127.0.0.1:5174/login`**.
14. Both `income.spec.js` (line 96) and `auth-regressions.spec.js` (line 8) assert `await expect(page).toHaveURL(/\/login\?redirect=/);` and fail because the query parameter was stripped during the 220ms exit animation.
15. A parallel failure occurs in `TutorRegisterRedirect` (`App.jsx:54`), which similarly re-runs during unmount when the destination is already `/register`.

### 2.2 Root Cause Analysis: Timetable Block Semantic Element Conflict
1. In `income.spec.js:78` and `income.spec.js:131`:
   - `await expect(page.getByRole('button', { name: /IELTS Nguyễn Minh Anh.*2026-09-27/ })).toBeVisible();`
   - `await page.getByRole('button', { name: /Vật lý lớp 10.*Nguyễn Khánh Linh/ }).click();`
2. However, in `apps/web/src/features/scheduling/WeeklyTimeline.jsx:47`:
   - `const BlockContent = readOnly ? 'div' : 'button';`
3. And in `apps/web/src/features/tutor/TutorTimetable.jsx:202`:
   - `<WeeklyTimeline ... readOnly />`
4. Because `readOnly` is `true`, `WeeklyTimeline` renders lesson blocks as `<div className="weekly-timeline-block-content" aria-label="...">`, not `<button>`.
5. This behavior was intentionally introduced to satisfy `schedule-readonly-and-overlap.spec.js:17` (`expect(calendar.locator('.weekly-timeline-block-content button')).toHaveCount(0)`), but directly breaks the older `income.spec.js` tests which query the block by role `button`.

---

## 3. Caveats

1. **Scope of Fault**: The CSS and JSX work for data workflows (`timetable.css`, `TutorWallet.jsx`, `iconAnimations.css`, `tutor-stitch.css`, `learner-classes.css`) is completely correct, well-crafted, and introduces no regressions.
2. The primary regression (`?redirect=` query stripping) originates from the interaction between React Router v7's `<Navigate>` component and Framer Motion's `<AnimatePresence mode="wait">` in `AnimatedRouteLayout`.
3. The secondary regression (`income.spec.js` tests 2 and 7) is an existing contract contradiction between `schedule-readonly-and-overlap.spec.js` (enforcing 0 buttons on read-only timetable) and `income.spec.js` (expecting buttons for lesson cards).

---

## 4. Conclusion & Recommended Fixes

### Verdict: `REQUEST_CHANGES`

The work cannot be approved in its current state because it introduces a regression breaking all unauthenticated protected route redirections across the application.

### Required Remediation (for Orchestrator / Worker):

#### Fix 1: Guard `<ProtectedRoute>` and `<TutorRegisterRedirect>` against unmount re-navigation
In `apps/web/src/features/auth/AuthNavigation.jsx:15`:
```javascript
export function ProtectedRoute({ children, role }) {
  const { user, authenticated, loading } = useDemoAuth();
  const location = useLocation();
  if (loading) return <p role="status">Đang khôi phục phiên đăng nhập…</p>;
  if (!authenticated) {
    // If router has already transitioned to /login or /register, do not trigger a second navigate during unmount/exit animation
    if (location.pathname.startsWith('/login') || location.pathname.startsWith('/register')) return null;
    const target = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={authPath('/login', target)} replace state={{ from: target }} />;
  }
  if (user.appealOnly) return <Navigate to="/appeals" replace />;
  if (role && user.role !== role) return <Navigate to={defaultDestination(user.role)} replace />;
  return children;
}
```

In `apps/web/src/App.jsx:54`:
```javascript
function TutorRegisterRedirect() {
  const location = useLocation();
  if (location.pathname.startsWith('/register')) return null;
  const searchParams = new URLSearchParams(location.search);
  searchParams.set('role', 'tutor');
  return <Navigate to={`/register?${searchParams.toString()}`} replace />;
}
```

#### Fix 2: Harmonize Timetable Block Interaction in `income.spec.js`
In `TutorTimetable.jsx`, pass `onBlockClick={setSelectedLesson}` to `<WeeklyTimeline>` and render `BlockContent` as an accessible interactive element or update `income.spec.js` to match the official read-only timetable specification.

---

## 5. Verification Method

To independently reproduce and verify these findings:

```powershell
# 1. Verify build and unit test suite
npm --prefix apps/web run build
npm --prefix apps/web test

# 2. Verify timetable official geometry
npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js

# 3. Reproduce the auth redirect stripping regression
npm --prefix apps/web run test:e2e -- income.spec.js -g "Income route preserves auth redirect"
npm --prefix apps/web run test:e2e -- auth-regressions.spec.js -g "AUTH-001"
```
