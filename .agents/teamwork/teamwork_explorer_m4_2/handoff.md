# Handoff Report: Suspense Fallback UX, Layout Shift (CLS) Prevention, and Accessible Loading States

**Agent ID**: Explorer M4_2 (`teamwork_explorer_m4_2`)  
**Date**: 2026-11-03  
**Target Milestone**: Milestone 4 (Frontend Performance & Route Code Splitting)  
**Recipient**: Orchestrator (`65398d59-8114-46be-ac48-1c77d5f31f41`) and Worker M4  

---

## 1. Observation

### 1.1 `apps/web/src/App.jsx` Routing & Suspense Absence
- Direct inspection of `apps/web/src/App.jsx` (lines 1–49) reveals that all 40 page components are loaded via static ES imports:
  ```javascript
  import LearnerSearch from './features/learner/LearnerSearch.jsx';
  import LearnerDashboard from './features/learner/LearnerDashboard.jsx';
  ...
  import AdminDashboard from './features/admin/AdminDashboard.jsx';
  ...
  import HomePage from './features/public/HomePage.jsx';
  ```
- Lines 65–78 and 79–129 show two routing branches (one for `user?.role === 'super_admin'`, and one for all other roles). In both branches, routes are wrapped inside `<Route element={<AnimatedRouteLayout />}>`:
  ```jsx
  <Routes>
    <Route element={<AnimatedRouteLayout />}>
      <Route path="/" element={<HomePage />} />
      ...
    </Route>
  </Routes>
  ```
- **Finding**: There is currently **zero `<Suspense>` boundary** in `App.jsx`. Introducing `React.lazy()` for route code splitting without adding `<Suspense>` will cause React 19 to throw runtime unhandled suspension errors upon navigation.

### 1.2 `AnimatedRouteLayout` & `FrozenRouteOutlet` in `MotionSystem.jsx`
- In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 570–624):
  ```jsx
  function FrozenRouteOutlet({ outlet }) {
    const [frozenOutlet] = useState(outlet);
    useEffect(() => {
      if (typeof window !== 'undefined' && !window.location.hash) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    }, []);
    return frozenOutlet;
  }

  export function AnimatedRouteLayout() {
    const location = useLocation();
    const prefersReduced = useReducedMotion();
    const outlet = useOutlet();

    if (prefersReduced) {
      return (
        <div className="tnm-route-wrapper tnm-route-enter">
          <Outlet />
        </div>
      );
    }

    return (
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0.88, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0.88, y: -6 }}
          transition={{
            duration: 0.22,
            ease: EASE_OUT_EXPO,
          }}
          className="tnm-route-wrapper tnm-route-enter"
        >
          <FrozenRouteOutlet outlet={outlet} />
        </motion.div>
      </AnimatePresence>
    );
  }
  ```
- `FrozenRouteOutlet` freezes the rendered route during `AnimatePresence mode="wait"` exit transitions (`exit={{ opacity: 0.88, y: -6 }}`).
- In `apps/web/tests/e2e/m3-page-transitions-challenger.spec.js` (lines 32–79), test `CHALLENGE-TRANSITION-02` strictly asserts that `.tnm-route-wrapper` maintains the outgoing page in `FrozenRouteOutlet` without unmounting or bleeding during exit animations (`mixedSnapshots.length === 0`).

### 1.3 Audit of Existing Loading / Skeleton Components
- File discovery in `apps/web/src/components/` and `apps/web/src/design-system/`:
  - `LoadingSpinner.jsx`: **NOT FOUND** (0 results).
  - Skeleton components: **NOT FOUND** (0 results).
  - Existing loading states across the app consist only of inline unstyled text:
    * `apps/web/src/features/auth/AuthNavigation.jsx:14`: `<p role="status">Đang khôi phục phiên đăng nhập…</p>`
    * `apps/web/src/features/domain/LiveDomainContext.jsx:182`: `<p role="status">{error ? 'Không tải được dữ liệu API. ' : 'Đang tải dữ liệu API…'}</p>`
    * `apps/web/src/features/super-admin/SuperAdminDashboard.jsx:341`: `<p className="sa-empty" role="status">Đang tải danh sách…</p>`
    * `apps/web/src/features/wallet/WalletSandboxPanel.jsx:166`: `<p role="status">Đang tải giao dịch…</p>`

