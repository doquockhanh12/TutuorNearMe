# S1 V4.3 · khóa đề ánh xạ dữ liệu và lỗi API

Run `s1-v43-view-model-before-20261208` trên `cbf3ceb`. Test đọc formatter và API client hiện hành với dữ liệu tổng hợp và phản hồi Fetch cục bộ.

- `CORE-01` phân biệt học phí thiếu, số 0 do API gửi và số nguyên VND lớn hơn giới hạn của JavaScript Number. Bản nền hiển thị học phí null thành 0 đ. Loại giao dịch chưa biết còn lộ giá trị kỹ thuật trong nhãn.
- `CORE-01/05` danh sách hợp lệ rỗng giữ pagination do API trả. JSON thiếu danh sách phải báo lỗi nguồn theo hợp đồng, còn bản nền văng `TypeError` khi nhận JSON null.
- `CORE-05` mã HTTP 400, 401, 403, 404, 409, 413, 415, 422, 429 và 500 được giữ nguyên. Nội dung lỗi của provider không xuất hiện trong thông báo và tải bị hủy không trả thành công.

Hai ca lỗi và AbortSignal đã qua, ba ca ánh xạ và dữ liệu trả về đỏ đúng điều kiện cần sửa. [Bản nền](unit-before.txt)

Sau khi sửa ánh xạ, hai lượt E02 đầy đủ dừng riêng ở báo cáo tin lớp đầu tiên với HTTP 403, trước khi trình duyệt Learner mở SSE. Ca E02-03 chạy riêng đạt trên cùng bản dựng. Giữ nguyên kỳ vọng 200 của yêu cầu báo cáo và bổ sung trạng thái verified/active/business cùng cờ lỗi CSRF vào trace để phân biệt nguyên nhân ở lượt đầy đủ. [Hồi quy ban đầu](e02-report-before.txt)
