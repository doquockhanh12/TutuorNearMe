# S4 · Kiểm tra lại bố cục ví học viên

Ở lần chạy [trước khi sửa](../s4-wallet-desktop-20261214/actions-red-01.tap), chiều rộng nội dung thẻ là 388 px, vượt giới hạn 350 px. Liên kết xác nhận học phí tràn qua nút nạp tiền.

Sau khi tách dòng, bài kiểm tra đo lại khung chữ bằng DOM Range, kiểm tra không tràn thẻ hoặc đè lên nút, sau đó bấm liên kết đến trang yêu cầu và xác minh phản hồi 200. FIN-02 và FIN-03 tiếp tục đạt ở 1440 × 900. Bài đối chiếu ảnh dùng dữ liệu giả, chỉ thay hai số dư trong phản hồi GET cho các tình huống có tiền, chưa có dữ liệu và bằng 0. Màn hình mặc định dùng phản hồi thật của máy chủ thử nghiệm.

## Bằng chứng

- [actions-02.tap](actions-02.tap) · 3/3 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
