# Học phí trong thời gian khiếu nại

Kiểm tra trên trình duyệt với API và sổ cái cục bộ. Dùng lớp đặt trực tiếp và điều chỉnh thời điểm thử nghiệm trong môi trường cô lập để mở cửa sổ gửi kháng cáo. Không gửi tiền qua nhà cung cấp thật.

- Từ danh sách yêu cầu, học viên mở lớp và gửi tranh chấp cho buổi đầu tiên.
- Quản trị viên thụ lý và chọn hoàn học phí. Kiểm tra trực tiếp bốn khoản giữ học phí trong cơ sở dữ liệu trước khi mở vụ, sau khi công bố quyết định và sau khi chỉ học viên đồng ý. Ở cả ba thời điểm, tổng tiền bằng học phí lớp, trạng thái cả bốn khoản là đang giữ và chưa có giao dịch quyết toán cuối.
- Gia sư đồng ý. Trang học viên tải lại cho thấy trạng thái đóng theo đồng thuận, đủ hai vai trò và không còn nút xác nhận. Nhật ký mạng không ghi nhận lỗi.

Kịch bản này kết thúc ở bước xác nhận của hai bên. Quyết toán lúc hết hạn và yêu cầu xem xét lại là các nhánh riêng.

[Phản hồi HTTP, thời lượng và mã băm bản dựng](observations.json)
