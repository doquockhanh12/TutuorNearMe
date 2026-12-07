# S1 V4.3 · khóa ca lịch sử vi phạm, chọn vai trò và đăng ký theo phương thức

S1/API-069 đối chiếu cảnh cáo và hạn chế theo từng vai trò của một UID. API §4.12.5 yêu cầu phiên giới hạn đọc được lý do và lịch sử vi phạm. Website bản nền mở trang kháng cáo nhưng thiếu phần lịch sử và không đọc API tương ứng. Ca Chromium thất bại tại nội dung lịch sử, trước khi đến nhánh HTTP 500. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Bản nền Website](history-before.txt)

Hai ca đã có trên bản nền dùng vai trò theo thứ tự trong luồng và trả muộn phản hồi Learner sau khi danh sách Tutor đã hiển thị. Chạy lại DV-30 sau khi fixture bắt đúng chuỗi truy vấn của danh sách. [Vai trò](roles-before.txt) · [Đổi vai trò](history-before.txt)

Bộ đăng ký bổ sung ca email và Google bằng nhà cung cấp nội bộ của test. Luồng đọc lại qua trình duyệt cần giữ bước OTP và chỉ cấp một grant khi kích hoạt. Lượt tải đồng thời quá thời hạn chuẩn bị DB ở một số ca. Tăng thời hạn khởi tạo bộ test, giữ các assertion về dữ liệu và quyền. Chỉ dùng những ca thực thi thành công để cập nhật checklist. [HTTP](db-setup-before.txt) · [E01](onboarding-before.txt)
