# FLOW-POST · Pha 3 · Tin lớp và kiểm duyệt trên desktop

API và Web dựng từ source đã soát, với Chromium 1440×900, GoTrue và PostgreSQL cô lập. Tài khoản Admin, Học viên và Gia sư dùng dữ liệu tổng hợp. [Bản dựng](build.json)

| Ca | Kiểm tra |
| --- | --- |
| `TF-POST-01` | Tin sạch tạo từ Website được tìm thấy ở phía Gia sư. Tin chờ duyệt chỉ có trong phạm vi chủ tin. Tin mở chưa chốt Gia sư và có 0 buổi. [Tin lớp](post-regression.txt) · [E04](e04.txt) |
| `TF-POST-02` | Báo cáo đầu tiên vào hàng chờ và tin vẫn hiển thị sau F5. Gửi lặp không tăng đếm. Báo cáo độc lập thứ hai ẩn tin. Gia sư chưa xác minh bị từ chối. Các ca HTTP kiểm quyền, DTO, phiên bản và báo cáo đồng thời. [Ca luồng](flow.txt) · [E04](e04.txt) |
| `TF-POST-03` | Admin duyệt trước yêu cầu sửa từ tab cũ. API kiểm phiên bản trong giao dịch và trả 409. Website hướng dẫn tải lại. Nội dung, học phí và quyền đọc giữ đúng trạng thái mới. Ca sửa hợp lệ và ca sửa khi vừa ghép vẫn chạy trong hồi quy. [Ca luồng](flow.txt) · [Vòng đời](lifecycle.txt) |
| `TF-POST-04` | Danh sách và chi tiết Học viên, tìm lớp Gia sư và danh sách Admin khớp số lượng, phạm vi và nhãn đã duyệt hoặc chờ kiểm duyệt. Tin mở có 0 buổi. Khi nguồn Admin trả 500, hiện mã yêu cầu và tải lại dữ liệu từ API. [Ca luồng](flow.txt) |

Web chuyển phiên bản đang hiển thị bằng header `X-Class-Revision` của PATCH. GET chỉ cấp phiên bản sửa cho Học viên chủ tin. Hợp đồng body PATCH hiện có tiếp tục dùng được. Hồi quy Web gồm mã hóa đầu ra trơ và `LGC-06`; API và S0 đối chiếu quyền, hợp đồng và các trạng thái nguồn. [Web](web.txt) · [API](api.txt) · [S0](s0.txt)
