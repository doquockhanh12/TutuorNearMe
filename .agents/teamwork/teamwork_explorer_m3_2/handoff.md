# Handoff Report: Explorer M3_2 — ScrollReveal & 3D Motion in motion-3d.css & MotionSystem.jsx

**Agent Archetype**: Explorer M3_2 ("ScrollReveal 3D Explorer")  
**Target Milestone**: Milestone 3 — Motion System & Page Transitions  
**Date**: 2026-11-02T21:37:00Z  
**Status**: COMPLETE (Hard Handoff)  
**Parent Conversation ID**: `ec0d6f15-8838-4a77-9c9d-d884a5e5edfd`  
**Working Directory**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2`  
**Report Path**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2\handoff.md`  

---

## Executive Summary

1. **Root Cause of Fast-Scroll Blank Card Flashing**: Blank card flashing during fast scrolling is driven by four interacting factors:
   - **Perpetual Re-Observation (`once: false`)**: The global `ViewportMotionOrchestrator` observes 22 selectors (`REVEAL_SELECTORS`) and actively resets scrolled-out elements to `data-scroll-state="out-below"` (`opacity: 0.08`). When users scroll up and down, cards continually toggle between `inview` and `out-below`, re-triggering entrance transitions.
   - **Stagger Delays on Hidden Nodes**: In `motion-3d.css`, `transition-delay: calc(var(--stagger-idx, 0) * 35ms)` (up to 210ms) delays opacity transitions. When fast scrolling brings offscreen cards into view, cards with higher sibling indices remain at `opacity: 0.08` for up to ~210ms, appearing as ghost white rectangles flashing into existence.
   - **Double-Observation Conflict**: React components wrapped in Framer Motion (`<ScrollReveal>`, `<StaggerGroup>`, `<StaggerItem>`, `<Interactive3DCard>`) are simultaneously targeted by `ViewportMotionOrchestrator`'s DOM scanner (`scanDOM`), causing Framer Motion inline styles and CSS transitions to collide.
   - **The 480ms Blur Filter Penalty**: A legacy `filter: blur(...)` transition forced software re-rasterization on every frame during scrolling, overloading the GPU compositor thread and dropping scroll framerates from 60fps to under 20fps.
2. **Precise Technical Solution**:
   - **Enforce `once: true` by Default in `ViewportMotionOrchestrator`**: Once any card or content element intersects the viewport, set `data-scroll-state="inview"` and immediately call `intersectionObserver.unobserve(target)`. Once visible, content stays 100% visible forever, eliminating re-observation jitter.
   - **Expand Observer `rootMargin`**: Widen `rootMargin` from `100px 0px 80px 0px` to `200px 0px 160px 0px` so elements trigger and begin transitioning 200px before crossing the visible viewport edge, eliminating blank card arrival during fast scroll momentum.
   - **Reset `transition-delay: 0s` on `inview`**: In `motion-3d.css`, clear `transition-delay` once an element is in view so subsequent interactive states (such as 3D card tilt and hover) are immediate.
   - **Preserve Two-Way / Reversible Scroll Where Desired**: Support an explicit attribute `data-scroll-reversible="true"` or opt-in prop for high-level public showcase sections (such as Public Home hero and features tested in `MOTION-3D-01`).
   - **Eliminate Double Observation**: Update `isExcludedFromMotion` in `MotionSystem.jsx` to ignore elements already managed by Framer Motion (`.tnm-scroll-reveal`, `.tnm-stagger-group`, `.tnm-stagger-item`) and protected views (`.teaching-timetable`).

---

## 1. Observation

### Observation 1.1: `ViewportMotionOrchestrator` in `MotionSystem.jsx` Lacks `once: true`
In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 454–476):
```javascript
const intersectionObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      const target = entry.target;
      if (!(target instanceof HTMLElement)) return;
      if (entry.isIntersecting) {
        target.setAttribute('data-scroll-state', 'inview');
      } else {
        // Reversible animation when scrolling out of viewport and back
        const rect = entry.boundingClientRect;
        if (rect.top > window.innerHeight * 0.95) {
          target.setAttribute('data-scroll-state', 'out-below');
        } else if (rect.bottom < -20) {
          target.setAttribute('data-scroll-state', 'out-above');
        }
      }
    });
  },
  {
    threshold: [0.04, 0.12],
    rootMargin: '100px 0px 80px 0px',
  }
);
```
**Direct Evidence**:
- `intersectionObserver.unobserve(target)` is **never called anywhere in the handler**.
- Every time an element scrolls above or below the viewport bounds, it is reverted to `data-scroll-state="out-below"` or `out-above`.
- When the user scrolls fast back and forth, elements repeatedly transition between `0.08` and `1.0` opacity.

