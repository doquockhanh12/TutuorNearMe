# TutorNearMe — giới hạn còn cần kiểm chứng / phụ thuộc ngoài đặc tả

**Nguồn nghiệp vụ:** [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Không tái mở các quyết định đã chốt: Offering có lịch riêng (không có lịch rảnh Tutor chung), 4 tuần Lesson, micro-batch 1 giây, travel-time, check-in/out, khiếu nại 24 giờ, đánh giá/cảnh cáo/danh hiệu.

## Phụ thuộc ngoài và quyết định chưa được cung cấp đầy đủ
- Payment/payout provider **thật**, webhook credentials, khả năng chuyển tiền ngân hàng: không giả lập thành Production.
- KYC/CCCD/NFC/liveness: ngoài phạm vi nhiệm vụ API hiện tại; giữ guard, không thêm fake verified.
- Đổi lịch ngoại lệ, hủy sát giờ, phân bổ phí/đền bù đặc biệt, xử lý từng phần trong tranh chấp: chỉ triển khai khi có policy rõ hoặc quy tắc được đặc tả xác định; không tự bịa.
- Thời gian lưu ảnh vị trí, chống ảnh giả, ngưỡng GPS và quyền truy cập bằng chứng: cần ràng buộc bảo mật/bảo vệ dữ liệu khi xây, không tự công khai ảnh.
- Quy trình chống khiếu nại/phạt nhầm và giới hạn trả thưởng từ nguồn tiền thật: phải giữ audit/idempotency, không suy quyền trừ tiền chỉ từ UX.
- Cloud backup/restore/PITR, deployment/auth email/cookie và migration state: phải kiểm chứng trực tiếp theo môi trường, báo blocker nếu chưa có bằng chứng.

**Không dùng file này làm danh sách yêu cầu phải hoàn thành; chỉ dùng để tránh suy diễn chính sách và báo dependency còn thiếu.** Những dòng ghi 'pending' trong báo cáo cũ là dữ liệu lịch sử, không thể phủ quyết quyết định đã chốt trong đặc tả.
