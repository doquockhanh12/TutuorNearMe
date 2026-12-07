# S1 V4.3 · khóa đề phương thức Google và Facebook theo vai trò

Bản dựng `35d2e64-web-3d47ce8ccd81da22-api-56e694f41970f0d0` dùng HTTP, DB đã chạy migration trong loopback và fixture OAuth tổng hợp.

- Google mở đúng Tutor khi Learner chưa có grant. Cùng UID và phiên Tutor, yêu cầu chuyển sang Learner vẫn bị từ chối khi Learner thiếu grant Google. Learner xác thực bằng email, liên kết G1 rồi xác minh hai vai trò đều chọn được. Thử liên kết subject của UID khác giữ nguyên quyền hai UID. [HTTP bản nền](http-before.txt)
- Google với email trùng liên hệ phụ của UID khác mở onboarding cho UID mới. Google đã gắn với email chính chưa cấp quyền vào vai trò hiện có khi người dùng chưa chủ động liên kết. [HTTP bản nền](http-before.txt)
- Với Facebook F1 đã gắn, DB từ chối F2 cho cùng UID theo ràng buộc singleton. Qua callback thử nghiệm, phiên Learner không có grant F2, và grant F1 còn hiệu lực của Tutor được giữ. [HTTP bản nền](http-before.txt)

Ở lượt Google trước đó, hai phép kiểm đạt rồi hook dọn PostgreSQL vượt 20 giây. Giới hạn hook dành cho shutdown tăng lên 45 giây khi chạy lại. Thời hạn kiểm từng yêu cầu nghiệp vụ giữ nguyên. [Lượt dọn DB chạm giới hạn](teardown-before.txt)
