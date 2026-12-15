# Kiểm thử chéo 10 học viên × 10 gia sư và HERE Platform

Ngày 15/12/2026, giờ Việt Nam · Nhánh `rebuildallsrouce` · HEAD `9e7d360` cùng các thay đổi local chưa commit.

**Đạt trong phạm vi đã thử.** Xem [nhật ký đã lược bỏ thông tin nhạy cảm](results.json). Giờ trong mảng `matrix` là UTC ngày 14/12. Bài 10 × 10 chạy từ 05 giờ 19 phút 32 giây đến 05 giờ 23 phút 21 giây ngày 15/12, giờ Việt Nam.

## Kiểm thử chéo

Máy chạy bản build web và API, GoTrue cùng PostgreSQL tạm trên localhost. Bài thử tạo sẵn 20 danh tính độc lập đủ điều kiện. Mỗi tài khoản có một phiên Chromium riêng. Đăng nhập và lịch học chạy qua giao diện. Đăng tin, lấy danh sách, ứng tuyển, chọn và từ chối gia sư chạy qua API bằng phiên tương ứng. Có kiểm tra lại dữ liệu trong PostgreSQL.

| Phép thử | Kết quả quan sát |
| --- | --- |
| Đăng nhập qua trình duyệt | 20/20 thành công, mỗi đợt 5 tài khoản |
| Đăng tin và tìm lớp | 10 học viên đăng 10 lớp trực tuyến. Mỗi gia sư thấy đủ cả 10 lớp. |
| Ứng tuyển | 100/100 lượt trả HTTP 201. Gửi lại 10 yêu cầu vẫn chỉ có 100 đơn riêng biệt. |
| Phân quyền | 90 lượt đọc danh sách ứng viên của học viên khác và 20 lượt đọc yêu cầu ngoài lớp đều nhận HTTP 404. Cả 20 lượt đọc của thành viên đúng lớp nhận HTTP 200. |
| Chọn gia sư | Mỗi học viên từ chối một đơn và chọn một gia sư. 10 lớp được ghép với 10 gia sư khác nhau. |
| Lịch | 40 buổi khác nhau, 4 buổi mỗi lớp, mỗi buổi 45 phút, cách nhau 7 ngày. Mở sự kiện trên lịch của cả hai phía và kiểm tra 80/80 liên kết trỏ đúng mã buổi. |
| Học phí giả lập | Mỗi lớp giữ 720.000 đồng, chia 4 khoản 180.000 đồng. Đối soát 10 bút toán giữ tiền có tổng ghi nợ và ghi có bằng nhau. |
| Trình duyệt | Không ghi nhận lỗi JavaScript chưa xử lý ở các trang đăng nhập và lịch được theo dõi. |

## HERE thật

Bài kiểm tra dịch vụ riêng gọi geocoding cho địa điểm công cộng và nhận HTTP 200, một kết quả loại số nhà với điểm 0,99. Ba lượt Matrix trả HTTP 200. Hai hướng có độ dài 1,688 km và 1,533 km. Lặp truy vấn trúng bộ nhớ đệm.

Bài tích hợp dùng một cặp thử riêng và hai tọa độ công cộng cố định. Từ giao diện, gia sư tìm lớp và học viên tìm gia sư tại nhà trong bán kính 10 km. Cả hai API trả HTTP 200 và cùng quãng đường 1,621 km, 7 phút. Trong lượt tích hợp đạt, HERE trả 1.621 m và 374 giây qua một yêu cầu Matrix dùng chung. Thẻ lớp hiển thị “1,6 km · khoảng 7 phút”. Màn hình tìm gia sư hiển thị 1,6 km. Hai phản hồi tìm kiếm không chứa chuỗi địa chỉ và tọa độ chính xác dùng thử.

Node 24 trên máy này cần thêm kho chứng chỉ hệ thống khi gọi HERE. Với kết nối HTTPS nội bộ trong môi trường thử, chỉ bật kho hệ thống vẫn gặp `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Script dùng thêm chứng chỉ Norton đã đối chiếu dấu vân tay theo `tools/local/preview-desktop.ps1`. Vẫn xác minh TLS. Các biến môi trường chỉ áp dụng trong lúc chạy. Preview mặc định không nạp tệp môi trường của API.

## Phạm vi

Không ghi dữ liệu lên Supabase Staging, không chuyển tiền thật. Tài khoản thử đã được dọn cùng cơ sở dữ liệu tạm. Bài này không đo tải đồng thời, không chạy 20 lượt đăng ký qua OTP và không xác nhận các luồng tải tệp, hoàn thành buổi, đánh giá hoặc thanh toán thật. Bài HERE chỉ kiểm chứng các chức năng nêu trên.

## Chạy lại trên máy này

Dùng PowerShell 7.4 trở lên tại thư mục gốc dự án, giữ bản build API, web và các công cụ thử local sẵn có. [Script chạy lại](replay/run.ps1) mặc định chỉ kiểm tra cú pháp và khởi động môi trường. Chế độ Cross chạy lại 10 × 10 trong khoảng 4 phút. Chế độ Here đọc riêng khóa HERE từ `apps/api/.env` để chạy lại tìm kiếm hai phía và có thể tiêu hạn mức Matrix. Phép đo geocoding độc lập được ghi trong `results.json`.

```powershell
$qa = './docs/planning/v4.3/evidence/desktop-cross-20261215/replay/run.ps1'
pwsh -NoProfile -File $qa -Mode Check
pwsh -NoProfile -File $qa -Mode Cross
# Chỉ chạy riêng khi cần kiểm tra dịch vụ HERE thật
pwsh -NoProfile -File $qa -Mode Here
```

Số liệu lấy từ lượt thử ban đầu. Bản lưu dùng đường dẫn tương đối theo vị trí mới và gọi trực tiếp bộ ca thử đã chạy. Sau khi lưu, chế độ Check đã khởi động thành công API, cơ sở dữ liệu tạm và Chromium.
