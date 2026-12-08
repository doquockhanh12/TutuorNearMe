# S2 · Nghiệm thu báo cáo Offering

Run `s2-offering-report-acceptance-874d6b6-20261208` dùng Website `874d6b6`, API `9078fc2` và Chromium desktop 1440×900 với PostgreSQL và GoTrue cô lập. [Định danh bản dựng](build.json)

| Ca bắt buộc | Quan sát |
|---|---|
| `T-API-284-AUTH-CSRF`, `T-API-284-DTO-400`, `T-API-284-SCOPE-OWN` | Khách nhận 401. Thiếu CSRF và Tutor nhận 403. Revision sai kiểu, revision bằng 0, operationId sai và trường thừa nhận 400. Tutor ID không khớp, Offering không tồn tại hoặc chưa công bố nhận 404; revision cũ nhận 409. DB không có báo cáo từ những lần bị từ chối. |
| `T-API-284-MUTATION`, `T-API-284-RACE-STATE` | Hai lần gửi song song của cùng Learner nhận cùng biên nhận queued. Mã thao tác mới của cùng Learner giữ một báo cáo cho revision đó. Learner độc lập làm Offering chuyển hidden. Replay trả đúng biên nhận của từng Learner. DB có đúng hai hàng gắn phiên bản và nội dung đã báo cáo; chi tiết đã ẩn trả 404, danh sách bỏ đúng Offering đó. |
| `T-API-284-WEB-SYNC` | Website gửi đúng ID và revision đang hiển thị. Lỗi 500 hiện mã yêu cầu, thử lại dùng cùng operationId rồi nhận queued. Learner thứ hai nhận hidden và trang thay chi tiết bằng thông báo tạm ẩn ngay trên document đang mở. |

Nghiệm thu API-284 đạt 3/3 trên desktop. Hồi quy E03 thuộc S2 đạt 2/2, Website 11/11, S0 12/12. Bộ hồi quy API có 83 ca PASS và 3 ca truy vấn native tùy chọn ở trạng thái SKIP. Ba ca SKIP nằm ngoài sáu ID nghiệm thu API-284. Phạm vi, trạng thái và đối soát báo cáo với PostgreSQL thật nằm trong log desktop. [Desktop](acceptance.txt) · [E03](e03.txt) · [Website](web.txt) · [Chi tiết Offering](web-detail.txt) · [S0](s0.txt) · [API](api.txt)
