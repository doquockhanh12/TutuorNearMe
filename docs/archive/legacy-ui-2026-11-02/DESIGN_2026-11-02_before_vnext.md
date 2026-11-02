# TutorNearMe — Design Guidelines

Current user request determines scope; [API specification](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) governs API/business rules. This file does not assign tasks.

## Role-specific design
- Learner and Tutor web: follow `docs/design/LEARNER_TUTOR_DESIGN.md` (Coral Bloom).
- Admin/SuperAdmin: preserve existing design unchanged.
- Public/auth and native mobile: excluded unless requested.
- `figma/DESIGN.md` and historical notes are references only.

## Guardrails
Preserve React/Vite architecture, role layouts, components, workflows, accessibility, responsiveness and Vietnamese. Scope role CSS so Admin stays unchanged. Do not modify APIs, auth, permissions, scheduling, payments, escrow, KYC or data. Never treat demo/archive/Figma/localStorage as live API behavior.
