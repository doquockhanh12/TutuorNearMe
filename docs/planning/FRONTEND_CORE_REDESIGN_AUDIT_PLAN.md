# TutorNearMe — Frontend Web Core Redesign Audit & UX/UI Roadmap

**Ngày:** 2026-10-12
**Trạng thái:** Audit/plan only; **chưa sửa source hoặc kết nối Cloud**.
**Phạm vi:** `apps/web` (React + JavaScript + CSS + Vite + React Router); ưu tiên Auth, Learner, Tutor, sau đó Admin.
**Định hướng được người dùng chốt:** Thiết kế lại toàn diện cấu trúc UI/UX và luồng dữ liệu theo Core API Phase 1/2; giữ bộ nhận diện màu, typography và các reference đã phê duyệt. Không tự quay về Figma Learner/Tutor cũ.

## 1. Bằng chứng audit (đã đọc)

- Source frontend: `apps/web/src/App.jsx`, `src/main.jsx`, `src/styles/tokens.css`, `features/auth/{DemoAuthContext,AuthNavigation,RegistrationPage}.jsx`, `features/domain/DemoDomainContext.jsx`, Learner Search/Post Class/Tutor Profile/Request Form, Tutor Class Search/Profile/Shell.
- API thực tế: `apps/api/src/auth/provisioning/`, `authorization/`, `tutors/discovery/`, `classes/`, `learners/`, và controllers/services tương ứng; `docs/api/CORE_API_PHASE12_REPORT.md`, `USER_APPROVED_RULES.md`, `DECISIONS_PENDING.md`, `API_CONVENTIONS.md`, `TUTORS.md`, `CLASS_TUITION.md`.
- Design authority: `DESIGN.md`, `AGENTS.md`, `reference/final/{homepage,learner,tutor,auth-v4}/`, `docs/design/FIGMA_ANALYSIS.md`, `docs/screens/SCREEN_INVENTORY.md`, `docs/planning/PRODUCT_SPEC.md`.
- UI QA baseline lịch sử: `docs/quality/MASTER_UI_COMPLETION_REPORT.md`; có bộ unit và Playwright đáng kể nhưng kết quả đó thuộc UI demo, không xác nhận backend integration.

**Lưu ý nguồn xung đột:** `AGENTS.md`, `DESIGN.md` và `PRODUCT_SPEC.md` còn mô tả frontend-only demo và thương lượng/escrow. Quyết định người dùng ngày 2026-10-12 và `docs/api/USER_APPROVED_RULES.md` ưu tiên cao hơn cho nghiệp vụ tích hợp mới. Không xóa tài liệu cũ; khi triển khai phải ghi rõ legacy/demo vs production.

## 2. Visual foundation phải GIỮ

- Primary blue `#2563EB`, deep `#1D4ED8`; Learner orange `#F26932`; red/coral `#EF4444`; amber `#F59E0B`; cyan `#06B6D4`; violet `#8B5CF6`; green chỉ cho semantic success/available/verified, theo `src/styles/tokens.css` và `DESIGN.md`.
- Heading Nunito, body Nunito Sans, icon Lucide; giữ style linh hoạt, trẻ trung, giáo dục; không đưa xanh rêu Editorial Utility đã deprecated quay lại.
- Giữ vẻ ngoài của reference homepage, learner landing, tutor landing, auth-v4 làm baseline; thay đổi cấu trúc UX và nghiệp vụ trong app theo yêu cầu mới, không tự phá visual signature.
- Learner: top navigation, consumer-friendly và thoáng; Tutor: sidebar/workspace xử lý tác vụ; Admin: dense operations, ưu tiên Figma Admin cho hierarchy/table/drawer nhưng dùng màu/font đã chốt.
- Breakpoints cần kiểm chứng: mobile 390 và 320, tablet 768/1024, desktop 1280/1440; reduced motion, focus, keyboard, responsive tables/forms, typography tiếng Việt.

## 3. Những sai khác frontend hiện tại (xếp ưu tiên)

