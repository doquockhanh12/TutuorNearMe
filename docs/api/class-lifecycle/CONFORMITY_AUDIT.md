# TutorNearMe · Điểm đáp ứng vòng đời lớp học

**Mốc trước triển khai. Mã nguồn 45,5/100. Bằng chứng Staging 25/100.** Xem [kết quả triển khai tiếp theo và đối chiếu theo cùng thang điểm](IMPLEMENTATION_CHECKPOINT.md).

Phạm vi gồm Backend API, Supabase và các phụ thuộc trực tiếp của vòng đời lớp học trong prompt. Frontend, triển khai eKYC độc lập, Rank và Tutor Rewards nằm ngoài mẫu số. Tích hợp eKYC chỉ được xét ở nơi Backend sử dụng kết quả xác minh để chặn hoặc cho phép nghiệp vụ. Quyết định mới nhất của chủ hệ thống được ưu tiên khi khác bản đặc tả, gồm quy tắc chuyển buổi và việc giữ trạng thái hủy đã giải phóng lịch. [Prompt gốc](<C:/Users/dquoc/Downloads/tutornearme_backend_codex_prompt.md:53>) · [Quyết định bổ sung](BASELINE.md)

## Bảng điểm

Prompt quy định điều kiện nghiệm thu ở mục 12–13 và chưa quy định trọng số. Bảng dùng thang 100 tự xây dựng từ các gói G0–G10. Điểm source ghi nhận hành vi đã nối vào luồng thật và ghi điểm một phần cho nền tảng dùng được. Mã hỗ trợ chưa nối vào luồng thật chỉ được tính ở mục nền tảng tương ứng. Điểm bằng chứng Staging dùng cùng mẫu số. G0 ghi nhận baseline áp dụng cho Staging đã đối chiếu. Các nhóm thực thi ghi nhận bằng chứng HTTP, SQL, rollback hoặc quyền trên đúng project trong giới hạn phép thử. Ví dụ, ACL của RPC có điểm quyền gọi nhưng chưa chứng minh BIND qua HTTP. Unit test và bộ giả lập hỗ trợ đánh giá source. Hạng mục chưa chạy, bị chặn hoặc sai đặc tả chưa tạo bằng chứng nghiệm thu.

| Nhóm | Tối đa | Source | Staging | Lý do chính |
|---|---:|---:|---:|---|
| G0 · Nguồn và truy vết | 5 | **4** | 4 | Đọc đúng revision, có baseline, ma trận và sơ đồ. Thiếu kiểm chứng hoàn chỉnh toàn bộ điểm giao của bản tích hợp. |
| G1 · Hợp đồng, quyền và dữ liệu nền | 10 | **6** | 4 | Có request, Lesson, allocation, biên nhận, tài chính chính xác và nền chấp thuận theo vai trò. Hai văn bản chưa ban hành, kho văn bản rỗng và chưa thấy luồng chấp thuận nối vào onboarding. |
| G2 · Đề xuất, kiểm duyệt và consent | 15 | **7** | 4 | Có hồ sơ nghề nghiệp, danh mục trường, đề xuất, chọn ứng tuyển, yêu cầu học và chat offer. Thiếu thứ tự consent và funding ở luồng trực tiếp, một số cổng pháp lý và quy trình kiểm duyệt/đăng/rút đầy đủ. |
| G3 · Funding và reserve | 10 | **5** | 1,5 | Có giữ đủ học phí và kiểm soát binding, hết hạn và hoàn reserve ở SQL. Funding 24 giờ độc lập chưa đủ. PayOS có SQL chuẩn bị/ghi nhận nhưng chưa thấy adapter provider trong NestJS hoặc Edge Function trên project này. |
| G4 · Lịch và BIND | 10 | **7** | 3,5 | Có hàng đợi, lease, solver, kiểm tra lịch trước commit và N allocation. Quy tắc chuyển buổi mới có kiểm thử. Thiếu gia hạn như hợp đồng mới, kiểm chứng HERE thật và BIND qua HTTP. |
| G5 · Điểm danh, khối và tài liệu | 10 | **3,5** | 1,5 | Có capture trực tiếp và hiển thị các buổi liền giờ. RPC capture còn chặn online, chưa thực hiện điểm danh theo biên khối hoặc quy trình tài liệu theo ordinal. |
| G6 · Báo vắng, hủy buổi và chấm dứt | 10 | **4** | 2 | Có báo vắng, phản hồi, quota và khóa thao tác sau hủy. Còn thiếu vòng đời chờ hủy và chốt hủy buổi, chấm dứt hợp đồng đã accepted và xử lý trách nhiệm đầy đủ. |
| G7 · Completion, kiểm toán và khiếu nại | 10 | **2,5** | 0 | Có completion, dispute và quyết định Admin từng đường. Chưa có hồ sơ chuẩn thống nhất xuyên route, deadline hoàn chỉnh, SLA và một lượt xem xét lại. Chưa nghiệm thu luồng này bằng lớp thật trên Staging. |
| G8 · HOLD, quyết toán và Ledger | 10 | **2,5** | 1,5 | Có Ledger chính xác, bộ tính phạt/phí độc lập và một số posting sandbox. Worker cũ xử lý từng Lesson, còn thiếu HOLD đa căn cứ và posting nguyên tử toàn lớp. |
| G9 · API, RLS và vận hành | 5 | **3** | 2 | Có guard phiên/vai trò, RLS, ACL, worker và biên nhận. Quyền thực hiện nghĩa vụ và khiếu nại khi tài khoản bị hạn chế, đặc tả lỗi và đối chiếu toàn bộ entrypoint còn thiếu. |
| G10 · Tích hợp và nghiệm thu | 5 | **1** | 1 | Có runner, phiên thật và bằng chứng từng phần. Chưa có hai hành trình hợp đồng dương tính trọn vòng đời, race xuyên nghiệp vụ và đối soát của lớp mới trên đúng Staging. |
| **Tổng** | **100** | **45,5** | **25** | **Chưa đạt điều kiện mục 13.** |

