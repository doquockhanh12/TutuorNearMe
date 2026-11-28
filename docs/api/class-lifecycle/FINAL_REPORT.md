# Trạng thái nghiệm thu vòng đời lớp học

Đang thực hiện. Chưa xác nhận CORE CLASS LIFECYCLE DONE. Cần đối chiếu bản tích hợp qua HTTP local và Supabase Staging, kiểm tra race trên PostgreSQL độc lập, quyền, các nhánh HOLD, provider và toàn bộ Ledger. Trạng thái từng nhóm ở TRACEABILITY và TEST_EVIDENCE.

### Kết quả đã kiểm tra ngày 27/11/2026

- Admin thường tạo được ba trường có UUID thật, đọc theo ID, cập nhật theo revision và phát lại yêu cầu an toàn. Yêu cầu cập nhật cũ trả HTTP 409. Xem ID và kết quả audit trong TEST_EVIDENCE.
- Có 14 migration của đợt này trong lịch sử Staging, gồm snapshot xếp lịch v2 `20261127112606`, báo vắng `20261127122727` và khóa thao tác trên buổi đã hủy `20261127134131`. Đã lấy bản Chính sách nội bộ 1.0 từ Drive. Danh mục văn bản chấp thuận đang trống vì bản này chưa ban hành.
- Với cùng bản nháp `c1aff142-9966-4149-a16a-e2e30aaa19d8`, GET của chủ hồ sơ đã chuyển từ 503 sang 200 sau khi sửa quyền đọc danh sách cấp độ kỹ năng. Đăng Offering và tạo yêu cầu học trả 403 vì hai tài khoản thử chưa xác minh danh tính.
- Bốn dòng sổ cái cũ giữ nguyên checksum. Kiểm tra sau migration tài chính cho thấy không có giao dịch đã ghi sổ lệch tổng và không có ví khả dụng âm.
- Phiên Tutor thật lưu, đổi và đọc lại bốn nhánh nghề nghiệp. Thử kết hợp `other` với schoolId trả 400. Nơi công tác do Tutor khai được giữ qua lần đổi nghề và đăng nhập lại.
- Admin đã phân loại Hà Nội – Amsterdam vào cả THCS và THPT. Từng nhánh trả cùng UUID, đúng một lần. API local đã kiểm chứng Admin lưu trữ trường, replay, revision cũ và quyền hai role trên Staging. Sau rollback, trường kiểm thử vẫn hoạt động và chọn được. Ca hợp nhất đồng thời giữa hai Admin còn mở.
- Sau khi Supabase Auth sẵn sàng xử lý hai số test tạm, Learner và Tutor đăng ký, xác minh OTP, hoàn tất hồ sơ, đăng nhập và đọc hồ sơ thành công. DB liên kết hai UID với đúng hai Account ID và đúng vai trò. Cấu hình Auth đã khôi phục. Cả hai hồ sơ có trạng thái eKYC `unverified`.
- Bộ xếp lịch đã có kiểm thử giữ nguyên lựa chọn Tutor mới khi tác vụ cũ kết thúc. QA kiểm tra trigger thay thế trên Staging trong giao dịch rollback và dùng bảng tạm cho tình huống ứng tuyển đã sinh request. Luồng chọn Tutor qua HTTP với một lớp đủ điều kiện còn chờ kiểm chứng.
- Qua phiên Tutor thật, yêu cầu 0,50 đồng trả 409 để hỏi ý kiến. Khi Tutor từ chối, API trả 200 và đọc lại ví như trước. Với yêu cầu 10.000,50 đồng có từ chối quyên góp, sandbox chỉ nhận phần nguyên nếu chủ ví đủ điều kiện. Ca Staging bị chặn 403 và không tạo giao dịch. Luồng đồng ý quyên góp BLOCKED vì chưa có đối tác tiếp nhận.
- Luồng dương tính từ hai tài khoản mới đến một lớp có đủ consent, reserve, BIND, outcome và closeout đang chờ nghiệm thu. Các mục nhà cung cấp thiếu sandbox được đánh dấu BLOCKED riêng theo từng luồng.
- API báo vắng đã nối với RPC Staging cho đọc, tạo, phản hồi và thu hồi. Kiểm chứng thành công bằng SQL trong bảng tạm và kiểm tra nhánh từ chối qua HTTP với hai phiên thật. Ca báo vắng, phản hồi và thu hồi thành công trên lớp đã chốt còn BLOCKED vì chưa có lớp thử đủ điều kiện. Theo quy tắc mới, buổi đã hủy và giải phóng lịch là trạng thái kết thúc. Trạng thái chờ hủy còn chờ định nghĩa, và xử lý tài chính còn mở.

### Báo vắng

