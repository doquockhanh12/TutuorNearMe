# TutorNearMe — Learner/Tutor Design System
v1.0 · Coral Bloom · Original Playful Tactile EdTech

## Scope
Learner and Tutor web only: navigation, dashboards, search, offerings, profiles, posting, applications, classes, schedules, messages, wallets, accounts. Exclude Admin/SuperAdmin, public/auth, native mobile and backend. Admin must look exactly as before. Do not reproduce Duolingo's mascot, assets or layouts.

## Colors
Primary #F16F75; hover #DF5B65; pressed edge #CF4D58; peach #FFB38A; yellow #FFE08A; mint #A9DDD6; canvas #FFF8F5; card #FFFFFF; soft panel #FFF0EB; text #50313A; muted #735B64; border #EBDDD9; focus #8A3F8D. Separate semantic colors for success, warning, error, info. Meet WCAG AA contrast; coral text on white may fail.

## Typography and layout
Keep Nunito headings, Nunito Sans body. Titles 28–36px, section 20–24px, card 16–20px, body 14–16px. Spacing 4/8/12/16/24/32/40/48px. Cards radius 20–24px; controls 14–18px; chips pill. Clear hierarchy, concise Vietnamese.

## 2.5D icons and tactile elements
Functional icons: existing lucide-react. Original subject/empty-state illustrations: layered SVG books, pencils, calculators, globes and science objects with soft extrusion, highlights, grounded shadows, coral/peach/yellow/mint. No copied characters or icon assets. Primary buttons: 3–4px darker bottom edge, subtle shadow; pressed translateY(2px), reduce edge without layout shift. Cards: subtle border and elevation. Motion 150–250ms, reduced-motion fallback. Avoid heavy 3D runtime.

## Components
Define role-scoped button, card, search, input, filter chip, badge, dialog, toast, empty state and navigation variants. Cover hover/focus/active/disabled/loading/error states. Accessible labels and focus. Color never solely conveys status. Calendar and wallet prioritize precision.

## Pages
Learner: cheerful search hero and subject icons; scannable tutor/offering cards; distinguish tutor profile from offering detail; preserve post-class validation, class states, schedule, chat, wallet and account behavior.
Tutor: clear dashboard, offerings and application statuses; preserve timetable constraints; professional readability for messages, wallet and account.

## Engineering and acceptance
Scope CSS/tokens to Learner/Tutor roots; avoid global selectors affecting Admin. Check shared components for Admin consumers. Do not modify APIs, auth, roles, schedules, prices, payments, escrow, KYC, data or business workflows. Do not replace live API with demo/localStorage. Verify 390/768/1024/1440px, keyboard/focus, WCAG contrast, touch targets, reduced motion, low-end performance. Rollout: (1) tokens + Learner Search/Tutor Dashboard, (2) detail/classes/offerings, (3) calendar/messages/wallet/account. Verify Admin unchanged. This spec alone does not authorize UI implementation.