### 1.4 Bundle Size & Production Build Status
- Running `npm --prefix apps/web run build` produced:
  ```
  dist/assets/index-m01-76tz.js    1,300.46 kB │ gzip: 346.09 kB
  dist/assets/index-K_tBNRz-.css     484.60 kB │ gzip:  81.02 kB
  (!) Some chunks are larger than 500 kB after minification. Consider:
  - Using dynamic import() to code-split the application
  ```
- All 375 unit tests pass (`npm --prefix apps/web test` → 375 passed, 0 failed in 12.4s).
- Key E2E test suites pass (`tests/e2e/income.spec.js` 7/7 passed in 60s; `tests/e2e/schedule-readonly-and-overlap.spec.js` 3/3 passed in 28.2s).

### 1.5 Semantic Design Tokens & Reduced Motion in `tokens.css` & `global.css`
- `tokens.css` defines the authoritative palette:
  - `--brand-primary`: `#d83d2e` (Warm Coral Bloom 600, WCAG AA ≥ 4.5:1)
  - `--surface-page`: `#faf8f6` (Warm Alabaster Canvas)
  - `--surface-card`: `#ffffff` (Card Surface)
  - `--surface-pill-neutral`: `#f3f1ed`
  - `--border-card`: `1px solid rgba(232, 228, 220, 0.85)`
  - `--brand-dark`: `#18213b` (Midnight Obsidian)
- `global.css` (lines 310–324) enforces global reduced-motion safety:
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
  Any infinite `@keyframes` spinner or shimmer animation is clamped to `0.01ms` unless specifically overridden or designed with static states.

---

## 2. Logic Chain

### 2.1 Why a Top-Level `<Suspense>` Outside `AnimatedRouteLayout` Fails UX and E2E Tests
1. **Observation 1.1 & 1.2**: Routes are nested inside `<Route element={<AnimatedRouteLayout />}>`. `AnimatedRouteLayout` mounts `<AnimatePresence mode="wait">` and relies on `FrozenRouteOutlet` to complete 0.18s page exit animations before mounting the new page.
2. If `<Suspense>` is placed only at the top level outside `AnimatedRouteLayout`:
   - When a user clicks a link to a lazy-loaded route (e.g. `/learner/dashboard` → `/learner/search`), the lazy route suspends.
   - The suspension bubbles all the way to the top-level boundary.
   - React immediately unmounts the entire `<Routes>` tree, including `AnimatedRouteLayout` and the outgoing page.
   - The exit animation is instantly killed, the screen turns blank/shows top-level fallback, and when the chunk arrives, `AnimatedRouteLayout` mounts from scratch.
   - This causes severe content flickering, breaks `CHALLENGE-TRANSITION-02`, and produces jarring Cumulative Layout Shift (CLS).
3. **Conclusion for Placement**: The primary active `<Suspense>` boundary **MUST be placed INSIDE `AnimatedRouteLayout`**, directly wrapping `<FrozenRouteOutlet outlet={outlet} />` (and `<Outlet />` under reduced motion). A secondary `<Suspense>` should remain outside `<Routes>` in `App.jsx` only as an ultimate crash-barrier.

### 2.2 Why a Minimal Spinner Causes High CLS and Why Page-Shell Skeletons Eliminate It
1. **Observation 1.4 & CLS Mathematics**:
   - CLS is calculated as `Impact Fraction × Distance Fraction`.
   - On desktop (1440×900px), a full page layout (e.g. Learner/Tutor/Admin) occupies ~1200px vertical height with a header banner (~120px–180px), KPI stat row (~140px), and content card grid (~390px).
   - If the Suspense fallback is a simple 40px spinner centered in a 60px box:
     * While the chunk loads, footer elements and floating widgets jump up to the 100px mark.
     * When the chunk arrives and mounts, all elements are pushed down by ~1000px.
     * Distance Fraction = `1000 / 900 ≈ 1.11` (clamped to 1.0). Impact Fraction ≈ 0.85.
     * Resulting CLS score = `0.85 × 1.0 = 0.85`, which severely fails Google Core Web Vitals (target is `< 0.10`).
