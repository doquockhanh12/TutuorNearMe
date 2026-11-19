# Orchestration Plan — TutorNearMe vNext Visual & UX Refinement

## Objective
Deliver a refined, modern, premium Web UI for TutorNearMe vNext on branch `redesign-vnext` adhering strictly to all requirements in `ORIGINAL_REQUEST.md`:
1. Harmonious visual identity (semantic color tokens, balanced coral/warm palette, cross-role consistency, clean borders/shadows/backgrounds).
2. Refined 3D cards & layout (TutorCard, ClassCard, etc. balanced spacing, no empty dead space, subtle neutral mock profile badge, smooth spring physics).
3. Coral Bloom integration (130 3D illustrations placed thoughtfully with pedestals, depth shadows, proper sizing 56-96px cards / 28-40px badges).
4. Seamless motion & page transitions (two-way route transitions, resolve `Interactive3DCard` vs CSS transform conflicts, no fast-scroll stutter, protect forms & business logic).
5. Frontend performance (route code-splitting, reduce legacy CSS overrides, card grid virtualization/optimization, 60fps, prefers-reduced-motion).
6. Comprehensive verification (desktop/tablet/mobile Playwright tests, screenshots before/after, preserved weekly timeline/RBAC/wallets/chat).

## Execution Strategy (Project Pattern)
### Step 0: Comprehensive Survey (3 Parallel Explorers)
- **Explorer 1 (Tokens & Styles)**: Inspect `apps/web` styling, tailwind config, CSS variables (`--brand-primary`, `--indigo-600`, etc.), role layout themes (Public, Learner, Tutor, Admin, SuperAdmin), legacy overrides, hardcoded colors.
- **Explorer 2 (Card Layouts & Coral Bloom 3D)**: Inspect `TutorCard`, `ClassCard`, `FeatureCard`, `DashboardCard`, `Interactive3DCard`, Coral Bloom 130 PNG registry, pedestal styling, badge implementations ("Hồ sơ minh họa"), empty space, hierarchy.
- **Explorer 3 (Motion, Page Transitions & Performance)**: Inspect route transitions, scroll reveal observers, Framer Motion vs CSS transform rules (`!important`), bundle size contributors, code splitting, dynamic imports, `prefers-reduced-motion`.

### Step 1: Synthesis & PROJECT.md
- Merge findings into `PROJECT.md` with Feature Inventory, Milestones, and Interface Contracts.

### Steps 2-5: Milestone Iterations
- Follow the Explorer -> Worker -> Reviewer -> Challenger -> Auditor -> Gate cycle for each milestone.

### Step 6: Final Verification & Delivery
- Playwright tests across viewports, before/after screenshot comparisons, bundle audit, final synthesis.
