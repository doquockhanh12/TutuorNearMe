# S2 · Pha 1 · Offering đã lưu trữ và lớp đã ký quỹ

Ca khoá chạy trên Chromium 1440×900 với Web `5454d77` ở chế độ API, API `1d2ebf8`, GoTrue và PostgreSQL cô lập. Hai Offering cùng môn có lịch và giá riêng. Lượt tạo yêu cầu cũ được giữ trong trình duyệt trong khi Gia sư lưu trữ Offering, rồi gửi tới API thật sau khi lưu trữ hoàn tất. [Bản dựng](../s2-identity-preview-20261209/build.json) · [Baseline đỏ](baseline.txt)

- API từ chối lượt gửi cũ, không tạo hàng yêu cầu mới. Kết quả tìm kiếm mới và danh sách công khai sau F5 bỏ Offering đã lưu trữ, vẫn giữ Offering cùng môn đang công bố.
- Lớp đã ký quỹ giữ bốn ID buổi, giá VND, liên kết Offering, giữ chỗ và ledger trước và sau lưu trữ. Chi tiết lớp Học viên hiện sai “Chưa chốt gia sư” dù tên đã thuộc lớp được chốt. Lỗi xuất hiện trước và sau F5.
- Form giữ nguyên sau từ chối. Nội dung hiển thị là lỗi tiếng Anh của API thay vì thông báo tiếng Việt về Offering không còn nhận yêu cầu.
