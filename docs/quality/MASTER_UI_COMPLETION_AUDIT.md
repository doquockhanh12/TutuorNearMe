# Kiểm duyệt Master UI Completion — 06/10/2026

> Báo cáo này bảo tồn audit trước khi sửa. Implementation và kết quả kiểm thử mới nằm tại [MASTER_UI_COMPLETION_REPORT.md](MASTER_UI_COMPLETION_REPORT.md); các RED/history bên dưới không phải trạng thái acceptance mới.

## Kết luận

**Chưa đạt tiêu chí nghiệm thu của `MASTER_UI_COMPLETION_PLAN.md`; chưa thể gọi giao diện/luồng mới là production-ready.**

Luồng yêu cầu học trực tiếp cũ vẫn đi hết được: Learner chọn Tutor/môn/cấp độ/buổi → gửi Request → Tutor nhận tại `/tutor/requests` → tạo Lesson → Learner thấy trạng thái xác nhận. Income vẫn tính đúng từ Lesson khi mở route trực tiếp. Tuy nhiên, luồng mới **đăng tin → ứng tuyển → chat → đặt cọc → lịch học → hoàn tất → giải ngân → rút tiền** chưa khép kín. Có lỗi thật về riêng tư, tiền demo, điều hướng và hit target.

Đây là **audit và bổ sung test**, không phải batch sửa application. Không thay React/CSS/domain/fixture, không thêm route, không commit. Các regression tests mới cố ý assert hành vi đúng và đang RED vì lỗi chưa sửa; không dùng `skip`, `test.fail`, force click hoặc đổi expected sang hành vi sai.

Đã ghi **34 issue IDs** (14 Learner/Chat, 9 Tutor, 11 Admin) và **47 test cases** trong 3 file mới. Các case gồm regression assertions và positive/smoke checks; không phải 47 lỗi độc lập.

## Nguồn và cách kiểm tra

- Đã đọc toàn bộ `docs/planning/MASTER_UI_COMPLETION_PLAN.md` v6.0, AGENTS, PROJECT_BRIEF, DESIGN, PRODUCT_SPEC, SCREEN_INVENTORY, ARCHITECTURE và FRONTEND_REGRESSION_NOTES; đối chiếu current working tree, không reset dữ liệu người dùng.
- Dùng workflow `frontend-regression`: đọc → tái hiện → test hành vi → quan sát RED thật → ghi bằng chứng. Chưa thực hiện bước fix.
- Ba nhánh kiểm duyệt: Learner, Admin và source/spec; main agent kiểm Tutor/public/Auth, core cross-role, baseline và tổng hợp.
- Browser Chromium/Playwright thực tế, viewport **1440×900, 1024×900, 390×900**; một số modal/mobile dùng chiều cao 844. Chụp màn, xem ảnh, kiểm computed font, scroll nội bộ và hit target, kiểm lỗi runtime.
- Vòng 1: baseline unit/build/E2E và toàn bộ route đã nối. Vòng 2: thao tác form/tab/drawer/modal, chuyển vai trò, tài khoản thứ hai, thiếu tiền, kiểm soát dữ liệu hiện hữu. Vòng 3: tái hiện/test từng lỗi, đọc ảnh mobile và cuộn timetable thu gọn/mở rộng.
- Test reset từ `createDemoState(fixedTime)` tại 05/10/2026; không sửa localStorage giữa user journey. Chỉ đọc runtime để đối chiếu entity ID/trạng thái. Một số ca dùng controlled initial state để cô lập lỗi, được giải thích trong test.
- T02/T03 dùng cùng dữ liệu ví đã có dưới compatibility key `quoc-bao` để mở modal, vì T01 đang chặn luồng fresh demo. T08 tạo escrow liên kết với `seed-0` bằng domain action ở bước setup. Không thay fixture hoặc bịa giá/tên/trường.

## 1. Coverage màn hình

Mọi nhóm bên dưới được mở ở cả ba chiều rộng. Dynamic detail dùng Tutor `quoc-bao`, Request Learner `demo-01/02/03`, Tutor `req-1` và Request mới được tạo trong cross-role journey; không tuyên bố đã kiểm mọi ID có thể có.

