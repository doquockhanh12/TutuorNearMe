# TutorNearMe — Learner/Tutor Design System
v2.0 · Coral Bloom · Original Playful Tactile EdTech

## Scope
Learner and Tutor web only: navigation, dashboards, search, offerings, profiles, posting, applications, classes, schedules, messages, wallets, accounts. Exclude Admin/SuperAdmin, public/auth, native mobile and backend. Admin must look exactly as before. Do not reproduce Duolingo's mascot, assets or layouts.

## Colors
Primary #F16F75; hover #DF5B65; pressed edge #CF4D58; peach #FFB38A; yellow #FFE08A; mint #A9DDD6; canvas #FFF8F5; card #FFFFFF; soft panel #FFF0EB; text #50313A; muted #735B64; border #EBDDD9; focus #8A3F8D. Separate semantic colors for success, warning, error, info. Meet WCAG AA contrast; coral text on white may fail.

## Typography and layout
Keep Nunito headings, Nunito Sans body. Titles 28–36px, section 20–24px, card 16–20px, body 14–16px. Spacing 4/8/12/16/24/32/40/48px. Cards radius 20–24px; controls 14–18px; chips pill. Clear hierarchy, concise Vietnamese.

## 2.5D icons and tactile elements
Functional icons: existing lucide-react. Subject/empty-state illustrations: prioritize the 130 approved Coral Bloom PNG assets via the icon registry; use new layered SVG only for missing scenes. Preserve soft highlights, grounded shadows and coral/peach/yellow/mint. No copied third-party characters or assets. Primary buttons: 3–4px darker bottom edge, subtle shadow; pressed translateY(2px), reduce edge without layout shift. Cards: subtle border and elevation. Motion 150–250ms, reduced-motion fallback. Avoid heavy 3D runtime.

## Components
Define role-scoped button, card, search, input, filter chip, badge, dialog, toast, empty state and navigation variants. Cover hover/focus/active/disabled/loading/error states. Accessible labels and focus. Color never solely conveys status. Calendar and wallet prioritize precision.

## Pages
Learner: cheerful search hero and subject icons; scannable tutor/offering cards; distinguish tutor profile from offering detail; preserve post-class validation, class states, schedule, chat, wallet and account behavior.
Tutor: clear dashboard, offerings and application statuses; preserve timetable constraints; professional readability for messages, wallet and account.

## Engineering and acceptance
Scope CSS/tokens to Learner/Tutor roots; avoid global selectors affecting Admin. Check shared components for Admin consumers. Do not modify APIs, auth, roles, schedules, prices, payments, escrow, KYC, data or business workflows. Do not replace live API with demo/localStorage. Verify 390/768/1024/1440px, keyboard/focus, WCAG contrast, touch targets, reduced motion, low-end performance. Rollout: (1) tokens + Learner Search/Tutor Dashboard, (2) detail/classes/offerings, (3) calendar/messages/wallet/account. Verify Admin unchanged. This spec alone does not authorize UI implementation.



---

## 8. Document authority and verified conflict resolution (2026-11-02)

**Purpose:** This document is the implementation-oriented design contract for Learner/Tutor. Its short sections 1–7 are only a summary; sections 8–14 below provide the normative requirements. A design reference never overrides a tested business rule.

**Order of precedence:** (1) approved API and business contracts; (2) root `DESIGN.md` role scope / Admin isolation; (3) this Learner/Tutor design specification and approved change decisions; (4) existing React architecture, source and valid role-specific UI states; (5) inspiration from Airbnb, Zapier and Airtable. Existing visual styling is evidence of the *current state*, not proof of the *new target design*.

| Verified conflict | Existing state | Approved target and safe migration |
|---|---|---|
| Global tokens | `apps/web/src/styles/tokens.css` includes blue `#2563EB` in `:root` | Never overwrite shared `:root`; introduce role-specific Coral Bloom tokens, keeping Admin untouched |
| Existing Learner Stitch | `.learner-stitch` has indigo `#3525CD`, lavender background and Plus Jakarta Sans | Preserve completed UX, routes and workflow; plan explicit screen-by-screen migration to coral/Nunito. Do not mix indigo and coral in one screen by accident |
| Tutor appearance | Existing Tutor panels use older shared styles | Use Coral Bloom visual identity, but denser tables, status and workflows than casual Learner discovery |
| Icons | 130 Coral Bloom PNG images plus Lucide exist | Reuse registry and scoped component instead of re-creating icons; Lucide remains for compact functional controls |
| Motion | Existing CSS icon movement and installed `framer-motion` / `lottie-react` | Agree on a per-component motion owner; prevent double animations; Lottie requires a valid animation JSON |
| Stitch references | `docs/design/STITCH_VISUAL_DIRECTION_2026-10-12.md` and `LEARNER_STITCH_IMPLEMENTATION_2026-10-12.md` describe older implementation | Keep as historic parity/interaction evidence; their color/font are not current global brand authority |

