# S2 · Pha 3 · Phạm vi Gia sư và xác nhận đăng tin

Chromium chạy bản Web ở chế độ API. Bộ desktop đạt 20/20, hồi quy S0 tĩnh và transport đạt 10/10, hồi quy S0 desktop đạt 5/5. [Bản dựng](build.json) · [Desktop](desktop.txt) · [S0 tĩnh và transport](s0.txt) · [S0 desktop](desktop-s0.txt)

- `TUT-03` đạt cả bốn trạng thái bằng dữ liệu tổng hợp. Trạng thái chưa xác minh và chờ duyệt giữ cổng kích hoạt. Tài khoản đã xác minh kích hoạt và đăng nhập lại trước khi được cấp quyền. Gia sư bị giới hạn vào được hỗ trợ và khiếu nại trong quyền hiện có, với 0 lượt đọc nghiệp vụ ngoài quyền. Trạng thái xác minh do fixture API trả về.
- `LRN-14` đạt cả hai ca. Lịch xác nhận đủ bảy ngày, giờ 05:00 chỉ hiển thị, trục giờ ghim khi cuộn ngang. Cả hai hình thức đều hiển thị mục tiêu, lịch, học phí, thời lượng và thông tin người học đúng với lượt gửi API.
- `LRN-39` đạt ở chế độ sáng và tối. Các mẫu 1440×900 và 720×450 tương đương reflow desktop 200% ghi nhận 0 vị trí tràn hoặc cắt chữ. Ca kiểm focus bàn phím, trạng thái có chữ và biểu tượng, lỗi tiếng Việt theo thao tác và kiểm tra nhãn nội bộ.