| Khu vực | Routes/states đã kiểm | Kết quả nổi bật |
|---|---|---|
| Public/Auth | `/`, `/learner`, `/tutor`, `/login`, `/register`, `/tutor/register`, `/help` | Layout reflow, không thấy page overflow/font-family sai; widget trên Auth lộ chat demo khi chưa đăng nhập. Help dùng nhiều cam kết thương mại hơn khả năng prototype. |
| Learner discovery | `/learner/search`, `/learner/map`, `/tutors/quoc-bao` | Có List/Split Map/radius trong implementation mới; chọn môn/cấp độ/session/request hoạt động. Catalog chưa đồng bộ; map minh họa, không kiểm bản đồ thật. |
| Learner quản lý | `/learner/dashboard`, `/requests/new`, `/requests`, `/requests/:id` | Profile/saved/request/status cũ đã nối. Direct Request cross-role pass ở route Requests hiện hành. |
| Learner mới | `/learner/post-class`, `/learner/my-classes`, `/learner/schedule`, `/learner/wallet` | Form nhiều bước, so sánh, lịch tuần/list, ví/QR có layout; clipping, account scoping và các bước nối nghiệp vụ còn lỗi. |
| Shared | `/messages`, floating chat, `/appeals` | Chat client-navigation crash, mobile không mở composer, widget đè modal; kháng cáo hiện có theo product spec cũ, chưa đủ 3 kịch bản Master. |
| Tutor | `/tutor/dashboard`, `/tutor/profile`, `/tutor/timetable`, `/tutor/find-students`, `/tutor/requests`, `/tutor/requests/req-1`, `/tutor/income`, `/tutor/wallet`, `/tutor/map` | Có shell và layout ở 3 widths; Income trực tiếp đúng, nhưng mất sidebar entry; Wallet sai identity; marketplace/safety/finance còn đứt nối. |
| Legacy Tutor | `/tutor/availability`, `/tutor/lessons` | Redirect tới timetable trong smoke suite; không tạo Lesson detail route mới. |
| Admin | `/admin/dashboard`, `/admin/users`, `/admin/tutors`, `/admin/reviews`, `/admin/issues`, `/admin/appeals`, `/admin/classes`, `/admin/finance`, `/admin/subjects`, `/admin/locations`, `/admin/settings`, `/admin/logs` | 36 screen states, 72 main/table-end ảnh và 24 drawer ảnh. Không page overflow/runtime exception ở các vòng trực tiếp; Finance vẫn có inner clipping/hit-target lỗi. |

Không triển khai screen còn thiếu. Không gọi thanh toán, SMS/GPS, hotline hoặc backend thật.

## 2. Lỗi đã xác nhận và E2E tương ứng

Mỗi ID dưới đây đã có **RED CONFIRMED** bằng assertion đúng sản phẩm, không chỉ do connection refused. ID được dùng trong tên test. P0: chặn core flow/riêng tư/tiền; P1: chặn thao tác hoặc sai thông tin quan trọng; P2: usability/a11y/đồng bộ quản trị; P3: polish.

### Learner / Chat

File: `apps/web/tests/e2e/completion-learner-audit.spec.js` — **17 tests / 14 IDs**.

