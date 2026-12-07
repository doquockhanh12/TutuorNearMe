# Baseline SSE theo phiên nghiệp vụ

Lượt E01 nối API thật đi qua đăng ký, OTP stub, kích hoạt và đăng nhập lại. Khi mở dashboard, trình duyệt dùng EventSource gốc cho SSE. Guard của Nest yêu cầu cặp header `X-Account-Id` và `X-Account-Context`, nên kết nối gốc không qua được. Fixture desktop trước đó chưa ép hai header này. Ca đã khóa nay trả 401 nếu thiếu cặp header và tiếp tục kiểm badge, kết nối lại, đánh dấu đã đọc.

Giữ kiểm tra context ở backend. Frontend gửi cặp header từ snapshot của phiên qua HTTP cùng origin và đọc dữ liệu SSE. Đổi phiên đóng stream của snapshot cũ.
