# S1 · Baseline Auth trên trình duyệt

`s1-desktop-8134f8e72c56adf81204` là bản dựng Website API mode dùng để lấy baseline. Hồ sơ HTTP dùng tài khoản tổng hợp, OTP stub và PostgreSQL loopback. Không gửi yêu cầu tới provider thật.

- Redirect `CC-SEC-02` đạt 3/4. Trình duyệt chấp nhận một đường dẫn nội bộ chứa ký tự điều khiển rồi chuẩn hóa đường dẫn. Kỳ vọng là loại giá trị sai định dạng và về trang mặc định của vai trò. [Log](phase1-redirect.log.txt)
- Guard, giới hạn đăng nhập và kiểm gateway OAuth đạt 26/26. Kết quả guard phân biệt 401 cho phiên hết hiệu lực với 409 khi tài khoản và ngữ cảnh đã chuyển. [Log](phase1-http.log.txt)
- E01 đạt 2/2. Với cả hai vai trò, trạng thái tài khoản còn thiếu điều kiện là 409, body sai là 400 và hồ sơ đã xác minh trả GET status trong cả hai tab. [Log](phase1-e01.log.txt)
- Truy cập trực tiếp `/register` mở form ngay khi chưa qua câu hỏi tài khoản. Luồng chấp thuận ở `/auth/create-role` cho tích hai ô khi chưa mở tài liệu. Hai ca RED ghi nhận đúng các hành vi này. [Log](phase1-policy-routes.log.txt)
