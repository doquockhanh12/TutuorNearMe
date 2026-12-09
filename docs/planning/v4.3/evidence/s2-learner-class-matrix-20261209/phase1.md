# S2 · Pha 1 · Lớp, buổi học và thời khóa biểu Học viên

Chromium desktop 1440×900 kiểm dữ liệu API, PostgreSQL và GoTrue cô lập, cùng một bản Website DEMO riêng. Baseline Website API dùng `23bc7cf` cùng bản Nest `1d2ebf8`. Ca native dùng dữ liệu lớp đã hoàn tất ở trạng thái `closed` để bao phủ dữ liệu lịch sử. [Bản dựng API/Website](../s2-offer-flow-20261209/build.json) · [Ma trận desktop](desktop-baseline.txt) · [Native](native-baseline.txt)

- `LRN-27` đạt khi dữ liệu class có liên kết đúng. Lớp tuyển chưa có Gia sư và buổi giả. Service đọc lớp và ca native cùng tái hiện lỗi lớp `closed` của chính chủ mất liên kết đến yêu cầu đã được chấp nhận và các buổi đã chốt. Cùng phép đọc kiểm tin mở, bản ghi có liên kết chéo và vai trò Gia sư.
- `LRN-28` lịch API theo trạng thái hỗn hợp giữ thứ tự, số buổi và điều hướng. Khi hai trang phản hồi chung một ID, chi tiết sinh sáu mốc từ năm buổi. Ca khóa yêu cầu mỗi ID chỉ chiếm một mốc, giữ thứ tự và tổng tiến độ.
- `LRN-38` desktop DEMO kiểm toàn bộ lớp và buổi, gồm hoàn tất, đánh giá và tách báo vắng khỏi kháng cáo. Chế độ API kiểm phần đọc báo cáo buổi và đánh giá bằng fixture đúng phiên cùng điều hướng kháng cáo độc lập. Ca native ở trên kiểm quan hệ thật giữa lớp, yêu cầu và buổi đã chốt.
