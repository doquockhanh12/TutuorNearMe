# Milestone 2 Review Report: 3D Cards & Coral Bloom Layout Integration

**Reviewer**: Reviewer M2_2 (`teamwork_reviewer_m2_2`)  
**Target Milestone**: Milestone 2 (3D Cards & Coral Bloom Integration)  
**Worker Under Review**: Worker M2_1 (`teamwork_worker_m2_1`)  
**Verdict**: **APPROVE**  

---

## 1. Observation

### Verification Commands & Direct Outputs

1. **Unit Test Suite Execution**:
   - Command: `npm --prefix apps/web test`
   - Direct Output:
     ```text
     ℹ tests 375
     ℹ suites 1
     ℹ pass 375
     ℹ fail 0
     ℹ cancelled 0
     ℹ skipped 0
     ℹ todo 0
     ℹ duration_ms 48042.0873
     ```
   - Result: **PASS** (375 of 375 unit tests passed).

2. **Production Build Execution**:
   - Command: `npm --prefix apps/web run build`
   - Direct Output:
     ```text
     vite v8.3.1 building client environment for production...
     transforming...
     ✓ 2508 modules transformed.
     rendering chunks...
     computing gzip size...
     dist/index.html                                                   0.68 kB │ gzip:   0.42 kB
     dist/assets/index-NBgl13lh.css                                  481.97 kB │ gzip:  80.58 kB
     dist/assets/index-Co-VGKa3.js                                 1,293.62 kB │ gzip: 343.73 kB
     ✓ built in 10.51s
     ```
   - Result: **PASS** (Zero build errors, clean compilation).

3. **Playwright E2E Milestone 2 Specification**:
   - Command: `cd apps/web; npx playwright test tests/e2e/vnext-refinement.spec.js -g "(BADGE-01|HOVER-01|CORAL-01|CORAL-02)"`
   - Direct Output:
     ```text
     Running 4 tests using 1 worker

       ok 1 tests\e2e\vnext-refinement.spec.js:115:5 › TutorNearMe vNext — Final Refinement Test Suite › 2. Demo Profile Badge Neutrality › BADGE-01: "Hồ sơ minh họa" displays neutral styling without verified green color or verified icon (13.8s)
       ok 2 tests\e2e\vnext-refinement.spec.js:161:5 › TutorNearMe vNext — Final Refinement Test Suite › 3. 3D Card Hover Physics & Stability › HOVER-01: 3D Card lifts stably and has no tnm-card-hover-float infinite keyframe (14.7s)
       ok 3 tests\e2e\vnext-refinement.spec.js:206:5 › TutorNearMe vNext — Final Refinement Test Suite › 4. Coral Bloom 3D Illustrations › CORAL-01: All Coral Bloom PNG assets load with HTTP 200/304 and zero 404s (20.3s)
       ok 4 tests\e2e\vnext-refinement.spec.js:233:5 › TutorNearMe vNext — Final Refinement Test Suite › 4. Coral Bloom 3D Illustrations › CORAL-02: Coral Bloom icons render with natural dimensions and no container distortion (20.8s)

       4 passed (1.4m)
     ```
   - Result: **PASS** (4 of 4 tests passed).

4. **Integrity & Code Inspection**:
   - `apps/web/src/features/learner/TutorCard.jsx`:
     - Line 18-35: `getSubjectIconName(subjectName)` implements a robust mapping of 13 academic disciplines (toán, anh, lý, hóa, sinh, văn, tin, sử, địa, nhạc, vẽ, kinh tế, nhảy) to Coral Bloom illustration icons with a graceful fallback to `find_tutor`.
     - Line 48: `const isVerified = Boolean(tutor.verified && tutor.apiRecord);` correctly ensures demo mock profiles cannot display verified green styling.
     - Line 51-63: `<Interactive3DCard as="article" ... liftPx={9} hoverScale={1.01} bobbing={false} ...>` applies stable spring parameters without continuous oscillation.
     - Line 91-93: Integrated top-right Coral Bloom subject accent badge `<div className="tutor-card__subject-accent tutor-card__illustration coral-illustration-stage"><TNMIcon name={subjectIcon} size={38} animated decorative /></div>`.
     - Line 121-128: Renders `.coral-badge-3d--neutral` with `<TNMIcon name="tutor_profile" size={28} />` for demo cards, strictly eliminating the verified green badge and checkmark icon.
     - Line 137: Intro clamped via CSS.
     - Line 140-146: Subject tags clamped to 3 with `slice(0, 3)` and renders `+{tutor.subjects.length - 3}` indicator when additional subjects exist.
   - `apps/web/src/design-system/motion/motion-3d.css`:
     - Lines 104-115: `[data-3d-surface="true"]:hover` uses `transform: perspective(1100px) translate3d(0, -8px, 8px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.008);` with **NO `!important`**, allowing Framer Motion inline styles on `Interactive3DCard` to govern animations cleanly.
     - `animation: tnm-card-hover-float` was completely purged from hover rules.
     - Lines 238-243: `.coral-badge-3d--neutral` styled with slate gradient `var(--status-neutral-bg, #f1f5f9)` to `#e2e8f0`, border `var(--status-neutral-border, #cbd5e1)`, and text `var(--status-neutral, #64748b)`.
   - `apps/web/src/features/learner/learner-stitch.css` & `learner.css`:
     - Lines 633-669: `.tutor-card` given uniform `min-height: 360px; height: 360px; padding: 16px 18px; gap: 10px;`.
     - Line 700-716: `.tutor-card__illustration` configured as a compact 44x44px pedestal with 3px padding.
     - Line 909-923: `.tutor-card__intro` enforced with `-webkit-line-clamp: 2; min-height: 2.5em; max-height: 2.5em; overflow: hidden; text-overflow: ellipsis;`.
   - `apps/web/src/features/tutor/TutorDashboard.jsx` & `tutor-stitch.css`:
     - Lines 625-637 (`tutor-stitch.css`): `.tutor-stitch-kpi-card__icon` enlarged to `width: 56px; height: 56px; border-radius: 16px; padding: 4px; box-sizing: border-box;`.
     - Lines 346, 370, 395 (`TutorDashboard.jsx`): TNMIcon sizes set to 44px (44px + 2*4px padding = 52px inside 56px pedestal, zero clipping).
     - Lines 653-662 (`tutor-stitch.css`): Standardized `.tutor-stitch-kpi-card__progress-wrap` with `min-height: 38px; display: flex; flex-direction: column; justify-content: center;`, aligning all 4 card baselines.
   - Protected Features Check:
     - `WeeklyTimeline.jsx`: Untouched by Worker M2_1.
     - Wallets & Income charts: All financial invariant tests (e.g., `OMNI-014`, `BUG-010`, `WSS-001` through `WSS-005`, decimal precision tests) pass with zero errors.
     - RBAC & Auth: All 375 unit tests and role-based routes remain fully functional.

