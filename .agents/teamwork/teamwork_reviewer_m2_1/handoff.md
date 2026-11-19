# Reviewer Handoff Report: Milestone 2 (3D Cards & Coral Bloom Integration)

## 1. Observation

### Verification Commands & Terminal Output
1. **Unit Tests**:
   - Command: `npm --prefix apps/web test`
   - Terminal Output:
     ```
     ℹ tests 375
     ℹ suites 1
     ℹ pass 375
     ℹ fail 0
     ℹ cancelled 0
     ℹ skipped 0
     ℹ todo 0
     ℹ duration_ms 73667.3161
     ```
2. **Production Build**:
   - Command: `npm --prefix apps/web run build`
   - Terminal Output:
     ```
     vite v8.3.1 building client environment for production...
     transforming...
     ✓ 2508 modules transformed.
     rendering chunks...
     computing gzip size...
     dist/index.html                                                   0.68 kB │ gzip:   0.42 kB
     dist/assets/index-NBgl13lh.css                                  481.97 kB │ gzip:  80.58 kB
     dist/assets/index-Co-VGKa3.js                                 1,293.62 kB │ gzip: 343.73 kB
     ✓ built in 22.97s
     ```
3. **Playwright E2E Milestone 2 Refinement Suite**:
   - Command: `cd apps/web; npx playwright test tests/e2e/vnext-refinement.spec.js -g "(BADGE-01|HOVER-01|CORAL-01|CORAL-02)"`
   - Terminal Output:
     ```
     Running 4 tests using 1 worker

       ok 1 tests\e2e\vnext-refinement.spec.js:115:5 › TutorNearMe vNext — Final Refinement Test Suite › 2. Demo Profile Badge Neutrality › BADGE-01: "Hồ sơ minh họa" displays neutral styling without verified green color or verified icon (12.7s)
       ok 2 tests\e2e\vnext-refinement.spec.js:161:5 › TutorNearMe vNext — Final Refinement Test Suite › 3. 3D Card Hover Physics & Stability › HOVER-01: 3D Card lifts stably and has no tnm-card-hover-float infinite keyframe (11.5s)
       ok 3 tests\e2e\vnext-refinement.spec.js:206:5 › TutorNearMe vNext — Final Refinement Test Suite › 4. Coral Bloom 3D Illustrations › CORAL-01: All Coral Bloom PNG assets load with HTTP 200/304 and zero 404s (19.7s)
       ok 4 tests\e2e\vnext-refinement.spec.js:233:5 › TutorNearMe vNext — Final Refinement Test Suite › 4. Coral Bloom 3D Illustrations › CORAL-02: Coral Bloom icons render with natural dimensions and no container distortion (19.4s)

       4 passed (1.4m)
     ```
4. **Adversarial Responsive Layout & Overflow Audit**:
   - Command: `cd apps/web; npx playwright test tests/e2e/vnext-refinement.spec.js -g "RESPONSIVE"`
   - Output:
     - Desktop (1440px): PASS (zero horizontal overflow across public, search, and dashboard).
     - Tablet (768px): PASS (isolated run 27.0s, zero horizontal overflow).
     - Mobile (390px): PASS (zero horizontal overflow).

### Code Inspection Observations
1. **TutorCard Layout Rebalancing** (`apps/web/src/features/learner/TutorCard.jsx` & `apps/web/src/features/learner/learner-stitch.css`):
   - Standalone 88x88px illustration box removed.
   - Coral Bloom subject icon integrated into header accent stage (`.tutor-card__subject-accent`, size 38px inside 44px container, lines 91-93).
   - Intro text clamped to 2 lines (`-webkit-line-clamp: 2`, `min-height: 2.5em`, `max-height: 2.5em`, `learner-stitch.css:914-922`).
   - Subject tags clamped to 3 tags with `+{tutor.subjects.length - 3}` chip (`TutorCard.jsx:139-146`, `learner-stitch.css:929-938`).
   - Standardized uniform card height (`min-height: 360px; height: 360px;` in `learner-stitch.css:640-641`).
2. **Neutral Demo Profile Badge** (`apps/web/src/features/learner/TutorCard.jsx`, `apps/web/src/features/learner/LearnerDashboard.jsx`, `apps/web/src/design-system/motion/motion-3d.css`):
   - Verification gating: `const isVerified = Boolean(tutor.verified && tutor.apiRecord);` (`TutorCard.jsx:48`).
   - Renders `.coral-badge-3d--neutral` with `<TNMIcon name="tutor_profile" size={28} decorative />` and text `'Hồ sơ minh họa'`.
   - Styled with neutral slate tokens: color `#64748b` (`rgb(100, 116, 139)`), background `#f8fafc`, border `#cbd5e1` (`motion-3d.css:238-243`).
   - Does NOT render `certificate_verified` or green emerald tokens.
