# TutorNearMe ? Tutor Stitch implementation and QA

Ng?y: 2026-10-15. Ph?m vi: giao di?n Tutor trong apps/web. ??y l? b?o c?o giao di?n/demo, kh?ng ph?i x?c nh?n backend ho?c production readiness.

## Ngu?n thi?t k? ?? ki?m ch?ng

Project `16580336374153964739` ? Web UI Modernization. MCP truy c?p ???c. Ki?m tra l?i metadata cu?i: `updateTime=2026-10-14T11:10:19.824779Z`, kh?ng thay ??i so v?i l?c l?y thi?t k?. Xem [metadata cu?i](project-final-verification.json).

Discovery hi?n c? 20 screen resources: 10 t?i nguy?n Tutor, 9 Learner, 1 ?nh upload. Ch? 10 Tutor ???c ch?n, ??c HTML v? xem screenshot; c? 20 asset HTML/PNG c?a Tutor ??u HTTP200. Kh?ng d?ng danh s?ch35 c?. [To?n b? inventory](discovery.json), [HTTP/hash asset](reference-access.json). Kh?ng s?a Stitch.

| Stitch screen ID | M?n h?nh | React route / tr?ng th?i | Source trong Tutor, tr? chat | Tri?n khai |
|---|---|---|---|---|
| `37e94e1222af44d68513e3aa79a7b6ad` | Dashboard | `/tutor/dashboard` | `TutorDashboard.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `dc8420dfd005491a9471799be58163a7` | H? s? ch?nh s?a | `/tutor/profile` | `TutorPages.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `d7898bdd0a014566b861d50be60e484b` | H? s? xem tr??c v? l?ch s? | `/tutor/profile?view=preview` | `TutorPages.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `65a823f309d54d5399965afb09cd742f` | Bi?n th? dashboard/h? s? t?ng h?p | `Superseded by dedicated dashboard and profile` | `TutorDashboard.jsx + TutorPages.jsx` | ?? ??c; d?ng c?c m?n h?nh chuy?n bi?t thay th? |
| `866aed5ebb704a1f918d5404a1b5c4a6` | T?m l?p m?i | `/tutor/find-students` | `TutorClassSearch.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `15e23f9d9d934840a6020749ee3ed12c` | Qu?n l? l?p d?y | `/tutor/classes` | `TutorClasses.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `66f84d22b0434ca38e7a303bdf3fa898` | Chi ti?t l?p v? b?i t?p | `/tutor/classes/:id` | `TutorClassDetail.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `2ca5ed60fd774f3d9802c4d46d8188a6` | Th?i kh?a bi?u / l?ch r?nh | `/tutor/timetable` | `TutorTimetable.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `05ffdabab6ba4f62a8f8cacdd1cbf67b` | V? thu nh?p | `/tutor/wallet` | `TutorWallet.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |
| `498c3f90e5dd43748e52aaa5ccfa9b8f` | H?p th? Tutor | `/messages (Tutor branch)` | `features/chat/MessagesPage.jsx` | ?? tri?n khai; d? li?u thi?u ???c ??nh d?u |

## Thay ??i ch?nh

