# Handoff Report — Survey Explorer 3: Motion, Page Transitions, Animation Conflicts & Frontend Performance

## 1. Observation

### 1.1 Page Routing & Transition Implementation
- **Static Monolithic Route Tree**: In `apps/web/src/App.jsx` (lines 1–51), all 54 routes and their respective page components are statically imported at the module root (`LearnerSearch`, `LearnerDashboard`, `TutorDashboard`, `AdminDashboard`, `SuperAdminDashboard`, `MessagesPage`, etc.).
- **Imperative Reflow on Route Change**: In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 386–394):
  ```javascript
  const mainNodes = document.querySelectorAll('main, .public-page, .learner-stitch, .tutor-workspace, .admin-shell');
  mainNodes.forEach((node) => {
    node.classList.remove('tnm-route-enter');
    // Force reflow for smooth route transition replay
    void node.offsetWidth;
    node.classList.add('tnm-route-enter');
  });
  ```
  `ViewportMotionOrchestrator` triggers synchronous layout recalculations (`void node.offsetWidth`) on entire layout roots every time `location.pathname` changes.
- **Entry-Only Fade Keyframe**: In `apps/web/src/design-system/motion/motion-3d.css` (lines 23–34):
  ```css
  .tnm-route-enter {
    animation: tnm-page-transition-in 380ms var(--motion-ease-out-expo);
  }
  @keyframes tnm-page-transition-in {
    0% { opacity: 0.72; }
    100% { opacity: 1; }
  }
  ```
  There is zero exit transition: the outgoing route immediately unmounts in 0ms, followed by an opacity pulse from `0.72` to `1.0`.
- **Missing Global Scroll Restoration**: Neither `ScrollRestoration` from `react-router-dom` nor a coordinated window scroll handler is mounted globally in `App.jsx`. Only scattered pages (`AuthFrame.jsx:14`, `LearnerDashboard.jsx:59`) call manual `window.scrollTo`.

---

### 1.2 Animation Conflicts: `Interactive3DCard` vs CSS `transform: ... !important` and Keyframe Floating
Three competing animation systems currently collide on the same card elements (notably `TutorCard`, `PublicTutorCard`, `tutor-stitch-card`, and class cards):

1. **Framer Motion Engine in `Interactive3DCard`**:
   - In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 199–293):
     `Interactive3DCard` creates 4 motion values with spring physics: `rotateX`, `rotateY`, `y`, `scale`.
     On `pointermove`, it calculates normalized coordinates and updates `rawRotateX.set(...)`, `rawRotateY.set(...)`.
     It applies continuous inline styles: `style={{ rotateX, rotateY, y, scale, transformPerspective: 1100, ...style }}`.
2. **Vanilla DOM Orchestrator in `ViewportMotionOrchestrator`**:
   - In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 437–473, 497–502):
     Scans `CARD_SELECTORS` (which includes `.tutor-card`, `.class-card`, `.feature-card`, `.dashboard-card`, etc.), adds `data-3d-surface="true"`, binds vanilla `pointermove`, `pointerenter`, `pointerleave` listeners, and sets CSS variables `--card-rx`, `--card-ry`, `--glare-x`, `--glare-y` and attribute `data-3d-hover="true"`.