### Điểm thành phần trên mã nguồn

| Nhóm | Thành phần đã chấm |
|---|---|
| G0 | Baseline và quyết định 2/2 · truy vết và sơ đồ 2/2 · phụ thuộc công việc và kiểm chứng theo gói 0/1 |
| G1 | Phiên, actor và biên nhận 3/3 · dữ liệu và ràng buộc tiền 2/3 · chấp thuận theo vai trò 1/2 · nền lifecycle và HOLD 0/2 |
| G2 | Danh mục và nghề nghiệp 3/4 · hai đường đề xuất/giao kết 3/5 · kiểm duyệt, đồng thuận và khai báo 1/6 |
| G3 | Reserve và binding 4/4 · mốc funding, timeout và xử lý terminal 0/3 · tích hợp nạp tiền 1/3 |
| G4 | Ràng buộc, solver và khóa lịch 4/4 · microbatch và BIND 3/4 · gia hạn và hợp đồng timetable 0/2 |
| G5 | Capture tại nhà 2,5/3 · điểm danh theo khối 1/2,5 · capture online 0/1,5 · tài liệu 0/2 · checkout và nghĩa vụ liên đới 0/1 |
| G6 | Báo vắng, phản hồi và quota 3,5/4 · chờ hủy và hủy buổi 0,25/2,5 · chấm dứt hợp đồng 0/2,5 · xử lý trách nhiệm 0,25/1 |
| G7 | Completion 1/3 · hồ sơ khiếu nại thống nhất 0,75/3 · Admin và HOLD từng buổi 0,75/2 · xem xét lại và HOLD theo hồ sơ chung 0/2 |
| G8 | Ledger chính xác và đọc ví 1,5/2 · bộ tính closeout 1/2 · HOLD, posting và điều phối toàn lớp 0/4 · payout/đối soát trọn luồng 0/2 |
| G9 | Phân quyền phiên, actor, ACL và RLS 2/2 · worker/biên nhận 1/2 · chức năng khi bị hạn chế và đối chiếu hợp đồng lỗi 0/1 |
| G10 | Runner và bằng chứng từng phần 1/2 · hai hành trình bắt buộc, race và đối soát 0/3 |

## Đường đi của một lớp

```mermaid
flowchart LR
  A["Đề xuất và hồ sơ<br/>Có phần nền"] --> B["Consent và funding<br/>Còn sai thứ tự ở luồng trực tiếp"]
  B --> C["Xếp lịch và BIND<br/>Có worker, thiếu ca HTTP thành công"]
  C --> D["Dạy và completion<br/>Thiếu online, khối và tài liệu"]
  D --> E["Khiếu nại và HOLD<br/>Các luồng còn tách rời"]
  E --> F["Quyết toán Ledger<br/>Worker còn xử lý từng buổi"]
```