```mermaid
flowchart TD
  Actor["Learner hoặc Tutor thuộc Lesson"] --> API["API local · kiểm tra phiên và quyền"]
  API --> Cancelled{"Buổi đã hủy?"}
  Cancelled -->|Có| History["Xem lịch sử và khiếu nại theo quyền"]
  Cancelled -->|Chưa| Action{"Thao tác"}
  Action -->|"Gửi báo vắng"| Report["Nhận đến hết giờ buổi học"]
  Action -->|"Bên còn lại phản hồi"| Respond["Một lần · đến đúng giờ bắt đầu"]
  Action -->|"Chủ thông báo thu hồi"| Withdraw["Đến trước giờ bắt đầu ít nhất 24 giờ"]
  Report --> Notice["Supabase Staging · báo vắng riêng mỗi vai trò"]
  Respond --> Notice
  Withdraw --> Quota["Cập nhật quota tháng Việt Nam và thông báo bên kia trong cùng transaction"]
  Quota --> Notice
  Report -->|"Đã quá giờ kết thúc"| Appeal["Đi qua luồng khiếu nại hiện có nếu đủ điều kiện"]
  Notice --> Calendar["Trả trạng thái lịch thực tế"]
```

Trong ca báo vắng, phản hồi và thu hồi độc lập bằng dữ liệu tạm, mỗi lần đúng biên được chấp nhận và sau 1 microgiây bị từ chối. Các ca HTTP thử quyền, định dạng và Lesson không tồn tại. [Chi tiết kiểm thử](TEST_EVIDENCE.md)

Khi buổi đã hủy, báo vắng, phản hồi, thu hồi và ghi chú mới bị chặn. Các thao tác ghi điểm danh xét lại trạng thái sau khi lấy khóa. Người có quyền vẫn đọc hồ sơ và dùng luồng khiếu nại riêng. Lịch đã giải phóng là trạng thái kết thúc. Còn chờ xác định thao tác vào và ra khỏi trạng thái chờ hủy để giới hạn thu hồi theo đúng giai đoạn.

### Xếp lịch Tutor và Learner

| Hai buổi liền nhau của Tutor | Điều kiện |
|---|---|
| Tại nhà → online, online → online, online → tại nhà | Tối thiểu 15 phút từ lúc buổi trước kết thúc đến khi buổi sau bắt đầu |
| Tại nhà → tại nhà ở hai địa điểm | Đủ thời gian theo tuyến đường từ điểm trước sang điểm sau, tại giờ kết thúc buổi trước, kèm khoảng đệm cấu hình |
| Tại nhà → tại nhà cùng địa điểm | Buổi sau có thể bắt đầu ngay khi buổi trước kết thúc |

Learner có thể học nối giờ. Nếu hai buổi bị trùng, solver loại lịch đang xét.

```mermaid
flowchart TD
  HTTP["API local · tiếp nhận request"] --> Guard{"Tài khoản đủ điều kiện?"}
  Guard -->|"Hai tài khoản thử · HTTP 403"| Stop["Dừng trước khi vào batch"]
  Guard -->|Đủ điều kiện| Worker["Worker · lấy lịch theo batch và lease"]
  Worker --> DB["Supabase Staging · snapshot v2"]
  DB --> Learner{"Learner trùng giờ?"}
  Learner -->|Có| Conflict["Bỏ lịch xung đột"]
  Learner -->|Không| Tutor{"Cặp buổi liền kề của Tutor"}
  Tutor -->|"Có buổi online"| Gap["Kiểm tra khoảng cách tối thiểu 15 phút"]
  Tutor -->|"Tại nhà, khác địa điểm"| Route["Tính tuyến đường đúng cặp và giờ khởi hành"]
  Tutor -->|"Tại nhà, cùng địa điểm"| Same["Kiểm tra không trùng giờ"]
  Gap --> Decision["Solver đánh giá lịch đủ điều kiện"]
  Route --> Decision
  Same --> Decision
  Decision --> Bind["BIND · luồng thành công chưa nghiệm thu"]
```

**Đã kiểm tra.** Local đạt 256/256 ca, gồm ranh giới 14:59.999 và 15:00. Staging đã xác minh quyền RPC, lease sai bị từ chối và dữ liệu lịch trả về khi chạy bộ ca trong giao dịch rollback với bảng tạm. API local trên bản đã biên dịch trả 200 khi hai tài khoản Staging đăng nhập, 401 khi poll thiếu phiên và 404 khi poll một ID chưa tồn tại.

**BLOCKED.** Luồng BIND dương tính qua HTTP dừng tại bước xác minh danh tính của hai tài khoản thử. Tuyến đường được kiểm tra bằng HERE giả lập. Bằng chứng cho từng môi trường nằm trong [TEST_EVIDENCE](TEST_EVIDENCE.md).

### Luồng có bằng chứng trên Staging

```mermaid
flowchart LR
  Admin["Phiên Admin"] --> Tree["API local quản trị trường"]
  Tree --> Schools["Supabase · ba UUID trường"]
  Tree --> Audit["Supabase · audit và revision"]
  TestOTP["Hai số OTP test"] --> Auth["Supabase Auth"]
  Auth --> Login["API local · đăng nhập"]
  Login --> Profiles["DB · tài khoản và hồ sơ theo vai trò"]
  Profiles --> Tutor["Tutor active, eKYC unverified"]
  Schools --> Occupation["Kiểm tra nguồn trường theo nhánh nghề"]
  Tutor --> Occupation
  Occupation --> Readiness["Điều kiện nghề nghiệp để đăng Offering · đã thử bằng rollback"]
```
