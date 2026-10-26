# Đối chiếu triển khai với API Spec Google Docs

Nguồn chuẩn: [API Spec](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Đã đọc toàn bộ nội dung được connector trả về, gồm các ghi chú bổ sung. Đã tải lại và đối chiếu nguồn cuối lượt; nội dung không đổi. API comments trả danh sách rỗng, không có trang tiếp theo. Những mục chỉ có tiêu đề không được hiểu thành chính sách mới. Ngày kiểm tra: 21/10/2026.

Đây là báo cáo thay đổi source và kiểm tra có giới hạn. **Chưa nghiệm thu toàn hệ thống, chưa xác nhận Staging/production-ready.**

## Xung đột đã sửa

| Phần đặc tả | Xung đột có bằng chứng trong source | Thay đổi |
|---|---|---|
| Learner Search / Find Students | Tutor search tự tải khi vào trang; discovery gom theo Tutor khiến nhiều Offering bị gộp trước phân trang | Chỉ search khi submit; truy vấn và phân trang theo Offering; card hiển thị tên/nội dung/giá chính xác của gói dạy, giữ tutorId để mở hồ sơ; các bộ lọc thuộc cùng Offering |
| Offering Detail | Một số caller còn dùng lịch rảnh chung hoặc bookmark Tutor | Caller đọc lịch riêng của Offering; bookmark theo offeringId; giữ API riêng cho Tutor Profile |
| Lịch đề xuất | Global availability còn được đọc/ghi, kiểm tra tại application, request và trigger xác nhận | Endpoint lịch chung trả 410; giữ dữ liệu lịch sử; chuyển kiểm tra sang lịch lặp của Offering/Class Post; không tạo pool mới |
| Bốn tuần | API chấp nhận ngày/slot do client chọn, một số caller còn gửi availabilitySlotIds | DTO và caller gửi quy tắc tuần hoặc scheduleSlotIds của Offering; backend dựng đúng bốn lần mỗi slot, giữ timezone; chốt lịch qua worker |
| Matching | API accept đồng bộ coi như đã ghép, worker thiếu snapshot qua RLS và thiếu lịch Learner ở Tutor khác | API trả receipt hàng đợi; UI polling hữu hạn; snapshot nội bộ bị giới hạn bởi lease; khóa các participant và kiểm tra lại trước ghi |
| Thu nhập tối ưu | Worker chưa được nối đầy đủ vào luồng accept | Dùng bộ giải chính xác có giới hạn tài nguyên; fee từ nguồn backend, kiểm tra toàn bộ bốn tuần; không trả nghiệm chưa chứng minh khi timeout |
| Phạm vi snapshot / travel | Worker đọc toàn bộ lịch sử/tương lai và bộ giải kiểm tra tuyến đường giữa cả những Lesson cũ không bị ảnh hưởng | Giới hạn snapshot theo khoảng ngày ứng viên, giữ buổi Tutor liền trước/sau và xung đột Learner; chỉ kiểm tra lại tuyến đường có Lesson mới chèn |
| Điểm danh | Chưa có API/caller cho ảnh + vị trí check-in/check-out | Thêm DTO, API, upload riêng tư, event append-only và giao diện ghi nhận; thời gian server, tọa độ không nằm trong response summary |
| Hoàn thành | Luồng in-person có thể nộp/xác nhận mà không có cặp điểm danh phù hợp | Yêu cầu check-in/out trước nộp; xác nhận thông thường và release yêu cầu điểm danh đã xác minh, đủ thời lượng; ngoại lệ cần xét duyệt có audit |
| Đánh giá | DTO/UI còn dùng tối đa 5 điểm | API và UI API mode dùng 1–10 điểm; DEMO 5 sao giữ độc lập |
| Cửa sổ tranh chấp | Thời điểm kết thúc có thể bị dời khi trạng thái xác nhận đổi sang tranh chấp | Suy ra deadline từ sự kiện kết quả ban đầu; không thêm class-completed flag; open dispute tiếp tục giữ tiền |
| Hoàn tiền buổi hủy | Worker bỏ sót nhánh hủy hợp lệ; row không đủ điều kiện có thể chiếm LIMIT | Lọc đủ điều kiện trước LIMIT, kiểm tra nguồn escrow/ledger, hoàn toàn phần đúng policy đã lưu, không sửa posted entries |
| OpenAPI | Generator còn mô tả D-07/global pool, tạo Class/Offering chung, accept đồng bộ và thiếu response cho route mới | Sửa generator, response schemas và contract tests; sinh lại inventory/OpenAPI từ metadata hiện tại |
| Chọn Offering khi gửi lời mời | Modal chỉ truy cập được trang đầu | Phân trang server rõ ràng, mỗi trang chỉ đọc một detail được chọn; khóa gửi khi loading/lỗi hoặc selection thuộc trang cũ |

## API/caller bị ảnh hưởng

| API | Frontend liên quan | Contract sau sửa |
|---|---|---|
| `GET /api/tutors` | LearnerSearch, TutorCard | Một Offering/kết quả; lọc/sắp xếp/phân trang ở server; không trả địa chỉ/tọa độ |
| Offering detail và saved-offerings hiện hữu | TutorProfilePage, TutorRequestForm | OfferingId cho lịch và bookmark; TutorId cho điều hướng hồ sơ |
| `GET/PUT /api/tutors/me/availability` | TutorTimetable | 410; thời khóa biểu dùng Lesson chính thức |
| `GET /api/tutors/:tutorId/availability` | Caller cũ | 410; dùng lịch đề xuất của Offering |
| `POST /api/tutors/me/offerings`, `PATCH /api/tutors/me/offerings/:id` | TutorOfferingsSection, TutorPostClass | Lịch tuần riêng, cấp học riêng; giá creator-owned |
| `GET/POST /api/classes` và class detail/application | LearnerPostClass, MyClasses, TutorClassSearch | Learner một cấp học; lịch lặp bốn tuần; quyền sở hữu và điều kiện publish được giữ |
| Direct request / application accept / offer accept hiện hữu | TutorDashboard, TutorPages, LearnerMyClasses, CustomOfferCard | Funding đầy đủ và receipt scheduling; chưa hiển thị ghép thành công trước kết quả worker |
| `GET /api/requests/:id/scheduling` | SchedulingStatus | Hai participant đọc được receipt của mình; polling có giới hạn và nút kiểm tra lại |
| Conversation invitations hiện hữu | MessagesPage, LiveDomainContext | Lịch riêng Offering hoặc lịch Class Post; không thương lượng giá/lịch |
| `POST /api/lessons/:id/attendance/evidence/upload-intent` | AttendanceCapture | Tutor đúng Lesson, KYC/quyền/funding; private PNG tối đa 5 MiB |
| `POST /api/lessons/:id/attendance` | AttendanceCapture | Event + evidence + GPS; không nhận actor/status/thời điểm từ client |
| `GET /api/lessons/:id/completion` | LessonCompletionPanel | Thêm summary điểm danh, thời lượng, trạng thái xét duyệt; không trả GPS/object path |
| Completion submit/review, private evidence, lesson review hiện hữu | LessonCompletionPanel, LessonLearningRecord | Điểm 1–10; private evidence; kiểm tra điểm danh in-person; không tự settlement từ Tutor |
| Worker đối soát escrow | Không có nút tự release cho Tutor | Cửa sổ 24 giờ, tiền giữ hợp lệ, không tranh chấp mở; refund buổi hủy đúng policy |

## File chính

- Backend lịch/matching: `apps/api/src/classes/{class-tuition.dto.ts,classes.controller.ts,classes.service.ts,classes-read.service.ts,classes.module.ts}`, `apps/api/src/scheduling/{scheduling.ts,scheduling.service.ts}`, `apps/api/src/offerings/offering.dto.ts`, `apps/api/src/messaging/{message.dto.ts,messaging.service.ts}`, `apps/api/src/tutors/tutors.service.ts`.
- Discovery: `apps/api/src/tutors/discovery/tutor-discovery.{service,controller}.ts`.
- Điểm danh/completion: `apps/api/src/lessons/completion.{controller,dto,service}.ts`, `apps/api/src/reviews/review.dto.ts`, `apps/api/src/payments/payments.service.ts`.
- Frontend adapter/context: `apps/web/src/api/{learner,tutor,tutorOfferings,invitations,payments,attendance,apiRegistry}.js`, `apps/web/src/features/domain/LiveDomainContext.jsx`.
- Frontend nghiệp vụ: các caller Learner Search/Profile/Request/Class/Schedule; Tutor Search/Dashboard/Profile/Offering/Timetable; `features/chat/{MessagesPage,CustomOfferCard}.jsx`; `features/wallet/{LessonCompletionPanel,AttendanceCapture}.jsx`; helper/component trong `features/scheduling/`.
- Tests: các spec lịch/classes/discovery/lesson/DTO/HTTP và adapter frontend đã cập nhật; thêm `classes-scheduling.spec.ts`, `scheduling-contract.migration.spec.ts`, `completion-read.spec.ts`, `attendance.http.spec.ts`, `lesson-contract-validation.spec.ts`, `test/spec-contract-{migration,runtime}.spec.ts`, `tests/attendance-api.test.js`, `tests/weekly-schedule-contract.test.js`.
- Contract artifacts: `apps/api/test/{export-openapi.mjs,openapi-responses.mjs,openapi.spec.ts}`, `docs/api/{openapi.json,PRODUCTION_ENDPOINT_INVENTORY.md}`. Export không khởi tạo ứng dụng/listener hoặc truy vấn DB.

Working tree có thay đổi UI đồng thời từ trước/ngoài lượt này, gồm LearnerPostClass, TutorPostClass, App, sidebar/header/CSS/WeeklyTimeline. Không quy toàn bộ diff các file đó thành kết quả của audit; đã giữ bố cục và chỉ đồng bộ phần contract cần thiết.

## Migration

| Version | Nội dung | Trạng thái |
|---|---|---|
| `20261020213228` | Bảng private attendance/class metrics/history, private bucket, thang điểm 10 | Nền tảng từ lượt cấu hình DB mới trước đó; không apply lại trong lượt audit này |
| `20261020214738` | Class Post weekly proposals/history, attendance capture/summary, hạn tranh chấp ổn định, guard release và refund buổi hủy | Đã tạo; **chưa apply Cloud** |
| `20261020224447` | Nguồn lịch riêng, đủ bốn tuần, snapshot/lock theo lease cho worker, loại coupling global availability | Đã tạo; **chưa apply Cloud** |

Không xóa/đổi lịch sử migration, không xóa lịch rảnh cũ, không sửa ledger cũ. Các sửa project ref trong migration sandbox cũ đã có trong working tree trước audit được giữ nguyên; không dùng việc sửa file cũ làm bằng chứng đã deploy.

## Kiểm tra đã chạy

- Frontend: lần chạy tập trung cuối **43/43 PASS**, 8 file, gồm phân trang selector lời mời. Vite build cuối PASS, 2074 modules; còn cảnh báo chunk JavaScript trên 500 kB.
- Backend: lần chạy classes/worker/scheduling/read/embedded SQL/deprecation cuối **242/242 PASS**, 10 suite; vòng discovery/completion/attendance/DTO/funding sau tích hợp **90/90 PASS**, 7 suite. Các nhóm có thể chồng coverage; không cộng thành tổng toàn hệ thống.
- Sau sửa snapshot/travel: **35/35 PASS**, 3 suite (solver, worker, SQL nhúng). Bao gồm buổi tuần thứ tư, hai buổi cũ không liên quan, giữ láng giềng liền trước/sau, route mới thiếu vẫn từ chối và RLS không bị mở rộng.
- Migration alignment: 6 structural checks PASS; 4 test thực thi SQL trên **PostgreSQL nhúng PGlite** PASS. Có schema tối thiểu và helper ngoại vi được stub rõ trong test: không chứng minh toàn bộ chain, Storage, ledger/provider hay Supabase runtime role thực đã PASS.
- Prisma validate PASS; full TypeScript `--noEmit --incremental false` PASS; backend `npm run build` PASS. Oxlint type-aware trên các file TypeScript thay đổi/thêm mới PASS, không còn warning tại vòng này.
- OpenAPI export PASS: **149 operations, 169 schemas**; `test/openapi.spec.ts` **8/8 PASS**. Contract generator tiếp tục từ chối route success chưa được mô tả; không fallback schema tùy ý. Đây là contract source, không phải 149 endpoint runtime PASS.
- Không Docker. Không gọi banking/payment provider. Không thay đổi Supabase trong lượt audit này. Chưa chạy browser hoặc HTTP với backend kết nối DB mới sau các migration đang chờ.

## Chưa khớp đầy đủ / dependency

1. **Routing, distance search và vận hành cache:** chưa có adapter tuyến đường đáng tin cậy được nối vào worker/search. Khác địa điểm mà thiếu dữ liệu tuyến đường phải fail-closed; không bịa khoảng cách. Chưa có đo query plan/benchmark dữ liệu đại diện, Redis/PostGIS không được coi là đã cấu hình.
2. **Xác minh vị trí/attendance:** đặc tả chưa chốt ngưỡng geofence, giới hạn accuracy và cách duyệt ngoại lệ. Event mới lưu `review_required`, không giả thành verified. Giao diện/API capture đã có; luồng xác nhận in-person thông thường còn bị chặn cho đến khi có cơ chế xác minh/duyệt hợp lệ. Chưa tự áp GPS cho lớp online.
3. **Class metrics, warnings, penalties, badges/ranks/rewards:** schema nền tảng đã có nhưng chưa có đầy đủ runtime evaluator/worker/UI cho cửa sổ 5 ngày, các mốc no-show, 8/24/48 tuần và entitlement 20%. Không áp phạt hoặc tự tạo tiền thưởng bằng luật suy đoán. Đây là thiếu triển khai, không được ghi PASS.
4. **Tài chính production:** sandbox posting/earnings hiện hữu không chứng minh thu phí nền tảng, penalty/reward hoặc ngân hàng production đã hoạt động. Objective scheduling dùng cấu hình fee hiện hữu; cần đối soát với posting thực khi hoàn thiện phí.
5. **Các mục chỉ có tiêu đề:** Learner/Tutor Wallet, một số màn hình lớp/yêu cầu/tin nhắn và toàn bộ Admin 3.1–3.9 không bổ sung chính sách từ suy đoán. Giữ authorization, KYC, RLS, ledger và các luồng hiện hữu; không tuyên bố đã kiểm thử lại toàn bộ API ở đây.
6. **Deploy:** source mới gọi các RPC mới. Không chạy backend bản này với DB chưa apply đúng hai migration alignment; hệ thống phải báo lỗi thay vì fallback hoặc bỏ guard.

Kiểm tra cấu hình cục bộ chỉ đọc hiện tại: SUPABASE_URL và database project đều là `gxplhjprdiomwdrmjwge`; DATABASE_URL dùng role `tnm_backend`, cổng 5432. Không in URL/credentials, không thay `.env` trong lượt audit này. Không suy ra kết nối mạng/HTTP đã thành công chỉ từ việc đọc cấu hình.

## Gate triển khai tiếp theo

1. Review hai migration mới theo đúng thứ tự; xác nhận backup/restore, lịch sử và drift ở project mới.
2. Dùng credentials migration riêng qua cơ chế secret để kiểm tra CLI help, history và dry-run. Chỉ apply danh sách đã review; không đẩy hàng loạt migration ngoài phạm vi.
3. Kiểm tra RPC/grants/RLS/trigger với runtime role `tnm_backend`; kiểm thử accept/funding/cancel/concurrency bằng fixture có namespace và đối soát ledger.
4. Kiểm thử Storage private, IDOR, retry/lost-response và giao diện thực. Chỉ nâng trạng thái STAGING_VERIFIED khi có bằng chứng HTTP + DB tương ứng.

## Xác minh cuối

Các command chính (chạy từ workspace tương ứng):

```text
apps/api: .\node_modules\.bin\tsc.cmd --noEmit --incremental false
apps/api: npm run build
apps/api: .\node_modules\.bin\prisma.cmd validate
apps/api: .\node_modules\.bin\oxlint.cmd --type-aware <các file TS thay đổi/thêm mới>
apps/api: node test/export-openapi.mjs
apps/api: npm test -- test/openapi.spec.ts
apps/web: npm run build
apps/web: node --test tests/learner-api.test.js tests/tutor-route-loaders.test.js tests/offering-detail.test.js tests/tutor-api-adapters.test.js tests/weekly-schedule-contract.test.js tests/payments-api.test.js tests/invitations-api.test.js tests/attendance-api.test.js
apps/api: npm test -- --maxWorkers=1 --no-file-parallelism src/tutors/discovery/tutor-discovery.service.spec.ts src/tutors/discovery/offering-detail.spec.ts src/lessons/completion-read.spec.ts src/lessons/completion.service.spec.ts src/lessons/lesson-contract-validation.spec.ts src/lessons/attendance.http.spec.ts src/payments/pre-match-funding.spec.ts
```

Các lần kiểm tra trước đã tìm ra và sửa: 17 assertion còn theo contract accept đồng bộ/lịch chung; lỗi TypeScript ở fixture/return union và metadata descriptor; SQL worker có biến `batch_id` không rõ nguồn. Test được cập nhật theo nghiệp vụ mới và chạy lại, không tắt guard hoặc bỏ assertion tài chính để đạt PASS. Lần embedded SQL dưới tải đồng thời từng timeout tại setup; chạy lại serial PASS. Điều này không phải benchmark hoặc bằng chứng chịu tải Cloud.

**Chưa kiểm chứng:** deploy hai migration mới, toàn bộ migration chain trên Supabase, HTTP/Storage/RLS/ledger/concurrency trên DB mới, browser acceptance và routing thực. Những phần này là NOT RUN/BLOCKED, không phải PASS.
