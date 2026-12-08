# S1 V4.3 · khóa đề nghề gia sư và tính duy nhất chủ thể eKYC

- `AV-09` dùng ba nhánh catalogue, nhánh Khác, trường không đúng loại, PATCH nháp, trường để trống, tên pháp lý giả lập và phần kiểm kích hoạt thật. Mỗi role có hai receipt và eKYC test trước khi kiểm nghề.
- `AV-10` hai UID tổng hợp ghi cùng fingerprint trên hai kết nối PostgreSQL riêng. Một binding được giữ, UID còn lại bị từ chối khi kích hoạt và khi gửi lại. Không dùng dữ liệu hoặc dịch vụ eKYC thật.

Baseline `733f448` chạy hai ca mới đạt 2/2. Chúng bổ sung độ bao phủ cho hành vi đã có. [Kết quả baseline](baseline.txt)
