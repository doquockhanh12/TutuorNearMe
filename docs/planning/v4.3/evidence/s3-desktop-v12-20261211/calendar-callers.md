# Đối chiếu caller C-05 cho bốn tuyến lịch desktop S3

| Mục | URL nhập | Trang đọc lịch | Request và dữ liệu kiểm |
| --- | --- | --- | --- |
| WEB-034 | `/learner/schedule` | Lịch Học viên | `GET /api/lessons` theo giới hạn tuần. Mở chi tiết giữ `lessonId` trong query. Hộp thoại đọc đề và bài nộp theo buổi. |
| WEB-057 | `/tutor/lessons` | `/tutor/timetable` | Chuyển hướng sau khi kiểm vai trò. `GET /api/lessons` theo tuần; CTA chi tiết giữ mã buổi. |
| WEB-065 | `/tutor/schedule` | `/tutor/timetable` | Cùng đường đọc đã xác minh cho Gia sư. |
| WEB-066 | `/tutor/timetable` | Lịch Gia sư | `GET /api/lessons` cho dữ liệu tuần đã chọn; hộp thoại giữ đúng phạm vi buổi trong lớp. |

Ca `s3-calendar-routes.live.test.mjs` quan sát Network response sau khi vào trang và sau khi tải lại. Cửa sổ khách chuyển đến đăng nhập với URL đích, tài khoản sai vai trò về đúng khu vực. Các ca native đọc trực tiếp response, thử 503 và kiểm mã yêu cầu. [Trace qua bộ kiểm thử desktop](desktop.txt) · [Điều hướng liên màn](calendar-domain.txt)

Danh mục lịch V3 có chín dòng trong tổng số 173 caller của baseline. CALL-0122 và CALL-0123 đối chiếu với GET danh sách hiện hành. CALL-0124, CALL-0125 và CALL-0127 đối chiếu với các đường đọc chi tiết và completion theo mã buổi. CALL-0129 đối chiếu GET ghi chú của Gia sư. CALL-0038 và CALL-0039 là hai bản ghi lịch sử có tiền tố `/api/api/lessons`; caller hiện hành dùng `/api/lessons`. CALL-0126 ghi POST theo mẫu buổi ở dữ liệu V3; triển khai hiện hành dùng GET khi đọc buổi để đánh giá và POST riêng ở `/api/admin/tutor-evaluations/classes/:requestId/evaluate`. [Danh mục gốc](../../integration-manifest.json) · [Quét method và path hiện hành](caller-scan.txt)
