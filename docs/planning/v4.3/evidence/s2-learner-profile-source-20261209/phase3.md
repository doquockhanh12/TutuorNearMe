# S2 · Pha 3 · Nguồn dữ liệu Học viên ở chế độ API

Hai ca `LRN-26` và hồi quy Website đạt 17/17 trên Chromium desktop 1440×900. Hồi quy transport và tĩnh S0 đạt 10/10. [Bản dựng](build.json) · [Desktop](desktop.txt) · [S0](s0.txt)

- Tìm kiếm dùng đúng tài khoản, chuỗi lọc và phân trang, hiển thị kết quả và Offering theo ID nguồn. Tìm kiếm trả rỗng và lỗi nguồn 503 có phản hồi riêng. Màn hình tìm kiếm và hồ sơ không gọi thêm tài nguyên lớp, yêu cầu, buổi hoặc ví.
- Hồ sơ hiển thị thông tin nguồn API và form gửi yêu cầu dùng đúng chế độ. Khi Offering lỗi 503, màn hình giữ mã lần gọi từ nguồn, ẩn dữ liệu cũ và form. Lớp và dashboard rỗng giữ đúng phạm vi, kể cả khi trình duyệt có sẵn dữ liệu DEMO.