| Mức | File / luồng | Hiện tại | Hướng sửa đúng |
|---|---|---|---|
| P0 | `features/auth/DemoAuthContext.jsx`, `main.jsx`, `AuthNavigation.jsx` | Demo users/password/session từ localStorage, role client | Adapter Supabase Auth/NestJS + session/role authoritative, bootstrapping, loading, invalid/revoked sessions; tuyệt đối không lưu access/refresh token vào localStorage |
| P0 | `RegistrationPage.jsx` | Form nhập rất nhiều field (username, tutor fee, subjects, dates, mock provider), local register và badge provider mock | Tách bước Supabase Auth signup khỏi **app provisioning**; `POST /api/auth/register/learner|tutor` chỉ nhận `{displayName}` khi caller có verified Auth JWT và admitted session; các trường Tutor khác đưa sang profile setup; không tuyên bố mock social/phone verified là thật |
| P0 | `LearnerPostClass.jsx` | 4 budget modes fixed/range/max/negotiable, lịch mô tả tùy ý, format offline | Giá mỗi buổi cố định; `feePerSessionMinor` decimal string; format `online|in_person`; slots ISO offset, duration, `operationId` UUIDv4 cố định xuyên suốt retry; bỏ negotiation/price proposals khỏi production journey |
| P0 | `LearnerSearch.jsx`, `TutorProfilePage.jsx` | Search local với bio/location/subject text; fake map coordinates/distance; mở detail theo demo role | GET `/api/tutors` với `q` chỉ tên và `subjectId/disciplineId/educationLevelId/format`; danh sách tối thiểu; chi tiết + availability gọi API với KYC verified, hiển thị 403 onboarding. Area/radius/filter map hiện **BLOCKED**, không gắn dữ liệu tọa độ giả vào live |
| P0 | `features/domain/DemoDomainContext.jsx`, `demoDomain.js` | Một domain store localStorage điều khiển listings, requests, wallet, admin, approvals, escrow | Tách feature hooks/queries/commands với API responses; demo sandbox phải **explicit, isolated, non-production**; backend là nguồn sự thật khi ở live mode |
| P0 | `TutorClassSearch.jsx`, `LearnerMyClasses.jsx` | Class board, application/accept và phí lấy từ demo store | GET /api/classes đọc class_posts theo role; POST apply/accept tương ứng; status/ownership từ backend; không hứa dùng được Tutor offering như Learner class_posts |
| P1 | `TutorPages.jsx`, `TutorTimetable.jsx`, onboarding | Profile/subject/availability từ mock; có fee ở profile | GET/PATCH tutor profile, POST/PATCH/DELETE subjects, GET/PUT availability với `expectedRevision`; fee chỉ nhập khi tạo offering, không ở giá môn/profile |
| P1 | `TutorVerification.jsx`, các CTA có KYC | Local verified checkbox/badge | `GET /api/identity/verification/status`, server-driven `unverified|pending|rejected|verified`; KYC start/status có thật nhưng Regula upload/verified decision chưa sẵn sàng; không fake success |
| P1 | Saved tutors, reviews, chat, payments, bank link, admin mutations | Mock local cho nhiều tính năng | Thiết kế được UI + disabled/pending integration hoặc demo được dán nhãn; tuyệt đối không biến mock actions thành giao dịch thật |
| P2 | Hệ CSS/components trải rộng (feature CSS lớn) | Duplicated patterns, primitive nhỏ chưa đủ | Chuẩn hóa tokens và shared Button/Input/Field/Modal/Drawer/Toast/Badge/Empty/Error/Skeleton/Table/Calendar; không ép cả 3 role dùng một shell |

## 4. Ma trận màn hình theo năng lực API

| Screen/route đề xuất (giữ URL cũ khi có thể) | Backend tương ứng | Mức tích hợp |
|---|---|---|
| `/login` | GET /api/auth/csrf, POST /api/auth/login, GET /api/auth/me, refresh/logout | API source có; cloud/browser session còn cần nghiệm thu |
| `/register`, `/tutor/register` | Supabase Auth signup **bên ngoài** endpoint provisioning; GET /api/auth/register/csrf; POST /api/auth/register/{learner,tutor} | API app provisioning có; signup/cookie flow cần thiết kế contract & kiểm thử browser |
| `/learner/dashboard` | GET/PATCH /api/learners/me/profile | Core local verified |
| `/learner/search` | GET /api/tutors | Core local verified; area/radius BLOCKED |
| `/tutors/:id` | GET /api/tutors/:id; GET /api/tutors/:id/availability | Cần Learner KYC verified |
| Form đăng ký học trên detail | POST /api/requests | Cần Learner verified, offeringId + valid saved availabilitySlotIds + operationId |
| `/learner/post-class` | POST /api/classes (Learner CreateClassDto) | Cần verified; canonical class price, slots |
| `/learner/my-classes` | GET /api/classes, GET /api/classes/:id, POST .../applications/:id/accept | Có read class_posts owned; ứng viên list cụ thể cần xác nhận API read |
| `/tutor/profile` | GET/PATCH profile, tutor subjects API | Core local verified; setup không yêu cầu KYC |
| `/tutor/timetable` | GET/PUT tutor availability; GET /api/lessons | Availability core; lesson completion/reschedule API còn thiếu |
| `/tutor/find-students` | GET /api/classes; POST /api/classes/:id/applications | Tutor được list trước KYC; apply cần verified + approved |
| Tutor tạo lớp/offering | POST /api/classes Tutor CreateOfferingDto hoặc POST /api/tutors/me/offerings | Có create; danh sách **Tutor offerings của chính mình** chưa có GET tương ứng được xác nhận |
| `/requests`, `/requests/:id`, `/tutor/requests` | GET /api/requests, GET /api/requests/:id, POST /api/requests/:id/accept | Read + selected mutation; reject/cancel chưa đủ contract |
| `/learner/wallet`, `/tutor/wallet` | GET /api/wallet/me, GET /api/wallet/me/transactions | Read có; payment, bank-link, payout chưa có |
| `/messages`, reviews, notifications, appeals, Admin | API còn phân kỳ | Design prototype + adapter placeholder; không gọi demo thành production |

