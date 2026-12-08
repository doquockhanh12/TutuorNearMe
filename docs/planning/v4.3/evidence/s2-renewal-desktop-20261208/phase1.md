# S2 · Pha 1 · Gia hạn lớp desktop

Run `s2-renewal-before-288781b-20261208` dùng Chromium desktop 1440×900, PostgreSQL và GoTrue loopback. Fixture có lớp đã ghép trực tuyến và tại nhà, hai địa chỉ tổng hợp của Học viên, lịch cũ và lịch đề xuất bốn tuần. [Bản dựng baseline](../s2-direct-requests-20261208/build.json)

`API-107/108/273/279` đạt kiểm quyền, đọc, gửi lặp và ghi một yêu cầu giữ học phí chưa cấp vốn. Hai ca desktop đỏ vì chi tiết lớp thiếu danh sách và thao tác gia hạn. Một ca API đỏ vì Gia sư chỉ được đề xuất lại địa chỉ của lớp cũ theo mục D, trong khi máy chủ hiện trả 400 nếu Website không truyền định danh địa chỉ cũ. Ca yêu cầu máy chủ chọn địa chỉ cũ đúng phạm vi, từ chối địa chỉ khác và vẫn chờ Học viên đồng ý. Việc xác nhận không tạo Lesson hay giữ học phí. [Đặc tả vòng đời](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) · [Log baseline 1 PASS, 3 FAIL, 0 SKIP](baseline.txt)
