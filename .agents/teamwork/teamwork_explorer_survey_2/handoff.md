# Handoff Report — Survey 2: 3D Cards, Coral Bloom Integration & Layouts

**Date:** 2026-11-02T15:52:00Z  
**Agent:** Survey Explorer 2 (`teamwork_explorer_survey_2`)  
**Target:** Orchestrator (`30f64620-88f1-4f59-b9cc-c88b3a3cd5c5`)  
**Status:** Complete  

---

## 1. Observation

### Observation 1.1: Animation Ownership Conflict & Hover Jitter
- **File:** `apps/web/src/design-system/motion/motion-3d.css`, lines 104–116:
  ```css
  [data-3d-surface="true"]:hover,
  [data-3d-surface="true"][data-3d-hover="true"],
  .interactive-3d-card.is-3d-hovered {
    z-index: 6;
    box-shadow: var(--card-3d-shadow-hover) !important;
    border-color: rgba(99, 102, 241, 0.48) !important;
  }

  [data-3d-surface="true"]:hover,
  [data-3d-surface="true"][data-3d-hover="true"] {
    transform: perspective(1100px) translate3d(0, -15px, 16px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.022) !important;
    animation: tnm-card-hover-float 2.6s ease-in-out infinite alternate;
  }
  ```
- **File:** `apps/web/src/design-system/motion/MotionSystem.jsx`, lines 263–279:
  ```jsx
  <MotionTag
    ref={cardRef}
    onMouseEnter={handleMouseEnter}
    onMouseMove={handleMouseMove}
    onMouseLeave={handleMouseLeave}
    style={
      prefersReduced
        ? style
        : {
            rotateX,
            rotateY,
            y,
            scale,
            transformPerspective: 1100,
            ...style,
          }
    }
  ```
- **File:** `apps/web/src/design-system/motion/motion-3d.css`, lines 193–200:
  ```css
  @keyframes tnm-card-hover-float {
    0% {
      transform: perspective(1100px) translate3d(0, -14px, 16px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.022);
    }
    100% {
      transform: perspective(1100px) translate3d(0, -20px, 22px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.026);
    }
  }
  ```
- **File:** `apps/web/src/design-system/motion/MotionSystem.jsx`, lines 437–473 & lines 497–503:
  `ViewportMotionOrchestrator` uses `MutationObserver` to scan DOM and attach native `pointermove`, `pointerenter`, `pointerleave` listeners to all `.tutor-card`, `.class-card`, etc., setting `--card-rx`, `--card-ry` and `data-3d-surface="true"`.
- **File:** `apps/web/src/features/learner/TutorCard.jsx`, lines 49–58:
  ```jsx
  <Interactive3DCard
    as="article"
    id={`tutor-card-${tutor.id}`}
    data-3d-surface="true"
    className={`tutor-card ${tutor.featured ? 'tutor-card--featured' : ''} ${
      highlighted ? 'is-highlighted' : ''
    }`}
  >
  ```
  `TutorCard` combines `<Interactive3DCard>`, `data-3d-surface="true"`, and class `.tutor-card`. Thus, both Framer Motion and the CSS `!important` rule compete to control the card's `transform`. Furthermore, the 2.6s keyframe floating animation continuously changes `transform` between -14px and -20px, moving the CTA button while hovered and causing edge hover jitter.

---

### Observation 1.2: Misleading "Hồ sơ minh họa" Badge Styling
- **File:** `apps/web/src/features/learner/TutorCard.jsx`, lines 116–124:
  ```jsx
  <span className="tutor-card__verified coral-badge-3d">
    {Boolean(tutor.verified) ? (
      <TNMIcon name="certificate_verified" size={30} confirmed={true} animated decorative />
    ) : (
      <TNMIcon name="tutor_profile" size={30} animated decorative />
    )}
    {tutor.apiRecord ? 'Hồ sơ từ API' : 'Hồ sơ minh họa'}
  </span>
  ```
- **File:** `apps/web/src/features/learner/learner-stitch.css`, lines 730–742:
  ```css
  .learner-stitch .tutor-card__verified.coral-badge-3d {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px 4px 6px;
    border-radius: 999px;
    background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%);
    border: 1px solid rgba(16, 185, 129, 0.3);
    color: #065f46;
    font-size: 0.76rem;
    font-weight: 700;
    box-shadow: 0 2px 6px rgba(5, 150, 105, 0.1);
  }
  ```