| ID | Mức | Tái hiện / bằng chứng | Nguyên nhân và invariant cần bảo vệ |
|---|---|---|---|
| UI-COMP-L01 | P0 | Widget → Mở toàn màn hình → `/messages`: React `Rendered fewer hooks than expected`, vùng UI mất. Reload trực tiếp có thể hoạt động. | FloatingChatWidget return trước useEffect tùy route; hook order phải ổn định khi client navigation. |
| UI-COMP-L02 | P0 | Learner thứ hai thấy post/chat của Minh Anh; lịch hiện 20 Lesson trong khi chỉ 5 có learnerId của mình; anonymous `/login` mở widget đọc được tin nhắn riêng seeded. | Role/demo-account fallback và null-owner inclusion mở rộng private selectors. Filter bằng account/entity ownership; public historical display không đồng nghĩa quyền xem lịch riêng. |
| UI-COMP-L03 | P1 | Mở Lesson đã hoàn tất vẫn có nút Hủy buổi học. | Thiếu eligibility UI/domain; không cho hủy completed/cancelled như buổi sắp học. |
| UI-COMP-L04 | P0 | Refund một Lesson không linked escrow làm `escrow-001` không liên quan chuyển held → partially_refunded. | Modal lấy escrow cùng Tutor/bất kỳ/đầu tiên làm fallback. Chỉ xử lý escrow gắn đúng Lesson/khóa học và ownership. |
| UI-COMP-L05 | P0 | Ví 0 đồng, chấp nhận Offer vẫn hiện accepted/đặt cọc thành công. | Offer đổi accepted trước khi kiểm kết quả holdEscrowDeposit. Không báo paid nếu hold thất bại. |
| UI-COMP-L06 | P0 | Đặt cọc Offer thành công tạo escrow nhưng Tutor có 0 Lesson liên kết, expected số buổi đã chốt. | Flow dừng ở Offer/Escrow, không nối lịch/shared Lesson IDs. Thiếu concrete schedule phải được bổ sung/validate trước khi claim đã chốt. |
| UI-COMP-L07 | P2 | Lesson dialog mở nhưng focus ở nền; test dừng tại assertion focus. ESC/return focus chưa được độc lập xác minh runtime. | Modal mới không dùng cơ chế focus hiện hữu; test tiếp tục bảo vệ ESC/return focus sau khi sửa focus. |
| UI-COMP-L08 | P1 | Ứng viên Trần Gia Bảo hiển thị ĐH Sư Phạm TP.HCM, canonical public profile là ĐH Ngoại thương. | Proposal snapshot lịch sử mới tự khai identity khác canonical Tutor. Không tự chọn trường thay thế; dùng stable identity/current approved data. |
| UI-COMP-L09 | P1 | Gửi post mới lập tức moderationStatus approved. | createClassPost tự duyệt, bypass Admin gate của Master. |
| UI-COMP-L10 | P0 | Chọn ứng viên chuyển matched nhưng không có bước/CTA đặt cọc tiếp. | selectTutorProposal đổi status mà không nối giao dịch, Lesson hoặc journey tiếp theo. |
| UI-COMP-L11 | P1 | 390px: click hội thoại vẫn chỉ thấy thread list, composer hidden. | Chat pane cần mobile-active nhưng thao tác chọn thread không thiết lập trạng thái này. |
| UI-COMP-L12 | P1 | Nút Next mobile kéo tới x=412.55 trên viewport 390; page scrollWidth vẫn 390. | Parent clipping/nowrap row; phải kiểm full control bounds thay vì chỉ page overflow. |
| UI-COMP-L13 | P1 | Chat button trên lớp overlay của Lesson modal, hit test trả về background widget; ảnh bottom cho thấy lấn CTA refund. | Floating widget z-index 9999 cao hơn modal. Background controls không được nhận click khi modal đang mở. |
| UI-COMP-L14 | P1 | Search Split Map mobile: card right 175px nhưng nút Xem hồ sơ right 267.67px; tên/trường/CTA bị cắt. | Giữ 50/50 desktop trong viewport 390, thiếu adaptation cho thẻ gia sư và bản đồ. |

### Tutor

File: `apps/web/tests/e2e/completion-tutor-audit.spec.js` — **11 tests**, gồm 10 RED tests cho 9 IDs và 1 core journey PASS.