- Khung Tutor ri?ng: font Jakarta t? host k?m OFL, palette indigo/lavender, header tr?ng, pills, cards, footer, focus v? drawer responsive. Gi? design c?a vai tr? kh?c.
- Dashboard d?ng b? c?c37e94; b? sidebar desktop tr?ng l?p; s? li?u c? ngu?n demo ho?c ???c ghi r? minh h?a. Kh?ng gi? KYC/bank/online/Maps/Meet.
- Profile gi? form/catalog/KYC demo hi?n c?; th?m preview/history ??ng t?i kho?n, video ch?a kh? d?ng, chuy?n m?n, th?nh t?ch tr?ng v? ??nh gi? c?ng khai. Kh?ng hi?n th? ghi ch? ho?c danh t?nh ng??i h?c trong preview.
- T?m l?p gi? t?m ki?m, l?c nhi?u l?a ch?n, b?o c?o v? r?t ??n. Ch? cho ?ng tuy?n tin c? h?c ph? c? ??nh; tin legacy thi?u gi? ???c ch?n r?.
- Th?m route L?p d?y v? chi ti?t: c?c nh?m ch? x?c nh?n, ?ng tuy?n, ?ang d?y, l?ch s? c?ng xu?t hi?n; ti?n ??, t?i li?u/b?i n?p t? d? li?u ?? c?. Ch?m ?i?m/t?o offering ch?a t?ch h?p ???c ??nh d?u.
- L?ch r?nh nh?p start/end ??c l?p; gi? l?ch s?, ch?ng overlap v? c?c thao t?c demo. Calendar tr??c an to?n; gi? lane ??c ???c, ? tr?ng pill v? toolbar mobile.
- V? d?ng ??ng wallet account/ledger demo; b? l?c, chart, bank masked, validation v? dialog focus. Kh?ng c? chuy?n ti?n th?c t?.
- H?p th? ch? ??i nh?nh Tutor; desktop ba c?t, mobile danh s?ch/chi ti?t, b? l?c ch?a ??c v? tr?ng th?i tr?ng. Learner branch gi? nguy?n.

## L?i th?c t? ?? t?i hi?n v? s?a

- TutorRequests tr?ng trang khi search g?p learner/area thi?u: `TypeError ... toLowerCase`. ?? l?c an to?n, b? sung t?n link v? fallback; test c? d? li?u thi?u tr??ng v? computer use ki?m tra l?i PASS.
- Chrome320 c? scrollbar ch? c?n305px usable, nh?ng body min-width320 g?y tr?n15px. ?? override c? ?i?u ki?n `body:has(.tutor-stitch)`; Chrome sau s?a305/305 v? test t?t c?13 route ?305px PASS.
- Header ?n Logout tr?n mobile nh?ng drawer thi?u Logout: th?m v?o Tutor drawer, test logout v? protected redirect PASS.
- FAB chat che badge/filter tr?n mobile: ?n launcher ri?ng Tutor ?<=768px; Messages v?n truy c?p ???c t? drawer. Test th?m kh? n?ng m? chat b?ng menu; Learner tests gi? nguy?n.
- Calendar corner ch?n click06:00; equal-width grid b?p lane; empty cells vu?ng; week arrows xu?ng d?ng. ?? s?a t?ng nguy?n nh?n, gi? geometry v? timeline chung.
- Selector SVG qu? r?ng l?m icon Info ph?ng th?nh h?nh kh?ng l? trong v?; s? d? ?en tr?n t?m. ?? gi?i h?n chart SVG v? ??t m?u s? d? tr?ng.
- Profile preview thi?u khu v?c v? Classes sai hierarchy: s?a theo review ??c l?p. Reviewer k?t lu?n `ship` ch? cho b?n ?i?m ???c ch?m l?i, kh?ng ph?i m?t broad audit.

## Ki?m th? v? ?nh

Ch?y trong `apps/web`, Vite localhost ri?ng ?? tr?nh test runner d?ng server c?a nhau. C?c l?nh ? d??i d?ng `--output` ri?ng, reporter `line,json`; c?c file JSON gi? k?t qu? th?c t?.

| Gate | K?t qu? th?c t? | B?ng ch?ng |
|---|---|---|
| Unit to?n frontend | 270 PASS, 0 FAIL, 0 SKIP | [log](unit-final.log) |
| Build m? cu?i | PASS; c?n c?nh b?o bundle>500kB | [log](build-final.log) |
| Regression t?ch h?p batch | 50 PASS, 0 FAIL/SKIP/flaky | [JSON](playwright-final.json), [log](playwright-final.log) |
| X?c nh?n sau review c?u tr?c | 23 PASS, 0 FAIL/SKIP/flaky | [JSON](playwright-confirmation.json) |
| D? li?u legacy +305px/Logout | 2 PASS | [JSON](playwright-scrollbar-logout.json) |
| X?c nh?n cu?i sau s?a mobile | 16 PASS, 0 FAIL/SKIP/flaky | [JSON](playwright-latest.json), [log](playwright-latest.log) |