## Điểm trừ có căn cứ từ source

1. **G2–G3 · Consent và hạn giữ tiền.** Luồng tạo yêu cầu trực tiếp gọi reserve khi request còn pending, trước khi Tutor chấp nhận. Đặc tả yêu cầu hai bên chấp thuận trước bước funding. SQL hiện neo reservation vào giờ buổi đầu, trong khi đặc tả có cửa sổ funding 24 giờ riêng. [Tạo request](../../../apps/api/src/classes/classes.service.ts:495) · [Tutor chấp nhận](../../../apps/api/src/classes/classes.service.ts:591) · [Reservation](../../../supabase/migrations/20261018081009_pre_match_tuition_reservations.sql:131)
2. **G2 · Cổng nghiệp vụ còn thiếu.** Có kiểm tra nghề nghiệp để đăng Offering và khóa lựa chọn Tutor. Chưa thấy đầy đủ cổng hai chủ thể khác nhau, cam kết đúng phiên bản, học viên cùng trường và các quy tắc pháp lý trước tạo nghĩa vụ và BIND. Đăng bài lớp chưa có bằng chứng về tự đăng đủ điều kiện, ngoại lệ và SLA kiểm duyệt. [Luồng Offering](../../../apps/api/src/classes/classes.service.ts:333) · [Tạo Class Post](../../../apps/api/src/classes/classes.service.ts:445) · [Snapshot BIND](../../../supabase/migrations/20261127112606_scheduling_batch_snapshot_v2.sql)
3. **G5–G6 · Mới khép một phần sau BIND.** Tính khối trên GET Lesson dùng trạng thái và khoảng giờ, còn luồng capture xử lý theo từng Lesson. Báo vắng đã có hạn, quota và guard sau hủy. Chưa có state chờ hủy được xác định từ thao tác nào, ai chốt hủy và đường chấm dứt request đã accepted. [Khối hiển thị](../../../apps/api/src/lessons/lessons.service.ts:146) · [Capture hiện tại](../../../supabase/migrations/20261107121539_attendance_capture_geofence_watermarks.sql:111) · [Cancel hiện tại chỉ cho pending](../../../apps/api/src/classes/classes.service.ts:725)
4. **G7–G8 · Thiếu hồ sơ chuẩn và HOLD theo mọi căn cứ.** Completion dispute/Finance dùng hồ sơ theo Lesson, trong khi no-show, attendance và `/appeals` ghi riêng. Một căn cứ mất hiệu lực chưa đủ để xác định một khoản có thể chi. Code worker hiện chỉ xét dispute đang mở theo Lesson và chưa dùng kết quả của bộ tính quyết toán toàn lớp. [Routes dispute](../../../apps/api/src/lessons/completion.controller.ts:35) · [Luồng Appeals](../../../apps/api/src/appeals/appeals.service.ts:89) · [Worker SQL](../../../supabase/migrations/20261020214738_api_spec_contract_alignment.sql:126) · [Bộ tính](../../../apps/api/src/payments/class-closeout.ts:34)
5. **G3, G8 và G9 · Tiền thật và quyền khi bị hạn chế.** SQL có luồng PayOS và Ledger. API thanh toán hiện dùng sandbox mô phỏng callback ở localhost. Payout hiện giới hạn route ở Tutor và còn phụ thuộc guard sandbox, trong khi nguồn yêu cầu xét đúng chủ ví và quyền giới hạn theo trạng thái. Phần lẻ từ chối có nhánh giữ lại. Quyên góp chưa có đơn vị tiếp nhận theo quyết định của chủ hệ thống. [PayOS SQL](../../../supabase/migrations/20261026161339_payos_wallet_topups.sql:53) · [Callback sandbox](../../../apps/api/src/payments/payments.service.ts:159) · [Payout](../../../apps/api/src/payments/payments.controller.ts:44)
6. **G8 · Posting phần lẻ của quyết toán.** Ledger lưu được số chính xác tới 0,01 đồng. Trigger hiện từ chối mọi posting có phần lẻ ngoài loại `wallet_remainder_donation`, kể cả các khoản phân bổ release, refund, phí và bồi hoàn đang được đặc tả tính đến 0,01 đồng. Truy vấn metadata trên Staging xác nhận trigger đang bật và hàm có điều kiện này. [Guard posting](../../../supabase/migrations/20261127092623_exact_vnd_ledger.sql:65)

## Bằng chứng và giới hạn của lần chạy