| ID | Mức | Tái hiện / bằng chứng | Nguyên nhân và invariant cần bảo vệ |
|---|---|---|---|
| UI-COMP-T01 | P0 | giabao mở ví: 0 đ và nút rút disabled, canonical account wallet có 1.250.000 đ. | Dùng public tutorId quoc-bao để đọc wallet keyed demo-tutor. Phân biệt accountId và tutor entityId, không tạo ví thứ hai để che lỗi. |
| UI-COMP-T02 | P2 | Payout dialog không nhận focus; ESC không đóng. | Modal thiếu focus trap/ESC/focus return; 2 tests riêng cùng root cause. |
| UI-COMP-T03 | P2 | Label “Số tài khoản ngân hàng” không tạo accessible name cho input. | Label thiếu htmlFor/id hoặc wrapping association. |
| UI-COMP-T04 | P1 | Click SOS một lần lập tức kích hoạt. | Không có hold 3s guard quy định tại Master 4.3. |
| UI-COMP-T05 | P0 | Alert khẳng định đã gửi GPS/SMS tới 3 người thân/trung tâm 24/7; không có disclosure demo. | Chỉ local event/notification, UI claim delivery thật. Test yêu cầu minh bạch simulation, không yêu cầu implement SMS/backend. |
| UI-COMP-T06 | P0 | Tutor khác thấy 1 đơn canonical Tutor, expected 0. | myProposals includes demo-tutor cho mọi Tutor. |
| UI-COMP-T07 | P2 | Tutor khác thấy notification có recipientId demo-tutor. | NotificationBell dùng role fallback thay recipient/account. Nếu broadcast public new-class là chủ ý, cần audience contract rõ thay vì coi direct recipient như broadcast. |
| UI-COMP-T08 | P0 | Complete funded Lesson: Lesson completed nhưng escrow vẫn held, chưa có ledger giải ngân. | completeDomainLesson chỉ đổi status; chưa nối disburse vào đúng linked transaction, exactly once. |
| UI-COMP-T09 | P1 | Sidebar không có link `/tutor/income`; “Ví & Thu nhập” chỉ tới Wallet. | Income route còn tồn tại nhưng entry đã được thay khi thêm Wallet. Giữ khả năng tìm Income; không thay Income bằng Wallet. |

### Admin

File: `apps/web/tests/e2e/completion-admin-audit.spec.js` — **19 tests / 11 issue IDs**, có thêm positive edit/persist và 3 viewport smoke tests.

| ID | Mức | Tái hiện / bằng chứng | Nguyên nhân và invariant cần bảo vệ |
|---|---|---|---|
| UI-COMP-A01 | P2 | Finance search NO_MATCH vẫn có payout 1 row, escrow 1, ledger 4. | searchQuery không được áp vào rendered arrays; test từng tab. |
| UI-COMP-A02 | P1 | Doanh thu phí sàn 1.250.000 trong khi completed/disbursed escrow revenue = 0. | Cộng fixed 1250000 vào metric chức năng. Chỉ tính từ canonical transactions. |
| UI-COMP-A03 | P2 | Forms Subjects/Locations/Settings không tìm được control qua label. | Visible labels không liên kết với input; test 3 representative forms. |
| UI-COMP-A04 | P3 | Settings hiện nguyên `\ge`, `\star`. | Copy LaTeX vào plain JSX text. |
| UI-COMP-A05 | P2 | Save giờ not-a-time vẫn persist và báo thành công. | Không validate operational time trước domain save. |
| UI-COMP-A06 | P1 | Reject post-101 tại Admin; Tutor vẫn thấy đúng card Minh Anh. | Board/application eligibility bỏ qua moderationStatus. |
| UI-COMP-A07 | P2 | Tạm dừng Toán không có audit entry tương ứng. | Catalog actions chưa ghi audit log. |
| UI-COMP-A08 | P1 | Toán inactive vẫn là checkbox cho lựa chọn mới ở Learner Search. | Catalog runtime không được dùng để kiểm soát selectable options. Không xóa thông tin môn trên lớp cũ. |
| UI-COMP-A09 | P1 | Lưu threshold 1, cảnh cáo Gia Bảo từ 1→2 vẫn active. | warn reducer hard-code >3, bỏ qua systemSettings. |
| UI-COMP-A10 | P3 | Add/Save CTA yêu cầu Lucide icon nhưng render 0 SVG. | Button không hỗ trợ icon prop, prop được forward DOM. |
| UI-COMP-A11 | P1 | Desktop 1440: nút duyệt rút tiền left 1207.05 < cell left 1250.06; `<td>` bên cạnh intercept click. | Action row vượt cột/td clipping. Phải kiểm bounds + elementFromPoint + click thật, không force click. |

Các ID mô tả issue theo component/flow; những vấn đề ownership chung có thể cần một shared-boundary fix khi triển khai, không nên tạo thêm store per role.

## 3. Mức đáp ứng Master Plan

Các chữ “Chuẩn Production” trong bảng Master là **mục tiêu**, không phải bằng chứng nghiệm thu.

