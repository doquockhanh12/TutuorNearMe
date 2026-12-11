# Nghiệm thu đánh giá lớp qua Tài chính V15

Website desktop V15 dùng cùng bản Nest và bộ migration với V14, cùng hồ sơ tổng hợp và PostgreSQL cô lập. [Định danh bản dựng](build.json)

- `API-187` POST thật từ hồ sơ tranh chấp chưa đủ điều kiện trả 409, hiện mã yêu cầu và giữ nguyên `operationId` khi thử lại. Hai lần thử giữ nguyên assessment và khoản HOLD.
- Lớp đã quyết toán không có tranh chấp. Admin mở đúng giao dịch đã ghi sổ rồi gửi POST thật từ nút đánh giá. API trả 200 và assessment chính thức. Gia sư đọc lại cùng mã đánh giá, cơ sở dữ liệu có một assessment và bút toán giữ nguyên.
- Kiểm quyền theo phiên thực, CSRF, dữ liệu gửi không hợp lệ, đọc đánh giá chủ sở hữu, hồ sơ không đủ điều kiện và hồi quy hai luồng điểm danh Admin. [Kiểm thử desktop 5/5](admin-evaluation.txt) · [Hợp đồng và pháp lý S0 16/16](s0-contract-legal.txt)
