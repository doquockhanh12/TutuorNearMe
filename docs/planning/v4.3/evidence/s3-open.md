# Quyết định và đối chiếu S3

## Đã chốt · Điểm danh cần Admin xem xét

TF-ATT-04 yêu cầu Admin mở được hành động xử lý sự kiện `review_required` từ `/admin/finance`. API-036 và API-037 đọc theo mã buổi hoặc mã sự kiện đã biết. API-178 ghi quyết định của Admin. Đặc tả Drive mô tả quyền và việc xem chứng cứ khi xử lý hồ sơ. [Manifest V4.3](../integration-manifest.json) · [Đặc tả API §4.10](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Trước thay đổi, trang tài chính mở phần xử lý buổi học từ một tranh chấp đã có. Ca baseline xác nhận ba lần GPS không đạt đã tạo sự kiện cần xem xét, nhưng Admin cần biết mã buổi để mở API điểm danh khi chưa có tranh chấp. [Baseline thiếu điểm vào](s3-baseline-20261209/attendance-queue-red.txt)

Ngày 09/12/2026, người dùng chọn thêm danh sách “Điểm danh chờ xem xét” trong Quản lý tài chính. Admin mở đúng buổi và lượt điểm danh để dùng API đọc hồ sơ, xem minh chứng và ra quyết định hiện có. Sau quyết định, danh sách đọc lại từ máy chủ. Luồng dùng cùng hồ sơ điểm danh và giữ nguyên trạng thái học phí.

`GET /api/admin/lessons/attendance/review-queue` dùng phân trang và chỉ trả mã buổi, mã sự kiện, loại sự kiện, thời điểm ghi và tiêu đề. Ảnh và GPS vẫn thuộc hồ sơ chi tiết được phân quyền. Sau khi thử nghiệm quyết định xác minh trên desktop, hồ sơ rời danh sách, một quyết định được ghi và các khoản giữ học phí vẫn nguyên. [OpenAPI](../../../api/openapi.json) · [Kết quả desktop](s3-baseline-20261209/attendance-queue-browser.txt)

V4.3 tiếp tục dùng các ID TF-ATT-04, API-036, API-037 và API-178. [Checklist](../checklist-v4.3.json)

## OPEN · Điểm vào gửi báo cáo hoàn thành từ Website

API §4.6 quy định Gia sư gửi báo cáo qua `POST /api/lessons/:id/completion-submit`. Website đang đi đúng đường này. `T-API-251-WEB-SYNC` của V4.3 yêu cầu network trace có `POST /api/lessons/:lessonId/complete`. Backend vẫn mount endpoint `/complete` và chuyển vào cùng lệnh `submit`, với DTO kế thừa hợp đồng gửi báo cáo. [Đặc tả API §4.6](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Manifest V4.3](../integration-manifest.json)

API-251 giữ `done=false` cho đến khi có quyết định về tiêu chí network trace. Có thể tiếp tục kiểm hợp đồng backend của `/complete` và toàn bộ luồng gửi báo cáo chính thức qua `/completion-submit`. Khoảng trống này ảnh hưởng API-251, FLOW-DONE và các cổng phụ thuộc vào toàn bộ ca API S3.

## Đã chốt · Phạm vi đồng bộ điểm và thu nhập dự kiến

TF-DONE-04 đối chiếu số buổi, điểm đánh giá và thu nhập dự kiến trên `/learner/classes/:id`, `/tutor/classes/:id` và `/tutor/dashboard`. Đặc tả Drive §4.7 dùng đánh giá giảng dạy từ Lesson hợp lệ. §4.13 và §4.14 phân biệt học phí gốc, thu nhập dự kiến sau phí và nghĩa vụ, escrow, khoản đã quyết toán và quyền của chủ ví. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [TF-DONE-04](../integration-manifest.json)

TE-E05-04 đã đối chiếu số buổi và kết quả xác nhận. Dashboard hiện cộng học phí gốc theo tháng từ trạng thái `completed` trong DB, trong khi số buổi hoàn tất dùng trạng thái hiệu lực. Hai chi tiết lớp đọc học phí và escrow. Điểm xác nhận của buổi và đánh giá giảng dạy có nguồn riêng. [Hồi quy V13](s3-desktop-v13-20261211/flow-sync.txt)

Ngày 11/12/2026, người dùng chọn đối chiếu trạng thái buổi và đánh giá theo quyền từng vai trò. Thu nhập dự kiến chỉ hiện cho Gia sư trong phạm vi dữ liệu của chính mình, tách rõ học phí gốc, escrow và tiền đã quyết toán. Các mục phụ thuộc cập nhật bằng chứng sau khi chạy lại luồng desktop.
