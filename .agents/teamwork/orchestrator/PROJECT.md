# Project: TutorNearMe vNext — Final Visual & UX Refinement

## Architecture
- **Framework**: React 19, Vite 8, React Router v7, Framer Motion, Tailwind CSS / Vanilla CSS tokens.
- **Application Target**: `apps/web` (54 routes across Public, Learner, Tutor, Admin, SuperAdmin).
- **Design Tokens**: `apps/web/src/styles/tokens.css` (single source of truth for semantic brand, surface, text, status, and shadow tokens).
- **Motion System**: `apps/web/src/design-system/motion/` (`MotionSystem.jsx`, `motion-3d.css`, `Interactive3DCard`, `ScrollReveal`).
- **Illustration System**: 130 Coral Bloom 3D PNGs under `apps/web/public/assets/icons/coral-bloom/static/` accessed via `TNMIcon.jsx` and `iconRegistry.js`.
- **Protected Business Features**: `WeeklyTimeline`, forms, wallets, chat, moderation, RBAC, timetable contracts, income chart contracts.

## Feature Inventory
| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Semantic Token System | Introduce Warm Coral primary (`#d83d2e`), Midnight Obsidian (`#18213b`), Warm Alabaster canvas (`#faf8f6`), and semantic status tokens (Emerald, Teal KYC, Amber, Crimson, Amethyst, Slate Neutral) in `tokens.css`. | M1 | Survey 1, ORIGINAL_REQUEST §1 |
| 2 | Deprecate Legacy Indigo Defaults | Remove `--brand-primary: var(--indigo-600)` and hardcoded `#2563eb` interactive defaults from buttons, focus rings, and active tabs. | M1 | Survey 1, ORIGINAL_REQUEST §1 |
| 3 | Role Theme Unification | Harmonize color schemes across Public, Learner, Tutor, Admin, SuperAdmin without breaking table density or visual clarity. | M1 | Survey 1, ORIGINAL_REQUEST §1 |
| 4 | Neutral Demo Profile Badge | Create `.coral-badge-3d--neutral` with slate styling so "Hồ sơ minh họa" never looks green or verified. | M1, M2 | Survey 1 & 2, ORIGINAL_REQUEST §2 |
| 5 | Resolve Animation Conflicts | Remove `transform: ... !important` and `@keyframes tnm-card-hover-float` from `motion-3d.css`. Give Framer Motion sole transform ownership on `Interactive3DCard`. | M2, M3 | Survey 2 & 3, ORIGINAL_REQUEST §4 |
| 6 | Eliminate Card Hover Jitter | Prevent bottom-edge hover jitter on 3D cards by stabilizing lift to 8-10px without continuous oscillation. | M2 | Survey 2, ORIGINAL_REQUEST §2 |
| 7 | TutorCard Layout Rebalancing | Remove bloated 88x88px standalone illustration box; integrate Coral Bloom subject icon (36-40px) into header/tag area; clamp intro to 2 lines; uniform ~390px card height. | M2 | Survey 2, ORIGINAL_REQUEST §2 |
| 8 | Dashboard & KPI Sizing Fix | Update `.tutor-stitch-kpi-card__icon` from 32px to 52px or icon size to 36px; standardize KPI card bottom slot baselines; ensure illustrations fit pedestals. | M2 | Survey 2, ORIGINAL_REQUEST §2, §3 |
| 9 | Coral Bloom Asset Sizing & Pedestals | Standardize 56-96px for cards, larger for hero, 28-40px for badges; ensure depth shadows and pedestals render cleanly without image distortion. | M2 | Survey 2, ORIGINAL_REQUEST §3 |
| 10 | Coordinated Page Transitions | Implement smooth page exit/enter transitions in `App.jsx` and `MotionSystem.jsx` using View Transitions API / Framer Motion without resetting form state, scroll, or navigation. | M3 | Survey 3, ORIGINAL_REQUEST §4 |
| 11 | Scroll Reveal Optimization | Set `ScrollReveal` default to `once: true`; remove 480ms blur filter transition; prevent double-observation flashing on fast scroll. | M3 | Survey 3, ORIGINAL_REQUEST §4 |
| 12 | State & Workflow Animation Restraint | Restrain decorative animations in `WeeklyTimeline`, data tables, financial ledger, and Admin workflows. | M3 | Survey 3, ORIGINAL_REQUEST §4 |
| 13 | Route-Level Code Splitting | Apply `React.lazy()` and `Suspense` in `App.jsx` for role routes to drop main JS bundle by >70% from 1.29 MB. | M4 | Survey 3, ORIGINAL_REQUEST §5 |
| 14 | CSS Pruning & Font Optimization | Prune redundant legacy overrides and unneeded font files; reduce CSS bundle from 476 KB. | M4 | Survey 3, ORIGINAL_REQUEST §5 |
| 15 | Prefers-Reduced-Motion Tiering | Ensure tiered accessible reduced-motion support across CSS and motion hooks. | M4 | Survey 3, ORIGINAL_REQUEST §5 |
| 16 | E2E Regression & Playwright Verification | Execute tests across desktop (1440px), tablet (768px), mobile (390px), capture before/after screenshots, verify 375 unit tests pass, zero console errors, zero overflow. | M5 | Survey 1-3, ORIGINAL_REQUEST §6 |

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Visual Identity & Semantic Tokens | `tokens.css`, `global.css`, `components.css`, role stylesheets (`public.css`, `learner-stitch.css`, `tutor-stitch.css`, `admin.css`, `super-admin.css`, `marketplace.css`, `tutor-classes-stitch.css`), neutral demo badge CSS | none | DONE |
| M2 | 3D Cards & Coral Bloom Integration | `TutorCard.jsx`, `ClassCard.jsx`, `FeatureCard.jsx`, `TutorDashboard.jsx`, `LearnerDashboard.jsx`, `learner-stitch.css`, `tutor-stitch.css`, layout rebalancing, neutral badge JSX, KPI container sizing | M1 | DONE |
| M3 | Motion System & Page Transitions | `motion-3d.css`, `MotionSystem.jsx`, `App.jsx`, remove `!important` transform and continuous float, smooth page transitions, `ScrollReveal` once=true, protect WeeklyTimeline | M2 | DONE |
| M4 | Bundle Optimization & Performance | `App.jsx` lazy loading, code splitting, CSS pruning, `prefers-reduced-motion` compliance, bundle size audit | M3 | IN_PROGRESS |
| M5 | Multi-role Verification & Delivery | Playwright browser testing (desktop, tablet, mobile), before/after screenshots, regression audit, final handoff | M4 | PLANNED |

