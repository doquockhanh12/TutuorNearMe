# S1 V4.3 · Nghiệm thu giới hạn vai trò và thông báo riêng tư

Desktop Chromium với Website và API bản `17f12c7-web-9841dec2162f9d43-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`, DB PostgreSQL và OAuth test cục bộ. E02 6/6, NOTICE HTTP 12/12.

- `AV-15` phiên Tutor trước khi hạn chế bị thu hồi. Phiên Tutor mới chỉ có quyền giới hạn. Learner cùng UID giữ truy cập nghiệp vụ và dữ liệu riêng. Sau khi dỡ hạn chế, hai phiên Tutor cũ không thể dùng lại để mở nghiệp vụ.
- `CORE-04` SSE gửi ready/changed không mang dữ liệu, từ chối tài khoản limited và buộc tải lại theo account đã chọn. Kiểm mất mạng, reconnect, đổi vai trò, đăng xuất và loại phản hồi từ ngữ cảnh cũ trên E02. API chỉ trả dữ liệu của account, lọc unread/read, giữ thứ tự, phân trang và giữ nguyên mốc đã đọc nếu yêu cầu lặp lại. Ca Admin kiểm luôn bản ghi trong PostgreSQL.

[E02](e02-acceptance.txt) · [NOTICE HTTP](notice-http.txt)