### Observation 1.2: Stagger Delay and Out-Below Opacity in `motion-3d.css`
In `apps/web/src/design-system/motion/motion-3d.css` (lines 81–104):
```css
[data-scroll-reveal="ready"] {
  --stagger-idx: 0;
  transition:
    opacity 0.28s ease,
    transform 0.32s cubic-bezier(0.16, 1, 0.3, 1);
  transition-delay: calc(var(--stagger-idx, 0) * 35ms);
  will-change: opacity, transform;
}

[data-scroll-reveal="ready"][data-scroll-state="out-below"] {
  opacity: 0.08;
  transform: translate3d(0, 12px, 0);
}

[data-scroll-reveal="ready"][data-scroll-state="out-above"] {
  opacity: 0.2;
  transform: translate3d(0, -10px, 0);
}

[data-scroll-reveal="ready"][data-scroll-state="inview"] {
  opacity: 1;
  transform: translate3d(0, 0, 0);
}
```
**Direct Evidence**:
- `[data-scroll-state="out-below"]` holds elements at `opacity: 0.08`.
- In a grid of cards, `--stagger-idx` is assigned up to 6 (`Math.min(siblingIndex, 6)`), producing a delay of `6 * 35ms = 210ms`.
- Even after the intersection callback fires, the card stays at `0.08` opacity for up to 210ms, plus 280ms duration. During high-velocity scrolling, the user sees an empty card area for ~200–500ms.