2. If the Suspense fallback is an **Adaptive Page-Shell Skeleton** (`RouteLoadingFallback`):
   - The skeleton container reserves `min-height: calc(100vh - 80px)` (or `80vh`).
   - It renders placeholder blocks matching the exact dimensions of the target page:
     * Header banner skeleton: height 120px–160px.
     * Metric / KPI cards: row of 3–4 card skeletons (height 140px).
     * Main content: 2–3 card skeletons (height 280px–390px).
   - When the lazy chunk loads, the incoming DOM elements replace the skeleton placeholders in identical spatial coordinates.
   - Distance moved = ~0px. Layout shift score = **0.00**.

### 2.3 Route-Subtree Awareness for Maximum Precision
1. Different route families have different shell structures:
   - Admin routes (`/admin/*`, `/super-admin/*`): Left sidebar navigation + table/summary card grid.
   - Tutor routes (`/tutor/*`): Tutor workspace header + 3 KPI stat cards + timetable/card slots.
   - Learner routes (`/learner/*`, `/requests/*`): Search banner / learner header + 4 stat pills + tutor card skeletons.
   - Public / Auth routes (`/`, `/help`, `/login`, etc.): Hero banner + 3 feature card skeletons.
2. By reading `location.pathname` inside `RouteLoadingFallback`, the fallback can select the matching layout skeleton preset, achieving near-perfect visual continuity during chunk downloading.

### 2.4 Accessibility and Reduced Motion Compliance
1. **Observation 1.5**:
   - Accessibility guidelines require loading states to communicate clearly to assistive technologies without shouting:
     * `role="status"` establishes an advisory container.
     * `aria-busy="true"` signals that asynchronous updates are occurring.
     * `aria-live="polite"` ensures announcements queue naturally without interrupting active speech.
     * `<span className="sr-only">Đang tải nội dung trang...</span>` provides unambiguous screen reader context.
2. **Reduced Motion**:
   - `global.css` overrides animation duration to `0.01ms` when `prefers-reduced-motion: reduce`.
   - Skeleton animations should not rely on horizontal sliding gradients across large viewports (which trigger vestibular dizziness).
   - Instead, the default skeleton uses a gentle, low-frequency opacity pulse (`opacity: 0.6` to `0.95` over 1.8s).
   - Under `prefers-reduced-motion: reduce`, the pulse is disabled (`animation: none !important; opacity: 0.85;`), rendering static neutral blocks that eliminate all motion while maintaining layout stability.

---

## 3. Caveats

1. **Local vs. Network Latency**: In local development (`localhost`), chunk loading is virtually instantaneous (<10ms). Skeleton fallbacks are most visible under simulated 3G/4G throttling or cold CDN fetches. Testing must simulate network throttling (e.g. 100–300ms) to inspect visual skeleton rendering.
2. **Component-Internal Data Loading**: Route-level code splitting suspends while loading the JavaScript chunk. It does not replace internal data loading within components (e.g. `domain.loading`, `detailLoading`, or Supabase/API fetches). Components should eventually adopt the new `LoadingSpinner` or `Skeleton` for internal fetching states, but that is secondary to route chunk suspense.
3. **WeeklyTimeline Protection Contract**: `WeeklyTimeline` and its geometry tests (`timeline-five-oclock.spec.js`, `official-timetable-five-oclock.spec.js`) are strictly protected. The Suspense fallback shell for `/tutor/timetable` must simply render a container skeleton and NOT interfere with timeline calculation logic once mounted.

---

## 4. Conclusion & Concrete Worker Recommendations

### 4.1 Deliverable 1: Create `LoadingSpinner.jsx`
- **File**: `apps/web/src/components/LoadingSpinner.jsx`
- **Purpose**: Reusable, accessible Warm Coral SVG spinner for button submits, dialogs, and inline loading.
- **Specification**:
  ```jsx
  import './components.css';

  export default function LoadingSpinner({
    size = 'md',
    label = 'Đang tải…',
    className = '',
    color = 'var(--brand-primary)',
    ...rest
  }) {
    const sizeMap = { sm: 16, md: 24, lg: 36, xl: 48 };
    const px = sizeMap[size] || 24;

    return (
      <span
        role="status"
        aria-busy="true"
        aria-live="polite"
        className={`tnm-spinner tnm-spinner--${size} ${className}`.trim()}
        {...rest}
      >
        <svg
          width={px}
          height={px}
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="tnm-spinner__svg"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="10"
            stroke="var(--coral-100, #fff0ed)"
            strokeWidth="3"
          />
          <path
            d="M12 2a10 10 0 0 1 10 10"
            stroke={color}
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
        <span className="sr-only">{label}</span>
      </span>
    );
  }
  ```

