# TutorNearMe — product scope (current)

TutorNearMe connects Learners (including parents) with Tutors and provides an Admin moderation workspace. Learner and Tutor each use a dedicated workflow; `parent` is not a separate backend role. See `docs/api/USER_APPROVED_RULES.md` for binding domain rules and `docs/api/DECISIONS_PENDING.md` for unresolved policies.

## Main journeys
- Learner: register/profile → discover/filter Tutor offerings → inspect Tutor/availability → create fixed-price class or direct request → manage applicants/requests → confirmed lessons → review, messages, notifications, wallet reads.
- Tutor: register/profile and verification → define offering (discipline, title, education levels, formats, duration, fixed session price) → availability → apply/receive requests → teach and manage lessons → messages, reviews, wallet/payout (provider-gated).
- Admin: approve/moderate and review; never equate demo UI actions with live privileged backend operations.

## Implementation boundary
- Web: `apps/web` React/Vite. Current React implementation is the default layout and interaction reference. Some components still use demo state.
- Backend: `apps/api` NestJS/Prisma. Validate each frontend flow against actual API/OpenAPI; do not infer real business state from demo UI.
- Mobile: `apps/mobile` identity capture; production verification remains dependent on a trusted provider.
- Learner UI uses the current user-approved Stitch direction; preserve its current indigo/lavender appearance. Other roles use their current styling and `DESIGN.md`. No historical design tools/references.
- Price/schedules are creator-fixed. **D-07:** Tutor has one shared availability pool for all offerings, each manually timed slot; offering price/duration specific to class. Tutor-created confirmed lesson begins at original free-slot start; Learner-created exact session keeps Learner time/price and at confirmation invalidates any overlapping Tutor free slot. No automatic residual free slots; never overwrite confirmed lessons. No negotiation, fake deposits, financial settlement or client-granted identity/approval.
- Geographic radius filter remains blocked; do not manufacture user addresses/coordinates.

Read the relevant component/service and its tests before editing; do not use this summary to override live schema or approved decisions.