- **File:** `apps/web/src/features/learner/learner.css`, line 77:
  ```css
  .tutor-card__verified { color: var(--color-success); font-weight: 700; }
  ```
- **File:** `apps/web/src/features/learner/LearnerDashboard.jsx`, lines 73–76:
  ```jsx
  <span className="stitch-status coral-badge-3d coral-badge-3d--verified">
    <TNMIcon name="certificate_verified" confirmed={true} size={32} decorative />
    {isApiMode() ? 'Hồ sơ API local' : 'Thông tin demo'}
  </span>
  ```
  `TutorCard.jsx` unconditionally assigns the class `tutor-card__verified coral-badge-3d` even when `tutor.verified` is `false`. Because `learner-stitch.css` and `learner.css` assign success green (`#ecfdf5`, `#10b981`, `#065f46`), an unverified profile with text "Hồ sơ minh họa" appears visually identical to an officially verified profile.

---

### Observation 1.3: Card Layout, Proportions, and Dead Space
- **File:** `apps/web/src/features/learner/TutorCard.jsx`, lines 102–104:
  ```jsx
  <div className="tutor-card__illustration coral-illustration-stage card-3d-layer-media" aria-hidden="true">
    <TNMIcon name={subjectIcon} size={64} animated decorative />
  </div>
  ```
- **File:** `apps/web/src/features/learner/learner-stitch.css`, lines 698–713:
  ```css
  .learner-stitch .tutor-card__illustration {
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 4px auto 6px;
    width: 88px;
    height: 88px;
    padding: 10px;
    border-radius: 22px;
    background: radial-gradient(circle at 50% 35%, #ffffff 0%, #eef2ff 100%);
    border: 1px solid rgba(199, 210, 254, 0.7);
    box-shadow: 0 10px 24px -8px rgba(67, 56, 202, 0.12), inset 0 1px 0 rgba(255, 255, 255, 1);
    box-sizing: border-box;
  }
  ```
- **File:** `apps/web/src/features/learner/learner-stitch.css`, lines 628–642 & 925–928:
  ```css
  .learner-stitch .tutor-results-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 24px;
  }
  .learner-stitch .tutor-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 24px;
  }
  .learner-stitch .tutor-card__bottom {
    margin-top: auto;
    padding-top: 18px;
  }
  ```
  The standalone 88x88px `.tutor-card__illustration` box sits directly in the center column of `TutorCard` between the avatar/name and the rating/intro. This creates two competing visual centers (tutor avatar 72px vs subject illustration 88px), pushes the total card height above 500px, and causes large vertical dead space above `margin-top: auto` when comparing cards with different text lengths.

- **File:** `apps/web/src/features/learner/LearnerMyClasses.jsx`, line 155:
  When applications are present, `.myclass-proposals-list` is appended directly inside the class card, blowing out the height of that single card in the grid by 200–400px.

- **File:** `apps/web/src/features/tutor/TutorDashboard.jsx`, lines 317–319 & `tutor-stitch.css`, lines 625–632:
  In `TutorDashboard.jsx`:
  ```jsx
  <div className="tutor-stitch-kpi-card__icon" style={{ background: 'var(--surface-container)', color: 'var(--primary)' }}>
    <TNMIcon name="earnings_wallet" size={68} animated />
  </div>
  ```
  In `tutor-stitch.css`:
  ```css
  .tutor-stitch-kpi-card__icon {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-full);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  ```
  A 68px Coral Bloom 3D icon is rendered inside a 32px by 32px container, causing severe icon clipping / container distortion.
  Furthermore, each of the 4 KPI cards has an asymmetric bottom slot:
  - KPI 1: Progress bar + goal % + text link.
  - KPI 2: Text badge.
  - KPI 3: 5-star rating icons + disclaimer text.
  - KPI 4: Completion fraction + shield badge.
  This causes misaligned baseline metrics across the 4-column row.

---