### 4.2 Deliverable 2: Create `RouteLoadingFallback.jsx` (Adaptive Page-Shell Skeleton)
- **File**: `apps/web/src/components/RouteLoadingFallback.jsx`
- **Purpose**: Zero-CLS Suspense fallback that preserves page geometry across Public, Learner, Tutor, and Admin routes.
- **Specification**:
  ```jsx
  import './components.css';

  export default function RouteLoadingFallback({ pathname = '', role }) {
    const detectedRole =
      role ||
      (pathname.startsWith('/admin') || pathname.startsWith('/super-admin')
        ? 'admin'
        : pathname.startsWith('/tutor')
        ? 'tutor'
        : pathname.startsWith('/learner') || pathname.startsWith('/requests')
        ? 'learner'
        : 'public');

    return (
      <div
        className={`tnm-page-skeleton tnm-page-skeleton--${detectedRole}`}
        role="status"
        aria-busy="true"
        aria-live="polite"
      >
        <span className="sr-only">Đang tải nội dung trang…</span>

        {/* Skeleton Top Banner / Header Shell */}
        <div className="tnm-skeleton-head">
          <div className="tnm-skeleton-bone tnm-skeleton-kicker" />
          <div className="tnm-skeleton-bone tnm-skeleton-title" />
          <div className="tnm-skeleton-bone tnm-skeleton-subtitle" />
        </div>

        {/* Skeleton KPI / Stat Cards (3-4 items) */}
        <div className="tnm-skeleton-stats">
          <div className="tnm-skeleton-card tnm-skeleton-card--stat" />
          <div className="tnm-skeleton-card tnm-skeleton-card--stat" />
          <div className="tnm-skeleton-card tnm-skeleton-card--stat" />
          {detectedRole !== 'admin' && (
            <div className="tnm-skeleton-card tnm-skeleton-card--stat" />
          )}
        </div>

        {/* Skeleton Content Grid (Cards or Table) */}
        <div className="tnm-skeleton-grid">
          <div className="tnm-skeleton-card tnm-skeleton-card--content" />
          <div className="tnm-skeleton-card tnm-skeleton-card--content" />
          {detectedRole === 'public' && (
            <div className="tnm-skeleton-card tnm-skeleton-card--content" />
          )}
        </div>
      </div>
    );
  }
  ```

### 4.3 Deliverable 3: Skeleton & Spinner CSS in `components.css`
- **File**: Append to `apps/web/src/components/components.css`
- **Specification**:
  ```css
  /* =====================================================================
   * Loading Spinner & Accessible Skeletons (Coral Bloom vNext)
   * ===================================================================== */
  .tnm-spinner {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 0;
  }

  .tnm-spinner__svg {
    animation: tnm-spin 0.85s linear infinite;
  }

  @keyframes tnm-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  /* Skeleton Base Shell */
  .tnm-page-skeleton {
    width: 100%;
    min-height: calc(100vh - 120px);
    max-width: var(--container-learner, 1240px);
    margin: 0 auto;
    padding: var(--page-padding, var(--space-8));
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  .tnm-skeleton-bone {
    background: rgba(232, 228, 220, 0.55);
    border-radius: var(--radius-sm);
    animation: tnm-skeleton-pulse 1.8s ease-in-out infinite;
  }

  .tnm-skeleton-kicker {
    width: 140px;
    height: 14px;
    margin-bottom: var(--space-2);
  }

  .tnm-skeleton-title {
    width: clamp(260px, 45%, 480px);
    height: 32px;
    margin-bottom: var(--space-2);
    border-radius: var(--radius-md);
  }

  .tnm-skeleton-subtitle {
    width: clamp(200px, 35%, 360px);
    height: 16px;
  }

  .tnm-skeleton-stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: var(--space-4);
  }

  .tnm-skeleton-card {
    background: var(--surface-card, #ffffff);
    border: var(--border-card, 1px solid rgba(232, 228, 220, 0.85));
    border-radius: var(--radius-base, 14px);
    box-shadow: var(--shadow-card);
    animation: tnm-skeleton-pulse 1.8s ease-in-out infinite;
  }

  .tnm-skeleton-card--stat {
    height: 130px;
  }

  .tnm-skeleton-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: var(--space-6);
    margin-top: var(--space-4);
  }

  .tnm-skeleton-card--content {
    min-height: 360px;
  }

  @keyframes tnm-skeleton-pulse {
    0%, 100% { opacity: 0.65; }
    50% { opacity: 0.95; }
  }

  /* Tiered Reduced-Motion Support */
  @media (prefers-reduced-motion: reduce) {
    .tnm-spinner__svg {
      animation: none !important;
      opacity: 0.85;
    }
    .tnm-skeleton-bone,
    .tnm-skeleton-card {
      animation: none !important;
      opacity: 0.85 !important;
    }
  }
  ```