3. **CSS Transform Overrides & Keyframe Loops**:
   - In `apps/web/src/design-system/motion/motion-3d.css`:
     - Line 76: `.interactive-3d-card, [data-3d-surface="true"]` has `transition: transform 440ms var(--motion-spring-return)`. This introduces an artificial 440ms lag/rubber-banding into Framer Motion's continuous 60fps spring stream.
     - Lines 112–116:
       ```css
       [data-3d-surface="true"]:hover,
       [data-3d-surface="true"][data-3d-hover="true"] {
         transform: perspective(1100px) translate3d(0, -15px, 16px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.022) !important;
         animation: tnm-card-hover-float 2.6s ease-in-out infinite alternate;
       }
       ```
       Because `TutorCard` renders `<Interactive3DCard data-3d-surface="true" className="tutor-card">`, the CSS `transform: ... !important` directly stomps over Framer Motion's inline spring transforms.
       Furthermore, the keyframe animation `tnm-card-hover-float` (lines 193–200) forces a continuous CSS hover oscillation on `transform`, directly fighting mouse movement.
     - Line 121: `.admin-summary [data-3d-surface="true"]:hover` also declares `transform: ... !important`.
   - In `apps/web/src/features/tutor/tutor-profile-stitch.css` (line 339):
     ```css
     .tutor-stitch .tutor-stitch-card.flow-row:hover,
     .tutor-stitch .tutor-stitch-card[data-3d-surface="true"]:hover {
       transform: perspective(1100px) translate3d(0, -12px, 14px) scale(1.012) !important;
       box-shadow: 0 24px 48px -12px rgba(49, 46, 129, 0.18), 0 0 0 1.5px rgba(99, 102, 241, 0.32) !important;
     }
     ```
   - In `apps/web/src/features/tutor/TutorCredentialsPanel.css` (line 44):
     ```css
     .tutor-credentials-doc-card:hover {
       transform: perspective(1100px) translate3d(0, -12px, 14px) scale(1.012) !important;
     }
     ```
   - In `apps/web/src/features/tutor/class-search.css` (lines 283–293):
     ```css
     .class-card:hover, .tutor-class-card:hover, .offering-card:hover, .tutor-offering-card:hover, .tutor-classes__card:hover {
       transform: perspective(1100px) translate3d(0, -16px, 14px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.02);
       animation: tnm-card-hover-bob 2.8s ease-in-out infinite alternate;
     }
     ```

---

### 1.3 Scroll Reveal Observers, Filter Transitions, Tabs, Dialogs & Data Safety
- **Excessive Re-rendering in ScrollReveal**:
  - In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 20–47), `ScrollReveal` defaults to `once = false`. It executes `setRevealed(...)` on every intersection change, causing React subtree re-renders during scrolling across more than 100 mounted `<ScrollReveal>` instances.
- **Double Observation & Fast-Scroll Flickering**:
  - `ViewportMotionOrchestrator` runs a global `IntersectionObserver` across 22 selectors (`REVEAL_SELECTORS`), adding `data-scroll-state="out-below"` (`opacity: 0.08`, `translate3d(0, 32px, 0)`).
  - In `motion-3d.css` (lines 41–62), transitions specify `filter 480ms` (blur) and `transition-delay: calc(var(--stagger-idx, 0) * 65ms)`. When scrolling fast, elements entering the viewport remain at `opacity: 0.08` for up to 390ms, appearing as blank flashing rectangles.
- **Dialog & Drawer Animation Collision**:
  - In `apps/web/src/components/components.css` (lines 664–667):
    `[role="dialog"]:not(.learner-schedule-modal-dialog)` triggers `animation: tnm-modal-pop 280ms` (`scale(0.94) translateY(12px)`).
  - In `apps/web/src/features/admin/admin.css` (line 446):
    `.admin-slideover` triggers `animation: adminSlideInRight 280ms` (`translateX(100%) -> translateX(0)`).
    Because `.admin-slideover` has `role="dialog"`, both keyframe animations target `transform` on the slideover simultaneously.
- **Protected UI Elements**:
  - `ViewportMotionOrchestrator` (lines 400–411) already contains `isExcludedFromMotion`:
    ```javascript
    if (el.closest('.weekly-timeline') || el.closest('[role="dialog"]') || el.closest('.learner-schedule-modal') || el.closest('.admin-table')) return true;
    ```
    This exclusion preserves `WeeklyTimeline` geometry, modal scrolling, and admin table calculations.

---

### 1.4 Frontend Production Build & Bundle Metrics
Observed from live `npm --prefix apps/web run build` (`vite v8.3.1`):
```text
dist/assets/index-Bs0_H_XJ.js                   1,293.21 kB │ gzip: 343.62 kB
dist/assets/index-_ZhJ_jv7.css                    476.62 kB │ gzip:  79.74 kB
dist/assets/DemoDomainContext-vA-6XoMO.js         226.25 kB │ gzip:  66.88 kB
dist/assets/jakarta-0-udOW8rRD.ttf                 63.33 kB
dist/assets/jakarta-2-Bt8SGVSa.ttf                 63.33 kB
dist/assets/jakarta-3-0G5PVBiQ.ttf                 63.37 kB
dist/assets/jakarta-1-QNVXA91K.ttf                 63.41 kB
(Plus 24 font files from @fontsource/nunito and @fontsource/nunito-sans)
```
- **CSS Volume**: 41 `.css` files exist in `src/`. The largest are:
  - `features/public/public.css`: 61.6 KB (3,068 lines)
  - `features/learner/learner-classes.css`: 48.1 KB
  - `features/tutor/tutor-classes-stitch.css`: 40.7 KB
  - `features/admin/admin.css`: 34.4 KB
  - `features/tutor/tutor-stitch.css`: 31.2 KB
  - `features/learner/learner-stitch.css`: 28.4 KB
  - `features/chat/chat.css`: 27.8 KB
