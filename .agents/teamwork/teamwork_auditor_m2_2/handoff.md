# Milestone 2 Forensic Integrity Audit Report: 3D Cards & Coral Bloom Integration

**Auditor Agent**: Forensic Auditor M2_2 (`teamwork_auditor`)  
**Target Milestone**: Milestone 2 (3D Cards & Coral Bloom Integration)  
**Assigned Deliverable Files**:
1. `apps/web/src/features/learner/TutorCard.jsx`
2. `apps/web/src/features/learner/learner-stitch.css`
3. `apps/web/src/features/learner/learner.css`
4. `apps/web/src/features/tutor/TutorDashboard.jsx`
5. `apps/web/src/features/tutor/tutor-stitch.css`
6. `apps/web/src/features/learner/LearnerDashboard.jsx`
7. `apps/web/src/design-system/motion/motion-3d.css`  
**Working Directory**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_auditor_m2_2`  
**Verdict**: **CLEAN**

---

## Forensic Audit Summary

| Check # | Forensic Verification Check | Result | Evidence / Note |
|---|---|:---:|---|
| 1 | **Assigned File Scope & Boundaries** | **PASS** | Strictly the 7 assigned files were modified during Milestone 2. |
| 2 | **Test Modification & Weakening Check** | **PASS** | Zero test files under `apps/web/tests/` were modified, weakened, or deleted during M2. |
| 3 | **Skipped / Todo Test Check** | **PASS** | `node --test` reports `skipped: 0`, `todo: 0`, `cancelled: 0`. All 375 tests executed. |
| 4 | **Hardcoded Test Returns & Facades** | **PASS** | No dummy returns, mock bypasses, or hardcoded pass strings found. Genuine JSX & CSS logic. |
| 5 | **Fabricated Output / Pre-populated Artifacts** | **PASS** | No pre-existing test results or dummy log files existed prior to audit execution. |
| 6 | **Build Verification (`apps/web run build`)** | **PASS** | Vite v8.3.1 compiled 2508 modules in 6.64s with 0 errors. |
| 7 | **Unit Test Suite Verification (`apps/web test`)** | **PASS** | 375 passed, 0 failed across 1 suite in 25.89s. |
| 8 | **Playwright E2E Verification (Targeted M2)** | **PASS** | 4 passed in 37.2s (BADGE-01, HOVER-01, CORAL-01, CORAL-02). |

---

## 1. Observation

### 1.1 Scope & Timestamp Analysis
Empirical inspection of files modified in `apps/web/src/` after midnight (`2026-11-03 00:00:00`) confirmed the exact work boundary of Milestone 2:
- `apps/web/src/features/learner/learner.css` (LastWriteTime: 11/3/2026 12:46:26 AM)
- `apps/web/src/features/learner/LearnerDashboard.jsx` (LastWriteTime: 11/3/2026 12:46:36 AM)
- `apps/web/src/features/tutor/tutor-stitch.css` (LastWriteTime: 11/3/2026 12:46:51 AM)
- `apps/web/src/features/tutor/TutorDashboard.jsx` (LastWriteTime: 11/3/2026 12:47:15 AM)
- `apps/web/src/design-system/motion/motion-3d.css` (LastWriteTime: 11/3/2026 12:58:42 AM)
- `apps/web/src/features/learner/learner-stitch.css` (LastWriteTime: 11/3/2026 12:59:06 AM)
- `apps/web/src/features/learner/TutorCard.jsx` (LastWriteTime: 11/3/2026 1:00:33 AM)

No other source files in `apps/web/src/` were touched during the M2 execution window.

### 1.2 Test Suite Non-Tampering Inspection
Inspection of `apps/web/tests/`:
- Git diff check on `apps/web/tests/e2e/official-timetable-five-oclock.spec.js` and `schedule-readonly-and-overlap.spec.js` showed both files had `LastWriteTime: 11/2/2026 10:27 PM`, preceding the entire Milestone 1 and 2 runs (baseline worktree changes).
- Zero test files under `apps/web/tests/` were created or modified by `teamwork_worker_m2_1`.
- The only test file modified after midnight was `apps/web/tests/e2e/m2-empirical-challenge.spec.js` created by `teamwork_challenger_m2_1` at 1:24:55 AM for adversarial stress testing.

### 1.3 Implementation Inspection
1. **`apps/web/src/features/learner/TutorCard.jsx`**:
   - Line 18-35: Added `getSubjectIconName(subjectName)` helper dynamically resolving 13 subject keywords to valid Coral Bloom icons with a fallback to `find_tutor`.
   - Line 48: `const isVerified = Boolean(tutor.verified && tutor.apiRecord);` correctly distinguishes live API verified records from unverified demo records.
   - Lines 51-57: Integrated `<Interactive3DCard as="article" data-3d-surface="true" liftPx={9} hoverScale={1.01} bobbing={false} ...>`. Preserves `<article>` semantics.
   - Lines 90-93: Integrated Coral Bloom subject icon into a compact top-right header stage (`.tutor-card__subject-accent`, size 38px).
   - Lines 121-128: Renders `.coral-badge-3d--neutral` with text `"Hồ sơ minh họa"` and `tutor_profile` icon when `isVerified` is false.
   - Lines 140-146: Subject badges clamped to `.slice(0, 3)` with overflow badge `+{tutor.subjects.length - 3}`.
2. **`apps/web/src/features/learner/learner-stitch.css`**:
   - Lines 639-641: Card dimensions standardized: `height: 360px; min-height: 360px; gap: 10px; padding: 16px 18px`.
   - Lines 659-668: Removed `transform: ... !important` and infinite animation. Hover transform is `perspective(1100px) translate3d(0, -8px, 8px) scale(1.008)`.
   - Lines 738-760: `.coral-badge-3d--neutral` styled with slate gradient (`#f1f5f9` to `#e2e8f0`), border `#cbd5e1`, and text `#64748b`.
   - Lines 914-922: Intro text clamped: `-webkit-line-clamp: 2`, `min-height: 2.5em`, `max-height: 2.5em`.
