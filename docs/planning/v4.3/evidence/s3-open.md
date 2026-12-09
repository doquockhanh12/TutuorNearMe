# Quyết định và đối chiếu S3

## Đã chốt · Điểm danh cần Admin xem xét

TF-ATT-04 yêu cầu Admin mở được hành động xử lý sự kiện `review_required` từ `/admin/finance`. API-036 và API-037 đọc theo mã buổi hoặc mã sự kiện đã biết. API-178 ghi quyết định của Admin. Đặc tả Drive mô tả quyền và việc xem chứng cứ khi xử lý hồ sơ. [Manifest V4.3](../integration-manifest.json) · [Đặc tả API §4.10](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Trang tài chính hiện mở phần xử lý buổi học từ một tranh chấp đã có. Khi Tutor gửi điểm danh cần xem xét và chưa có tranh chấp, trang chưa có nguồn để tìm mã buổi và mã sự kiện. Kiểm thử với PostgreSQL cô lập xác nhận ba lần GPS không đạt tạo một sự kiện chờ xem xét, Admin có thể ra đúng một quyết định qua API và khoản học phí vẫn ở trạng thái HOLD. [Trang quản trị](../../../../apps/web/src/features/admin/FinanceDisputesPanel.jsx) · [Kiểm API và DB](s3-baseline-20261209/attendance-review-matrix.txt)

Ngày 09/12/2026, người dùng chọn thêm danh sách “Điểm danh chờ xem xét” trong Quản lý tài chính. Admin mở đúng buổi và lượt điểm danh để dùng API đọc hồ sơ, xem minh chứng và ra quyết định hiện có. Sau quyết định, danh sách đọc lại từ máy chủ. Luồng dùng cùng hồ sơ điểm danh và giữ nguyên trạng thái học phí.

Ca thực thi đối chiếu danh sách theo phiên Admin, dữ liệu tối thiểu, thao tác tới đúng hồ sơ và loại khỏi danh sách sau quyết định. V4.3 tiếp tục dùng các ID TF-ATT-04, API-036, API-037 và API-178. Hợp đồng đọc danh sách bổ sung được mô tả trong OpenAPI của bản triển khai. [Checklist](../checklist-v4.3.json) · [OpenAPI](../../../api/openapi.json)