- **Fonts**: The application bundles 4 full TTF files for Plus Jakarta Sans (~253.4 KB) alongside 12 `@fontsource/nunito` and `@fontsource/nunito-sans` CSS declarations, creating dual font downloads.
- **Dependencies**: `lottie-react` (`^3.1.2`) is in `package.json` but has 0 import references in `apps/web/src` (Vite safely tree-shakes it, but package manifest retains it).

---

### 1.5 `prefers-reduced-motion` Support
- **CSS Coverage**: 17 `.css` files contain `@media (prefers-reduced-motion: reduce)` blocks (`global.css:349`, `motion-3d.css:266`, `components.css:733`, `iconAnimations.css:202`, etc.).
- **JS Hook Coverage**: `MotionSystem.jsx` uses `useReducedMotion()` consistently across `ScrollReveal`, `StaggerGroup`, `StaggerItem`, `Interactive3DCard`, `ParallaxHero`, and early-returns in `ViewportMotionOrchestrator` (line 395).
- **Quality Gap**: `global.css:353-358` applies `*, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }`. This heavy global wildcard suppresses all transitions (including instant opacity changes), occasionally leaving elements in halfway states.

---

## 2. Logic Chain

1. **Routing and State Safety**:
   - Because all 54 routes are statically imported in `App.jsx`, Vite generates a single monolithic JS bundle of 1.29 MB and a monolithic CSS bundle of 476 KB.
   - Because `App.jsx` mounts routes synchronously, page navigation currently produces an abrupt unmount without an exit transition.
   - If an exit transition were attempted using Framer Motion `<AnimatePresence mode="wait">` across all 54 routes, the outgoing page component would remain mounted in memory during the animation, delaying form cleanup, retaining stale focus, and keeping two heavy page subtrees alive simultaneously.
   - Conversely, utilizing the **native View Transitions API** (`document.startViewTransition` with progressive enhancement) delegates the exit/enter crossfade to the browser's snapshot compositor. The DOM updates synchronously, form unmount cycles run cleanly, scroll restoration is unaffected, and zero duplicate React subtrees exist in memory.
2. **Animation Collision Breakdown**:
   - `Interactive3DCard` (Framer Motion) sets inline `style="transform: ..."` based on spring physics on `onMouseMove`.
   - `motion-3d.css:114` applies `transform: ... !important` and `animation: tnm-card-hover-float` on `[data-3d-surface="true"]:hover`.
   - Because `!important` in CSS overrides inline styles, Framer Motion's spring calculation is rendered 100% moot. The CPU calculates springs that the browser ignores, while CSS applies a rigid fixed tilt and bobbing loop.
   - Additionally, `motion-3d.css:76` sets `transition: transform 440ms`, which introduces a 440ms transition delay on every frame of Framer Motion's spring updates, causing stutter.
   - Therefore, a strict **Single Animation Owner Principle** is required:
     - Framer Motion cards (`Interactive3DCard`, `TutorCard`) must own 100% of the `transform` property. CSS must never specify `transform`, `transition: transform`, or `animation` on these cards.
     - CSS should only handle visual styling (`box-shadow`, `border-color`, `background-color`, and pseudo-element specular glare).
     - Non-Framer static cards (e.g. static stat cards) can be styled purely with CSS hover without `!important`.
3. **Scroll Reveal and Fast-Scroll Performance**:
   - Having both React-level `useInView(once=false)` on >100 `<ScrollReveal>` components and a global DOM `IntersectionObserver` observing 22 selectors causes massive redundant layout reads and state updates.
   - The CSS rule applying `opacity: 0.08` and `transition-delay: 390ms` to out-of-view items causes content to remain invisible when a user scrolls rapidly down the page.
   - By switching `ScrollReveal` to `once = true` by default and eliminating out-of-view opacity resets on fast-scroll lists, content renders instantly and stays revealed.