| Mục Master | Trạng thái | Phần có / phần còn thiếu hoặc sai |
|---|---|---|
| I — shared foundation/visual | PARTIAL | Shared domain tồn tại; seeds mới đặt thêm trong demoDomain, một số identity snapshot xung đột. Current token family đúng nhưng inline palette/icon emoji mới chưa nhất quán. |
| II — cross-role lifecycle | BROKEN | Direct Request cũ pass; marketplace→chat→escrow→Lesson→wallet chưa thông. |
| III.1 / L-SEARCH | PARTIAL | List/Split Map/radius có UI; map demo. Chưa chứng minh card-hover↔pin/parity pagination; thiếu level filter và active-catalog propagation. |
| III.2 / L-POST | PARTIAL | 3 bước, 4 budget modes và trial flag có; thiếu Mầm non, lịch còn string; Admin gate và Next mobile sai. |
| III.3 / L-CLASSES | PARTIAL | Candidates/comparison có; ownership, identity và chốt→đặt cọc chưa đúng. |
| III.4 / L-SCHED | BROKEN | Week/list/detail/cancel/refund có UI; private lesson filtering và escrow relation sai. File download chủ yếu toast; material/progress workflow chưa đầy đủ. |
| III.5 / L-WALLET | PARTIAL | Balance/escrow/ledger/QR modal có; QR là mô phỏng thủ công, không tự detect sau 3s; a11y/persistence reconciliation cần tiếp tục kiểm. |
| III.6 — review/re-booking | PARTIAL / MISSING | Embedded Learner review đã có trước; hai chiều + renewal 4/8/12 buổi chưa có UI hoàn chỉnh. |
| IV.1 — onboarding | MISSING | Profile edit có; progress Dashboard 85% là minh họa, chưa phải checklist tính 4/6; upload thẻ SV hai mặt chưa có user flow đầy đủ. |
| IV.2 / T-BOARD/T-BIDS | PARTIAL | Board/apply/my-proposals có; moderation, ownership, withdraw và waiting-deposit stages chưa khép kín. |
| IV.3 / T-TIMETBL | PARTIAL | Timeline 06–24, draft/conflict/modal cũ hoạt động. Safety UI có; SOS/share claim sai, hold guard thiếu. Tutor Meet/material upload/two-way review chưa đầy đủ. |
| IV.4 / T-WALLET + Income | BROKEN | Income projection đúng; ví sai ID, completion→disburse thiếu, payout action Admin clipped. |
| IV.5 / T-TIERS | MISSING / PARTIAL | Tier fields/badges có nhưng chưa có tính eligibility 10/30 Lesson + rating + punctuality và UI hai chiều đầy đủ. Không suy badge seeded thành đã triển khai rule. |
| V.1 / A-DASH | PARTIAL | Dashboard updated, SOS/escrow/class summaries có; thiếu platform-revenue/open-appeal metrics đúng Master, SOS log+notification có nguy cơ double count. |
| V.2 / A-TUTORS/users | PARTIAL | Approval/account actions có; document tiles còn placeholder; khóa/mở khóa thiếu reason form. |
| V.3 / A-CLASSES | BROKEN | Admin reject/approve tồn tại nhưng chưa điều khiển publication bên Tutor. |
| V.4 / A-FINANCE | BROKEN | Tabs/payout/escrow/ledger có; filter, revenue, action hit target sai. |
| V.5 / APPEAL-3 | PARTIAL / CONFLICT | Flow gửi/xét kháng cáo hiện có; chưa có bằng chứng hai bên + escrow verdict/unsuspend/review-hide 3 kịch bản của Master. Có authority conflict cần user chốt trước khi sửa. |
| V.6 / A-CATALOG | PARTIAL | CRUD/catalog persist có; Search/Auth/Profile còn sources riêng, status enforcement và audit chưa đồng bộ. |
| V.7 / A-SETTLOG | PARTIAL | Save/config log có; validation/effective threshold/catalog logs sai. |
| VI.1 / CHAT | BROKEN | Widget/messages/custom offer có; crash, mobile, ownership và payment atomic outcome sai. |
| VI.2 — anti-scam | PARTIAL | Banner có; suspicious post flag/report location workflow chưa đầy đủ. |
| VII — escrow/cancellation | BROKEN | Domain helpers có; completion không giải ngân, refund lấy escrow sai. Source probes cho thấy accept/cancel lặp có thể lặp tiền; cần additional invariant tests trước fix. |
| VIII — screen inventory | PRESENT ROUTES ≠ COMPLETE | Route đăng ký chưa đủ chứng minh chức năng/thao tác đúng. Không tạo màn còn thiếu trong audit. |
| IX — acceptance | NOT MET | Chưa zero dead-end, chưa bảo toàn toàn bộ E2E cũ, chưa có mobile usability đúng ở chat/form/action cells. |

