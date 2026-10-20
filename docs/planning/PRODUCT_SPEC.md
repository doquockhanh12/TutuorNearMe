# TutorNearMe — định vị sản phẩm

TutorNearMe kết nối Learner (bao gồm phụ huynh cùng role `learner`) với Tutor và có khu vực Admin. Các giao diện tại `apps/web`, backend NestJS tại `apps/api`; một số màn hình còn demo.

**Nghiệp vụ chuẩn:** [Bản đặc tả API — Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Tài liệu này chỉ mô tả sản phẩm, không giao nhiệm vụ và không có quyền ghi đè quyết định mới của người dùng.

- Learner: tìm Offering, xem hồ sơ Tutor, đăng Class Post, gửi yêu cầu, quản lý lịch Lesson, học phí/ví, đánh giá và tin nhắn.
- Tutor: quản lý hồ sơ/Offering độc lập, tìm lớp và nhận lớp, lịch đã xác nhận, check-in/out, thu nhập và danh hiệu.
- Admin: quản lý tài khoản, lớp, kiểm duyệt, báo cáo, kháng cáo, tranh chấp và audit.
- Không dùng lịch rảnh chung của Tutor để chi phối nhiều Offering. Chỉ Lesson xác nhận mới chiếm lịch. Ký quỹ, bảo mật và xác minh thực tế nằm ở backend.
- KYC/CCCD là phạm vi độc lập, không triển khai nếu người dùng không yêu cầu. Không suy trạng thái API thật từ mock UI.

Đối chiếu mã nguồn, dữ liệu và môi trường trước khi kết luận đã triển khai.
