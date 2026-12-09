# S2 · Pha 1 bổ sung · Báo vắng desktop

Lượt baseline `s2-absence-native-baseline-20261209` chạy trên [cặp bản dựng theo dõi yêu cầu](../s2-direct-tracking-20261209/build.json) với hai tài khoản tổng hợp, PostgreSQL và GoTrue cô lập. API đã xác nhận giữ phí và ghi đúng bốn buổi. Ca đỏ dừng tại kiểm tra vùng Báo vắng của buổi cuối, vì màn hình baseline thiếu hành động đó. [Kết quả baseline](absence-native-baseline.txt)

Spec kiểm lần gửi đến đúng ID buổi, HTTP 201, ý định `other` và một báo vắng của Học viên còn đọc được từ API sau khi tải lại trang. Buổi được chọn phải còn trong tương lai theo đồng hồ hệ thống của profile cô lập. Các ca giới hạn thời gian xác nhận và kháng cáo dùng đồng hồ cố định trong bộ browser đã khóa trước đó.