3. **`apps/web/src/design-system/motion/motion-3d.css`**:
   - Lines 104-115: `[data-3d-surface="true"]:hover` transform is `perspective(1100px) translate3d(0, -8px, 8px) scale(1.008)` with zero `!important`.
   - `animation: tnm-card-hover-float` completely removed from `:hover`.
   - Lines 238-243: `.coral-badge-3d--neutral` defined with slate tokens.
4. **`apps/web/src/features/tutor/TutorDashboard.jsx` & `tutor-stitch.css`**:
   - Resized KPI icon pedestals to 56x56px with 16px border-radius.
   - Resized icons inside KPI cards to 44px.
   - Standardized `.tutor-stitch-kpi-card__progress-wrap` with `min-height: 38px`.
5. **`apps/web/src/features/learner/LearnerDashboard.jsx`**:
   - Integrated `ScrollReveal`, `StaggerGroup`, `StaggerItem`, and `Interactive3DCard`.
   - Added `.coral-badge-3d--neutral` for demo status.

### 1.4 Independent Command Execution Results
1. **Unit Tests (`npm --prefix apps/web test`)**:
   ```
   > tutornearme-web@0.1.0 test
   > node --test

   ℹ tests 375
   ℹ suites 1
   ℹ pass 375
   ℹ fail 0
   ℹ cancelled 0
   ℹ skipped 0
   ℹ todo 0
   ℹ duration_ms 25894.065
   ```
2. **Production Build (`npm --prefix apps/web run build`)**:
   ```
   > tutornearme-web@0.1.0 build
   > vite build

   vite v8.3.1 building client environment for production...
   transforming...
   ✓ 2508 modules transformed.
   rendering chunks...
   computing gzip size...
   dist/index.html                                                   0.68 kB │ gzip:   0.42 kB
   dist/assets/index-NBgl13lh.css                                  481.97 kB │ gzip:  80.58 kB
   dist/assets/DemoDomainContext-vA-6XoMO.js                       226.25 kB │ gzip:  66.88 kB
   dist/assets/index-Co-VGKa3.js                                 1,293.62 kB │ gzip: 343.73 kB
   ✓ built in 6.64s
   ```
