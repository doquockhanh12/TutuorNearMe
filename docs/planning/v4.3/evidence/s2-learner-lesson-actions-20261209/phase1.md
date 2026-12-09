# S2 · Pha 1 · Xác nhận, đánh giá, báo vắng và kháng cáo trên desktop

Chromium 1440×900 dùng Web `be86939` ở chế độ API, đồng hồ và dữ liệu phản hồi giả lập có phạm vi theo ID buổi. Kiểm tra service, DTO và DB cô lập trước sửa đạt 100/100. [Bản dựng](../s2-direct-tracking-20261209/build.json) · [Completion desktop](baseline-completion.txt) · [Đánh giá và báo vắng desktop](baseline-followups.txt) · [API](baseline-api.txt)

- `LRN-32` xác nhận có báo cáo gửi thiếu revision. Khi không có báo cáo, form xác nhận và từ chối chưa hiện dù đang trong cửa sổ. Đặc tả 4.6 cho phép xác nhận độc lập với báo cáo hoặc điểm danh. Thiếu check-in hợp lệ cần hai câu Có/Không theo đúng hợp đồng.
- `LRN-33` ca sát trước hạn gửi thiếu revision. Nút vẫn nhận thao tác tại và sau mốc đóng, dù API giữ quyền quyết định. Ca ngoài phạm vi được chặn trước bước ghi. Điều kiện cho phép tính theo cửa sổ completion hoặc cửa sổ kháng cáo từ khi đóng lớp theo mục 4.10/4.14.
- `LRN-34` luồng lớp hoàn tất chưa đưa người học tới thao tác đánh giá đúng buổi. Ca yêu cầu sử dụng rating 1–10, tạo rồi cập nhật một buổi cùng ID với mã thao tác mới. Kiểm tài khoản ngoài lớp đạt. Đặc tả 4.7 cho cập nhật đến khi quyết toán cuối.
- `LRN-35` khi còn thời gian báo vắng, chi tiết lớp chưa mở form đã có API. Sau giờ kết thúc tuyến phản ánh có thể mở. Trang kháng cáo vẫn chưa hỏi danh sách vấn đề đúng `lessonId`. Các ca dùng mock cho thao tác ghi và phải được đối chiếu với kiểm thử API trước nghiệm thu.
- Nguồn nghiệp vụ là đặc tả API mục 4.6–4.8, 4.10 và 4.14. [API Spec Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)
