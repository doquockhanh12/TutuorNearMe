# S2 · Bổ sung khóa fixture báo cáo Offering

Fixture lấy CSRF ngay trước mỗi nhóm API có thao tác ghi của từng tác nhân. Các lần gửi song song vẫn dùng cùng phiên, token và operationId. Một lượt trên bản dựng mới nhận 403 ở Learner thứ hai khi fixture dùng CSRF lấy từ bước mở phiên. Lượt kiểm lại với fixture đã sửa đạt 3/3. Lượt baseline `s2-offering-report-before-9078fc2-csrf-20261208` giữ đúng 2 PASS, 1 FAIL vì thiếu nút báo cáo. Kỳ vọng nghiệp vụ và các ca bắt buộc giữ nguyên. [Kết quả baseline](baseline-csrf.txt)