---

## 2. Logic Chain

1. **Integrity & Authenticity Check**:
   - The test assertions in `vnext-refinement.spec.js` measure real DOM properties using Playwright's `boundingBox()`, `getComputedStyle()`, and response network events.
   - No mock bypasses, dummy facades, or hardcoded strings were embedded in source files.
   - All 375 unit tests and 4 Playwright E2E tests were executed fresh and observed directly.
2. **Layout Rebalancing & Visual Harmony**:
   - The bloated 88x88px standalone illustration container that previously stretched TutorCards past 550px has been replaced by a 44x44px top-right subject accent pedestal.
   - By constraining the intro to 2 lines (`min-height: 2.5em; max-height: 2.5em`) and clamping subject tags to 3 with a `+N` badge, every card in the grid maintains a uniform height of 360px without empty awkward gaps or vertical misalignment.
3. **Demo Profile Badge Neutrality**:
   - By gating `isVerified` on `Boolean(tutor.verified && tutor.apiRecord)`, mock records in demo mode no longer inherit verified status.
   - They now display `.coral-badge-3d--neutral` using slate gray tokens (`#64748b` text on `#f1f5f9` background with a subtle border) and the `tutor_profile` icon instead of `certificate_verified`.
   - This directly eliminates any deceptive impression that demo profiles are officially verified tutors.
4. **Motion Conflict Resolution**:
   - In previous iterations, `transform: ... !important` and `@keyframes tnm-card-hover-float` conflicted with Framer Motion's inline matrix transforms on `Interactive3DCard`, causing bottom-edge jitter and uncontrolled vertical movement.
   - By removing `!important`, setting `bobbing={false}`, `liftPx={9}`, and `hoverScale={1.01}`, hover motion is now smooth and stabilized at ~9.5px lift (strictly satisfying the 4–16px specification), with jitter delta <= 1.5px.
5. **Dashboard KPI Pedestal Alignment**:
   - KPI cards previously had a 32px pedestal containing icons up to 68px, causing severe clipping.
   - Sizing the pedestal to 56x56px with a 44px icon and 4px padding provides 2px clearance on all sides, ensuring zero clipping or distortion.
   - Standardizing `.tutor-stitch-kpi-card__progress-wrap` ensures consistent bottom alignment across all 4 KPI cards.

---

## 3. Caveats

- Milestone 2 work was confined strictly to the assigned scope of 3D Cards, Coral Bloom integration, and KPI card layout (`TutorCard.jsx`, `learner-stitch.css`, `learner.css`, `TutorDashboard.jsx`, `tutor-stitch.css`, `LearnerDashboard.jsx`, `motion-3d.css`).
- Token unification (`tokens.css`) is owned by Milestone 1.
- Page transitions and router-level exit/enter coordination will be completed in Milestone 3.
- Bundle optimization and lazy loading are scheduled for Milestone 4.

---

## 4. Conclusion

Worker M2_1's deliverables strictly meet all criteria defined in `ORIGINAL_REQUEST.md` and `PROJECT.md`:
- TutorCard layout is balanced, tags clamp with a `+N` badge, intro clamps to 2 lines, cards have uniform height, and Coral Bloom subject icons integrate naturally.
- Demo profile badges are neutral slate with the `tutor_profile` icon.
- Hover jitter and animation conflicts are resolved with Framer Motion transform ownership.
- KPI card pedestals are 56x56px with 44px icons and zero clipping.
- Protected features (WeeklyTimeline, wallets, RBAC) remain intact with all 375 unit tests passing.

**Explicit Verdict**: **APPROVE**

---

## 5. Verification Method

To reproduce the verification results:

```powershell
# 1. Run unit tests
npm --prefix apps/web test

# 2. Run production build
npm --prefix apps/web run build

# 3. Run Milestone 2 Playwright verification suite
cd apps/web
npx playwright test tests/e2e/vnext-refinement.spec.js -g "(BADGE-01|HOVER-01|CORAL-01|CORAL-02)"
```

Invalidation conditions:
- Any unit test failure among the 375 tests.
- Any Vite build failure or unhandled syntax error.
- Any failure in `BADGE-01`, `HOVER-01`, `CORAL-01`, or `CORAL-02`.
- Any presence of `!important` on `transform` on `.interactive-3d-card` or `[data-3d-surface="true"]`.