C?c batch c? test tr?ng nhau; kh?ng c?ng th?nh s? test ??c l?p. Batch50 ch?y tr??c c?c s?a Chrome cu?i; batch16 x?c nh?n c?c ???ng b? ?nh h??ng tr?n m? cu?i. C? c?c l??t FAIL tr??c khi s?a (heading/selector c?, click interception, lane, search legacy, URL login assertion), v? l??t l?i m?i tr??ng khi Vite m?t k?t n?i. Kh?ng x?a/b? qua test ?? b?o PASS; artifacts trace c?a c?c l??t c? ???c gi? trong apps/web/artifacts.

```powershell
npm test
npm run build
npx playwright test tests/e2e/tutor-stitch-2026.spec.js tests/e2e/tutor-stitch-search-classes.spec.js tests/e2e/tutor-completion-flows.spec.js tests/e2e/completion-tutor-audit.spec.js tests/e2e/tutor-class-report.spec.js tests/e2e/timetable-regressions.spec.js tests/e2e/timetable-history.spec.js tests/e2e/learner-tutor-interface.spec.js
npx playwright test tests/e2e/tutor-stitch-2026.spec.js tests/e2e/tutor-stitch-search-classes.spec.js tests/e2e/timetable-regressions.spec.js tests/e2e/timetable-history.spec.js
npx playwright test tests/e2e/tutor-stitch-2026.spec.js tests/e2e/floating-chat-layout.spec.js tests/e2e/timetable-regressions.spec.js
```

Frontend kh?ng c? script lint/typecheck ri?ng trong package.json; kh?ng b?o PASS cho c?c gate kh?ng t?n t?i. Backend/DB tests kh?ng ch?y v? ngo?i ph?m vi Tutor UI. Formal YAML parser cho t?i li?u design: SKIP; JSON/token/link/source assertions ?? ???c documenter ki?m tra.

?nh: 13 route x4 viewport x2 ki?u ch?p (full page + viewport) =104 PNG, trong [verified](verified). ?? ki?m tra width t?ng PNG. C? ki?m tra loaded Jakarta, k? t? ti?ng Vi?t, broken image, overflow v? pageerror trong matrix. Computer use tr?c ti?p13 route, filter, tabs, forms/dialog, tr?ng th?i tr?ng, keyboard/menu v? l?i d? li?u c?; [checklist v? ?nh JPEG](computer-use-evidence.json). Kh?ng submit payout ho?c g?i tin ra d?ch v? th?t.

| Khu v?c | ?nh chu?n | ?nh React desktop | ?nh React mobile |
|---|---|---|---|
| Dashboard | [Stitch](references/37e94e1222af44d68513e3aa79a7b6ad.png) | [1440px](verified/dashboard-1440.png) | [320px](verified/dashboard-320.png) |
| H? s? ch?nh s?a | [Stitch](references/dc8420dfd005491a9471799be58163a7.png) | [1440px](verified/profile-1440.png) | [320px](verified/profile-320.png) |
| H? s? xem tr??c | [Stitch](references/d7898bdd0a014566b861d50be60e484b.png) | [1440px](verified/profile-preview-1440.png) | [320px](verified/profile-preview-320.png) |
| T?m l?p | [Stitch](references/866aed5ebb704a1f918d5404a1b5c4a6.png) | [1440px](verified/search-1440.png) | [320px](verified/search-320.png) |
| L?p d?y | [Stitch](references/15e23f9d9d934840a6020749ee3ed12c.png) | [1440px](verified/classes-1440.png) | [320px](verified/classes-320.png) |
| Chi ti?t l?p | [Stitch](references/66f84d22b0434ca38e7a303bdf3fa898.png) | [1440px](verified/class-detail-1440.png) | [320px](verified/class-detail-320.png) |
| Th?i kh?a bi?u | [Stitch](references/2ca5ed60fd774f3d9802c4d46d8188a6.png) | [1440px](verified/timetable-1440.png) | [320px](verified/timetable-320.png) |
| V? | [Stitch](references/05ffdabab6ba4f62a8f8cacdd1cbf67b.png) | [1440px](verified/wallet-1440.png) | [320px](verified/wallet-320.png) |
| H?p th? | [Stitch](references/498c3f90e5dd43748e52aaa5ccfa9b8f.png) | [1440px](verified/messages-1440.png) | [320px](verified/messages-320.png) |

