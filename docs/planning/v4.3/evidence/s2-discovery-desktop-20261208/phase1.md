# S2 · Pha 1 · Tìm lớp học trên desktop

Run `s2-discovery-before-288781b-20261208` dùng Chromium desktop 1440×900, Website API nối fixture HTTP tổng hợp. Hai ca E03 chạy riêng trên PostgreSQL và GoTrue loopback với HERE giả lập. [Bản dựng baseline](../s2-direct-requests-20261208/build.json)

Bảy ca kiểm lọc, phân trang, trạng thái tìm kiếm, lưu theo Offering và điều hướng từ bản đồ. Baseline đạt 3 PASS và 4 FAIL có chủ đích. Cách chọn danh mục hiện gửi API trước khi người dùng bấm tìm. Lỗi 503 thiếu nút thử lại trên màn hình. Trang bản đồ chưa có bộ lọc. Khi giá Offering chưa có, thẻ kết quả hiện học phí 0. Đặc tả API §1.1 và §4.2 yêu cầu dùng bộ lọc đã áp dụng, dữ liệu phân trang và khoảng cách trả từ máy chủ. Trang bản đồ dùng các bộ lọc này với danh sách kết quả khi thiếu dữ liệu khu vực công khai. [Đặc tả](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Log baseline](baseline.txt)
