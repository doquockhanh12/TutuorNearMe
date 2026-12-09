# Nghiệm thu S3 V4.3 trên desktop

Website chạy ở chế độ API trên loopback, dùng GoTrue và PostgreSQL cô lập với dữ liệu tổng hợp. HERE và Storage dùng fixture cho các ca được ghi rõ. Không có giao dịch tiền thật. Định danh bản dựng ghép SHA-256 của API dist, Web dist và migration SQL. [Định danh bản dựng](build.json)

## Chạy lại E03

- Bốn ca V4.3 kiểm người dùng lọc Offering, consent và ký quỹ, biên thời gian và hủy, rồi đối chiếu lớp và Ví trên cả hai lịch. Bộ chính đạt 5/5, gồm một ca hồi quy bookmark. Bộ Offering bổ sung đạt 1/1 và kiểm lưu lớp đã giữ tiền khi Offering chuyển trạng thái. [E03 desktop](e03.txt) · [Hồi quy Offering](e03-offering.txt)

## Lịch và học phí

- API-087/088 kiểm từng ID, thời gian và trạng thái cho cả hai thành viên đối chiếu với PostgreSQL. Ca danh sách kiểm biên page/limit, hai cách sắp, tổ hợp trạng thái, khoảng thời gian, mã quan hệ, tìm kiếm và quyền xem thống kê. Query sai trả 400, khách trả 401, Tutor ngoài lớp không lấy được lịch hoặc chi tiết. Website mở đúng buổi từ lịch. Hai ca lỗi nguồn 503 giữ mã yêu cầu và bảo đảm lịch lỗi không vẽ ô từ dữ liệu Demo. [Kiểm tham số và phạm vi](calendar-and-storage.txt)
- DV-07 tập trung vào lần trùng lịch thứ tư của Học viên khi Tutor thứ hai không có cam kết. Worker từ chối toàn bộ ứng viên, không tạo Lesson, slot hoặc allocation từng phần. Lịch đã chốt giữ nguyên, khoản giữ 720.000 VND được hoàn đúng một lần. Fixture dịch lịch của lớp đã ghép trong DB thử nghiệm để có đúng một lần trùng. [Kiểm API và trình duyệt](native.txt)
- DV-08 kiểm tuyến tại nhà với khoảng hở 600 giây. Provider tổng hợp trả 601 giây làm tổ hợp không khả thi. Đúng 600 giây và 599 giây vẫn khả thi. Bốn buổi đã chốt trong đầu vào của bộ ghép vẫn nguyên. Ca này chạy RoutingService và bộ ghép thực, ở mức dịch vụ. [Kiểm API và trình duyệt](native.txt)
- DV-09/10 kiểm lỗi sau thao tác ghi cuối của BIND trong một giao dịch thực. Lần lỗi giữ khoản reserve và không để lại Lesson, slot hay allocation. Lần chạy lại ghi đủ một bộ. Gửi lại operation sau BIND trả receipt cũ và không giữ tiền lần hai. [Kiểm API và trình duyệt](native.txt)
- DV-11 chạy worker hết hạn trước mốc 1 ms và tại mốc đã lưu. Sau mốc, lần chạy đầu kết thúc Request, hoàn đủ VND bằng đúng một bút toán kép, vẫn có 0 Lesson. Lần chạy tiếp không phát sinh thêm. Đồng hồ nghiệp vụ được cố định trong ba hàm expiry ở DB dùng một lần. [Kiểm API và trình duyệt](native.txt)

## Bài tập và cách ly dữ liệu giữa buổi

- Kiểm Storage trước hạn, đúng hạn và sau hạn trong PostgreSQL thử nghiệm. DV-12 dùng thời điểm commit trước hạn và thời điểm xác nhận xử lý sau hạn. DV-14 chỉ thu hồi object thay mới quá hạn, giữ nguyên bản cũ. DV-15 gửi lại cùng operation sau khi qua hạn, vẫn giữ `submittedAt` của lần ghi Storage đầu tiên và chỉ có một submission. DV-16 xác nhận object có ID, phiên bản và kích thước nhưng thiếu thời điểm ghi sẽ bị từ chối, không tạo bài nộp hợp lệ và không đổi phiên bản đã chấp nhận trước đó. [Vòng đời bài tập](homework-lifecycle.txt)
- DV-13 dùng Storage fixture trả thời điểm ghi trùng cutoff. HTTP trả 409, không tạo lượt nộp, cleanup chỉ xóa object bị từ chối và giữ đề bài gốc. Fixture đưa lease qua mốc thử lại để xác minh cleanup ngay. DV-17 quan sát hai giao dịch PostgreSQL thực sự chờ khóa, kiểm hai thứ tự commit và nội dung của đúng revision thắng. Sau khi Tutor yêu cầu tải, revision đã khóa không thể thay hoặc xóa. [Biên Storage và giao dịch](calendar-and-storage.txt)
- DV-18 kiểm điểm 0 qua tải lại riêng của cả hai vai trò. Ghi chú của Tutor và link phòng học dùng dữ liệu đúng buổi qua API. Tài khoản ngoài phạm vi bị từ chối đọc hoặc ghi. [Kiểm API và trình duyệt](native.txt)
- Ca ghi chú chuyển buổi tái hiện revision 8 của buổi trước ghi đè revision 12 của buổi đang mở. Sau bản sửa, buổi thứ hai gửi revision 12 và nhận revision 13 độc lập. Đây là bằng chứng cho nhánh phản hồi lưu muộn của LES-26. [Baseline đỏ](../s3-baseline-20261209/lesson-switch-red.txt) · [Hồi quy desktop và S0](desktop-regression.txt)

## Báo cáo và xác nhận buổi học

- API-253 thực hiện từ form Tutor cùng ảnh PNG và Storage loopback. Hai yêu cầu đầu gửi đồng thời cùng operation nhận một kết quả và chỉ ghi một báo cáo. Học viên đúng lớp thấy báo cáo sau F5 và xác nhận. Thử thiếu phiên, sai vai trò, sai lớp, thiếu CSRF, sai DTO, trùng operation khác nội dung và gửi ở trạng thái đã nộp. UI báo dữ liệu không hợp lệ bằng tiếng Việt. [Gửi báo cáo](completion-submit.txt)
- API-252 thực hiện từ form Học viên ở 1 ms trước hạn, thử cùng mốc và sau hạn. Hai yêu cầu đầu gửi đồng thời cùng operation nhận một kết quả. PostgreSQL lưu một kết quả có đủ hai câu trả lời và giữ cả bốn khoản học phí. Kiểm quyền, CSRF, DTO, replay và tải lại trên desktop. Fixture cố định đồng hồ duy nhất trong hàm xác nhận ở DB dùng một lần. [Xác nhận buổi học](completion-review.txt)

SHA-256 của V4.3 và V4.2 đạt. Các kiểm tra S0 chịu ảnh hưởng và LGC-06 đạt trên source triển khai này. [Khóa baseline](artifacts.txt) · [Hồi quy desktop và S0](desktop-regression.txt)
