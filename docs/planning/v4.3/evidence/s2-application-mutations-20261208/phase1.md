# S2 · Pha 1 · Nộp, rút, từ chối và chọn ứng viên

Run `s2-application-mutations-before-a815429-20261208` dùng Website `e6eccc7`, Nest `cb088c8`, Chromium desktop 1440×900 và GoTrue/PostgreSQL cô lập. Tin tổng hợp có bốn buổi 45 phút, học phí mỗi buổi 180.000 VND. Test ghi một khoản 1.440.000 VND vào ví thử bằng ledger simulator. Tạm dừng worker để đọc trạng thái trước BIND, sau đó khởi động lại chính worker đang dùng. [Bản dựng baseline](../s2-application-reads-20261208/build.json)

Kết quả 10/12 PASS, 2 FAIL, 0 SKIP. API đã xác nhận nộp lặp chỉ tạo một đơn, rút và từ chối không ghi trùng, thiếu tiền giữ nguyên hồ sơ và ledger, hai lần chọn đồng thời chỉ tạo một request cùng một hold 720.000 VND. Trước BIND chưa có Lesson. Sau BIND có đủ bốn Lesson.

Hai ca đỏ thuộc Website. Bảng tin hiện lại nút ứng tuyển sau khi Tutor đã nộp đơn. Chi tiết lớp thiếu trạng thái của ứng viên đã bị từ chối dù hộp thoại so sánh hiển thị đúng.

Các lượt chuẩn bị fixture trước đó gặp kiểm duyệt khi đăng dồn nhiều tin và giới hạn tần suất lấy CSRF. Bộ khóa đề giữ ca kiểm duyệt chạy khi tạo tin, đặt các lịch sử tổng hợp trước cửa sổ kiểm duyệt kế tiếp và lấy CSRF một lần theo mỗi phiên. Ba tài khoản dùng tiền thử phải có tên trong danh sách ví thử mới đi tới được kiểm tra số dư và giữ tiền. [Log baseline](baseline.txt)