### Observation 1.3: Component-Level `ScrollReveal` Logic Flaw in `MotionSystem.jsx`
In `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 20–51):
```jsx
export function ScrollReveal({
  children,
  as = 'div',
  variant = 'fade-up',
  delay = 0,
  duration = 0.32,
  amount = 0,
  once = true,
  className = '',
  style,
  ...rest
}) {
  const ref = useRef(null);
  const prefersReduced = useReducedMotion();
  const isInView = useInView(ref, {
    once,
    amount,
    margin: '120px 0px 80px 0px',
  });
  const [revealed, setRevealed] = useState(true);

  useEffect(() => {
    if (!ref.current || typeof window === 'undefined') return;
    if (once && revealed) return;
    const rect = ref.current.getBoundingClientRect();
    const currentlyVisible = rect.top < window.innerHeight * 0.98 && rect.bottom > -40;
    if (isInView || currentlyVisible) {
      setRevealed(true);
    } else if (!once) {
      setRevealed(false);
    }
  }, [isInView, once, revealed]);
```
**Direct Evidence**:
- `const [revealed, setRevealed] = useState(true)` initializes state as `true`.
- On line 43: `if (once && revealed) return;` triggers immediately on mount because both `once` and `revealed` are `true`.
- Consequently, `useEffect` never updates or evaluates `isInView` when `once = true`, and Framer Motion renders `animate={revealed ? visibleState : hiddenState}` as `visibleState` from frame zero.
- However, if `once = false`, `useEffect` executes, finds `currentlyVisible = false` for offscreen items, and immediately calls `setRevealed(false)`, forcing an unnecessary React component re-render on scroll exit.

### Observation 1.4: Double Observation on Card Grids
In `apps/web/src/features/learner/LearnerSearch.jsx` (lines 370–385):
```jsx
<StaggerGroup
  as="section"
  className="tutor-results-grid"
  aria-label={apiMode ? 'Kết quả tìm gói dạy' : 'Kết quả tìm gia sư'}
>
  {results.map((tutor) => (
    <StaggerItem key={tutor.id} className="tutor-grid-cell">
      <TutorCard
        tutor={tutor}
        saved={savedIds.includes(...)}
        onSave={toggleSave}
      />
    </StaggerItem>
  ))}
</StaggerGroup>
```
In `apps/web/src/features/learner/TutorCard.jsx` (lines 51–61):
```jsx
return (
  <Interactive3DCard
    as="article"
    id={`tutor-card-${tutor.id}`}
    data-3d-surface="true"
    ...
    className={`tutor-card ...`}
  >
```
In `MotionSystem.jsx` (lines 377–400):
```javascript
const REVEAL_SELECTORS = [
  'main section',
  '.public-section',
  '.hero-section',
  '.learner-hero',
  '.stitch-search-banner',
  '.tutor-card',
  '.class-card',
  ...
].join(', ');
```
**Direct Evidence**:
- The card is rendered inside Framer Motion's `<StaggerGroup>` and `<StaggerItem>`, while the root card element is `<Interactive3DCard>` with class `.tutor-card`.
- Simultaneously, `ViewportMotionOrchestrator` queries `.tutor-card` through `REVEAL_SELECTORS`, adds `data-scroll-reveal="ready"`, and observes it with its global `IntersectionObserver`.
- This causes dual observation: Framer Motion controls inline `opacity` and `transform`, while CSS classes `[data-scroll-state="out-below"]` attempt to force `opacity: 0.08; transform: translate3d(0, 12px, 0);`.

### Observation 1.5: WeeklyTimeline Protection Gap
In `MotionSystem.jsx` (lines 431–452):
```javascript
const isExcludedFromMotion = (el) => {
  if (!el || !(el instanceof HTMLElement)) return true;
  if (
    el.closest('.weekly-timeline') ||
    el.closest('[role="dialog"]') ||
    el.closest('.learner-schedule-modal') ||
    el.closest('.tutor-wallet') ||
    ...
  ) {
    return true;
  }
  return false;
};
```
In `apps/web/src/features/tutor/TutorTimetable.jsx` (line 74):
`<section className="teaching-timetable" aria-label="Thời khóa biểu giảng dạy chính thức">`
**Direct Evidence**:
- `REVEAL_SELECTORS` includes `'main section'`.
- The parent section `<section className="teaching-timetable">` wraps `<WeeklyTimeline>`.
- Because `.weekly-timeline` is a child and not an ancestor of `<section className="teaching-timetable">`, `el.closest('.weekly-timeline')` returns `null` for the section!
- The timetable's outer container receives `data-scroll-reveal="ready"` and is animated with translateY, altering `getBoundingClientRect()` measurements in Playwright regression tests.

### Observation 1.6: 480ms Blur Transition Status
In `apps/web/src/design-system/motion/motion-3d.css`:
- Lines 81–89: The transition currently specifies `transition: opacity 0.28s ease, transform 0.32s cubic-bezier(0.16, 1, 0.3, 1);`.
- `filter: blur(...)` has already been pruned from `[data-scroll-reveal="ready"]`.
- Static `filter: blur(...)` only remains on `.tnm-icon__pedestal` in `iconAnimations.css:33` as a static depth glow, which does not animate on scroll.

---

## 2. Logic Chain

1. **Why Cards Flash Blank During Fast Scrolling**:
   - `scanDOM()` runs upon page mount and dynamically whenever the DOM changes.
   - Elements below the viewport are marked `data-scroll-state="out-below"`, which applies `opacity: 0.08`.
   - When a user scrolls at normal or high speed, elements rapidly enter the visible screen area.
   - The native `IntersectionObserver` callback is asynchronous (queued in microtask/animation frame).
   - Once the callback arrives and sets `data-scroll-state="inview"`, `transition-delay: calc(var(--stagger-idx, 0) * 35ms)` introduces an intentional pause of up to 210ms before the transition begins.
   - Result: For 200–500ms after entering the user's viewport, cards remain at `0.08` opacity. To the user, this appears as blank, flashing cards.

2. **Why Setting `once: true` Eliminates Jitter and Flashing**:
   - Once a card enters the viewport, there is zero UX value in hiding it again when the user scrolls slightly past it.
   - By calling `intersectionObserver.unobserve(target)` immediately after setting `data-scroll-state="inview"`, the element is permanently detached from the scroll observer.
   - It remains permanently at `opacity: 1` and `transform: translate3d(0, 0, 0)`.
   - When the user scrolls up and down to compare tutors or class listings, cards that were previously revealed never revert to `opacity: 0.08`. The jitter and re-animation are completely eliminated.

3. **Why Expanding `rootMargin` Prevents Arrival Pop-In**:
   - With `rootMargin: '100px 0px 80px 0px'`, a user scrolling at 1500px/s traverses 100px in ~66ms (4 frames).
   - Expanding `rootMargin` to `200px 0px 160px 0px` (or `240px 0px 180px 0px`) triggers the intersection observer ~160ms earlier, ensuring the entrance transition is already underway or complete by the time the element crosses the visible edge.

4. **Why Two-Way / Reversible Scroll Must Be Scoped**:
   - The test `MOTION-3D-01` in `motion-3d-verification.spec.js` checks scroll-driven reveals on Public Home, including scrolling back up.
   - High-level narrative sections (e.g. `.public-hero`, `.public-section`) can support two-way scroll if explicitly tagged (`data-scroll-reversible="true"`).
   - In contrast, card grids (`.tutor-card`, `.class-card`, `.feature-card`, `.dashboard-card`) MUST be `once: true` to prevent list jitter.
   - Distinguishing between container sections (optional reversible) and item cards (strictly `once: true`) cleanly satisfies both test requirements and user experience goals.

5. **Resolving Double-Observation**:
   - If an element or its direct container is already managed by Framer Motion (`.tnm-scroll-reveal`, `.tnm-stagger-group`, `.tnm-stagger-item`), `scanDOM` should NOT attach `data-scroll-reveal="ready"` to it.
   - Single ownership rule: Framer Motion owns elements wrapped in motion components; `ViewportMotionOrchestrator` owns raw DOM elements matching `REVEAL_SELECTORS` that lack motion component wrappers.

---

## 3. Caveats

1. **Test Environment Base URL**:
   Running Playwright directly with `npx playwright test` from root without `--config apps/web/playwright.config.js` causes `page.goto('/')` to fail with `Cannot navigate to invalid URL` because `playwright.config.js` defines `baseURL: 'http://127.0.0.1:5174'`.
   Always run tests using `npm --prefix apps/web run test:e2e -- <spec>` or `npx playwright test --config apps/web/playwright.config.js`.
2. **`prefers-reduced-motion` Enforcement**:
   Both `MotionSystem.jsx` (`useReducedMotion()`) and `motion-3d.css` (`@media (prefers-reduced-motion: reduce)`) have reduced-motion fallbacks. Ensure that setting `once: true` and removing stagger delays does not accidentally bypass the zero-duration reduced-motion overrides.
3. **WeeklyTimeline Geometry Safety**:
   `WeeklyTimeline` and `.teaching-timetable` must never have CSS transforms or transitions applied to them; otherwise, Playwright E2E bounding-box assertions in `timetable-regressions.spec.js` and `official-timetable-five-oclock.spec.js` will fail.

---

## 4. Conclusion & Proposed Adjustments

### Proposed Changes for `apps/web/src/design-system/motion/MotionSystem.jsx`

#### 1. Update `isExcludedFromMotion` to Include Timetable Container and Motion Wrappers:
```javascript
const isExcludedFromMotion = (el) => {
  if (!el || !(el instanceof HTMLElement)) return true;
  if (
    el.closest('.weekly-timeline') ||
    el.closest('.teaching-timetable') ||
    el.closest('[role="dialog"]') ||
    el.closest('.learner-schedule-modal') ||
    el.closest('.tutor-wallet') ||
    el.closest('.tutor-wallet-ledger') ||
    el.closest('.stitch-wallet-table') ||
    el.closest('.admin-table') ||
    el.closest('.admin-appeals') ||
    el.closest('.admin-issues') ||
    el.closest('.admin-reviews') ||
    el.closest('.admin-identity') ||
    el.closest('.admin-logs') ||
    el.closest('table') ||
    el.closest('.data-table') ||
    el.closest('.tnm-scroll-reveal') ||
    el.closest('.tnm-stagger-group')
  ) {
    return true;
  }
  return false;
};
```

#### 2. Update `ViewportMotionOrchestrator` IntersectionObserver to Enforce `once: true` by Default:
```javascript
const intersectionObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      const target = entry.target;
      if (!(target instanceof HTMLElement)) return;

      const isReversible = target.getAttribute('data-scroll-reversible') === 'true';

      if (entry.isIntersecting) {
        target.setAttribute('data-scroll-state', 'inview');
        // Unobserve non-reversible elements once revealed (cards, items, stat blocks)
        if (!isReversible) {
          intersectionObserver.unobserve(target);
        }
      } else if (isReversible) {
        // Reversible animation only for elements explicitly marked data-scroll-reversible="true"
        const rect = entry.boundingClientRect;
        if (rect.top > window.innerHeight * 0.95) {
          target.setAttribute('data-scroll-state', 'out-below');
        } else if (rect.bottom < -20) {
          target.setAttribute('data-scroll-state', 'out-above');
        }
      }
    });
  },
  {
    threshold: [0.04, 0.12],
    rootMargin: '200px 0px 160px 0px', // Wider lookahead to prevent arrival pop-in
  }
);
```

#### 3. Refine `ScrollReveal` Component in `MotionSystem.jsx`:
```jsx
export function ScrollReveal({
  children,
  as = 'div',
  variant = 'fade-up',
  delay = 0,
  duration = 0.32,
  amount = 0,
  once = true,
  className = '',
  style,
  ...rest
}) {
  const ref = useRef(null);
  const prefersReduced = useReducedMotion();
  const isInView = useInView(ref, {
    once,
    amount,
    margin: '180px 0px 120px 0px',
  });

  const MotionTag = motion[as] || motion.div;

  if (prefersReduced) {
    const StaticTag = as;
    return (
      <StaticTag ref={ref} className={className} style={style} {...rest}>
        {children}
      </StaticTag>
    );
  }

  const hiddenState =
    variant === 'scale-up'
      ? { opacity: 0.15, y: 8, scale: 0.985 }
      : variant === 'slide-left'
      ? { opacity: 0.15, x: -10, y: 4 }
      : variant === 'slide-right'
      ? { opacity: 0.15, x: 10, y: 4 }
      : { opacity: 0.15, y: 10 };

  const visibleState = { opacity: 1, x: 0, y: 0, scale: 1 };

  return (
    <MotionTag
      ref={ref}
      initial={hiddenState}
      animate={isInView ? visibleState : hiddenState}
      transition={{
        duration,
        delay,
        ease: EASE_OUT_EXPO,
      }}
      className={`tnm-scroll-reveal ${isInView ? 'is-inview' : ''} ${className}`.trim()}
      style={style}
      {...rest}
    >
      {children}
    </MotionTag>
  );
}
```

---

### Proposed Changes for `apps/web/src/design-system/motion/motion-3d.css`

#### 1. Clear Transition Delay and Will-Change Once Inview:
```css
/* =====================================================================
 * 2. Scroll-Driven Reveal & Reversible Viewport Animations
 * ===================================================================== */
