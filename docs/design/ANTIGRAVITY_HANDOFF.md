# Antigravity handoff — TutorNearMe Web UI vNext

> This is the one active agent handoff for the full web visual transformation. **Do not read legacy design files by default.** The user wants a dramatically new interface, while retaining every feature that already works. New functionality may be added but none removed.

## Read order
1. `AGENTS.md` and `DESIGN.md` at workspace root.
2. `docs/design/WEB_REDESIGN_BLUEPRINT.md`.
3. `docs/design/FEATURE_PRESERVATION.md`.
4. `docs/design/WEB_REDESIGN_ROUTE_BASELINE.json` (54 distinct URL patterns).
5. Current React routes/components/tests in `apps/web`; API spec only for actual business semantics; `apps/web/src/design-system/iconRegistry.js` for 130 images.

Any files under `docs/archive/legacy-ui-2026-11-02` are **non-authoritative**, including old Figma/Stitch/HTML and previous DESIGN.md. Reopen only a narrowly targeted artifact when recovering a useful behavior or layout. Do not let the old screenshots veto creativity.

## Operating mandate for Antigravity

- **Thay máu toàn diện:** establish a brand-new coherent website design, beautiful and joyful, with polished layout, 3D illustrations and responsive motion; do not merely recolor old CSS.
- **Zero functional regression:** keep routes, Learner/Tutor/Admin/SuperAdmin/auth flows, all form fields, contextual actions, errors, role constraints, accepted data and APIs. Keep all behavior as tested, even when components or styling are rewritten.
- **Protect the timetable and create-class compositions:** use `WeeklyTimeline`, `LearnerPostClass`, `TutorPostClass`, corresponding state/validator logic, preserved screenshot evidence and Playwright suites as specific baselines. 05:00 is a visual-only lead-in; 06:00–24:00 actual schedule; Tutor official timetable stays read-only; modal and calendar must scroll completely without hidden 24:00.
- **Design freedom:** choose an upgraded system for coherent typography, colors, components, depth and layout. Use 130 approved Coral Bloom 3D-style PNGs through existing registry and actual verified reward/status logic; Lucide remains for utilitarian controls.
- **Animation:** use installed Framer Motion / Lottie React where genuinely useful. Support reduced motion, low-end hardware, accessible keyboard interactions and error/loading states. GIF/animated WebP can be integrated when the asset file is actually present.
- **No fake functions:** new functionality must have truthful data source, permissions, error/retry and tests. Backend/API/DB changes are out-of-scope for visual work unless explicitly separately authorized.
- **No destructive operations:** preserve current git changes; no hard delete, no reset/clean, no massive unreviewed rewrite. Archive unused UI code only after function-by-function parity verification.

## Suggested execution (do not stop after a plan)

1. **Audit:** enumerate current roles, all 54 routes, current actions/fields, UX, component tree and CSS leakage; capture screenshots at desktop/tablet/mobile. Record baseline and any unsupported features rather than promising them.
2. **Define new design tokens:** present one coherent modern expressive direction and a companion dense-data variant. Use UI/UX Pro Max and Web Animation/Framer Motion Skills as references, not as permission to discard existing workflows.
3. **Create real preview:** implement a role-neutral component and motion showcase separate from live routes, including 3D icon gallery, transitions, cards, forms, loading/error/empty, reduced motion.
4. **Pilot:** redesign Learner Search and Tutor Dashboard; additionally demonstrate the real *existing* timetable and post-class dialog in new visual treatment, with zero behavior loss.
5. **Verify:** screenshot compare, unit/build, route compatibility script and impacted Playwright tests. Protect Admin while modifying shared styles.
6. **Progressive rollout:** extend to Learner/Tutor other routes, then public/auth and Admin/SuperAdmin with independent parity gates; preserve every feature, including critical status and finance interactions.
7. **Finish:** cross-role journey, E2E, accessibility, performance. Report actual before/after coverage and any BLOCKED enhancements; do not label incomplete pages finished.

## Commands (run in workspace root)

```powershell
node apps/web/scripts/verify-redesign-routes.mjs
npm --prefix apps/web run build
npm --prefix apps/web test
npm --prefix apps/web run test:e2e -- --list
```

For core regression examples consult `FEATURE_PRESERVATION.md` and `apps/web/tests/e2e/master-core-journey.spec.js`, `schedule-readonly-and-overlap.spec.js`, `post-class-modal-scroll.spec.js`, `official-timetable-five-oclock.spec.js`.

**Definition of done:** every existing functionality remains reachable and tested; significantly improved visual coherence, feel and page-specific interaction; all relevant roles, viewport sizes, accessibility and reduced-motion states verified; no unreviewed API/DB mutations.