### Observation 1.4: Coral Bloom 130 PNG Registry & Integrity
- **Test execution:** `npm --prefix apps/web test src/design-system/iconRegistry.test.js`
  ```
  > node --test src/design-system/iconRegistry.test.js
  ✔ 130 ready icons, 60+50+20 unique semantic IDs (4.6ms)
  ✔ all assets exist as 512x512 RGBA PNG and match SHA-256 manifest (344.3ms)
  ✔ three generations have stable names and source provenance (13.7ms)
  ✔ cross-role contexts and new auth/rank categories available (1.2ms)
  ℹ pass 4, fail 0
  ```
  All 130 multicolor 3D illustrations exist on disk under `apps/web/public/assets/icons/coral-bloom/static/` in 9 folders (`subjects`, `learner`, `tutor`, `learning`, `finance`, `safety`, `shared`, `auth`, `achievements`), are exact 512x512 RGBA PNGs, and match SHA-256 checksums in `icon-locations.json`.
- **File:** `apps/web/src/design-system/TNMIcon.jsx`, lines 60–63:
  ```js
  let resolvedSize = SIZE_PRESETS[size] || size;
  if (typeof resolvedSize === 'number') {
    resolvedSize = Math.max(28, resolvedSize);
  }
  ```
  Enforces a minimum floor of 28px. Calls passing `size={18}`, `size={20}`, `size={22}` (e.g. in `WalletSandboxPanel.jsx`, `TutorClassSearch.jsx`, `TutorClasses.jsx`) are automatically clamped to 28px.

---

## 2. Logic Chain

1. **Premise 1 (Animation):** Framer Motion in `Interactive3DCard` calculates pointer-tracked `rotateX`, `rotateY`, `y`, `scale` via `useSpring`. However, `motion-3d.css` declares `[data-3d-surface="true"]:hover { transform: ... !important; animation: tnm-card-hover-float 2.6s ... }`.
2. **Inference 1:** The CSS `!important` rule overrides Framer Motion's inline `transform` entirely during hover. As a result, the smooth spring physics are disabled and replaced by a rigid CSS transform plus an infinite vertical float (-14px to -20px).
3. **Inference 2 (Jitter):** When hovering near the bottom boundary of a card, lifting -15px to -20px shifts the card upwards out from under the pointer. This triggers `mouseleave`, dropping the card down into the cursor, which immediately triggers `mouseenter`. This creates infinite high-frequency hover jitter.
4. **Inference 3 (Click Obstruction):** Because the card bobs continuously in keyframes, clicking a CTA button (`Xem hồ sơ`) is prone to click misses during the vertical oscillation.
5. **Premise 2 (Trust & Semantics):** `AGENTS.md` and `PRODUCT.md` mandate that demo profiles must never be confused with verified profiles.
6. **Inference 4:** In `TutorCard.jsx`, applying `.tutor-card__verified.coral-badge-3d` with emerald green background (`#ecfdf5`), border, and green text (`#065f46`) directly violates the trust mandate by giving unverified demo tutors a verified appearance.
7. **Premise 3 (Layout & Hierarchy):** An 88x88px standalone illustration box placed in the middle of `TutorCard` separates user identity from credentials and pushes card height past 500px.
8. **Inference 5:** Integrating the subject icon into the card header/avatar or beside subject tags will immediately reclaim ~90px of vertical space, eliminate dead space, and improve marketplace scannability across 3-column discovery grids.

---

## 3. Caveats

- **No Caveats on Assets:** The 130 PNG assets are 100% present, verified by automated unit tests, and do not suffer from network 404s.
- **Admin/SuperAdmin Scope:** Admin cards (`.admin-summary .stat-item`) already have a toned-down hover lift rule in `motion-3d.css` (`translate3d(0, -8px, 8px)`), but they still share the `ViewportMotionOrchestrator` DOM scanner. Any changes must preserve dense operational readability for Admin views.
- **Protected WeeklyTimeline:** `WeeklyTimeline` and schedule modals are explicitly excluded from `ViewportMotionOrchestrator` and must remain untouched.

---

## 4. Conclusion

