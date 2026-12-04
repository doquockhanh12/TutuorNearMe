# Gen 2 Execution Plan — TutorNearMe vNext Web UI

## Objectives
Complete the remaining milestones for the TutorNearMe vNext Web UI refinement:
- Milestone 3: Motion System & Page Transitions
- Milestone 4: Frontend Performance & Code Splitting
- Milestone 5: Multi-role Verification, Playwright Screenshots & Delivery

---

## Milestone 3: Motion System & Page Transitions
### Scope & Key Requirements
1. **Coordinated Page Transitions**:
   - In `apps/web/src/App.jsx` and `apps/web/src/components/ui/MotionSystem.jsx`:
   - Implement exit/enter page transitions using View Transitions API or Framer Motion without unmounting state flashes or resetting forms.
   - Smooth crossfade/slide appropriate for role transitions.
2. **Scroll Reveal Natural Behavior**:
   - In `apps/web/src/styles/motion-3d.css` and `MotionSystem.jsx`:
   - Fix double-observation blank card flashing on fast scrolling.
   - Default `ScrollReveal` to `once: true`, remove the 480ms blur filter transition that causes visual stutter.
3. **Restrained Motion on Data-Dense Views**:
   - Disable/minimize decorative motion on `WeeklyTimeline`, data tables, financial ledgers (`TutorWallet`, `AdminDisputes`), and Admin workflows.
4. **Accessibility**:
   - Verify `@media (prefers-reduced-motion: reduce)` disables or reduces all 3D transforms, card tilt, and transitions to immediate opacity crossfades.

### Iteration Plan
- Dispatch Explorer M3 to inspect `App.jsx`, `MotionSystem.jsx`, `motion-3d.css`, relevant views, and propose non-breaking changes.
- Dispatch Worker M3 to implement and verify (clean build + 375 unit tests + Playwright tests).
- Dispatch Reviewer M3 and Challenger M3 to verify motion quality, absence of form reset/flash, and reduced motion.
- Dispatch Forensic Auditor M3 for integrity check.
- Gate evaluation.

---

## Milestone 4: Frontend Performance & Code Splitting
### Scope & Key Requirements
1. **Route-Level Code Splitting**:
   - In `apps/web/src/App.jsx`:
   - Split routes using `React.lazy()` and `Suspense` with an elegant, non-flashing fallback spinner/skeleton.
   - Group into role subtrees: Public, Learner, Tutor, Admin, SuperAdmin, Auth, Help.
   - Target main initial bundle partition down from ~1.30 MB to ~300-350 KB.
2. **Prune Redundant Overrides & Unused Assets**:
   - Prune obsolete CSS overrides and unneeded font files while preserving visual design and functionality.
3. **Verification**:
   - Production build succeeds with chunk size breakdown showing healthy splits.
   - All 375 unit tests pass, zero regressions across routes.

### Iteration Plan
- Dispatch Explorer M4 to analyze route tree, chunk sizes, and import dependencies.
- Dispatch Worker M4 to implement lazy loading, chunk optimization, and asset cleanup.
- Dispatch Reviewer M4, Challenger M4, and Forensic Auditor M4.
- Gate evaluation.

---

## Milestone 5: Multi-role Verification, Playwright Screenshots & Delivery
### Scope & Key Requirements
1. **Comprehensive Playwright E2E**:
   - Run `npx playwright test tests/e2e/vnext-refinement.spec.js` across Desktop (1440px), Tablet (768px), and Mobile (390px).
2. **Viewport Quality**:
   - Zero horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
   - Zero console errors / uncaught exceptions.
3. **Visual Proof**:
   - Capture Playwright screenshots of key views across roles (Public Home, Learner Search, Tutor Dashboard, Admin Dashboard).
4. **Final Gate & Reporting**:
   - Reviewer, Challenger, and Forensic Auditor reviews.
   - Synthesize final handoff and deliver victory report to Sentinel (`41e850f1-954a-4757-89c4-bcead301f992`).
