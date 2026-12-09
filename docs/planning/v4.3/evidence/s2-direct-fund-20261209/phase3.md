# S2 · Pha 3 · Hồ sơ, giữ học phí và hủy yêu cầu trực tiếp

Chromium 1440×900, DB PostgreSQL và GoTrue cô lập. Toàn bộ ba ca đã khóa đạt 3/3 trên cùng bản dựng. Học phí test nạp bằng sổ cái sandbox bằng VND. [Bản dựng](../s2-offer-flow-20261209/build.json) · [Desktop và API](desktop.txt)

- `LRN-09` xác nhận thay đổi tên hiển thị và loại Phụ huynh chỉ gửi đúng hai trường qua PATCH. F5 giữ dữ liệu vừa lưu. Email và số điện thoại chỉ đọc với giải thích xác minh. Họ tên đăng ký theo dữ liệu đã xác minh và hồ sơ người học riêng xuất hiện đúng vai trò khi điền tin.
- `LRN-24` mức 719.999 VND bị từ chối khi cần 720.000 VND. Website hiện hướng dẫn mở ví và DB giữ 0 buổi, 0 khoản giữ, 0 bút toán. Khi đủ tiền, hai lượt bấm chỉ gửi một POST. Lượt gửi lại sau khi mất phản hồi dùng cùng mã thao tác và chỉ ghi một khoản giữ đối ứng. Trước khi BIND, giao diện tách đã chấp thuận, đã giữ tiền và đang xử lý lịch, không có buổi. Sau BIND, yêu cầu có đúng bốn buổi.
- `LRN-25` cả yêu cầu chưa giữ phí và đã giữ phí hiện đúng hủy sau F5. Yêu cầu đã giữ được hoàn 720.000 VND đúng một lần khi lặp, 0 buổi phát sinh. Tab cũ thử hủy sau khi đã chốt nhận HTTP 409, F5 không còn nút hủy yêu cầu và giữ liên kết lịch. Bốn ID buổi và sổ cái giữ nguyên.
