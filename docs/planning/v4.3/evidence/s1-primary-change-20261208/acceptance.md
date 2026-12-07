# Nghiệm thu S1 · cập nhật thông tin đăng nhập chính

Bản dựng `649c138-web-3d47ce8ccd81da22-api-63d0399b5cf4a5ed` dùng Chromium desktop và PostgreSQL loopback với dữ liệu tổng hợp. SHA-256 Website là `3d47ce8ccd81da22519c4d5e84c472fea0e547dd8daa956d6d2f2a002421ed00`. SHA-256 API là `63d0399b5cf4a5ede619bcabdf551dfb9e04ea3ba5a9313f024da54d529cbded`.

- `API-209` kiểm bắt đầu đổi email chính ở đúng ngữ cảnh, từ chối DTO và nonce sai, và chỉ mở một flow khi gửi đồng thời cùng mã thao tác. Tài khoản chỉ còn một phương thức liên quan được yêu cầu chấp thuận riêng trước khi phát thử thách. [HTTP](http-after.txt)
- `API-210` kiểm thiếu nonce, sai DTO và proof chưa sẵn sàng. Sau hai chấp thuận, confirm callback ghi email bằng proof được cấp cho flow. Gửi đồng thời hoặc gửi lại chỉ xác minh với gateway một lần. Hai phiên email cũ bị thu hồi, và một UID khác vẫn giữ phiên. [HTTP](http-after.txt)
- Website phục hồi bước chờ sau reload, hiển thị vai trò còn cần xác nhận và quét lại dữ liệu từ API sau khi xác minh. Mã trạng thái nội bộ không xuất hiện. Số điện thoại mới hiển thị ngay sau phản hồi xác nhận và sau lần tải lại trang. [Website](website-after.txt)

`API-208` giữ `false` vì ca chấp thuận có phiên hợp lệ của UID khác và proof của flow đã ràng buộc trình duyệt hiện nhận 401. Điểm kiểm quyền với tài nguyên đích yêu cầu 403 hoặc 404. [Tiêu chí phạm vi](../../auth-context-errata.md)

HTTP đạt 21/21 trên toàn bộ METHOD. Website, LGC-06 và hồi quy S0 đạt 23/23. [HTTP](http-after.txt) · [Website](website-after.txt)