## File v? ph?m vi gi? nguy?n

Danh s?ch file ?? ch?m v? SHA256 m? b?n giao: [changed-files.json](changed-files.json).

- Tutor source: Dashboard, Pages, Header, Sidebar, TierSummary, ClassSearch, Timetable, Wallet; m?i Classes, ClassDetail, Footer; CSS ri?ng v? fonts/OFL.
- Shared ?i?m t?ch h?p: App.jsx th?m hai route Tutor; MessagesPage ch? nh?nh Tutor; FloatingChatWidget th?m class/nh?n ri?ng Tutor.
- Tests: hai spec Tutor Stitch m?i; c?p nh?t expectation ph? h?p giao di?n ? timetable/history/completion audit/floating chat. Gi? c?c assertions ownership, persistence, conflict, safety v? ch?c n?ng c?.
- T?i li?u scoped: Tutor/DESIGN.md v? Tutor/.impeccable/design.json. Root DESIGN.md ?ang dirty theo h? m?u c? ???c gi? nguy?n; PRODUCT.md kh?ng t?n t?i tr??c task, kh?ng t? t?o l?i.
- Kh?ng s?a backend, mobile, Learner/Admin/Auth UI, homepage ho?c landing. TutorOnboarding.jsx ?? dirty t? tr??c v? kh?ng ???c s?a trong batch n?y. Kh?ng reset/stash/clean, commit/push/deploy ho?c Cloud writes.

## C?n thi?u v? gi?i h?n

- Kh?ng c? Stitch screen ??c l?p cho requests/request detail, income, map ho?c safety-trip: gi? nghi?p v?/demo hi?n c? v? d?ng shell Tutor; kh?ng tuy?n b? c?c trang ?? ???c sao ch?p t? m?t reference ri?ng.
- Ch?a t?ch h?p production API cho offering/class creation, c?p h?c ri?ng offering trong form profile legacy, grade/assignment/video/certificates, chat realtime/attachments, l?ch provider, KYC/bank/payout. ??y l? integration gaps c?a frontend; b?o c?o kh?ng k?t lu?n backend thi?u endpoint.
- Chuy?n role ch?a ???c t?ch h?p, gi? n?t disabled; kh?ng t? c?p quy?n Learner cho Tutor. Ch? ???ng v? v?o ph?ng c?a ca m?u disabled khi kh?ng c? li?n k?t th?t.
- Engine demo d?ng chung v?n c? legacy profile duration, merge/subtract availability v? m? ph?ng cancellation/settlement; kh?ng thay ??i engine ngo?i scope. Nh?ng b?i test demo n?y kh?ng ch?ng minh business D-07 ho?c t?i ch?nh production ?? ???c t?ch h?p.
- Form l?i m?i chat c? v?n l? demo c?c b?, ch?a d?ng price authority/offerings production. Kh?ng coi ?? l? flow th??ng l??ng production ???c ph? duy?t.
- Kh?ng ?p d?ng thanh to?n, refund, compensation, provider hay area/radius th?t. Kh?ng t?o d? li?u giao d?ch ng??i d?ng th?t.
- Kh?ng c? ?o pixel-diff t? ??ng hay x?c minh production. Reference ch?a d? li?u m?u; c?c tr??ng thi?u ???c th? hi?n tr?ng/disabled/demo theo ??ng d? li?u, n?n kh?ng tuy?n b? pixel-perfect ho?c production-ready.