- Đối chiếu đúng source checkout `rebuildallsrouce`, HEAD `3ed93ebba3b39a9a5f9f5939c0ad9505c2ef7606` và các thay đổi đang có trong working tree. Fingerprint phạm vi TS/Prisma/migrations là `f98a00068d470a43a7befb266c9953cf6374f7a143937402abd3ba22f03cec29`. Fingerprint băm danh sách đường dẫn chuẩn hóa và SHA-256 nội dung từng tệp theo thứ tự tên, gồm 338 TS, 2 Prisma và 96 SQL, bỏ thư mục trực tiếp của eKYC và Prisma client sinh tự động.
- Prompt có SHA-256 `95f7eb8c42540a429c2f6be981d13dd4dea2ad5f30c878e0c1ab978d1dd76e41`. Hai revision Google Docs khớp baseline. Báo cáo dùng bản xuất có hash trong baseline và quyết định mới nhất trong chat. [API Spec](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Vòng đời](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit)
- Graphify đã truy vấn bản đồ 3.834 node để định vị các điểm giao. OCR Delegate workspace preview có 43 tệp đưa vào danh sách và 132 tệp loại. Kết quả chấm là đối chiếu theo nhóm yêu cầu và điểm giao. Graphify/OCR không tự chứng minh toàn bộ route, chuyển trạng thái hay test đã chạy.
- Truy vấn chỉ đọc trên `gxplhjprdiomwdrmjwge` thấy 96 migration, mới nhất `20261127134131`, hai tài khoản thử có 0 hồ sơ verified và 0 request accepted giữa hai bên. Có 2 giao dịch posted với 4 bút toán, 0 giao dịch lệch và 0 số dư khả dụng âm. Có 0 phiên bản tài liệu chấp thuận đang lưu. RPC lịch và báo vắng có quyền cho backend, client không có quyền ghi trực tiếp vào danh mục/báo vắng. Project trả danh sách Edge Functions rỗng. Các số Ledger phản ánh dữ liệu hiện có của Staging.
- Hai runner tài chính cũ đang khóa vào project ref khác. Không dùng báo cáo từ các runner đó để tính PASS cho Staging hiện tại. [Runner lỗi tài chính](../../../apps/api/test/staging-financial-failure-e2e.mjs:6) · [Runner đối soát](../../../apps/api/test/staging-final-reconciliation.mjs:8)
- Bằng chứng HTTP đã có từ các lượt kiểm thử trước gồm Admin CRUD danh mục, hồ sơ nghề nghiệp, bản nháp, đăng nhập, các ca từ chối ở lịch, báo vắng và rút tiền. SQL bảng tạm và rollback được ghi riêng. [Bằng chứng theo từng nhóm](TEST_EVIDENCE.md)

### Kết quả test Backend trong lần chấm điểm

| Lượt | Kết quả | Phạm vi và quan sát |
|---|---|---|
| Chạy rộng, một worker | 106 tệp. 1.483 đạt, 8 lỗi, 20 chưa chạy | `src/classes/ src/requests/ src/lessons/ src/appeals/ src/payments/ src/wallet/ src/catalog/ src/scheduling/ src/admin/ src/reviews/ src/notifications/ src/auth/ src/authorization/ src/tutors/ src/learners/ src/offerings/`. PGlite hết timeout ở bước khởi tạo suite điểm danh. Bảy ca đọc tài liệu/lỗi tiến trình parser thất bại và một ca lưu giấy tờ hết timeout. |
| Chạy lại bốn tệp lỗi | 67/67 đạt | Giữ nguyên source và dùng một worker. Đặt timeout test 20 giây và timeout hook 30 giây cho `attendance-capture.migration`, `credential-content`, `isolated-file-parser` và `tutor-documents`. Toàn bộ ca lỗi hoặc chưa chạy của lượt đầu đã đạt khi chạy lại riêng. |

Kết quả trên là bằng chứng kiểm thử cục bộ, gồm test với phụ thuộc thay thế và test migration PGlite. Hai hành trình bắt buộc trên Staging còn **BLOCKED** ở bước cần cặp tài khoản được phép giao kết và dữ liệu lớp thật của chính cặp đó. Phần HOLD, hồ sơ khiếu nại chuẩn và quyết toán toàn lớp còn thiếu từ source. Nhánh quyên góp phần lẻ **BLOCKED** vì chưa có đơn vị tiếp nhận được duyệt.
