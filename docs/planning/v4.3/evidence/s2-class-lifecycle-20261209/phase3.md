# S2 · Pha 3 · Vòng đời sửa, hủy và ứng tuyển lớp trên desktop

Chromium 1440×900, GoTrue và PostgreSQL cô lập đạt 3/3 trên một cặp bản dựng. Hồi quy Web đạt 20/20 và cổng hợp đồng S0 đạt 10/10. [Bản dựng](build.json) · [Native](desktop.txt) · [Web](web.txt) · [S0](s0.txt)

- `LRN-17` sửa đúng tiêu đề và mục tiêu của tin đủ điều kiện. Học phí, thời lượng và lịch nguồn bất biến. Màn ứng tuyển hiển thị bốn buổi theo API. Tab cũ gửi PATCH sau khi lớp đã ghép nhận 409 và hiện lỗi. Sau F5, nút sửa và hủy không còn xuất hiện.
- `LRN-18` hủy khi mất phản hồi, gửi lại và tải lại trên trình duyệt. Tin bị loại khỏi danh sách đang tuyển. DB xác nhận một lần hủy hiệu lực. API từ chối hủy bằng luồng tin đăng sau khi lớp đã ghép.
- `TUT-09` gửi lặp nhận đúng cùng ID, DB giữ một đơn. Rút trước khi chọn cập nhật đúng biên nhận qua F5. Đơn đã chọn không còn nút rút. API chặn rút hoặc ứng tuyển sau khi lớp đã ghép.
