# S3 · C-03 và C-04 · Hợp đồng API và ca ghi trên V18

34 API và 179 ID được đối chiếu trên cùng bản dựng. Ca native dùng Nest, PostgreSQL và Storage fixture cô lập. Chỉ mục liên kết từng ID với nhóm assertion và kết quả chạy. [Bản dựng](build.json) · [Chỉ mục API](api-case-index.json) · [Lượt native](api-native.txt)

Các ca đọc kiểm hợp đồng response, guard, phạm vi, biên truy vấn và luồng đọc từ Website. Các ca ghi kiểm DTO, CSRF, quyền với bản ghi, phiên bản và gửi lặp. Ca Admin gửi đồng thời cùng mã thao tác đi qua bản dựng V18 và đạt khi chạy riêng bằng test đã khóa. [Lịch và hợp đồng](calendar-integration.txt) · [Thao tác từ Website và gửi đồng thời](api-web-confirmations.txt) · [Lỗi ở lượt nhóm](../s3-tests-20261211/evaluation-replay-v18-red.txt)

Trace API-251 áp dụng đính chính đã duyệt. Website dùng `/completion-submit`, API `/complete` giữ tương thích và biên nhận dùng chung. [Đính chính](../../lesson-completion-compat-errata.md)
