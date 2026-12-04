# Survey Explorer 1 Investigation Report: Visual Identity, Semantic Color Tokens & CSS Architecture Across Roles

**Agent Role**: Survey Explorer 1 (Visual Identity, Semantic Color Tokens & CSS Architecture)  
**Date**: 2026-11-02  
**Working Directory**: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_survey_1`  
**Target Codebase**: `apps/web` (React 19, Vite 8, CSS, Framer Motion)

---

## 1. Observation

### 1.1 CSS Variables & Design Token Definition in `apps/web/src/styles/tokens.css`
Direct inspection of `apps/web/src/styles/tokens.css` reveals that while a rich Coral Bloom scale (`--coral-50` to `--coral-900`) and accents (Peach, Mint, Amber) are declared, the core interactive and brand tokens are aliased directly to Indigo:

```css
/* apps/web/src/styles/tokens.css:43-53 */
  /* Indigo / Primary Interactive Brand */
  --indigo-50: #eef2ff;
  --indigo-100: #e0e7ff;
  --indigo-200: #c7d2fe;
  --indigo-400: #60a5fa;
  --indigo-500: #3b82f6;
  --indigo-600: #2563eb;
  --indigo-700: #1d4ed8;
  --indigo-800: #1e40af;
  --indigo-900: #1e3a8a;

/* apps/web/src/styles/tokens.css:180-213 */
  /* Compatibility Aliases (Preserve 100% existing product screen contracts) */
  --brand-primary: var(--indigo-600);           /* #2563eb */
  --brand-primary-deep: var(--indigo-700);      /* #1d4ed8 */
  --brand-home-blue: var(--brand-primary);      /* #2563eb */
  --brand-tutor-blue: var(--brand-primary);     /* #2563eb */
  --brand-accent-red: #ef4444;
  --brand-learner-orange: #f26932;
  --brand-accent-yellow: var(--amber-400);
  --brand-accent-cyan: var(--cyan-500);
  --brand-violet: var(--violet-500);
  --brand-emerald: var(--mint-500);

  --color-canvas: var(--surface-page);          /* #fafbfe */
  --color-surface: var(--surface-white);        /* #ffffff */
  --color-surface-muted: var(--surface-light-blue); /* #f0f5ff */
  --color-ink: var(--text-primary);             /* #18213b */
  --color-text-secondary: var(--text-secondary);
  --color-text-muted: var(--text-muted);
  --color-brand: var(--brand-primary);          /* #2563eb */
  --color-brand-dark: var(--brand-primary-deep);/* #1d4ed8 */
  --color-brand-light: var(--surface-light-blue);/* #f0f5ff */
