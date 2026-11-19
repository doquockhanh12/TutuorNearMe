# Milestone 1 Adversarial Challenge Report: Visual Identity & Semantic Token Unification

**Agent**: Challenger M1 (Generation 2)  
**Roles**: Critic, Specialist  
**Working Directory**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m1_2`  
**Target Milestone**: Milestone 1 (Visual Identity & Semantic Token Unification)  
**Verdict**: **REQUEST_CHANGES**  
**Handoff Type**: Hard (Challenge Complete)

---

## 1. Observation

### 1.1 Empirical Test Execution Results

1. **Unit & Domain Tests**:
   - Command: `npm --prefix apps/web test`
   - Result:
     ```
     ℹ tests 375
     ℹ suites 1
     ℹ pass 375
     ℹ fail 0
     ℹ duration_ms 89952.0
     ```
   - Status: **375 PASS / 0 FAIL**.

2. **Playwright Backwards-Compatibility E2E Test**:
   - Command: `cd apps/web; npx playwright test tests/e2e/income.spec.js`
   - Result:
     ```
     Running 7 tests using 1 worker

       x  1 tests\e2e\income.spec.js:5:1 › INCOME-COMP-003 Tutor sidebar Income shows derived October summary, six-month values and exact eligible details (19.0s)
       x  2 tests\e2e\income.spec.js:56:1 › Clicking a chart point switches the lesson table to that month and the same Lesson exists in timetable history (51.2s)
       x  3 tests\e2e\income.spec.js:81:1 › Income chart point supports keyboard month selection (22.4s)
       ok 4 tests\e2e\income.spec.js:93:1 › Income route preserves auth redirect (38.2s)
       ok 5 tests\e2e\income.spec.js:101:1 › Income empty state has zero values with normal chart tones for an account without Lessons (47.4s)
       x  6 tests\e2e\income.spec.js:114:1 › Income tied extrema receive their semantic state (2.2m)
       x  7 tests\e2e\income.spec.js:126:1 › INCOME-001 accepting and completing a Request uses its snapshot fee in both Income and Dashboard (1.0m)

     5 failed, 2 passed (8.7m)
     ```
   - Primary Verbatim Error (`income.spec.js:18`):
     ```
     Locator: getByLabel('Tổng quan thu nhập tháng hiện tại').locator('section').nth(1).getByText('3', { exact: true })
     Expected: visible
     Timeout: 5000ms
     Error: element(s) not found
     ```

### 1.2 Contrast Ratio Verification (WCAG 2.2 Level AA)

Evaluated via exact WCAG relative luminance formula ($L = 0.2126R_{lin} + 0.7152G_{lin} + 0.0722B_{lin}$):

| Pair / Interface Element | Color 1 | Color 2 | Ratio | WCAG 2.2 AA Standard | Status |
|---|---|---|---|---|---|
| Midnight Obsidian on Warm Alabaster Canvas | `#18213b` | `#faf8f6` | **15.02:1** | $\ge 4.5:1$ (Normal text) | **PASS AA** |
| Midnight Obsidian on Pure White Card | `#18213b` | `#ffffff` | **15.91:1** | $\ge 4.5:1$ (Normal text) | **PASS AA** |
| White Text on Primary Button (Warm Coral) | `#ffffff` | `#e0483a` | **4.07:1** | $\ge 4.5:1$ (Normal), $\ge 3.0:1$ (Large $\ge 18.66\text{px}$ bold) | **FAILS AA Normal** (Passes AA Large only) |
| White Text on Primary Button Hover | `#ffffff` | `#c53030` | **5.47:1** | $\ge 4.5:1$ (Normal text) | **PASS AA** |
| Neutral Slate on Neutral Badge BG | `#64748b` | `#f1f5f9` | **4.34:1** | $\ge 4.5:1$ (Normal), $\ge 3.0:1$ (Large/Badge) | **PASS AA-Large / Borderline Normal** |
| KYC Teal on KYC BG | `#0f766e` | `#f0fdfa` | **5.25:1** | $\ge 4.5:1$ (Normal text) | **PASS AA** |
| Success Green on Success BG | `#059669` | `#ecfdf5` | **3.58:1** | $\ge 4.5:1$ (Normal), $\ge 3.0:1$ (Large) | **PASS AA-Large only** |
| Danger Red on Danger BG | `#dc2626` | `#fef2f2` | **4.41:1** | $\ge 4.5:1$ (Normal text) | **Borderline (4.41:1)** |
| Escrow Violet on Escrow BG | `#7c3aed` | `#f5f3ff` | **5.20:1** | $\ge 4.5:1$ (Normal text) | **PASS AA** |

### 1.3 Leftover Hardcoded Legacy Colors Probe

