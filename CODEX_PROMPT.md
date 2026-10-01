# CODEX TASK — Make the finalized colorful references the new frontend foundation

You are working in the TutorNearMe repository.

The project previously used an older muted moss-green / "Editorial Utility"
visual direction. That direction is now deprecated.

Three finalized static references have been added under:

- `reference/final/homepage/`
- `reference/final/learner/`
- `reference/final/tutor/`

Read `DESIGN_SOURCE_OF_TRUTH.md` before changing code.

## Goal

Make these finalized references the visual foundation for all continued frontend
development.

This is not a request to create another visual direction.

Do not reinterpret the references back into the old green design.

## Priority of truth

When visual instructions conflict, use this order:

1. `reference/final/*` — highest visual authority
2. `DESIGN_SOURCE_OF_TRUTH.md`
3. current product/flow docs
4. older design docs
5. existing implementation

Older screenshots, CSS, or docs using the moss-green system must not override the
new finalized references.

## First: audit the existing React frontend

Inspect `apps/web`.

Report briefly:

- routes currently implemented
- shared layout/components
- where current colors/fonts/tokens are defined
- which active files still contain the old moss-green design
- which existing interactions can be reused

Search specifically for the old branding and report matches such as:

- `#2E5B46`
- `#1F2B25`
- `#47534C`
- `Pine`
- `Dark Pine`
- `Editorial Utility`
- moss / olive themed brand variables

Do not confuse semantic success/verified green with the deprecated brand identity.

## Then perform the migration

### 1. Preserve references

Do not edit files under `reference/final/`.

They are read-only visual references.

### 2. Update design documentation

Update the active design docs so they clearly state:

- old moss-green visual direction is deprecated
- Nunito / Nunito Sans is the current typography family
- public brand is vivid blue/red/yellow/cyan/violet/cream
- the three reference folders are the visual source of truth

If old visual docs are still useful historically, mark their old palette sections
`DEPRECATED` rather than allowing them to remain ambiguous.

### 3. Create semantic frontend tokens

Create/refactor the active React CSS tokens around semantic names such as:

- `--brand-primary`
- `--brand-primary-deep`
- `--brand-accent-red`
- `--brand-accent-yellow`
- `--brand-accent-cyan`
- `--brand-violet`
- `--surface-warm`
- `--surface-light-blue`
- `--text-primary`
- `--text-muted`
- `--border-default`
- semantic success/warning/danger/info tokens

Important:
the finalized references contain slightly different blue/red values between pages.
Do not "fix" this by visibly recoloring the finalized designs during the first pass.

First reproduce the intended appearance. Normalize tokens only when it does not
change visual output.

### 4. Integrated route intent

Use the references with these meanings:

- `/` -> main public homepage based on `reference/final/homepage/`
- `/learner` -> learner/parent public landing based on `reference/final/learner/`
- `/tutor` -> public tutor acquisition homepage based on `reference/final/tutor/`

Keep product routes distinct:

- `/learner/search`
- `/tutors/:id`
- `/requests/new`
- `/requests`
- `/tutor/dashboard`
- `/tutor/profile`
- `/tutor/availability`
- `/tutor/requests`
- `/tutor/requests/:id`
- `/tutor/lessons`

CRITICAL:
`reference/final/tutor/` is NOT the tutor dashboard.

Do not overwrite `/tutor/dashboard` with the public tutor homepage.

### 5. Port, do not paste

The reference files are static HTML/CSS/JS.

Port their visual structure and interaction behavior into the existing
React + JavaScript + Vite app.

Use reusable components where sensible, but do not flatten every page into the same
generic component composition.

Preserve role identity.

### 6. Remove old moss-green branding from active UI

Once the new foundation is wired in:

- remove unused old green variables/classes from active CSS
- replace old active moss-green navigation, CTA, hero, card emphasis, backgrounds
- remove stale imports for the deprecated theme
- do not mass-replace semantic green used for success/verified/available states

Do not delete Git history or unrelated code.

### 7. Keep existing stack

Use:

- React
- JavaScript
- Vite
- React Router
- raw CSS
- Lucide where icons are needed

Do NOT introduce:
- TypeScript
- Tailwind
- Next.js
- Redux
- a new component framework

### 8. Visual behavior to preserve

From Learner reference, preserve:
- filters
- sorting
- save tutor
- map interaction
- modal/detail flow
- mobile navigation

From Tutor reference, preserve/adapt:
- matching request filters
- sorting
- income illustration/calculator
- schedule/availability interactions
- modal interactions

From Main Homepage, preserve:
- bright marketing rhythm
- strong section-to-section color changes
- visual hero
- discovery/search
- map/location concept
- educational content/offer rhythm

### 9. Do not revive generic AI SaaS UI

Avoid:
- white card after white card
- one blue color used everywhere
- moss-green brand accents
- giant empty dashboard whitespace
- identical layout for all roles
- excessive rounded rectangles without hierarchy
- decorative elements with no product meaning

### 10. Verification

Verify at least:

- desktop: 1440px
- tablet: 900–1024px
- mobile: 390px

Check:
- Vietnamese font rendering
- no text clipping
- no button label collision
- no horizontal overflow except intentionally scrollable tables
- modal keyboard behavior
- direct route loading under React Router/Vercel
- console errors
- `npm run build`

## Execution order

1. Audit current frontend and report what will be changed.
2. Update docs/tokens.
3. Implement `/`.
4. Implement `/learner`.
5. Implement `/tutor`.
6. Replace old active green branding in shared UI.
7. Re-style existing product screens progressively using the correct role family.
8. Run visual/build verification.
9. Report changed files, route status, remaining TODOs, and any old green matches left.

Do not stop after creating tokens or documentation.
Carry the migration through to working routes.
