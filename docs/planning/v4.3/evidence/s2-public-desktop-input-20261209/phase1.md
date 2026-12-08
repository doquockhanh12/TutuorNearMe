# S2 · Pha 1 · Bàn phím và intro trên các trang công khai

Chromium kiểm trang chủ, hai cổng vai trò, trợ giúp và chính sách ở 1024×900 và 1440×900 với hai chủ đề. Kiểm 200% trên các trang dài và mất nguồn intro ở cả ba trang có intro. Bộ kiểm khi nội dung đã ổn định và kiểm lỗi nguồn đạt 8/8. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Baseline công khai](public-baseline.txt)

Ca riêng tại mốc 7900 ms phát hiện 12 lượt Tab đưa tiêu điểm vào liên kết phía sau lớp intro còn che phủ. Lỗi xuất hiện trên cả ba trang và hai độ rộng desktop. Ca khóa đường Tab trước khi bỏ qua và kiểm tiêu điểm trở lại trang khi intro đã đóng. [Baseline tiêu điểm](focus-baseline.txt)
