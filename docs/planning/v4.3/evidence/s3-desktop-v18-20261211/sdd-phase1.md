# S3 · Khóa đề desktop

Baseline S3 ghi trạng thái đầu cho E03, E04, E05 và các hành vi đã có. Ca đỏ phân biệt thiếu điều khiển, phản hồi sai của API, mốc lịch, quyền xem chứng cứ và lỗi nguồn. Fixture dùng tài khoản, ảnh, tệp và ledger tổng hợp. Những ca phụ thuộc hạn dùng đồng hồ của fixture hoặc dữ liệu đã biết trước. [Chỉ mục baseline và oracle](../s3-baseline-20261209/baseline.json)

- Luồng lịch, điểm danh, gửi báo cáo và bài tập có thể chạy bằng test đã khóa. Kiểm các điều kiện từ API thật qua trình duyệt và đối chiếu trạng thái với DB. [Khóa lần đầu](../s3-tests-20261211/phase1.md) · [Ma trận API điểm danh](../s3-tests-20261211/attendance-api-phase1.md) · [Khóa ca tệp, lịch và đánh giá](../s3-tests-20261211/evidence-home-matching-phase1.md)
- Các ca bổ sung ghi nhận lỗi trước triển khai hoặc xác nhận hành vi hiện có. [Phiên bản bài tập và Admin](../s3-tests-20261211/phase1-scan-compat-admin.md) · [Thu nhập theo quyền và điểm danh](../s3-tests-20261211/phase1-projection-attendance.md) · [Lịch dùng thử](../s3-tests-20261211/phase1-tutor-timetable-preview.md) · [Ca đỏ mất kết nối](../s3-tests-20261211/c14-desktop-v16-baseline.txt)
- Phạm vi Website của API-251 có tiêu chí đã duyệt. Hai ca kiểm backend và trace tương ứng giữ nguyên hash trong khóa test. [Đính chính](../../lesson-completion-compat-errata.md) · [Ca API tương thích và Website](../s3-desktop-v17-20261211/completion-compat.md)

Khóa SDD xác minh 212 tệp thuộc bốn phạm vi đã cấu hình, bao gồm đối chiếu thay đổi Git và cấm bỏ hoặc chỉ chạy một ca. [Log xác minh](sdd.txt)