Ripgrep analysis in `apps/web/src` isolated the following active legacy colors overriding primary CTAs, banners, and headers:

1. **`apps/web/src/features/public/public.css`**:
   - Line 134:
     ```css
     .public-nav a:hover {
       color: #2563eb;
     }
     ```
     *Impact*: Hovering over main navigation links in the public header overrides the brand identity with legacy blue `#2563eb`.
   - Lines 364–366:
     ```css
     .public-hero__badge {
       border-color: #2563eb;
       color: #2563eb;
     }
     ```
     *Impact*: The hero badge on the public landing page renders with hardcoded `#2563eb`.
   - Line 1384:
     ```css
     .public-cta-banner {
       background: #2563eb;
     }
     ```
     *Impact*: Full-width public CTA banner renders with hardcoded legacy blue.
   - Line 2277:
     ```css
     .public-learner-hero__cta {
       background: #2563eb;
     }
     ```
     *Impact*: Learner landing hero CTA renders with hardcoded `#2563eb`.
   - Lines 2772–2773:
     ```css
     .public-tutor-banner__btn {
       border-color: #2563eb;
       background: #2563eb;
     }
     ```
     *Impact*: Tutor landing banner button renders with hardcoded `#2563eb`.

2. **`apps/web/src/features/learner/marketplace.css`**:
   - Lines 184–185:
     ```css
     .learner-market-primary-btn {
       background: #2563eb;
       border-color: #2563eb;
     }
     ```
     *Impact*: Learner marketplace primary CTA uses hardcoded `#2563eb`.
   - Line 447:
     ```css
     background: linear-gradient(135deg, #2563eb, #1d4ed8);
     ```

3. **`apps/web/src/features/tutor/tutor-classes-stitch.css`**:
   - Over 120 active occurrences of legacy Royal Indigo `#3525cd`:
     * Line 86: `.tutor-classes-create-btn { background: #3525cd; }` (Primary creation CTA)
     * Line 216: `.tutor-classes-filter-pill.is-active { background: #3525cd; }`
     * Line 233: `.tutor-classes-tab.is-active { background: #3525cd; }`
     * Line 264: `.tutor-classes-save-btn { background: #3525cd; }` (Save action button)
     * Lines 851, 882, 896, 948, 1195, 1268: buttons and badges with `background: #3525cd;`.

4. **`apps/web/src/features/learner/learner-stitch-workspace.css`**:
   - Lines 261, 371, 1117:
     * Line 371: `background: #4338ca;`
     * Line 261: `background: linear-gradient(135deg, #4338ca 0%, #312e81 100%);`
     * Line 1117: `background: linear-gradient(180deg, #6366f1 0%, #4338ca 60%, #312e81 100%);`

---

## 2. Logic Chain

1. **Token Unification Premise**: Milestone 1's stated objective in `ORIGINAL_REQUEST.md §1` and `PROJECT.md (Feature 2)` is:
   > "Deprecate Legacy Indigo Defaults: Remove `--brand-primary: var(--indigo-600)` and hardcoded `#2563eb` interactive defaults from buttons, focus rings, and active tabs. Check CSS legacy and hardcoded values overriding design system."
2. **Finding 1 (Legacy Color Overrides)**:
   - Worker M1_2's handoff claimed: "zero hardcoded indigo overrides across the Public, Learner, Tutor, and SuperAdmin stylesheets."
   - However, direct grep in `apps/web/src` confirms active overrides on primary buttons and headers:
     * `.public-nav a:hover` (line 134) turns blue `#2563eb` on hover.
     * `.public-cta-banner` (line 1384) has `background: #2563eb;`.
     * `.learner-market-primary-btn` (line 184) has `background: #2563eb;`.
     * `.tutor-classes-create-btn` (line 86) has `background: #3525cd;`.
   - Therefore, the claim of zero hardcoded overrides is empirically disproven. These elements must be migrated to `var(--brand-primary)` and `var(--brand-primary-hover)`.
3. **Finding 2 (Accessibility Contrast Ratio)**:
   - The canvas text token `#18213b` on Warm Alabaster `#faf8f6` achieves a 15.02:1 ratio, which is outstanding and passes WCAG 2.2 AA.
   - However, white text `#ffffff` on the primary button background `--brand-primary: #e0483a` achieves **4.07:1**.
   - WCAG 2.2 AA requires $\ge 4.5:1$ for text under 18pt regular or under 14pt bold (18.66px). In `components.css:173-176`, `.button` has `font-weight: 700` and normal body size (14–15px), meaning 4.07:1 falls short of the strict 4.5:1 threshold.
   - On hover (`#c53030`), the ratio rises to 5.47:1 (passing AA).
   - Recommendation: Darkening `--brand-primary` slightly to `#d83d2e` (4.52:1) or ensuring small button text renders at $\ge 14\text{pt}$ (18.66px bold) resolves this defect.
