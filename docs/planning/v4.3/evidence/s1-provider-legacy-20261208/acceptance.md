# S1 V4.3 · nghiệm thu grant OAuth theo vai trò

Bản dựng `35d2e64-web-3d47ce8ccd81da22-api-56e694f41970f0d0` với PostgreSQL loopback, fixture OAuth/SMS và Chromium desktop. `b9fcc26` chỉ thêm đặc tả thực thi và giữ nguyên source ứng dụng của bản dựng.

- `AV-12/13/14/27/28/31` xác nhận Google G1 chỉ mở role đã cấp quyền, không chuyển được sang role cùng UID chưa cấp, không gắn subject của UID khác. Learner chỉ dùng được G1 sau khi chính role đó liên kết.
- `AV-29/30` phân biệt email Google trùng liên hệ phụ với liên kết do nhà cung cấp thực hiện khi trùng email chính. Trường hợp đầu tạo flow onboarding cho UID độc lập. Trường hợp sau không phát sinh quyền vào role đã có.
- `AV-36` xác nhận ràng buộc của PostgreSQL từ chối Facebook F2 trên UID đã có F1. Callback giữ nguyên quyền F1 và không cấp F2.

Ba ca HTTP của nhóm đều đạt và được chạy lại trong suite rộng. Hai lỗi ngoài nhóm ở các ca gỡ phương thức mật khẩu và cấp grant thủ công đang được chạy lại riêng. Lượt desktop độc lập đủ 3/3 ca kiểm CTA Google/Facebook và luồng khôi phục. [HTTP tập trung](http-before.txt) · [HTTP chạy lại](http-recheck.txt) · [Desktop](web-desktop.txt)
