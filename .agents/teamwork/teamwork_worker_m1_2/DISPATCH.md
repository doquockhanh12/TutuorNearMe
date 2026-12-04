## 2026-11-02T16:09:22Z
You are Worker M1 (Replacement Generation 2) for TutorNearMe vNext Web UI refinement.
Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m1_2

First, read `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`, `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`, and especially the Survey 1 technical report: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_survey_1\handoff.md`.
Follow repo rules in AGENTS.md (protect uncommitted changes, do not touch backend or database).

DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

Your exclusive file write ownership:
- `apps/web/src/styles/tokens.css`
- `apps/web/src/styles/global.css`
- `apps/web/src/components/components.css`
- `apps/web/src/features/public/public.css`
- `apps/web/src/features/public/help.css`
- `apps/web/src/features/auth/auth.css`
- `apps/web/src/features/learner/learner.css`
- `apps/web/src/features/learner/learner-stitch.css`
- `apps/web/src/features/tutor/tutor.css`
- `apps/web/src/features/tutor/tutor-stitch.css`
- `apps/web/src/features/admin/admin.css`
- `apps/web/src/features/super-admin/super-admin.css`

Your task: Implement Milestone 1 (Visual Identity & Semantic Token Unification):
1. In `tokens.css`:
   Replace lines 180-213 with the new semantic token architecture:
   - `--brand-primary: #e0483a;` (Warm Coral Bloom 600)
   - `--brand-primary-hover: #c53030;`
   - `--brand-primary-light: #fff0ed;`
   - `--brand-primary-glow: rgba(224, 72, 58, 0.28);`
   - `--brand-dark: #18213b;` (Midnight Obsidian)
   - `--brand-dark-hover: #0f1629;`
   - `--surface-page: #faf8f6;` (Warm Alabaster Canvas)
   - `--surface-card: #ffffff;`
   - `--surface-warm: #fff9f5;`
   - `--surface-pill-neutral: #f3f1ed;`
   - Semantic Status Tokens:
     * `--status-success: #059669;` `--status-success-bg: #ecfdf5;` `--status-success-border: #a7f3d0;`
     * `--status-kyc: #0f766e;` `--status-kyc-bg: #f0fdfa;` `--status-kyc-border: #99f6e4;`
     * `--status-warning: #d97706;` `--status-warning-bg: #fffbeb;` `--status-warning-border: #fde68a;`
     * `--status-danger: #dc2626;` `--status-danger-bg: #fef2f2;` `--status-danger-border: #fecaca;`
     * `--status-escrow: #7c3aed;` `--status-escrow-bg: #f5f3ff;` `--status-escrow-border: #ddd6fe;`
     * `--status-neutral: #64748b;` `--status-neutral-bg: #f1f5f9;` `--status-neutral-border: #cbd5e1;`
   - Backward Compatibility Aliases:
     * `--color-brand: var(--brand-primary);`
     * `--color-brand-dark: var(--brand-primary-hover);`
     * `--color-brand-light: var(--brand-primary-light);`
     * `--brand-home-blue: var(--brand-primary);`
     * `--brand-tutor-blue: var(--brand-primary);`
   - Update `--shadow-3d-button` around line 122 to warm coral glow: `0 6px 18px -2px rgba(224, 72, 58, 0.40), 0 2px 6px -1px rgba(224, 72, 58, 0.22);`.
2. In `global.css` & `components.css`:
   - Update focus-visible to outline `2px solid var(--brand-primary)` and warm glow.
   - Update `.button--primary` to `background: var(--brand-primary);` and hover `var(--brand-primary-hover);`.
   - Update `.filter-pill.is-active`, `.tab-pill.is-active`, `.category-pill.is-active` to `background: var(--brand-primary)`.
   - Add `.coral-badge-3d--neutral`:
     `background: var(--status-neutral-bg, #f1f5f9) !important; border: 1px solid var(--status-neutral-border, #cbd5e1) !important; color: var(--status-neutral, #64748b) !important; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);`
3. In role stylesheets:
   - `public.css`: Update `.public-brand__mark` and `.public-hero--home` to dusk gradient `linear-gradient(130deg, #18213b 0%, #2a1b3d 60%, #3d1728 100%)`. Replace `.public-header__blue` and `.public-btn--blue` with `var(--brand-primary)`.
   - `learner-stitch.css`: Remove `--brand-primary: #4338ca` override so it inherits root token.
   - `tutor-stitch.css`: Set `--primary: var(--brand-primary)` and deprecate `#3525cd`.
   - `admin.css` & `super-admin.css`: Replace hardcoded `#2563eb` with `var(--brand-primary)` and `#1d4ed8` with `var(--brand-dark)`.
4. Verify by running:
   `npm --prefix apps/web test` (ensure all 375 tests pass)
   `npm --prefix apps/web run build` (ensure clean production build)
5. Document all edits and verification outputs in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m1_2\handoff.md`.
6. Send a message to orchestrator when complete.

## 2026-11-02T16:28:18Z
**Context**: Milestone 1 (Tokens & Role Stylesheets)
**Content**: Verified your token edits in `tokens.css`, `components.css`, and role sheets. Are the unit tests (`npm --prefix apps/web test`) and build verification (`npm --prefix apps/web run build`) completing?
**Action**: Please produce `handoff.md` and report when done.
