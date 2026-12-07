# Nghiệm thu S1 · lịch sử vi phạm và ngữ cảnh vai trò

Bản dựng `2ebdfae-web-1181e42afd548093-api-8f9e3924d3a10efe`. SHA-256 của 397 file Website là `1181e42afd54809353e96138933c2f2043c414fc38453ca9b6c32d07c4592dfa`. SHA-256 của API là `8f9e3924d3a10efeb84a4a5d0ae807c57fb9f68a5dfe5fb3b41f76864616d28d`. Website dựng từ bản sạch với thay đổi đã commit dành cho xử lý flow, SSE và lịch sử vi phạm.

- Hai ca HTTP API-069 đã thực thi đều đạt. Phiên Learner chỉ nhận cảnh cáo của Learner, phiên Tutor thuộc cùng UID chỉ nhận hạn chế của Tutor. Khách và nhân sự dùng sai quyền bị từ chối. Các ca ngoài bộ lọc không được tính vào lượt này. [Log HTTP](http-candidate.txt)
- Chromium trên `/appeals` kiểm phiên nghiệp vụ và phiên giới hạn đọc lịch sử của đúng vai trò. Lỗi nguồn hiện mã yêu cầu và xóa dữ liệu cũ. DV-30 kiểm phản hồi Learner đến sau khi danh sách Tutor đã hiển thị. WEB-070 kiểm đủ bốn tình huống vai trò, thứ tự và trạng thái khóa theo grant. [Log Website](web-candidate.txt)
- Lượt hồi quy Website có 30 ca đạt và WEB-019 chạm timeout ở màn tải route. WEB-019 đạt khi chạy lại trên cùng bản dựng. Bộ kiểm transport và kháng cáo đạt 16/16. [Lượt chạy lại WEB-019](callback-rerun.txt) · [Hồi quy liên quan](transport-regression.txt)
