# S2 · Pha 1 · Đọc đánh giá từ buổi học

Run `s2-lesson-review-reads-before-874d6b6-20261208` dùng Chromium desktop 1440×900 với GoTrue và PostgreSQL cô lập. Fixture tạo lớp và bốn Lesson qua luồng ứng tuyển, giữ tiền bằng ledger simulator rồi dùng trạng thái hoàn thành tổng hợp để gửi ba nhận xét qua API buổi học. Hai nhận xét duyệt có điểm 8 và 9, nhận xét còn lại giữ chờ duyệt. Ngày tạo nhận xét được cố định để kiểm sắp xếp và lọc ngày. Ca phiên hết hạn tiến đồng hồ của API hai giờ sau khi kiểm cùng phiên còn hiệu lực. [Bản dựng](../s2-offering-report-20261208/build.json)

Kết quả 2 PASS, 2 FAIL, 0 SKIP. API trả đúng dữ liệu từ Lesson, loại nhận xét chờ duyệt và trả 401 cho token hết hạn. Trang Learner hiện lỗi kèm mã yêu cầu nhưng vẫn hiện trạng thái rỗng và thiếu cách thử lại. Bản xem trước của Tutor chưa gọi API nhận xét của chính vai trò đó. [Log baseline](baseline.txt)

Nguồn nghiệm thu chỉ lấy đánh giá từ buổi học đã hoàn thành của đúng lớp. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Đặc tả Rating](https://docs.google.com/document/d/1uWjNTpBrum2FYoyVwCxyTeamS6NsSuf8TgAs2sfT8ks/edit)