## 4. Ghi chú UX/visual — không tự redesign

### Có bằng chứng thực tế

- **Clipping không làm page overflow:** Next mobile (L12), Search Split Map cards/CTA (L14), Finance approval (A11). Đây là lỗi thao tác, không chỉ polish.
- **Layering:** widget chat vẫn nổi trên overlay Lesson/comparison/SOS. L13 có hit test xác nhận ở Lesson dialog; không suy mọi drawer đều đã bị chặn click nếu chưa đo.
- **Chat mobile:** chọn thread không mở nội dung; người dùng không thể nhắn/đặt cọc ở 390px (L11).
- **Typography:** không thấy font-family sai ở các nhóm route đã đo; Nunito/Nunito Sans vẫn được tải. Settings có lỗi nội dung markup (A04), không phải lỗi font.
- **Iconography:** Add/Save Admin thiếu SVG (A10); Safety/Help/board dùng thêm emoji, lệch Lucide family đã chốt. Không thay icon trong lượt audit.
- **Timetable:** fresh tuần 05–11/10 đã được cuộn đầu/giữa/cuối, ngang tới các cột cuối và expand giờ 19:00 ở 3 widths. Không thấy tái phát overlap Lesson/availability cũ trong mẫu này; persisted-overlap tests SCHED-004 pass cả 3 widths. Không dùng kết quả này để claim mọi runtime state đều sạch.

### Khó hiểu/khó dùng, cần ưu tiên thiết kế sau khi sửa core

- Safety Shield đặt danh sách lớn trước timetable: mobile phải cuộn qua nhiều lesson cards để tới tác vụ lịch chính; nút SOS lặp trên nhiều card, kể cả những Lesson không cần journey tại nhà.
- Tutor “Ví & Thu nhập” che mất lối sidebar Income; gross Income (sum sessionFee) và ví net (sau phí/compensation) cần nhãn giải thích, **không tự đổi calculation đã duyệt**.
- Các bảng mobile có horizontal scroll nhưng chưa gợi ý rõ; tên/mã ellipsis trong Finance/Classes thiếu tooltip/detail để xem toàn giá trị. Không gọi việc cuộn bảng có chủ ý là page overflow.
- Admin 12 mục sidebar chưa grouping; nhiều hành động chủ chốt trong cột hẹp. Danger rejection có treatment neutral trông như disabled.
- Lịch Learner mặc định list rất dài, gồm cả history và identity rút gọn; cần phân biệt upcoming/history và ownership trước khi tinh chỉnh sort.
- Comparison dùng distance 2.3km cố định; map mới suy vị trí theo thứ tự results làm pin có thể đổi chỗ khi filter/sort. Đây là dữ liệu minh họa, không phải vị trí/khoảng cách thật.
- Help/QR/payout/share-trip dùng copy “bảo hiểm 100%”, “24/7”, “định vị thời gian thực”, “liên kết mã hóa” rộng hơn khả năng prototype. Help support CTA dẫn tới generic `/messages`, chưa có support-agent journey.
- Meet CTA trên Lesson offline/completed và download chỉ toast là UX cần làm rõ; **eligibility giữ link sau khi completed là UNKNOWN**, không thêm test bắt buộc ẩn khi chưa có quyết định.

## 5. Conflict / UNKNOWN cần chốt

