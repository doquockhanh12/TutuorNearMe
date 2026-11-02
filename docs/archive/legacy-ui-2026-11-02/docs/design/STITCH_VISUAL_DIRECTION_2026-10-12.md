# TutorNearMe — Stitch UI reference review (2026-10-12)

**Source:** User-uploaded `stitch_web_ui_modernization.zip` in this ChatGPT conversation, comprising `code.html`, `DESIGN.md`, `screen.png`. This document is a design-reference review, not implementation or approval to overwrite existing frontend.

**Important preview limitation:** The supplied `screen.png` shows header + footer but a blank main region. However, `code.html` contains a complete Tutor Search page (search filters, result headline, six tutor cards, guarantee banner and pagination). Therefore evaluate the intended page from BOTH the preview and HTML. The HTML requires Tailwind CDN/Google Fonts/remote images; a standalone screenshot from the archive does not reliably evidence the middle region's rendered pixels.

## A. Visual DNA requested by user
- **Style:** Organic Modern & Tactile Softness — airy purple-tinted canvas, strong white surfaces, pill buttons and header, softly tinted shadows, rounded cards, warm amber primary conversion CTA.
- **Palette in new Stitch file:** indigo primary variables `#3525CD` / `#4F46E5`; lavender-white canvas `#FAF8FF`; text `#131B2E`; amber `#F59E0B`; emerald `#10B981`. `DESIGN.md` itself contains slightly differing color variants; consolidate intentionally when implementing.
- **Typography:** Plus Jakarta Sans, heading weights 700–800, body 14–16px with comfortable line-height.
- **Radius:** pill 9999px, card 24px–32px, regular controls 16px–24px.
- **Layout:** max width around 1280px; responsive grid: 3 tutor cards across desktop, 2 tablet, 1 mobile; compact sticky/fixed learner navigation.
- **Content composition:** horizontal 4-filter + submit toolbar; result headline + quick-filter chips + sorting; image-rich tutor cards with avatar, badges, teaching fields, price and two CTAs; indigo trust banner; round pagination; compact footer.
- **Icon implementation:** reference HTML uses Google Material Symbols; existing TutorNearMe React standard is Lucide. Recreate shapes/hierarchy with Lucide, not an unreviewed global icon migration.

## B. Conflict with previously approved visual authority

Previous `DESIGN.md`, `AGENTS.md`, `apps/web/src/styles/tokens.css`: bright blue `#2563EB`, Learner orange `#F26932`, Nunito/Nunito Sans, finalized homepage/learner/tutor/auth-v4 reference. New reference uses indigo and Plus Jakarta Sans. User says they want the interface to look like the new sample; **verify whether new palette/font replace the old globally or whether only layout/components/tactile visual style are adopted.** Do not silently claim both are identical.

This is ONE Learner Search page, not independent design evidence for Tutor/Admin/registration. Translate its visual language into role-appropriate shells; do not clone the same card/search composition onto every screen.

## C. Necessary adaptation to approved backend

| Stitch sample | Current product constraint | Adaptation |
|---|---|---|
| Radius input, geo distance labels, nearest sorting | Real location/area filter explicitly BLOCKED; no authoritative distance | Keep visually as future/disabled or remove from live flow; never calculate fake km |
| Six tutor portraits, ratings, biography, institution | `GET /api/tutors` is minimal public projection; detail KYC-gated | Only show fields actually returned; bio/private details may require authorized detail endpoint |
| Chat, 'Đặt lịch học' buttons on cards | Learner must have KYC verified for detail/learning request; messaging backend incomplete | KYC-aware CTA with correct 403 dialog/navigation; don't claim chat works |
| 'Đã xác thực CCCD & bằng cấp', '100% verified', 100% refund, 24/7 support | Regula decision and guarantees not production-verified; payout/refund policy pending | Remove unsupported claims; use truthful wording and badge only from authoritative state |
| Per-session price on card | Fixed immutable creator-owned class price from `class_listing_prices` via offerings | Map price from API offering, show session duration and currency; no price negotiation |
| Hard-coded '128 tutors', stars, savings, mock avatars | No live proof for counts, ratings, images | Use API data; support loading/empty/error; don't claim placeholder text is live |
| Search by 'Toán 12 / IELTS' | `q` currently matches tutor display name only; subject filters via IDs | Change search query UI wording/behavior or request explicit backend expansion |

## D. Proposed roll-out after visual decision

1. Lock visual-token decision (palette/fonts), preserve finalized references or expressly supersede them.
2. Implement one polished **Learner Search** style prototype in **isolated branch/worktree** first, with truthful mock labels and no live backend writes.
3. Screenshot and review desktop 1440, tablet 1024, mobile 390 against Stitch composition and product requirements.
4. Extract primitives (nav pills, search fields, tutor card, CTA, chips, empty/error states) into shared role-agnostic components, without breaking existing tests.
5. Extend style to Learner Tutor Detail, Create Class, Tutor onboarding/search and then Admin; integrate API per vertical slice after contracts reviewed.

**No production sources, services, database or cloud are changed by this review.**
