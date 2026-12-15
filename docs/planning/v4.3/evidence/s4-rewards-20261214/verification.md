# Xét thưởng và tra cứu chu kỳ

Trên môi trường cục bộ cô lập, trình duyệt gia sư mở chu kỳ đã chốt. Trang quản trị tài chính tải danh sách, chi tiết từng gia sư và gửi quyết định với dữ liệu lớp thật trong bộ thử. Đã đối chiếu phân quyền, dữ liệu trả về và việc tải lại sau quyết định.

Các tình huống gồm phiên không hợp lệ, sai vai trò, yêu cầu thiếu CSRF, tham số sai, truy cập chu kỳ ngoài phạm vi, chống gửi lặp và thao tác đồng thời. Tách chu kỳ mở để xét duyệt khỏi chu kỳ đã hạch toán. Kiểm tra giới hạn 40 triệu đồng, đối soát tổng và loại trừ phần phí chưa hạch toán. Dữ liệu lịch sử được dựng bằng đồng hồ mô phỏng. Không dùng số liệu này làm kết quả đo tốc độ trên môi trường triển khai.

Phạm vi nghiệm thu gồm bốn API xét thưởng. Các kịch bản đọc số dư Quỹ độc lập cần bằng chứng riêng.

## Bằng chứng

- [rewards-04.tap](rewards-04.tap) · 18/18 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