1. Master primary `#2563EB/#1D4ED8` khác finalized DESIGN primary `#1346A0/#0A2E73`. Không đổi toàn bộ palette trong audit; cần explicit approval nếu muốn supersede visual system.
2. Master Appeals yêu cầu tự unsuspend/giảm warning/escrow verdict/hide review; PRODUCT_SPEC/ARCHITECTURE hiện quy định xét kháng cáo **không tự reverse** enforcement. Không tự triển khai phán quyết tiền/khóa khi chưa chốt policy.
3. Master timeline 06–24 và settings “giờ tối đa 22:00”: 22 là latest start hay latest end? Current scheduling đã phân biệt start/end; không viết test ép đổi sang end22 khi còn ambiguity.
4. Trial 30–45 phút trong Master khác operational allowed duration 45/90. Trial là flag chưa phải Lesson duration contract mới.
5. Custom Offer chỉ có schedule string/số buổi tuần chưa đủ concrete date/time/session allocation. Phải quyết định/collect dữ liệu hợp lệ trước khi tạo Lesson; không đoán giờ/ngày chỉ để làm test xanh.
6. Nhiều route mới đã vào App nhưng PRODUCT_SPEC/ARCHITECTURE còn mô tả backlog. Screen inventory đã cập nhật một phần; cần alignment sau khi user chốt sửa các blockers.
7. Notification broadcast public class có thể hợp lý; cần audience/recipient contract rõ. Không dùng fallback demo-account để broadcast cả các event riêng tư.

## 6. Kết quả execution

| Command/action (cwd apps/web) | Quan sát |
|---|---|
| `node --test` | Baseline **233 passed**, 6056.6815ms. Final current tree **237 passed, 0 failed, 0 skipped**, 2473.4366ms; có thêm 4 tests trong file hiện hữu mới `e2eUserJourneys.test.js` được giữ nguyên. Chưa bao phủ các issue mới được tìm qua browser. |
| `npm.cmd run build` | Baseline **PASS**, 2022 modules, 4.16s; final **PASS**, 2022 modules, 1.96s. Main chunk ~739.99kB, warning >500kB; không phải build failure. |
| `npm.cmd run test:e2e -- --output=test-results/audit-baseline` | Baseline cũ **60 passed / 14 failed**, 16.6m. Có ENV failure giữa vòng nên không coi toàn bộ 14 là app bugs. |
| Recheck `income.spec.js`, `learner-tutor-interface.spec.js`, `responsive.spec.js`, excluding sidebar test | **12 passed**, 4.2m trên server đã ổn định; khôi phục bằng chứng Income calculation/auth/empty/chart/snapshot và responsive smoke. |
| `completion-tutor-audit.spec.js --output=playwright-report/audit-tutor/red-final --timeout=30000` | **10 failed / 1 passed**; tất cả 9 Tutor IDs có genuine RED; direct Request→Tutor accept→Learner confirmed PASS. |
| Learner audit suite + targeted L13/anonymous/split follow-up | 14-test snapshot **14 failed**; L05/L13 targeted **2 failed**, anonymous L02 **1 failed**, Split Map L14 **1 failed**. Current file có **17 tests / 14 IDs**, mọi unique test có genuine RED; không claim một final 17-test invocation. |
| Admin snapshot + targeted rounds | Snapshot17 **11 failed / 6 passed**, 9.1m; round2 targeted5 **4 failed / 1 passed**, 1.7m; corrected A06 **1 failed**/13.3s, numeric A02 **1 failed**/9.9s. Current file **19 tests / 11 IDs**; mọi ID có RED, không claim một final 19-test invocation. |
| Existing SCHED-004 persisted overlaps | **3/3 PASS** tại 1440/1024/390 trong baseline; draft Save/Cancel và booked conflict tests cũng PASS. |
| `git diff --check` toàn working tree | Báo blank EOF đã có ở demoDomain.js:1772, LearnerHeader.jsx:27, class-search.css:222, timetable.css:240. Giữ nguyên source user, không auto-format. |

### Phân loại baseline failures