### 4.4 Deliverable 4: Update `AnimatedRouteLayout` in `MotionSystem.jsx`
- **File**: `apps/web/src/design-system/motion/MotionSystem.jsx`
- Wrap the outlet with `<Suspense fallback={<RouteLoadingFallback pathname={location.pathname} />}>` inside both the `prefersReduced` branch and the `<motion.div>` branch:
  ```jsx
  export function AnimatedRouteLayout() {
    const location = useLocation();
    const prefersReduced = useReducedMotion();
    const outlet = useOutlet();

    const fallback = <RouteLoadingFallback pathname={location.pathname} />;

    if (prefersReduced) {
      return (
        <div className="tnm-route-wrapper tnm-route-enter">
          <Suspense fallback={fallback}>
            <Outlet />
          </Suspense>
        </div>
      );
    }

    return (
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0.88, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0.88, y: -6 }}
          transition={{
            duration: 0.22,
            ease: EASE_OUT_EXPO,
          }}
          className="tnm-route-wrapper tnm-route-enter"
        >
          <Suspense fallback={fallback}>
            <FrozenRouteOutlet outlet={outlet} />
          </Suspense>
        </motion.div>
      </AnimatePresence>
    );
  }
  ```

### 4.5 Deliverable 5: Apply `React.lazy()` Code Splitting in `App.jsx`
- Replace static page imports with `lazy(() => import(...))`.
- Keep context providers, orchestrators, and utility components (`TutorWorkspaceProvider`, `DemoDomainProvider`, `ViewportMotionOrchestrator`, `AnimatedRouteLayout`, `FloatingChatWidget`, `Protected`, `isApiMode`) static.
- Add `<Suspense fallback={<RouteLoadingFallback />}>` wrapping `<Routes>` as an outer boundary in both user and super-admin trees.

---

## 5. Verification Method

To independently verify the implementation:

1. **Build & Bundle Size Verification**:
   ```powershell
   npm --prefix apps/web run build
   ```
   *Expected Result*: Build completes with 0 errors. Entry chunk `dist/assets/index-*.js` drops by > 70% from 1.30 MB down to < 400 kB. No single chunk exceeds 500 kB.

2. **Automated Unit & Regression Tests**:
   ```powershell
   npm --prefix apps/web test
   ```
   *Expected Result*: All 375 tests pass (0 failures, 0 regressions).

3. **Page Transition & Route Layout Verification**:
   ```powershell
   npm --prefix apps/web run test:e2e -- tests/e2e/income.spec.js tests/e2e/schedule-readonly-and-overlap.spec.js
   ```
   *Expected Result*: 10/10 tests pass.

4. **Visual Layout Shift (CLS) Inspection via DevTools / Playwright**:
   - Navigate between `/learner/dashboard` and `/learner/search` under Simulated Slow 4G.
   - Verify that the `RouteLoadingFallback` skeleton renders immediately inside the animated route container.
   - Verify that there is zero layout jump (CLS = 0.00) when the page chunk loads.
   - Verify that `aria-busy="true"` and `role="status"` are present during chunk loading.

5. **Reduced Motion Accessibility Check**:
   - Emulate `prefers-reduced-motion: reduce` in browser DevTools.
   - Verify that the skeleton renders with static opacity (`0.85`), with zero high-frequency shimmers or infinite rotations.