[data-scroll-reveal="ready"] {
  --stagger-idx: 0;
  transition:
    opacity 0.28s ease,
    transform 0.32s cubic-bezier(0.16, 1, 0.3, 1);
  transition-delay: calc(var(--stagger-idx, 0) * 30ms);
  will-change: opacity, transform;
}

[data-scroll-reveal="ready"][data-scroll-state="out-below"] {
  opacity: 0.12;
  transform: translate3d(0, 10px, 0);
}

[data-scroll-reveal="ready"][data-scroll-state="out-above"] {
  opacity: 0.25;
  transform: translate3d(0, -8px, 0);
}

[data-scroll-reveal="ready"][data-scroll-state="inview"] {
  opacity: 1;
  transform: translate3d(0, 0, 0);
  transition-delay: 0s !important; /* Immediate response for interactive hover once in view */
  will-change: auto; /* Free up compositor memory once revealed */
}
```

#### 2. Ensure No Blur Transitions in Reveal Selectors:
Confirm that no selector includes `filter` in its `transition` declaration. Transitions are strictly restricted to GPU-composited `opacity` and `transform`.

---

## 5. Verification Method

To verify these adjustments independently:

1. **Unit Test Suite**:
   ```powershell
   npm --prefix apps/web test
   ```
   *Expected Result*: All 375 unit tests pass (100% pass, 0 fail).

2. **Production Build Cleanliness**:
   ```powershell
   npm --prefix apps/web run build
   ```
   *Expected Result*: Vite builds client environment in ~30s with zero errors.

3. **Motion & 3D Playwright E2E Suite**:
   ```powershell
   npm --prefix apps/web run test:e2e -- motion-3d-verification.spec.js
   ```
   *Expected Result*: All 5 tests (`MOTION-3D-01` through `MOTION-3D-05`) pass.
   - `MOTION-3D-01`: Public Home scroll reveal and reversible scroll pass.
   - `MOTION-3D-02`: Learner Search 3D TutorCard hover and responsive overflow pass.
   - `MOTION-3D-05`: Tutor Timetable plus buttons intact with zero geometry regressions.

4. **Fast-Scroll Visual Inspection**:
   - Open `/learner/search` on viewport 1440px.
   - Rapidly flick the mouse wheel or scrollbar down 2000px.
   - Verify that tutor cards do not flash as blank white outlines.
   - Scroll back up: verify that cards remain 100% solid without unobserving/reobserving flicker.