**Không suy endpoint từ tên màn hình.** Check method/path/DTO/response thực tế trước khi kết nối từng screen; phần chưa có API là backend gap, không tự dựng success.

## 5. UX chính theo trạng thái & nghiệp vụ

### Auth / pre-profile
- Chỉ một route Login, không cho người dùng tự chọn role JWT.
- Chia registration thành: (A) Supabase Auth signup/confirmation theo provider thật; (B) ứng dụng provisioning `displayName` khi có admitted session; (C) optional role setup. Không gắn app profile từ `/auth/login` nếu pre-profile chưa tồn tại.
- State: anonymous, authenticating, authenticated/no-application-profile, active learner/tutor/admin, suspended/appeal-only, expired/offline.
- Cookie + Origin + CSRF cho browser mutation; no raw tokens trong localStorage hoặc debug UI.

### KYC
- Learner chưa KYC: được tutor list và own profile/wallet; detail tutor, create class, learning request trả protected gate.
- Tutor chưa KYC: setup profile/subjects/availability, xem Learner class board và own wallet; không create offering/apply/accept student.
- KYC badge dựa vào server; phân biệt pending/rejected/verified; nêu lý do và CTA sang secure verification entry; không tuyên bố verify xong nếu provider chưa hoàn chỉnh.
- Tutor moderation `pending|approved|rejected` độc lập với KYC; tutor commercial operations có thể đòi **cả** verified & approved.

### Class/marketplace
- Bài tạo lớp Learner: discipline, title, goal, format, địa chỉ thuộc learner cho in-person, slots exact tương lai, session duration, **một giá cố định VND/buổi**, tóm tắt trước khi đăng.
- Tutor offering: discipline, title/description, 1–2 format, sessionMinutes, **giá cố định**; không nhập giá môn dạy trong profile.
- UUIDv4 operationId tạo khi user bắt đầu mutation cụ thể và giữ nguyên khi retry cùng payload; đổi payload thì dùng key mới; không dùng Math.random ID hoặc re-create key on retry.
- Tiền: giữ decimal string khi truyền API, tránh Number loss; formatted UI chỉ để hiển thị.
- UX hiển thị loading, empty, no matching results, 401, 403 KYC, 403 moderation/role, 409 conflict, 422/400 validation, 429 rate limit, 503 server offline, retry an toàn.
- App order flow: learner đăng post → moderation pending → tutor chỉ apply khi post approved/open & bản thân đủ quyền → learner accept → request/confirmed lessons. Direct offering/request đi theo flow khác, không trộn với class post.

## 6. Information architecture và component strategy

- Giữ public `/`, `/learner`, `/tutor`, `/help` theo final visual references; tách PublicShell khỏi authenticated shell.
- LearnerShell: sticky top header, tìm gia sư, lớp của tôi, yêu cầu, lịch, ví, profile; badge KYC gắn với những action cần quyền.
- TutorShell: sidebar/topbar; dashboard, tìm lớp, lớp tôi (pending API đọc offering), yêu cầu, timetable, profile/setup, wallet; trạng thái KYC và moderation rõ ràng.
- AdminShell: sidebar, overview, tutor approval, moderation, users, classes, issues; frontend-only cho mutation chưa có backend. Tách shell Admin khỏi Learner/Tutor.
- Shared primitives: ActionButton, Field/Error, Notice, Dialog/Drawer, StatusBadge, KycGate, Currency, TimeSlotPicker, Skeleton, EmptyState, ErrorState, Pagination, Confirmation, Toast; reuse only where appropriate.
- Proposed frontend layering (phải review trước khi tạo file): `src/app/` (router/layouts), `src/shared/ui/`, `src/shared/api/` (csrf/cookie client + errors), `src/entities/` (type/adapters), `src/features/{auth,learner,tutor,classes,requests,identity,admin}/`. Không di chuyển folder hàng loạt khi mới bắt đầu; vertical-slice migrations.

## 7. Roadmap triển khai (chưa được thực thi)

**R0 — Baseline freeze / UX contract audit (read-only)**
1. Capture screenshots của các route cũ 1440/1024/390; lưu baseline, đánh dấu finalized visual reference nào bắt buộc giữ.
2. Bảng route x persona x KYC x API endpoint x DTO x status, kiểm hợp đồng signup, moderation và class listing/offering.
3. Đánh dấu tất cả câu hỏi BLOCKED/UNKNOWN. Chốt design review trước khi sửa code.