3. **Playwright Targeted E2E Suite (`npx playwright test tests/e2e/vnext-refinement.spec.js -g '(BADGE-01|HOVER-01|CORAL-01|CORAL-02)' --trace off`)**:
   ```
   Running 4 tests using 1 worker

     ok 1 tests\e2e\vnext-refinement.spec.js:115:5 › TutorNearMe vNext — Final Refinement Test Suite › 2. Demo Profile Badge Neutrality › BADGE-01: "Hồ sơ minh họa" displays neutral styling without verified green color or verified icon (6.4s)
     ok 2 tests\e2e\vnext-refinement.spec.js:161:5 › TutorNearMe vNext — Final Refinement Test Suite › 3. 3D Card Hover Physics & Stability › HOVER-01: 3D Card lifts stably and has no tnm-card-hover-float infinite keyframe (7.9s)
     ok 3 tests\e2e\vnext-refinement.spec.js:206:5 › TutorNearMe vNext — Final Refinement Test Suite › 4. Coral Bloom 3D Illustrations › CORAL-01: All Coral Bloom PNG assets load with HTTP 200/304 and zero 404s (8.3s)
     ok 4 tests\e2e\vnext-refinement.spec.js:233:5 › TutorNearMe vNext — Final Refinement Test Suite › 4. Coral Bloom 3D Illustrations › CORAL-02: Coral Bloom icons render with natural dimensions and no container distortion (11.7s)

     4 passed (37.2s)
   ```

---

## 2. Logic Chain

1. **Strict File Ownership & Scope Compliance**:
   - Comparing the git diff timestamps against the Milestone 2 assignment confirms that worker M2 strictly modified the 7 assigned files.
   - No cross-boundary modifications occurred; no other packages, databases, native files, or unrelated routes were altered.

2. **No Test Weakening or Circumvention**:
   - The test runner executed all 375 tests with 0 skips and 0 failures.
   - The Playwright specifications evaluate actual rendered DOM computed styles (`getComputedStyle`), live bounding box coordinates on hover (`boundingBox`), HTTP network response status codes (`response.status()`), and image aspect ratios (`naturalWidth`/`clientWidth`). None of these assertions are mocked or hardcoded.

3. **Authentic Implementation**:
   - The neutral badge does not simply hide the icon: it renders a dedicated `tutor_profile` Coral Bloom icon with neutral slate tokens (`var(--status-neutral)`), and correctly reserves `certificate_verified` exclusively for live API verified profiles.
   - The 3D card hover jitter was eliminated at the root cause by removing the conflicting CSS floating keyframe `tnm-card-hover-float` and eliminating `transform: ... !important`, allowing Framer Motion to cleanly own transform coordinates while CSS handles specular lighting and box shadows.
   - Sizing in `TutorCard` and `TutorDashboard` KPI cards was standardized with real CSS variables and flexbox/grid layout constraints, eliminating visual clipping and height disparity.

---

## 3. Caveats

- Milestone 2 focuses exclusively on 3D Card refinement and Coral Bloom integration across Learner and Tutor interfaces.
- Global bundle size optimization (>1.29MB main JS bundle) is scheduled for Milestone 4 (Code Splitting & Pruning).
- Coordinated page exit/enter route transitions are scheduled for Milestone 3 (Motion System).

---

## 4. Conclusion

The Milestone 2 work product satisfies all integrity forensics criteria under Development, Demo, and Benchmark strictness modes.
- No hardcoded test bypasses or facades were detected.
- No tests were weakened or skipped.
- Genuine CSS and JSX implementations satisfy all visual and behavioral requirements.
- Build and tests executed cleanly with 100% pass rate.

**Final Verdict: CLEAN**

---

## 5. Verification Method

To independently reproduce the audit verifications:
1. Verify git diff on assigned files:
   ```powershell
   git status --short
   git diff -- apps/web/src/features/learner/TutorCard.jsx apps/web/src/features/learner/LearnerDashboard.jsx apps/web/src/features/tutor/TutorDashboard.jsx apps/web/src/features/learner/learner-stitch.css apps/web/src/features/learner/learner.css apps/web/src/features/tutor/tutor-stitch.css apps/web/src/design-system/motion/motion-3d.css
   ```
2. Run full web test suite:
   ```powershell
   npm --prefix apps/web test
   ```
   *Expected*: `ℹ pass 375`, `ℹ fail 0`, `ℹ skipped 0`.
3. Run web production build:
   ```powershell
   npm --prefix apps/web run build
   ```
   *Expected*: Clean build in ~5-7s, zero errors.
4. Run Playwright targeted M2 suite:
   ```powershell
   cd apps/web
   npx playwright test tests/e2e/vnext-refinement.spec.js -g "(BADGE-01|HOVER-01|CORAL-01|CORAL-02)" --trace off
   ```
   *Expected*: `4 passed`.
