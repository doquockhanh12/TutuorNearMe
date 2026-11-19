## 2026-11-02T15:51:38Z
You are Worker M1 for TutorNearMe vNext Web UI refinement.
Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m1_1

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
1. In `tokens.css`: Replace the legacy indigo brand primary aliases with the new warm semantic system:
   - `--brand-primary: #e0483a;` (Warm Coral Bloom 600)
   - `--brand-primary-hover: #c53030;`
   - `--brand-primary-light: #fff0ed;`
   - `--brand-primary-glow: rgba(224, 72, 58, 0.28);`
   - `--brand-dark: #18213b;` (Midnight Obsidian for text, structure, dark CTAs)
   - `--surface-page: #faf8f6;` (Warm Alabaster canvas, replacing icy #fafbfe)
   - Functional status tokens:
     * `--status-success: #059669;` (Growth Emerald)
     * `--status-kyc: #0f766e;` (Deep Marine Teal for verified identity)
     * `--status-warning: #d97706;` (Warm Honey Amber)
     * `--status-danger: #dc2626;` (Vivid Crimson)
     * `--status-escrow: #7c3aed;` (Royal Amethyst)
     * `--status-neutral: #64748b;` `--status-neutral-bg: #f1f5f9;` `--status-neutral-border: #cbd5e1;`
   - Maintain backward compatibility aliases (`--brand-tutor-blue`, `--brand-home-blue`, `--color-brand`) to ensure tests like `income.spec.js` pass.
2. In `global.css` & `components.css`:
   - Update focus rings and primary inputs to use `var(--brand-primary)` and warm glow.
   - Update `.button--primary` to use `var(--brand-primary)` and warm button shadow.
   - Update `.filter-pill.is-active`, `.tab-pill.is-active` to use `var(--brand-primary)`.
3. In role stylesheets:
   - Harmonize Public, Auth, Learner, Tutor, Admin, SuperAdmin. Remove legacy overrides (like `--brand-primary: #4338ca` in Learner, `--primary: #3525cd` in Tutor, `#2563eb` in Public/Admin/SuperAdmin).
   - Create `.coral-badge-3d--neutral` for demo profiles.
4. Verify by running:
   `npm --prefix apps/web test` (ensure all 375 tests pass)
   `npm --prefix apps/web run build` (ensure clean production build)
5. Document all edits and verification outputs in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m1_1\handoff.md`.
6. Send a message to orchestrator when complete.