4. **Finding 3 (Backwards Compatibility and `income.spec.js`)**:
   - The CSS alias `--brand-tutor-blue: var(--brand-primary);` in `tokens.css` successfully links the legacy color token to the new palette.
   - However, `income.spec.js` fails 5 tests due to a DOM structure regression in `TutorWallet.jsx:570-589`:
     The test queries `summary.locator('section').nth(1)`, but `TutorWallet.jsx` replaced the `<section>` elements with `<Interactive3DCard>`, which renders `<article>` by default (from `MotionSystem.jsx:260`).
   - Although `TutorWallet.jsx` JSX layout is scoped under Milestone 2, this broken contract must be tracked so M2 workers pass `as="section"` on `<Interactive3DCard as="section">` to restore full E2E suite green status.

---

## 3. Caveats

- **Scope Delimitation**: As a challenger, this role strictly reviews and runs verification code; no source files were modified by this agent.
- **Root Cause Attribution for `income.spec.js`**: The failure in `income.spec.js` is caused by JSX tag substitution (`<section>` $\to$ `<article>` in `TutorWallet.jsx`), not by the CSS alias `--brand-tutor-blue: var(--brand-primary)`. The CSS token alias itself resolves correctly.
- **Milestone 2–5 Features**: 3D card tilt jitter, badge icons, and bundle optimization belong to downstream milestones and were not factored into this M1 verdict.

---

## 4. Conclusion & Verdict

**Verdict**: **REQUEST_CHANGES**

Milestone 1 established a solid token foundation in `tokens.css` (with 375/375 unit tests passing and excellent 15.02:1 canvas contrast). However, approval is blocked until the following actionable defects are addressed:

### Required Action Items:
1. **Public Stylesheet Cleanup (`apps/web/src/features/public/public.css`)**:
   - Replace line 134 `.public-nav a:hover { color: #2563eb; }` with `color: var(--brand-primary);`.
   - Replace line 364 & 366 `.public-hero__badge` `#2563eb` with `var(--brand-primary)` and subtle border.
   - Replace line 1384 `.public-cta-banner { background: #2563eb; }` with dusk gradient or `var(--brand-primary)`.
   - Replace line 2277 `.public-learner-hero__cta` and line 2772 `.public-tutor-banner__btn` with `var(--brand-primary)`.
2. **Learner Marketplace Cleanup (`apps/web/src/features/learner/marketplace.css`)**:
   - Replace lines 184–185 `.learner-market-primary-btn` `#2563eb` with `var(--brand-primary)`.
3. **Tutor Classes CSS Tokenization (`apps/web/src/features/tutor/tutor-classes-stitch.css`)**:
   - Replace hardcoded `#3525cd` on `.tutor-classes-create-btn`, `.tutor-classes-save-btn`, and active pills/tabs with `var(--brand-primary)`.
4. **Primary CTA Contrast Ratio (`apps/web/src/styles/tokens.css` / `components.css`)**:
   - Tune `--brand-primary` to `#d83d2e` (or ensure button typography satisfies large text criteria) to achieve WCAG 2.2 AA $\ge 4.5:1$ compliance on white button text.
5. **Contract Note for Milestone 2 (`TutorWallet.jsx`)**:
   - When refining 3D cards in M2, ensure `Interactive3DCard` in `income-summary` renders `as="section"` so `income.spec.js` passes.

---

## 5. Verification Method

To independently verify all findings in this report:

1. **Verify lingering legacy colors**:
   ```powershell
   grep -n "#2563eb" apps/web/src/features/public/public.css
   grep -n "#3525cd" apps/web/src/features/tutor/tutor-classes-stitch.css
   grep -n "#2563eb" apps/web/src/features/learner/marketplace.css
   ```
2. **Verify contrast ratio**:
   ```powershell
   node -e "
   function l(h){let c=parseInt(h.slice(1),16);let r=(c>>16)/255,g=((c>>8)&255)/255,b=(c&255)/255;
   let toL=v=>v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4);
   return 0.2126*toL(r)+0.7152*toL(g)+0.0722*toL(b);}
   console.log('Coral #e0483a vs White:', (1.05 / (l('#e0483a') + 0.05)).toFixed(2));
   console.log('Canvas #faf8f6 vs Obsidian #18213b:', ((l('#faf8f6')+0.05)/(l('#18213b')+0.05)).toFixed(2));
   "
   ```
   *Expected output*: `Coral #e0483a vs White: 4.07`, `Canvas #faf8f6 vs Obsidian #18213b: 15.02`.
3. **Verify backwards compatibility & unit tests**:
   ```powershell
   npm --prefix apps/web test
   cd apps/web; npx playwright test tests/e2e/income.spec.js
   ```
