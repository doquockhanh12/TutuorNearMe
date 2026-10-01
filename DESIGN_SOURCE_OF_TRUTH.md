# TutorNearMe — Final Visual Foundation

## Status

These three references are now the **visual source of truth** for continued frontend work:

- `reference/final/homepage/`
- `reference/final/learner/`
- `reference/final/tutor/`

They replace the older moss-green / Editorial Utility visual direction.

Do not treat these files as loose inspiration. When implementing or redesigning a
screen, preserve their visual family, typography, spacing rhythm, interaction
language, and color character unless a later explicit design decision replaces it.

---

## Brand direction

TutorNearMe is now a vivid educational marketplace:

- energetic
- colorful
- image-led
- friendly
- youthful but still professional
- high visual contrast
- clear role-specific composition

The brand is **not** a muted SaaS dashboard.

### Core visual family

Across the finalized references the brand family is built from:

- strong blue / deep blue
- red / coral
- yellow
- cyan / light blue
- violet
- cream / warm off-white
- semantic mint/green where appropriate

Exact values may differ slightly between the finalized static references.
Do **not** normalize those colors before achieving visual parity.

For new shared components, prefer semantic tokens instead of hard-coding colors.

### Deprecated visual language

Do not reintroduce the old moss-green / pine identity as a primary brand system.

Deprecated as primary surfaces, navigation, CTA, hero, or brand accents:

- `#2E5B46`
- `#1F2B25`
- `#47534C`
- old `Pine`, `Dark Pine`, `Editorial Utility`, or equivalent moss/olive branding

Semantic green is still allowed for success, verification, availability, etc.
It must not become the dominant brand color again.

---

## Typography

Use the finalized typography direction:

- `Nunito`
- `Nunito Sans`

Vietnamese text must be checked visually.

Avoid bringing back hard/rigid display typography such as the previous
Manrope / Plus Jakarta treatment unless a specific component has an explicit reason.

Default reading size should remain around 16px where the finalized references use it.
Do not shrink table/body content merely to fit more information.

---

## Integrated route model

Recommended integrated routes:

- `/` — main public TutorNearMe homepage
- `/learner` — learner / parent public landing experience
- `/learner/search` — learner discovery/search product flow
- `/tutors/:id` — tutor detail
- `/requests/new`
- `/requests`
- `/tutor` — public tutor acquisition homepage
- `/tutor/register`
- `/tutor/login`
- `/tutor/dashboard`
- `/tutor/profile`
- `/tutor/availability`
- `/tutor/requests`
- `/tutor/requests/:id`
- `/tutor/lessons`

Important: `reference/final/tutor/` is a **public tutor acquisition homepage**.
It is not the Tutor Dashboard.

---

## Role-specific composition

### Main public homepage

Use `reference/final/homepage/` as the direct visual baseline.

Key traits:
- vivid educational marketing rhythm
- large visual hero
- strong color blocks
- discovery/search
- tutor proof
- map/location concept
- offers/content
- CTA sections

### Learner / Parent

Use `reference/final/learner/`.

Key traits:
- same energetic brand
- learner-first copy
- subject + location + availability + fee
- tutor comparison
- request flow
- map interaction
- save/filter/sort
- high information clarity without becoming a generic dashboard

### Tutor

Use `reference/final/tutor/`.

Key traits:
- tutor acquisition and opportunity
- matching requests
- earnings illustration
- profile setup
- availability and schedule concepts
- privacy/trust
- same visual family as Learner, but different product goal

### Admin

No finalized Admin reference exists in this package.

Until one is finalized:
- inherit brand typography and semantic tokens
- use lower color intensity
- prioritize tables, queues, moderation states, and operational clarity
- do not copy the public homepage composition into Admin
- never revive the old moss-green visual system

---

## Implementation rules

Current frontend stack remains:

- React
- JavaScript
- Vite
- React Router
- raw CSS
- Lucide icons where icons are needed

Do not migrate to Tailwind, TypeScript, Next.js, Redux, or another UI framework
unless explicitly requested.

The static references are not production architecture. Port their design into reusable
React components while maintaining visual parity.

Suggested shared primitives:

- `BrandHeader`
- `PublicFooter`
- `PrimaryButton`
- `SecondaryButton`
- `SectionHeading`
- `StatusBadge`
- `TutorCard`
- `TutorPortrait`
- `SearchField`
- `FilterChip`
- `MapPreview`
- `Modal/Dialog`
- role-specific shells

Do not create one universal shell that makes Learner, Tutor, and Admin look identical.

---

## Migration rule

First achieve visual parity with the finalized references.

Only then refactor duplicated values/components.

Refactoring must not silently redesign the pages.
