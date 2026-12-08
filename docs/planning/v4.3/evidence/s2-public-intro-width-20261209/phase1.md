# PUB-05 · Pha 1 · Chiều rộng trang trong đoạn mở đầu

Ca Firefox 155 dùng mốc `introAt=7900` của bản dựng để kiểm chiều rộng tài liệu khi khung nội dung được phóng to. Sau khi cuộn thử, ca xác nhận vị trí ngang và tiêu điểm bàn phím trở về đúng trạng thái. Ca kiểm lại chiều rộng sau khi bấm Bỏ qua.

Baseline Web lấy từ `3bb6e3f8ac1dedc775ed6c0e975a42b8fefe2e46` với riêng thuộc tính `inert={introActive}` trong khung nội dung. Bản dựng 403 tệp có SHA-256 `1c15117f6056a28b3411cae7bd30b5371a827937fd312b9b3e68436e071e548a`.

Ca đỏ đúng lỗi ở cả sáu tổ hợp của `/`, `/learner` và `/tutor`. Ở khung 1024×900, tài liệu cuộn ngang được 5 px. Ở 1440×900, tài liệu cuộn ngang được 7 px. Sau khi Bỏ qua, cả sáu trang khôi phục chiều rộng bình thường. [Log baseline](baseline-firefox.txt)