4. **Code Splitting & Bundle Performance**:
   - Vite automatically splits CSS per dynamic import chunk.
   - Splitting `App.jsx` into role-scoped lazy routes (`React.lazy(() => import(...))`) for Public, Learner, Tutor, Admin, SuperAdmin, and Chat will immediately partition both JS and CSS:
     - Public landing initial JS bundle drops from 1.29 MB to ~280–350 KB.
     - Public initial CSS drops from 476 KB to ~85–110 KB.
     - Admin/SuperAdmin code (~250 KB JS + ~45 KB CSS) is completely removed from Learner/Tutor critical path.

---

## 3. Caveats

1. **Worktree Protection**: No code changes have been committed or modified in `apps/web`. This investigation is strictly read-only.
2. **View Transitions Browser Support**: While modern Chromium (111+), Safari (18+), and Firefox (129+) support View Transitions, older browser versions require a graceful fallback (instant swap with CSS `.tnm-route-enter` opacity fade).
3. **WeeklyTimeline Geometry**: `WeeklyTimeline` contains strict 05:00 visual lead-in and 06:00–24:00 slot positioning with pixel calculations. Any animated wrapper placed directly inside the timetable grid or modal dialogs would invalidate verified collision tests (SCHED-004). The existing exclusion in `isExcludedFromMotion` must remain intact.
4. **E2E Test Timing**: Adding route exit animations must keep duration under 200–250ms to ensure Playwright E2E tests and user interactions do not experience navigation timeouts.

---

## 4. Conclusion

The visual and motion issues in TutorNearMe vNext are caused by specific structural and specificity conflicts:
1. **Route Transitions**: Missing exit orchestration due to synchronous route unmounting in `App.jsx`; can be resolved cleanly via View Transitions API without compromising form state or scroll restoration.
2. **Animation Conflict**: `Interactive3DCard` springs are overridden by `motion-3d.css` rules (`transform: ... !important` and `@keyframes tnm-card-hover-float`). Resolution requires establishing Framer Motion as the sole owner of `transform` for 3D cards, stripping CSS `transition: transform` and `!important`, and reserving CSS for shadows and glare.
3. **Fast-Scroll Jitter**: Caused by dual observation (`useInView` + `IntersectionObserver`) and `opacity: 0.08` with 390ms stagger delays. Resolution requires `once = true` by default and removing blur filter transitions.
4. **Bundle Optimization**: 1.29 MB JS and 476 KB CSS can be reduced by >70% through role-based `React.lazy()` route splitting and removing duplicate uncompressed TTF font assets.
5. **Accessibility**: `prefers-reduced-motion` is already well-instrumented in `MotionSystem.jsx` and 17 CSS files, but needs refined tiered transitions rather than blunt `0.01ms !important` wildcards.

---

## 5. Verification Method

To independently verify these findings:

1. **Verify Production Bundle Breakdown**:
   ```bash
   npm --prefix apps/web run build
   ```
   Inspect stdout for `dist/assets/index-*.js` (currently 1,293.21 kB) and `dist/assets/index-*.css` (currently 476.62 kB), plus `jakarta-*.ttf` font assets.
2. **Verify Animation Conflict in Code**:
   Inspect `apps/web/src/design-system/motion/motion-3d.css` at line 114:
   ```css
   transform: perspective(1100px) translate3d(0, -15px, 16px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.022) !important;
   ```
   Compare with `apps/web/src/design-system/motion/MotionSystem.jsx` lines 272–278, where Framer Motion attempts to write inline style transforms on the same elements.
3. **Verify Test Suite Baseline**:
   ```bash
   npm --prefix apps/web test
   ```
   Confirm all 375 tests pass (`pass 375, fail 0`).
4. **Invalidation Conditions**:
   - If `npm run build` reports JS bundle size < 500 KB without code splitting, this report's bundle assessment is invalidated.
   - If removing `!important` from `motion-3d.css:114` breaks cards without `Interactive3DCard`, those cards require a designated CSS-only class rather than a shared `data-3d-surface` selector.
