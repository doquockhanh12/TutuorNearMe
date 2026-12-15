# Kiểm tra giao diện và kết nối với ví

Chạy tuần tự bộ kiểm tra web đã chọn gồm bộ điều hợp, hành vi khi máy chủ lỗi, kiểm tra nội dung và trình duyệt với các phản hồi mẫu. Bộ này gồm hai tình huống kiểm tra hiển thị kháng cáo và năm tình huống nhận biết nguồn yêu cầu học. Lần trước có một lỗi hết thời gian khi nhiều trình duyệt đồng thời tải trang Super Admin.

Nhóm ví dùng cấu hình cục bộ với OTP và thanh toán mô phỏng. Kiểm tra số dư, các nút nạp và rút, lịch sử, quyền xem, phân trang, phản hồi lỗi, gửi lại và kết quả giao dịch. Kết quả nhóm này được tách khỏi các bài kiểm tra dùng phản hồi mẫu.

Bộ kiểm tra v4 về mã hóa đầu ra đang có trường hợp dùng đường dẫn chi tiết kháng cáo quản trị viên chưa được máy chủ hỗ trợ. Ca này nằm ngoài các nhóm dưới đây.

## Bằng chứng

- [b8-web-final.tap](b8-web-final.tap) · 250/250 ca đạt
- [b8-wallet.tap](b8-wallet.tap) · 31/31 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
