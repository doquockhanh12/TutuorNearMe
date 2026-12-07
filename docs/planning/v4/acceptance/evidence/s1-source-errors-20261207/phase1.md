# S1 · Lỗi nguồn định danh và thông báo

Chạy ca `T-API-083-WEB-LIVE` và biến thể 500 của `T-API-151-WEB-LIVE` trên bản dựng `s1-web-93ab9349be918e3a-api-4235eb2711ae63e7`, với phản hồi chèn lỗi ở loopback và dữ liệu tổng hợp. Chạy lại các biến thể thành công trên bản dựng triển khai.

- `T-API-083-WEB-LIVE` RED. GET trạng thái eKYC trả HTTP 500 làm người dùng đang có phiên bị đưa về đăng nhập. Ca kiểm yêu cầu hiển thị lỗi nguồn và mã yêu cầu tại hồ sơ hoặc ví đang mở.
- `T-API-151-WEB-LIVE` RED. Khi SSE trả HTTP 500, chuông vẫn đọc được thông báo đã ghi nhưng chưa hiển thị lỗi nguồn SSE và mã yêu cầu. Ca kiểm yêu cầu hiển thị lỗi và giữ danh sách thông báo từ API.
- Fixture bảng tổng quan Admin trả đủ `counts` và `months`. Lượt chạy đầu với Admin dùng fixture chung thiếu hai trường này, nên AdminShell bị gỡ trước khi bấm chuông.

[Trích log baseline](phase1.log.txt)