**R1 — Wireframes & design system (UI-only)**
1. Wireframe desktop/mobile cho Auth pre-profile; Learner search/detail/KYC gate/class create; Tutor setup/list/apply/offer.
2. Chốt sitemap/navigation, reusable components và state patterns, preservation of brand/colors/fonts.
3. Mock visual dưới chế độ demo rõ ràng; không nối production endpoints hoặc thay source trước khi user duyệt wireframes.

**R2 — Frontend platform / Auth integration**
1. Tạo API client (cookie credentials, CSRF, retry/safe refresh, structured errors), session provider và route guards.
2. Separate demo mode vs API mode; không để demo domain mutate production data; bảo toàn demo tests trong thời gian chuyển đổi.
3. Implement preprofile registration/partial state đúng contract; contract test 401,403, expired, retry, browser CSRF.

**R3 — Learner vertical slice**
1. Profile GET/PATCH; tutor search/list/filter/pagination; KYC-gated tutor detail/availability; request submission; fixed-price class wizard; owned class listing/accept.
2. UI states error/empty/loading and access; no map distance/live radius until allowed backend data.
3. Unit+contract+Playwright per slice.

**R4 — Tutor vertical slice**
1. Profile + subjects + availability revision; list/apply to learner classes; Tutor offering create; moderation/KYC states.
2. Confirm missing self-offering read endpoints before claiming a functional `My classes` page.
3. Validate Tutor experience and mobile views.

**R5 — Shared & Admin + progressive API integration**
1. Wallet read/transaction read, requests/lessons read, notifications read; keep unsupported writes disabled/demo-labeled.
2. Admin structural redesign based on Admin Figma evidence; live admin moderation/finance only after explicit backend/API readiness.
3. Regression and visual acceptance.

**R6 — Staging acceptance & migration**
1. CI/build/unit + Playwright visual/accessibility on 390/1024/1440; no critical WCAG/focus blockers or overflow.
2. Test role/KYC matrix with synthetic dev/test accounts, never mark fake CCCD verified in Cloud.
3. Backend cloud migration requires separate security review and user approval; then run live browser staging tests with rollback plan.
4. Rollout only when contracts, data flow and production gates pass. Do not cut over purely because demos pass.

## 8. Gate trước khi sửa source

- User duyệt wireframe / IA sơ bộ, hoặc duyệt bắt đầu R1 một cách cụ thể.
- Design baseline ghi lại bằng screenshot/reference; không thay palette/font hay phá finalized homepage/auth references.
- Frontend/backend cùng chốt contract những route sẽ tích hợp ở mỗi vertical slice.
- Chốt rõ những API đang thiếu: Supabase signup browser handoff, Tutor own offerings list, class applications list, bank linking, reviews, admin actions, geographic filtering.
- Có giới hạn ghi file theo agent; mỗi file một writer. Không sửa API migrations/Auth/Regula/Cloud từ đợt design.
- Git hiện dirty với nhiều thay đổi backend/KYC chưa commit: cấm reset/stash/overwrite không kiểm tra. Source web hiện giữ nguyên.

## 9. Acceptance UX / engineering

- Các tác vụ core đều có wireframe desktop/mobile + trạng thái loading/empty/error/permission + review copy tiếng Việt.
- 401 redirect/login; 403 KYC hướng dẫn xác minh; 403 moderation phân biệt; 409 giữ thông tin form, không double submit; không làm lộ private fields qua list.
- Class fee fixed, Tutor offering separated, UUID retry stable, UTC↔local timezone đúng, no fake geolocation.
- UI web không lưu password/session access+refresh token trong localStorage; số dư/ví không tự cập nhật thành giao dịch thật từ timer.
- So sánh screenshot với reference final, kiểm tab/focus/screen reader labels, mobile no overflow, reduced motion.
- `npm test`, `npm run build`, `npm run test:e2e` chạy có log; report tách demo regression và API-integration tests.
- Every UI feature labelled: DESIGN APPROVED / UI IMPLEMENTED / API CONNECTED / DB VERIFIED / LIVE VERIFIED / BLOCKED; tuyệt đối không đánh dấu LIVE nếu Cloud migration/provider chưa sẵn sàng.

## 10. Đề xuất bước tiếp theo

Từ tài liệu này, **R1 nên bắt đầu bằng 6 wireframes chi tiết**: (1) Login + pending signup/provisioning; (2) Learner search; (3) Tutor detail + KYC gate; (4) Learner fixed-price class wizard; (5) Tutor setup/availability; (6) Tutor find-class/apply. Sau khi duyệt mới sửa source ở R2/R3/R4 theo từng vertical slice.
