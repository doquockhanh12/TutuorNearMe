# V4.3 · Kiểm mã hóa đầu ra trên Website desktop

Ngày 08/12/2026, chủ sản phẩm chấp thuận dùng dữ liệu trơ để kiểm mã hóa đầu ra trong `CC-SEC-01` và phần tương ứng của cổng `C-07`.

| Mục | Tiêu chí thay thế |
|---|---|
| `CC-SEC-01` | Dùng chuỗi tổng hợp chứa thẻ đánh dấu trơ, dấu ngoặc nhọn, dấu và và dấu ngoặc kép. Kiểm các bề mặt tiểu sử Tutor, tiêu đề tin lớp, nhận xét bài tập và nội dung kháng cáo trên desktop trong vai trò phù hợp. Sau khi đọc lại dữ liệu, phần nội dung hiển thị giữ nguyên chuỗi dưới dạng văn bản và DOM có 0 phần tử hình thành từ thẻ đánh dấu. |
| `C-07` | Báo cáo kết quả `CC-SEC-01` theo tiêu chí trên, cùng với bằng chứng guard, RBAC và RLS của các ca bắt buộc khác trong S2. |

Bằng chứng theo từng bề mặt cần định danh bản dựng, run ID, kiểm tra văn bản và đếm phần tử DOM. Các ID liên kết với workbook và manifest V4.3 đã khóa SHA-256. [Manifest](integration-manifest.json) · [Checklist](checklist-v4.3.json)