```

Additionally, primary interactive button shadows and card hover borders are hardcoded to indigo blue:
- `tokens.css:122`: `--shadow-3d-button: 0 6px 18px -2px rgba(37, 99, 235, 0.42), 0 2px 6px -1px rgba(37, 99, 235, 0.24);`
- `global.css:30`: `:focus-visible { outline: 2px solid var(--indigo-600); }`
- `global.css:48-49`: `input:focus-visible { border-color: var(--indigo-600); box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15); }`
- `components.css:207-215`: `.button--primary { background: var(--color-brand); color: #ffffff; }` (renders as `#2563eb`).
- `components.css:717-724`: `.filter-pill.is-active, .tab-pill.is-active, .category-pill.is-active { background: var(--brand-primary); color: #ffffff; box-shadow: var(--shadow-indigo-glow); }`

### 1.2 Layout & Color Scheme Fragmentation Across Roles

The codebase does not share a single coherent color application; each role layer defines its own conflicting palette:

| Role | Primary Style Sheet | Primary Token / Color | Canvas / Background | Key Hardcoded / Legacy Elements |
|---|---|---|---|---|
| **Public & Auth** | `features/public/public.css`, `features/auth/auth.css`, `features/public/help.css` | Hardcoded `#2563eb`, `#1d4ed8`, `#1e40af` | Dark midnight blue hero: `linear-gradient(130deg, #1e3a8a 0%, #1e1b4b 65%, #31104b 100%)` | Brand mark: `linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)`; `.public-header__blue` is `#2563eb`; `.public-btn--blue` is `#2563eb`; `--auth-blue: #2563eb`. |
| **Learner** | `features/learner/learner-stitch.css`, `learner-stitch-workspace.css`, `learner.css`, `search.css` | `--brand-primary: #4338ca` (Indigo 700), `--brand-coral: #ea580c` | `--surface-page: #faf9f6`, `--surface-warm: #f5f3ff` | Status chips: `background: #eef2ff; border: 1px solid #c7d2fe; color: #3730a3;`; Focus outlines: `outline: 3px solid var(--brand-primary)`. |
| **Tutor** | `features/tutor/tutor-stitch.css`, `tutor-wallet-stitch.css`, `timetable.css`, `income.css` | `--primary: #3525cd` (Royal Indigo from old Stitch project 16580336374153964739), `--primary-container: #4f46e5` | `--background: #faf8ff`, surfaces: `#f2f3ff, #eaedff, #e2e7ff` | Timetable: `--timetable-blue: var(--brand-primary, #3525cd);`; `.tutor-stitch` forces `--brand-primary: var(--primary-container)` (#4f46e5). |
| **Admin** | `features/admin/admin.css`, `identity-review.css`, `finance-disputes.css` | Uses `.button--primary` (`#2563eb`), hardcoded `#1d4ed8` in JSX | `#f4f7fc` | Dense workspace with sidebar 220px, container 1700px. Inline JSX styles hardcoding `#1d4ed8` in `AdminFinancePage.jsx` and `AdminClassesPage.jsx`. |
| **SuperAdmin** | `features/super-admin/super-admin.css` | Hardcoded `#2563eb`, `#1d4ed8`, `#2462cd` | `#f6f8fc` | Fully detached from `tokens.css`; hardcodes font `"Nunito Sans"` and indigo badges (`.sa-eyebrow { color: #2563eb; }`, `.sa-account { background: #eff6ff; color: #1d4ed8; }`). |

### 1.3 Global CSS Clashing & Import Architecture
In `apps/web/src/main.jsx` (lines 18-27):
```javascript
import './styles/tokens.css';
import './styles/reset.css';
import './styles/global.css';
import './components/components.css';
import './features/learner/learner.css';
import './features/tutor/tutor.css';
import './features/admin/admin.css';
import './features/public/public.css';
import './features/auth/auth.css';
import './styles/flows.css';
```
All feature stylesheets are bundled into a single global CSS file (`dist/assets/index-_ZhJ_jv7.css`, 476.62 kB).

Furthermore, in `apps/web/src/features/chat/MessagesPage.jsx` (lines 29-34):
```javascript
import '../tutor/tutor-stitch.css';
import '../tutor/tutor-messages-stitch.css';
import '../learner/learner-stitch.css';
import '../learner/learner-messages.css';
import './chat.css';
```
`MessagesPage` imports both `.tutor-stitch` and `.learner-stitch` stylesheets simultaneously, creating selector conflicts and specificity races.

### 1.4 Hardcoded Color Occurrences Across `apps/web`
Grep analysis reveals widespread hardcoded hex codes:
- `#2563eb` / `#2563EB`: 40+ occurrences across 17 files (`public.css`, `help.css`, `super-admin.css`, `NotificationBell.jsx`, `WeeklyScheduleFields.jsx`, `RequestFunding.jsx`, `marketplace.css`, `wallet-sandbox.css`, `AdminSettingsPage.jsx`, `AdminLogsPage.jsx`, `AdminSubjectsPage.jsx`, `AccountReportHistory.jsx`, etc.).
- `#3525cd`: 15 files across Tutor Stitch, Timetable, Income, and Learner Stitch.
- `#4338ca` & `#3730a3`: 20+ occurrences across `learner-stitch.css` and `learner-stitch-workspace.css`.
- `#1d4ed8`: 7 files including `super-admin.css`, `chat.css`, `public.css`, `AdminFinancePage.jsx`.

### 1.5 3D Card Hover & Motion Conflict
Inspection of `apps/web/src/design-system/motion/motion-3d.css`:
- Lines 104-116:
  ```css
  [data-3d-surface="true"]:hover,
  [data-3d-surface="true"][data-3d-hover="true"] {
    transform: perspective(1100px) translate3d(0, -15px, 16px) rotateX(var(--card-rx, 0deg)) rotateY(var(--card-ry, 0deg)) scale(1.022) !important;
    animation: tnm-card-hover-float 2.6s ease-in-out infinite alternate;
  }
  ```
- Lines 108-110:
  ```css
  box-shadow: var(--card-3d-shadow-hover) !important;
  border-color: rgba(99, 102, 241, 0.48) !important; /* Indigo 500 border! */
  ```
The `!important` transform and continuous floating keyframe `tnm-card-hover-float` directly clobber Framer Motion's inline spring transforms on `Interactive3DCard` in `MotionSystem.jsx`.

### 1.6 TutorCard Badge State Misalignment
In `apps/web/src/features/learner/TutorCard.jsx` (lines 116-123):
```javascript
<span className="tutor-card__verified coral-badge-3d">
  {Boolean(tutor.verified) ? (
    <TNMIcon name="certificate_verified" size={30} confirmed={true} animated decorative />
  ) : (
    <TNMIcon name="tutor_profile" size={30} animated decorative />
  )}
  {tutor.apiRecord ? 'Hồ sơ từ API' : 'Hồ sơ minh họa'}
</span>
```
In `apps/web/src/features/learner/learner.css` (line 77):
```css
.tutor-card__verified { color: var(--color-success); font-weight: 700; }
```
Because the unverified "Hồ sơ minh họa" is placed inside `.tutor-card__verified` (colored in success green), unverified demo tutors appear verified at a glance.

---

## 2. Logic Chain

1. **Premise 1**: The user mandate requires that TutorNearMe shed its legacy blue/indigo appearance, avoid looking like the old version, and unify around a balanced, premium visual identity harmonious with 130 Coral Bloom icons.
2. **Observation 1**: `--brand-primary` in `tokens.css` is hardcoded as `var(--indigo-600)` (`#2563eb`), `--color-brand` is `--brand-primary`, and `.button--primary` defaults to `--color-brand`.
3. **Observation 2**: Over 40 files in Public, Learner, Tutor, Admin, and SuperAdmin roles independently declare or hardcode Indigo/Blue (`#2563eb`, `#3525cd`, `#4338ca`, `#1d4ed8`), overriding or ignoring Coral Bloom tokens.
4. **Deduction 1**: The website continues to look blue/indigo because every primary interactive component (CTAs, focus rings, active tabs, header logos, hover borders, card shadows) resolves to Indigo 600 or hardcoded blue variants.
5. **Premise 2**: Simply replacing all blue instances with coral would create a monochromatic red/orange interface, causing visual fatigue, breaking status semantics (confusing primary CTAs with warning/error states), and degrading administrative clarity.
6. **Observation 3**: Coral Bloom illustrations feature a triadic palette: warm coral/terracotta base (`#f26457`), warm peach accents (`#fbd38d`), mint/emerald growth details (`#10b981`), amber ratings (`#f59e0b`), and soft violet subject motifs (`#8b5cf6`).
7. **Deduction 2**: A balanced, premium identity requires a **structured multi-tier semantic token hierarchy**:
   - Primary Interactive Brand: Warm Coral Bloom (`#f05648` / `#e0483a` / `#c53030`).
   - Grounding Structural Deep: Midnight Obsidian (`#18213b` / `#161e31`) for typography, dark buttons, and workspace structure.
   - Canvas: Warm Alabaster (`#faf8f6`), eliminating icy blue surfaces (`#f0f5ff`, `#eef2ff`).
   - Dedicated Functional Tokens: Success (Emerald), KYC (Deep Teal), Warning (Amber), Danger (Crimson), Escrow/Finance (Royal Violet), and Neutral/Demo (Deep Slate).

---

## 3. Caveats

1. **Protected UX Assets**: `WeeklyTimeline.jsx`, `timelineGeometry.js`, and `weeklySchedule.js` share `--brand-primary`, `--border-default`, and `--surface-white`. Any token migration must preserve the 05:00 visual lead-in, 06:00–24:00 time range, hour-height geometry, and non-interactive Tutor timetable rules.
2. **E2E Chart Test Contract**: `tests/e2e/income.spec.js` (line 31) tests SVG fill against computed `var(--brand-tutor-blue)` and `var(--brand-accent-red)`. `--brand-tutor-blue` must remain a valid alias pointing to the updated brand token so that the income chart test passes without alteration.
3. **Admin and SuperAdmin Density**: Admin and SuperAdmin users operate data-dense grids and moderation queues. Color updates to these areas must preserve dense tabular contrast without introducing large decorative blur or bright coral backgrounds across tables.

---

## 4. Conclusion & Concrete Architectural Recommendations

### 4.1 New Semantic Token Layer (in `apps/web/src/styles/tokens.css`)

Replace the Indigo brand aliases with a modern, harmonious Coral Bloom semantic system:

```css
/* =====================================================================
 * Semantic Brand Tokens (Harmonized with 130 Coral Bloom Artworks)
 * ===================================================================== */
:root {
  /* Brand Core */
  --brand-primary: #e0483a;                 /* Warm Coral Bloom 600 */
  --brand-primary-hover: #c53030;           /* Deep Terracotta 700 */
  --brand-primary-light: #fff0ed;           /* Coral 100 soft pill bg */
  --brand-primary-glow: rgba(224, 72, 58, 0.28);

  /* Deep Anchor / Structure */
  --brand-dark: #18213b;                    /* Midnight Obsidian text & dark CTA */
  --brand-dark-hover: #0f1629;

  /* Surfaces & Canvas */
  --surface-page: #faf8f6;                  /* Warm Alabaster Canvas (replaces #fafbfe) */
  --surface-card: #ffffff;
  --surface-warm: #fff9f5;
  --surface-card-subtle: #fcfbf9;
  --surface-pill-neutral: #f3f1ed;

  /* Crisp Warm Borders */
  --border-default-color: #e8e4dc;
  --border-subtle: #f2eee6;
  --border-strong: #c8c2b5;
  --border-coral-subtle: #fed7d7;

  /* Functional Status (Strictly Semantic) */
  --status-success: #059669;                /* Growth Emerald */
  --status-success-bg: #ecfdf5;
  --status-success-border: #a7f3d0;

  --status-kyc: #0f766e;                    /* Deep Marine Teal for verified identity */
  --status-kyc-bg: #f0fdfa;
  --status-kyc-border: #99f6e4;

  --status-warning: #d97706;                /* Warm Honey Amber */
  --status-warning-bg: #fffbeb;
  --status-warning-border: #fde68a;

  --status-danger: #dc2626;                 /* Vivid Crimson */
  --status-danger-bg: #fef2f2;
  --status-danger-border: #fecaca;

  --status-escrow: #7c3aed;                 /* Royal Amethyst for escrow/deposit */
  --status-escrow-bg: #f5f3ff;
  --status-escrow-border: #ddd6fe;

  --status-neutral: #64748b;                /* Slate for unverified / demo profiles */
  --status-neutral-bg: #f1f5f9;
  --status-neutral-border: #e2e8f0;

  /* Backwards-Compatibility Mapping */
  --color-brand: var(--brand-primary);
  --color-brand-dark: var(--brand-primary-hover);
  --color-brand-light: var(--brand-primary-light);
  --brand-home-blue: var(--brand-primary);
  --brand-tutor-blue: var(--brand-primary);
}
```

### 4.2 Role Unification Plan
1. **Public & Auth**:
   - Update `.public-brand__mark`: change gradient to `linear-gradient(135deg, var(--coral-500) 0%, var(--brand-primary) 100%)`.
   - Update `.public-hero--home`: change from dark navy `#1e3a8a` to a warm, sophisticated dusk gradient: `linear-gradient(130deg, #18213b 0%, #2a1b3d 60%, #3d1728 100%)`.
   - Replace `.public-btn--blue` and `.public-header__blue` with `.public-btn--primary` using `var(--brand-primary)` and `--shadow-3d-button-coral`.
2. **Learner**:
   - Remove legacy Stitch indigo overrides in `learner-stitch.css` (`--brand-primary: #4338ca`). Align with root `tokens.css`.
   - Replace icy blue status chip backgrounds with warm pill styles.
3. **Tutor**:
   - Deprecate `--primary: #3525cd` in `tutor-stitch.css`. Re-point `--brand-primary` to root token.
   - Set `--timetable-blue` to `var(--brand-primary)` or a dedicated calendar token.
4. **Admin & SuperAdmin**:
   - Migrate SuperAdmin from hardcoded `#2563eb` and `#1d4ed8` to root tokens.
   - Keep data-dense clarity with neutral borders and Obsidian `#18213b` headers.
5. **TutorCard & Badge Clarity**:
   - Separate `.tutor-card__verified` (for verified API/identity) from a new neutral class `.tutor-card__demo-badge` (using `--status-neutral` and `--status-neutral-bg`), ensuring "Hồ sơ minh họa" never appears with a green verified style.
6. **Animation Owner Resolution**:
   - In `motion-3d.css`, remove `!important` from `transform` and remove `animation: tnm-card-hover-float`. Allow `Interactive3DCard` (Framer Motion) to control transform matrices, with CSS handling only static depth shadows and border transitions.

---

## 5. Verification Method

To verify these findings and any future implementation:

1. **Verify Unit Tests**:
   ```powershell
   npm --prefix apps/web test
   ```
   *Expected*: All 375 tests must pass without failures.

2. **Verify Production Build**:
   ```powershell
   npm --prefix apps/web run build
   ```
   *Expected*: Build completes cleanly, producing minified CSS and JS bundles.

3. **Verify CSS Variable Resolution**:
   Inspect in browser DevTools:
   - Check `getComputedStyle(document.documentElement).getPropertyValue('--brand-primary')`.
   - Verify that primary buttons on `/`, `/learner/search`, `/tutor/dashboard`, and `/admin/dashboard` resolve to the new unified brand token.

4. **Invalidation Conditions**:
   - Any test failure in `tests/e2e/income.spec.js` or `tests/e2e/schedule-readonly-and-overlap.spec.js`.
   - Any horizontal scrollbar (`overflow-x`) appearing at 320px or 390px viewports.
   - Color contrast dropping below WCAG 2.2 AA (4.5:1 for normal text on canvas/cards).
