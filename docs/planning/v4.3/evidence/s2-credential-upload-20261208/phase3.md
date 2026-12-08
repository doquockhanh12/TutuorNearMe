# S2 · Nghiệm thu tải và xóa chứng chỉ desktop

Run `s2-credential-upload-1662a69-20261208` ghi nhận 15/15 ca Desktop và Web, 82/82 ca API. Cặp bản dựng API và Web giữ nguyên từ pha khóa đề. Hai ca tích hợp dùng PostgreSQL, GoTrue loopback, PNG tổng hợp và fixture Storage kiểm đích bucket và byte thực nhận. [Bản dựng](../s2-tutor-radius-20261208/build.json) · [Desktop và Web](desktop.txt) · [API](api.txt)

- `API-287` kiểm đích bucket riêng, quyền Tutor, CSRF, DTO, phạm vi tài khoản và hai request cùng operationId chỉ tạo một intent.
- `API-285` kiểm quyền, phạm vi và dữ liệu không hợp lệ. Tệp thiếu trả 409, tệp PNG không hợp lệ trả 422. Hai lượt confirm cùng operationId dùng chung kết quả. Desktop giữ operationId và intent sau lỗi 503, chỉ gửi byte một lần và chỉ hiện trạng thái xét duyệt sau khi API chấp nhận.
- `API-006` kiểm quyền, phạm vi, DTO và hai lượt xóa cùng operationId. Desktop giữ trạng thái thu hồi sau F5, nội dung chứng chỉ đã thu hồi trả 404.
- `TUT-15` kiểm tệp đi vào đúng bucket riêng, xem lại từ nguồn được xác thực, giữ trạng thái “Đã gửi xét duyệt” và “Đang ẩn”. Fixture Storage không cung cấp bằng chứng xóa vật lý trên staging cho `TUT-17`.
