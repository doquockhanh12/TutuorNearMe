# BRIEFING — 2026-11-03T02:24:30Z

## Mission
Investigate Milestone 4: Bundle Analysis, CSS Pruning, Font Assets Optimization, and Test Invariant Protection for TutorNearMe vNext.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, analyzer, synthesizer
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_3
- Original parent: 65398d59-8114-46be-ac48-1c77d5f31f41
- Milestone: Milestone 4 (Performance & Bundle Optimization)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement or modify source code
- All metadata stays within .agents/teamwork/teamwork_explorer_m4_3/
- Maintain baseline invariant: 375 tests passing
- Target: main JS bundle ~300-350 KB, significant reduction from ~1.3 MB
- No FOUC or style degradation on lazy-loaded chunks

## Current Parent
- Conversation ID: 65398d59-8114-46be-ac48-1c77d5f31f41
- Updated: 2026-11-03T02:23:05Z

## Investigation State
- **Explored paths**:
  * `apps/web/vite.config.js`, `apps/web/package.json`, `apps/web/index.html`, `apps/web/src/main.jsx`, `apps/web/src/App.jsx`
  * All 41 CSS files in `apps/web/src/` (orphan detection, size analysis, legacy blue/indigo search)
  * `public/fonts/` and `src/features/tutor/fonts/` (TTF duplication, `@fontsource` woff/woff2 assets)
  * `tests/e2e/learner-stitch.spec.js`, `tests/e2e/tutor-stitch-2026.spec.js` (Plus Jakarta Sans font assertions)
  * Peer reports from Explorer M4_1 and M4_2
- **Key findings**:
  1. Main JS bundle is 1,300.46 kB (1.30 MB minified, 346.09 kB gzip) and CSS is 484.60 kB (81.02 kB gzip).
  2. Route-level lazy loading in `App.jsx` will drop main JS bundle down to ~300-350 kB (>70% drop).
  3. Found 253.4 KB duplicate TTF font files in `src/features/tutor/fonts/` (`jakarta-0` to `jakarta-3`), which duplicate `public/fonts/plus-jakarta-sans*.ttf`. Eliminating them saves 253.4 KB from `dist/assets/`.
  4. Found 2 completely unreferenced orphan CSS files: `dashboard-reference.css` (14.2 KB) and `marketplace.css` (13.9 KB).
  5. Found residual legacy hardcoded indigo/blue (`rgba(37, 99, 235, ...)`, `rgba(19, 70, 160, ...)`, `#2563eb`) in `components.css`, `chat.css`, `auth.css`, `public.css`, `help.css`, `appeals.css`, and `index.html`.
  6. Shared styles (`tokens.css`, `reset.css`, `global.css`, `components.css`, `motion-3d.css`) in `main.jsx` guarantee 0 FOUC.
  7. Baseline unit tests: 375/375 pass (15.0s duration).
- **Unexplored areas**: None. Investigation complete and synthesized with M4_1 and M4_2.

## Key Decisions Made
- Consolidate all font declarations to `/fonts/plus-jakarta-sans*.ttf` in `public/` and remove duplicate `src/features/tutor/fonts/`.
- Provide exact line-by-line replacement recommendations for all residual legacy colors.
- Recommend keeping foundational CSS in `main.jsx` while letting route-level components own their specific stylesheets.

## Artifact Index
- DISPATCH.md — Dispatch log
- BRIEFING.md — Situational awareness
- progress.md — Liveness heartbeat and milestone checklist
- handoff.md — 5-component handoff report (Observation, Logic Chain, Caveats, Conclusion, Verification Method)