- **Stale assertions:** Admin count cũ 4 trong khi layout mới 6; BUG-001 cũ đòi direct-request link tại marketplace `/tutor/find-students`; SCHED-003/005 đòi heading cũ “Lịch dạy học”. Không xóa/weaken các test này; cần cập nhật locator/journey có chủ đích trong batch sửa, giữ domain assertions bên dưới.
- **Regression thật:** sidebar Income entry mất; cả Income/sidebar-history tests dừng ở link cũ. T09 tái hiện bằng href thay vì chỉ tên menu.
- **Environment/mounting:** Windows Vite watcher crash EBUSY khi ghi ảnh audit; các connection-refused và initial main-not-mounted đã được tách khỏi app bug claims, relevant reruns pass. Dùng CHOKIDAR_USEPOLLING trong process QA, không đổi vite config/source.
- Một số trace ZIP lỗi finalize khi chạy song song; giữ error-context/ảnh và recheck evidence. Không dùng artifact lỗi làm bằng chứng pass.
- Hai Admin apparent greens ban đầu là test race/filtered fixture: đã thêm precondition screen/card thật và destination wait, đúng candidate budget, sau đó tái hiện RED. Không hạ assertion.
- `tests/e2eUserJourneys.test.js` dùng `node:test` gọi domain helpers, **không phải browser E2E** dù tên có E2E. Việc chủ động gọi hold/disburse helpers trong một test không chứng minh UI Complete/Offer tự nối đúng những action đó. File được phát hiện bổ sung trong working tree và giữ nguyên; không sửa dữ liệu/test ngoài phân công để che lỗi.

## 7. Evidence và cách chạy lại

Ảnh/metrics/trace đang ở các folder local ignored, không được commit cùng source:

- `apps/web/playwright-report/audit-learner/`: primary screens, round2 interactions, mobile modal bottom, comparison, post steps và screenshots/errors.
- `apps/web/playwright-report/audit-admin/`: SUMMARY.md, contact.png, metrics.json, drawer-metrics.json, 12 routes × 3 widths và table-end/drawer ảnh.
- `apps/web/playwright-report/audit-tutor/`: 30 route captures, wallet/SOS/share-trip, inner timeline 18 captures, findings.json/inner.json và red-final error contexts.
- `apps/web/playwright-report/audit-public/`: 21 public/Auth/Help captures, font/overflow/errors.
- `apps/web/test-results/audit-baseline/` và `apps/web/playwright-report/audit-baseline-recheck/`: baseline/recheck failure evidence.

Sau khi mở server và cài browser Playwright hiện có, dùng từ `apps/web`:

```powershell
$env:E2E_BASE_URL='http://127.0.0.1:5180'
npx.cmd playwright test tests/e2e/completion-learner-audit.spec.js tests/e2e/completion-tutor-audit.spec.js tests/e2e/completion-admin-audit.spec.js
```

Current audit files chứa **47 test cases**, đã xác nhận qua Playwright `--list`. Đây là bộ kiểm lỗi chưa fix, không phải suite green để nghiệm thu. Các đánh giá subjective/UNKNOWN và missing features không được biến thành speculative failing tests.

## 8. Thứ tự khắc phục đề xuất

1. **P0 — ownership và crash:** L01/L02/T06/T07, shared selectors và widget auth/route lifecycle. Giữ stable account/public entity IDs.
2. **P0 — money/flow:** L04/L05/L06/L10/T01/T08; escrow association, insufficient balance, exactly-once hold/refund/disburse; concrete schedule trước khi tạo Lesson. Không copy tiền giữa hai store độc lập.
3. **Publication/config/catalog:** L09/A06/A08/A09; Admin decisions phải tác động đúng canonical entity/action. A02/A07 phản ánh đúng finance/log.
4. **Blocking visual/a11y:** L11/L12/L13/L14/A11, modal focus/labels T02/T03/L07/A03; kiểm cả viewport và container/hit targets.
5. **Navigation/honesty/polish:** T09/T04/T05/A01/A04/A05/A10; làm rõ gross/net và simulation, chuẩn hóa icon/tokens.
6. Sau đó user chốt Appeals/Offer/trial/time conflicts; mới hoàn thiện missing Master features. Mỗi fix chạy targeted regression trước, browser verify, ghi invariant khi đã fix; rồi kiểm full suite + fresh/persisted states. Không ghi các issue chưa sửa thành bài học “đã fix” trong FRONTEND_REGRESSION_NOTES.

**Audit chỉ xác nhận phạm vi/browser state đã chạy. Chưa kiểm Safari/Firefox, thiết bị vật lý, tài khoản production, backend, thanh toán hay SMS/GPS thật.**
