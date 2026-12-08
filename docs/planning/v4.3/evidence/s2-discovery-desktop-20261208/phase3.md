# S2 · Nghiệm thu danh mục Website desktop

Run `s2-discovery-acceptance-962091f-20261208` dùng Website `962091f`, API `9078fc2`, Chromium 1440×900. E03 dùng PostgreSQL và GoTrue loopback với dữ liệu tổng hợp và HERE giả lập. [Bản dựng](build.json)

| Mục | Bằng chứng quan sát |
| --- | --- |
| `LRN-01`, `LRN-02` | Bộ lọc và danh mục nháp chưa gọi API. Gửi tìm kiếm về trang 1, còn chuyển trang giữ truy vấn. Test kiểm key, enum, ID và chuỗi tiền chính xác, bỏ giá trị mặc định và trường không hỗ trợ. |
| `LRN-03` | Loading, kết quả rỗng và lỗi 503 tách riêng. Thử lại gửi chính xác truy vấn cũ và không để kết quả cũ dưới lỗi. |
| `LRN-04` | E03 đối chiếu khoảng cách của fixture HERE. Ba nhãn trực tuyến, có khoảng cách và chưa xác định xuất hiện đúng. Thiếu dữ liệu khu vực công khai vẫn tìm được và không có tọa độ riêng trong phản hồi. |
| `LRN-05`, `LRN-06` | CTA chờ ACK trước khi thay đổi trạng thái, F5 giữ đúng Offering. E03 xác nhận các gói A1/A2 và tài khoản B độc lập. Hai Offering của cùng Gia sư giữ thẻ và đường dẫn riêng, dữ liệu thiếu hiển thị chưa có. |
| `WEB-035`, `WEB-068` | Learner tải trang, F5 và đi từ kết quả vào đúng Offering. Khách được giữ đích khi chuyển đến đăng nhập, Tutor về dashboard đúng vai trò. Không tràn ngang ở 1440, không có lỗi trình duyệt trong lượt kiểm route và qua `LGC-06`. Hai route thuộc tìm kiếm và hồ sơ Offering, các điều kiện DF về lớp đã ghép và Lesson thuộc bộ lớp/lịch. Chiều rộng áp dụng theo quyết định chỉ nghiệm thu Website desktop. |

Hồi quy đạt 36/36 Website, 70/70 API, 12/12 S0, 2/2 E03. Kiểm điều hướng đạt 9/9 tình huống trên ba vai trò. `WEB-030` cần gắn bằng chứng native cho luồng lọc, phân trang, chi tiết và lưu Offering từ bản đồ. [Website](web.txt) · [API](api.txt) · [S0](s0.txt) · [E03](e03.txt) · [Điều hướng](routes.txt)
