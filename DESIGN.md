# TutorNearMe — current UI guardrails

The current React screens, CSS tokens and latest user-approved behavior govern implementation. **Do not use historical Figma.** Product/domain rules are in `docs/api/USER_APPROVED_RULES.md`, not UI mocks.

- Stack: React + JavaScript + Vite + CSS + Lucide. Preserve separate Learner, Tutor and Admin shells; share only genuinely reusable components.
- Brand: blue `#2563EB`, deep blue `#1D4ED8`, red `#EF4444`, amber `#F59E0B`, cyan `#06B6D4`, violet `#8B5CF6`, semantic green `#10B981`. No legacy moss/olive palette. Use existing `apps/web/src/styles/tokens.css`.
- Default typography: Nunito/Nunito Sans, readable Vietnamese; responsive layouts, keyboard focus, accessible contrast and reduced motion.
- Current Learner app follows its accepted indigo/lavender styling and implemented screen behavior. Tutor, Admin, homepage and auth keep their own current visual rules. Do not force one style across roles.
- If pixel-level parity is explicitly requested, use the **current** implementation and the corresponding `reference/final/` assets where applicable; no archived source is authoritative.
- Never interpret frontend-only mocks/localStorage as evidence of live backend behavior, billing or KYC.
