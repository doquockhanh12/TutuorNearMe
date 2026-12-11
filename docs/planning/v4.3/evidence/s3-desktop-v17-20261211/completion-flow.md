# S3 · Hoàn thành và đánh giá lớp trên desktop V17

- `TF-DONE-01` · Xác nhận độc lập sau buổi trực tuyến, tại nhà và thiếu check-in. Cả ba tình huống giữ nguyên khoản giữ học phí. Đánh giá tự nguyện thuộc đúng buổi. Sau khi lớp đối soát và quyết toán, Admin ghi đúng một đánh giá lớp. [Trực tuyến và thiếu điểm danh](completion-flow.txt) · [Tại nhà](completion-in-person.txt) · [Đánh giá qua Quản lý tài chính](completion-evaluation.txt)
- `TF-DONE-02`, `TF-DONE-03` · Kiểm vai trò, phạm vi, CSRF và các trạng thái từ chối. Ca có check-in hợp lệ kiểm không hỏi lại các thông tin đã có chỉ vì thiếu checkout. Ca thiếu check-in yêu cầu đủ hai câu trả lời. Biên hạn nhận đúng một báo cáo, giữ nguyên lịch, minh chứng và ledger. [Báo cáo và xác nhận](completion-flow.txt) · [Đúng hạn và chạy lại](completion-compat-backend.txt) · [Endpoint Website](completion-compat-website.txt)
- `TF-DONE-04` · Hai vai trò khớp ngày, số buổi, trạng thái và đánh giá theo phạm vi. Chi tiết lớp và Dashboard Gia sư khớp thu nhập dự kiến 630.000 đồng theo phí đóng băng 12,5%. Học viên chỉ thấy dữ liệu thuộc phạm vi của mình. [Các màn desktop](scoped-flows.txt)

[Quyết định nghiệp vụ](../s3-open.md) · [Bản dựng](build.json)