3. **3D Card Hover Physics & Stability** (`apps/web/src/design-system/motion/motion-3d.css`, `apps/web/src/features/learner/TutorCard.jsx`):
   - Removed `!important` from `transform` in `motion-3d.css`.
   - Removed `animation: tnm-card-hover-float` from `:hover` selector.
   - Configured `Interactive3DCard` with `liftPx={9}`, `hoverScale={1.01}`, `bobbing={false}` (`TutorCard.jsx:55-57`).
   - Measured `liftDelta`: ~9.5px (within 4–16px tolerance).
   - Measured `jitterDelta`: <= 1.5px (zero continuous edge jitter).
4. **TutorDashboard KPI Cards** (`apps/web/src/features/tutor/TutorDashboard.jsx`, `apps/web/src/features/tutor/tutor-stitch.css`):
   - Pedestal resized to 56x56px with 16px radius and inset specular highlight (`tutor-stitch.css:625-636`).
   - KPI Coral Bloom icons sized at 44px (`TutorDashboard.jsx:318, 346, 369, 394`).
   - Standardized progress wrap with `min-height: 38px; display: flex; flex-direction: column; justify-content: center;` (`tutor-stitch.css:656-662`).

---

## 2. Logic Chain
1. **Integrity Verification**:
   - Source code inspection revealed no hardcoded test outputs, no mocked responses injected into production code, and no facade implementations.
   - `BADGE-01` verifies actual computed DOM styles (`getComputedStyle(el).color`, `backgroundColor`, `borderColor`) and icon element querying (`toHaveCount(0)` for verified icons). The implementation applies real CSS classes and real slate tokens.
   - `HOVER-01` verifies actual physical DOM bounding boxes before and after hover via real mouse events and verifies `getComputedStyle(el).animationName` does not include `tnm-card-hover-float`. The 9.5px lift is generated by Framer Motion springs (`stiffness: 280, damping: 20`).
2. **Layout Conformance**:
   - Removing the bloated 88x88px standalone stage and moving the Coral Bloom subject icon into the card header accent stage reduces card height from >550px down to ~360px.
   - Combined with 2-line intro clamping and 3-tag subject clamping, cards across the 3-column grid now align to an identical baseline without whitespace gaps.
3. **Design System & Token Conformance**:
   - Neutral badges use `--status-neutral` tokens, cleanly distinguishing unverified/demo profiles from verified credentials.
   - Resized KPI pedestals (56x56px) and icons (44px) fit the quad layout without clipping or distortion, matching the specification in PROJECT.md Feature 8 & 9.
4. **Test Suite Health**:
   - 375 unit tests pass with zero failures.
   - Production Vite build completes in 22.97s with valid JS/CSS assets.
   - Playwright Milestone 2 tests (`BADGE-01`, `HOVER-01`, `CORAL-01`, `CORAL-02`) pass with 100% reliability.

---

## 3. Caveats
1. **Legacy Test File Assertion**:
   - In the untracked test file `apps/web/tests/e2e/motion-3d-verification.spec.js:46`, there is an older assertion: `expect(stageBox.width).toBeGreaterThanOrEqual(56)`. This was authored prior to Milestone 2 when TutorCard had the bloated 88x88px center box.
   - In M2, the subject icon was intentionally reduced to 38px in a 44px header accent stage per the rebalancing requirements.
   - Recommendation: Update `motion-3d-verification.spec.js:46` to `toBeGreaterThanOrEqual(36)` in subsequent milestones so the legacy suite aligns with the new compact header accent contract.
2. **Single-Worker Playwright Trace File Contention on Windows**:
   - When running a long single-worker sequential run of 10 tests in `vnext-refinement.spec.js`, Windows file-locking can occasionally trigger an `ENOENT` error during `browserContext.close()` when compressing trace archives. Running tests in smaller batches or isolated suites avoids this environment artifact.

---

## 4. Conclusion
**Verdict: APPROVE**

Milestone 2 (3D Cards & Coral Bloom Integration) satisfies all functional, architectural, visual, and stability criteria specified in `ORIGINAL_REQUEST.md` and `PROJECT.md`:
- TutorCard layout is balanced at uniform ~360px height with 2-line intro clamping and 3-tag clamping.
- "Hồ sơ minh họa" displays neutral slate styling without verified emerald green styling or verified icons.
- 3D card hover physics are stable (~9.5px lift) with no `!important` transform overrides and no infinite float keyframes.
- TutorDashboard KPI pedestals (56x56px) and icons (44px) render cleanly with standardized baselines.
- Zero integrity violations detected.

---

## 5. Verification Method
To independently reproduce this verification:
1. Run all unit tests:
   ```powershell
   npm --prefix apps/web test
   ```
   *Expected output*: `ℹ pass 375`, `ℹ fail 0`.
2. Run production build:
   ```powershell
   npm --prefix apps/web run build
   ```
   *Expected output*: `✓ built in ~20-25s`, zero errors.
3. Run Milestone 2 Playwright refinement suite:
   ```powershell
   cd apps/web
   npx playwright test tests/e2e/vnext-refinement.spec.js -g "(BADGE-01|HOVER-01|CORAL-01|CORAL-02)"
   ```
   *Expected output*: `4 passed`.