The 3D card and Coral Bloom system is visually expressive and has complete asset integrity, but suffers from **four critical architectural defects**:
1. **Animation Conflict & Jitter:** CSS `transform: ... !important` and `tnm-card-hover-float` conflict with Framer Motion, causing hover jitter and moving CTA click targets.
2. **Misleading Demo Badge:** "Hồ sơ minh họa" uses the green verified class (`.tutor-card__verified`), presenting an unverified profile as verified.
3. **Card Layout Bloat:** `TutorCard` is over 500px tall with an unnecessary 88x88px subject illustration box in the middle, creating dead space and reducing comparability.
4. **Sizing Disconnect:** 68px Coral Bloom icons are crammed into 32px CSS containers in `TutorDashboard.jsx`, and <28px icons in lists are clamped, creating layout bumps.

### Concrete Recommendations for Implementation:

1. **Animation Ownership & Stability:**
   - In `motion-3d.css`, remove `!important` from `transform` on `[data-3d-surface="true"]:hover`.
   - Remove the infinite `tnm-card-hover-float` keyframe animation on hover. A card should lift to a stable spring position (suggested 8–10px lift instead of 15–20px) without continuous bobbing.
   - Designate Framer Motion (`Interactive3DCard`) as the sole owner of 3D tilt and hover springs.
2. **Neutral "Hồ sơ minh họa" Badge:**
   - In `TutorCard.jsx`, conditionally branch the badge class:
     ```jsx
     <span className={`coral-badge-3d ${tutor.verified ? 'coral-badge-3d--verified' : 'coral-badge-3d--neutral'}`}>
       {tutor.verified ? (
         <TNMIcon name="certificate_verified" size={28} confirmed={true} decorative />
       ) : (
         <TNMIcon name="tutor_profile" size={28} decorative />
       )}
       {tutor.apiRecord ? 'Hồ sơ từ API' : 'Hồ sơ minh họa'}
     </span>
     ```
   - In CSS, style `.coral-badge-3d--neutral`:
     `background: #f1f5f9; border: 1px solid #cbd5e1; color: #475569; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);`
3. **TutorCard Layout Optimization:**
   - Remove the standalone `.tutor-card__illustration` box from between identity and rating.
   - Place the subject Coral Bloom icon (36–40px) as a neat accent badge either:
     - In the header beside the avatar/university, or
     - Next to the subject badges row.
   - Enforce `-webkit-line-clamp: 2` with fixed line height on `.tutor-card__intro` across all stylesheets.
   - Limit subject badges to 3 with a "+N" overflow chip.
   - Result: Uniform ~390px card height, no dead space, high scannability.
4. **Dashboard & Container Sizing Alignment:**
   - In `tutor-stitch.css`, update `.tutor-stitch-kpi-card__icon` from `32px` to `52px x 52px` (or render `<TNMIcon size={36}>`), preventing 68px icon clipping.
   - In `LearnerDashboard.jsx`, ensure `Stat` cards use aligned 48–56px stages.
   - Standardize KPI card bottom slots to a fixed min-height (38px) for aligned baselines.

---

## 5. Verification Method

1. **Verify Asset Integrity:**
   Run:
   ```powershell
   npm --prefix apps/web test src/design-system/iconRegistry.test.js
   ```
   *Expected:* All 4 tests pass, confirming 130 PNGs and SHA-256 hashes.

2. **Verify Build Integrity:**
   Run:
   ```powershell
   npm --prefix apps/web run build
   ```
   *Expected:* Vite build completes with zero errors.

3. **Verify Motion & Hover Jitter in Browser:**
   - Navigate to `/learner/search`.
   - Hover mouse along the bottom 5px edge of a `TutorCard`.
   - *Verification Criteria:* The card must lift smoothly without flickering/jittering, and the CTA button must not bob continuously up and down.
   - Check that clicking "Xem hồ sơ" registers immediately without miss-clicks.

4. **Verify Badge Neutrality:**
   - On `/learner/search`, inspect an unverified tutor card (e.g. demo tutor).
   - *Verification Criteria:* The badge text "Hồ sơ minh họa" displays a neutral slate background (`#f1f5f9`) and slate text (`#475569`), with NO green background, border, or checkmark.

5. **Verify KPI Icon Containment:**
   - Navigate to `/tutor/dashboard`.
   - Inspect the 4 KPI quad cards.
   - *Verification Criteria:* Icons for `earnings_wallet`, `schedule`, `trophy_reward`, `progress_growth` fit comfortably within their icon containers without being clipped by a 32px circular overflow.