## Interface Contracts
### tokens.css ↔ Component & Role Stylesheets
- Brand Primary: `--brand-primary` (`#d83d2e` - WCAG AA 4.54:1), `--brand-primary-hover` (`#bd2e20`), `--brand-primary-light` (`#fff0ed`), `--brand-primary-glow`.
- Grounding Structure: `--brand-dark` (`#18213b`), `--brand-dark-hover` (`#0f1629`).
- Canvas & Surfaces: `--surface-page` (`#faf8f6`), `--surface-card` (`#ffffff`), `--surface-warm` (`#fff9f5`), `--surface-pill-neutral` (`#f3f1ed`).
- Status Tokens:
  * Success: `--status-success` (`#059669`), `--status-success-bg` (`#ecfdf5`), `--status-success-border` (`#a7f3d0`).
  * KYC / Verified: `--status-kyc` (`#0f766e`), `--status-kyc-bg` (`#f0fdfa`), `--status-kyc-border` (`#99f6e4`).
  * Warning: `--status-warning` (`#d97706`), `--status-warning-bg` (`#fffbeb`), `--status-warning-border` (`#fde68a`).
  * Danger: `--status-danger` (`#dc2626`), `--status-danger-bg` (`#fef2f2`), `--status-danger-border` (`#fecaca`).
  * Escrow / Finance: `--status-escrow` (`#7c3aed`), `--status-escrow-bg` (`#f5f3ff`), `--status-escrow-border` (`#ddd6fe`).
  * Neutral Demo: `--status-neutral` (`#64748b`), `--status-neutral-bg` (`#f1f5f9`), `--status-neutral-border` (`#cbd5e1`).
- Backwards Compatibility Aliases (preserved for existing test assertions like `income.spec.js`):
  * `--brand-tutor-blue: var(--brand-primary);`
  * `--brand-home-blue: var(--brand-primary);`
  * `--color-brand: var(--brand-primary);`
  * `--color-brand-dark: var(--brand-primary-hover);`

### Interactive3DCard ↔ motion-3d.css
- Ownership Rule: Framer Motion owns inline CSS `transform` (spring-based `rotateX`, `rotateY`, `y`, `scale`).
- CSS `motion-3d.css` owns `box-shadow`, `border-color`, `border-radius`, and pseudo-element specular reflections.
- `transform: ... !important` and `@keyframes tnm-card-hover-float` MUST NOT be applied to `[data-3d-surface="true"]:hover` or `.interactive-3d-card`.
- Cards that replace HTML `<section>` tags MUST specify `as="section"` (e.g. `TutorWallet.jsx:570`) to preserve DOM querying contracts in E2E tests.

## Code Layout
- `apps/web/src/styles/`: Global stylesheets (`tokens.css`, `reset.css`, `global.css`).
- `apps/web/src/components/`: Reusable primitives (`components.css`).
- `apps/web/src/design-system/`: Design system components (`TNMIcon.jsx`, `iconRegistry.js`, `motion/MotionSystem.jsx`, `motion/motion-3d.css`).
- `apps/web/src/features/`: Feature modules by role:
  * `public/`: Public landing, header, footer, help (`public.css`, `help.css`).
  * `auth/`: Login, signup, password reset (`auth.css`).
  * `learner/`: Learner dashboard, search, my classes, tutor card (`learner.css`, `learner-stitch.css`, `TutorCard.jsx`).
  * `tutor/`: Tutor dashboard, profile, timetable, income, classes (`tutor.css`, `tutor-stitch.css`, `TutorDashboard.jsx`, `TutorWallet.jsx`).
  * `admin/`: Admin finance, identity review, logs, classes (`admin.css`).
  * `super-admin/`: System settings, account reports (`super-admin.css`).
  * `chat/`: Messaging workspace (`chat.css`).
- `apps/web/tests/`: Automated unit & component tests.
- `tests/e2e/`: Playwright end-to-end specifications.
