# TUT-17 · Pha 1 · Tải lại trang khi đang xóa chứng chỉ đã xác minh

Ca Chromium 1440×900 dùng hồ sơ Gia sư và chứng chỉ tổng hợp đã xác minh. Lần hủy không gửi DELETE. Lần gửi đầu mất phản hồi, lần thử lại dùng cùng `operationId`. Ca tải lại toàn bộ trang rồi yêu cầu danh sách đọc từ API, giữ đúng một hàng chờ xóa và ẩn nút Xem, Xóa.

Baseline Web `3bb6e3f` đạt 1/1 vì đã phục hồi trạng thái này từ API sau tải lại. Fixture trước đó trả sai dạng ở API danh mục cấp học và không đi đến kiểm tra nghiệp vụ. Lượt baseline chuẩn dùng mảng danh mục đúng hợp đồng. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Baseline desktop](baseline-desktop.txt)