Scope remains **Learner/Tutor web only**. Admin, SuperAdmin, public landing, authentication, backend, native mobile and API logic are excluded. A populated auth icon folder does not authorize an auth-page redesign.

## 9. Three-source getdesign.md synthesis with traceability

These three sources are independent, third-party design analyses. Use their transferable interaction patterns; never copy brand identities, source art or entire layouts.

| Source reference | Adopt | Apply concretely | Exclude |
|---|---|---|---|
| [Airbnb — full DESIGN.md](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/airbnb/DESIGN.md) | Marketplace search surface, filter discoverability, legible listings, detail hierarchy, primary CTA, whitespace and responsive card collapse | Learner Search: scannable tutor + offering cards, consistent subject/fee/status, selected offering detail and trust-aware booking flow; relevant Tutor opportunity browsing | Brand-specific pink, photography, invented distance/ratings/guarantees |
| [Zapier — full DESIGN.md](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/zapier/DESIGN.md) | Approachable storytelling, warm surfaces, friendly illustrations, dimensional but functional shapes, strong action hierarchy | Coral Bloom welcoming panels, expressive empty/loading/success states, friendly Vietnamese microcopy, tactile primary buttons, lightweight celebrations | Zapier orange/branding, overwhelming gradients, playful decorations in sensitive money/KYC screens |
| [Airtable — full DESIGN.md](https://github.com/VoltAgent/awesome-design-md/blob/main/design-md/airtable/DESIGN.md) | Structured information architecture, table/record density, status hierarchy, compact tools, responsive control grouping | Tutor Dashboard, applications, offerings, timetables, finance, learner filters, class management, well-aligned amounts and dates | Airtable branding, random color-coded rows, complex editor metaphors that change business workflows |

**Combination formula:** **Airbnb** shapes discovery/comparison; **Zapier** defines welcoming illustration and visual personality; **Airtable** preserves operational data clarity. **Coral Bloom is the only final brand identity**. The source landing pages are `https://getdesign.md/airbnb/design-md`, `https://getdesign.md/zapier/design-md`, `https://getdesign.md/airtable/design-md`. References are analyses, not official product specifications. Record which source principle informs each proposed UI component.

## 10. Expanded foundations and token contract

A design target must not silently be presented as already implemented. Apply tokens only inside actual Learner/Tutor layout roots; inspect JSX before choosing role selectors.

| Token group | Required target | Guidance |
|---|---|---|
| Color | Primary `#F16F75`, hover `#DF5B65`, pressed `#CF4D58` | Coral is focal color, not page-wide fill |
| Supporting | Peach `#FFB38A`, yellow `#FFE08A`, mint `#A9DDD6` | Decorative, not semantic confirmations |
| Surfaces | Canvas `#FFF8F5`, white `#FFFFFF`, soft panel `#FFF0EB`, border `#EBDDD9` | Neutral majority; visual hierarchy through spacing |
| Text | Ink `#50313A`, muted `#735B64`, focus `#8A3F8D` | Verify actual foreground/background contrast in WCAG AA |
| Typography | Nunito bold headings; Nunito Sans body | Preserve Vietnamese diacritics, do not force current Stitch fonts until scope is approved |
| Sizing | 4/8/12/16/20/24/32/40/48/64px spacing | Learner airy, Tutor moderately compact |
| Shape | Chip pill; input 14–16px; button 16–18px; card 20–24px; hero 28–32px | Do not apply playful giant radii to data grids |
| Depth | Button 3–4px dark bottom edge; subtle cards | Press with 2px translate, no layout shift |
| Motion | hover/press 100–220ms, enter 180–320ms, celebration 650–1400ms | Use opacity/transform, check reduced motion |

Declare new CSS custom properties under a verified role root only. Keep functional Lucide icons at about 20–24px; reserve full-color illustrations for emphasis. Expose dark/readable text on actual Coral buttons if white fails contrast testing. Separate `success`, `warning`, `danger`, `info` and money states from decorative brand accents.

### Component contract checklist

For every shared Learner/Tutor component, document: **purpose, role variants, anatomy, size, label, focus/keyboard, mobile behavior, hover/press/disabled/loading/error/success, chosen icon source, motion and reduced-motion alternative**.

- **Button:** one primary CTA per decision region; 44px minimum touch target; focus visible; disabled must not fake permission or completion.
- **Search and chips:** actionable filter selection, clear/apply/reset, truthful query semantics, keyboard access and visible empty state.
- **Tutor card:** tutor identity and subjects, real offering/price, exact CTA for selected offering, actual verification status only; no invented ratings.
- **Modal/drawer:** correct trigger, backdrop, Escape, focus trap/return, responsive placement; do not break existing form state.
- **Status/badge:** text + icon + semantic color; never infer status from a PNG filename.
- **Schedule:** keep immutable time math, collision lanes, boundaries and full scroll; no motion altering hit-target positions.
- **Wallet:** clear amounts, dates, transaction signs and payment/escrow state; decorative animation never becomes payment confirmation.
- **Messages:** message states come from existing service/local demo explicitly, never invent “delivered” or “read” events.

## 11. Actual 130-icon integration (Coral Bloom)

Files verified in project:

- `apps/web/public/assets/icons/coral-bloom/static/` — **130 PNG RGBA 512×512**, grouped: subjects 17; learner 13; tutor 20; learning 35; finance 12; safety 12; shared 10; auth 5; achievements 6.
- `apps/web/src/design-system/iconRegistry.js` — source of truth for IDs, paths, categories, roles, metadata.
- `apps/web/src/design-system/TNMIcon.jsx` and `iconAnimations.css` — ready opt-in visual + CSS motion.
- `apps/web/public/assets/icons/coral-bloom/icon-locations.json` — provenance/hash manifest.
- `artifacts/design-reviews/IconCoverageAudit_130.md` — workflow-to-icon reference.

Rules:
1. Do not scatter hardcoded image URLs/IDs in page components; use `getTNMIcon`, `listTNMIcons` and `TNMIcon` with applicable `contextRole`.
2. Preserve aspect ratio, transparent padding and stable layout boxes; prefer 48–72px subject/menu art, 80–128px success/empty hero art, and Lucide for dense buttons. Adjust per real pixel rendering.
3. The 130-icon audit is **semantic availability**, not live UI adoption: 156 workflow touchpoints; 124 exact, 30 proxy and 2 missing. UI screens must actually mount icons to demonstrate integration.
4. `requiresConfirmedState` must gate verification, homework graded, payment, selected tutor, reward/rank badges and similar outcomes. Render after authoritative success; pending/unknown shows neutral loading/state.
5. A PNG can bounce, rotate or move as a whole via CSS or Framer Motion; independent blinking, expressions or limbs require separate frames/layers.
6. Animated GIF/WebP created in chat must be copied into the repository and validated before referenced; as of this specification they are **not verified as installed in project**.
7. Lucide remains the appropriate choice for small functional controls; never replace every 20px action icon with a 3D illustration.

## 12. Motion Design System: installed skill packs vs runtime

Verified `apps/web/package.json` declares `framer-motion` and `lottie-react`; Antigravity skill files are under `.agents/skills/`. Skills teach the agent; they do **not** animate a React application automatically. Use the existing React 19 + Vite + React Router architecture, not a Next.js App Router recipe.

| Trigger/state | Recommended effect | Loop? | Guardrail |
|---|---|---|---|
| Primary button tap | Quick squash/down translation | Never | Visual feedback must not delay request |
| Hover on clickable card | 2px lift + gentle shadow | Only while hovered | No lift on static/non-clickable cards |
| Search filter/tab | Selected-indicator crossfade | No | State must be keyboard-visible |
| Route navigation | 180–320ms fade/short slide | No | Persist correct shell; avoid interfering with scroll/focus |
| Modal/drawer | 180–260ms opacity/short translate | No | Escape, focus trap, layout height |
| Loading/search | Skeleton or small Lottie/icon motion | While pending only | Show text/screen-reader status; stop when complete |
| Empty/error | Gentle one-off illustration enter | No | Offer retry/reset/next step |
| Homework completed | Medal/check pop + short particles | Once per confirmed event | No fake XP/grade |
| Badge achievement | Trophy/medal pop, sparkles | Once per granted reward | Requires genuine reward state |
| Tutor timetable/wallet | Restrained row state update | No | Precision and performance beat decoration |

Implement a lightweight opt-in `AnimationShowcase` before rollout. Centralize spring/duration/stagger values, lazy-load Lottie JSON, and use `prefers-reduced-motion`. Avoid repeated animation on 130 icons at once. No heavy 3D runtime needed. Framer Motion should own transforms on an animated wrapper if an inner `TNMIcon` is already using CSS motion. Lottie JSON and GIF/WebP are separate file formats. No implied converter.

## 13. Route-specific design/animation evidence matrix

Apply the synthesis above to the *existing* route families only; do not invent new pages or API endpoints.

| Screen/route | Primary goal | Inspiration and decorative opportunities | Must not break |
|---|---|---|---|
| `/learner/search` | Find and compare appropriate tutors | Airbnb listing, Airtable filters, Zapier-friendly intro; subject icons, empty-search animation | Actual search semantics, KYC/API permissions, honest fees |
| `/tutors/:id` | Read tutor profile and select exact offering | Marketplace detail hierarchy, verified facts, subject illustrations | Offering detail ≠ generic tutor profile; no invented review/verified status |
| `/learner/post-class` | Create a class request | Clear input hierarchy, progress/checklist icons | Fixed price and existing validation |
| `/learner/my-classes` / `/learner/classes/:id` | Manage class and sessions | Airtable status grouping, subtle completion art | Owner state, matched tutor, time/payment integrity |
| `/learner/schedule` | Understand fixed timetable | Structured time grid, restrained subject hints | No overlapping lessons; time boundaries, scrolling |
| `/learner/wallet` | See accurate wallet activity | Structured numbers, restrained finance illustrations | No fake credit, withdrawals, escrow |
| `/learner/dashboard` | See learning/profile progress | Friendly 3D subject visuals, sparse welcome motion | Only actual state-derived counts |
| `/requests`, `/requests/:id`, `/requests/new` | Track and place requests | Marketplace action/status hierarchy | Existing route and messages |
| `/tutor/dashboard` | Prioritize teaching work | Airtable density + friendly Coral Bloom empty/summary art | Real applications, class/income totals |
| `/tutor/find-students` / `/tutor/post-class` | Browse opportunities/offerings | Search-filter structure, chips, icon headings | Application/posting flows |
| `/tutor/classes` / `/tutor/classes/:id` | Run lessons | Structured class detail, confirmed end-of-lesson illustration | Attendance, evidence, approved status |
| `/tutor/timetable` | See fixed official timetable | Clear high-density grid, no perpetual animation | Read-only schedule, collision boundaries |
| `/tutor/wallet` / `/tutor/income` | Examine financial history | Airtable reporting principles; tiny icon accents | Totals, dates, balances, dispute state |
| `/tutor/profile` / `/tutor/requests` / `/tutor/requests/:id` | Manage tutor identity/requests | Profile clarity; confirmed badge use | Real KYC/credential approval |
| `/messages` | Communicate | Chat readability, empty state illustration, small send feedback | Existing message/permission state |

### Screen-state completeness

Every implemented screen must document and test: **initial, loading, loaded, empty, field error, async error, offline/unavailable, disabled, pending mutation, confirmed success, forbidden/role denied**. For each route, record source components/CSS, API or explicitly labelled local demo data, illustrations, desktop and mobile layouts, main CTA and relevant regression tests.

## 14. Rollout, QA and strict acceptance gates

1. Inventory every Learner/Tutor route, source component and CSS import. Before touching UI, record screenshots at **390, 768, 1024 and 1440px**; add **320px** for dense calendar/messages.
2. Establish role-scoped tokens and common components under existing layout roots. Preserve Admin/Public/Auth visuals and user state.
3. Implement a **separate motion-and-icons showcase** to review the icon styles, page transitions, loading, empty/error and confirmed success. Do not assume GIF files exist on local disk.
4. Pilot `/learner/search` and `/tutor/dashboard` first. Produce *reference→principle→component→screenshot* traceability; record deliberate rejects.
5. Review contrast (WCAG AA), visible keyboard focus, 44×44 touch targets, Vietnamese text wrapping, preferred reduced motion and visual diff at four breakpoints. Preserve timetable scroll and wallet precision.
6. Run frontend build, tests, and actual navigation/role checks. Confirm no Admin visual regression, no new fake API fields, no performance jank or massive first-load animation bundle.
7. Expand only after reviewing pilots: details/classes/offerings → calendar/messages/wallet/profile. The document **does not authorize broad UI changes by itself**.

### Acceptance checklist

| Check | Evidence needed |
|---|---|
| 3-source synthesis is actually used | Mapping from Airbnb, Zapier and Airtable source sections to TutorNearMe components |
| Coral Bloom consistency | Scoped computed CSS tokens + screenshots; no unplanned indigo leftovers |
| Data/status truth | Source/API state mapping for all verified, money, lesson and reward visuals |
| Real icon use | Actual `TNMIcon` usages and role-gating; registry test passing |
| Motion quality | Real playback, focus/navigation correctness, reduced-motion behavior |
| Role isolation | Admin/SuperAdmin unchanged in visual diff and smoke tests |
| UX completeness | Loading/empty/error/success/disabled on each pilot |
| Performance | Build output, runtime QA, no giant icon/animation preload |
| Functional safety | Tests for timetable, request, search, wallet and messaging; no backend modifications |

**Status:** This spec establishes a *target and test contract*. It does not assert that the current site has been fully converted or that UI tests have passed after this documentation change.
