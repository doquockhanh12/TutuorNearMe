# S2 · Nghiệm thu CC-SEC-01

Run `s2-output-encoding-acceptance-489da7a-20261208` PASS 5/5 trên Chromium desktop 1440×900. Website chạy chế độ API với JSON fixture cùng origin. Mỗi ca đọc lại dữ liệu qua endpoint của màn hình tương ứng và đối chiếu chuỗi hiển thị nguyên văn. [Đính chính V4.3](../../output-encoding-errata.md) · [Bản dựng](../s2-post-contract-20261208/build.json) · [Log nghiệm thu](acceptance.txt)

| Bề mặt | Quan sát |
|---|---|
| Tiểu sử Tutor | Nội dung giữ nguyên sau khi mở trang chi tiết và F5. |
| Tiêu đề tin | Danh sách và chi tiết của Learner hiển thị cùng văn bản sau F5. |
| Nhận xét bài tập | Nhận xét hiện nguyên văn cạnh điểm 8/10. F5 đọc lại từ endpoint bài nộp. |
| Kháng cáo | Lịch sử giữ nội dung đã lưu, ô giải trình giữ giá trị điền từ liên kết sau F5. |
| Admin | Nội dung tin và kháng cáo giữ nguyên khi mở chi tiết kiểm duyệt. |

Cả 5 ca ghi nhận 0 phần tử DOM sinh từ thẻ đánh dấu và 0 lỗi JavaScript trên trang. Cổng `C-07` còn phụ thuộc bằng chứng RBAC và RLS của các luồng S2. [Checklist](../../checklist-v4.3.json)
