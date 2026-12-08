# S2 · Pha 1 · Yêu cầu học trực tiếp

Run `s2-direct-requests-before-71a94cb-20261208` dùng Website desktop 1440×900, Nest và GoTrue/PostgreSQL cô lập. Một Offering trực tuyến tổng hợp có một khung giờ lặp, bốn buổi 45 phút và học phí 180.000 VND mỗi buổi. Các ca tạo, đọc, đồng ý sơ bộ, hủy và từ chối chỉ dùng phiên của các tài khoản tổng hợp. [Bản dựng baseline](../s2-avatar-20261208/build.json)

Kết quả 5 PASS, 3 FAIL, 0 SKIP. API đã trả đúng quyền, danh sách, giá và trạng thái pending của yêu cầu mới. Tutor đồng ý khi còn hạn trả pending, một bản ghi consent, hạn giữ phí và không có reservation, Lesson hoặc ledger. Hủy và từ chối đồng thời chỉ có một trạng thái cuối; hai luồng hủy và từ chối từ Website đã gửi đúng route.

Ba ca desktop đỏ. Nút Tutor gửi sang `/consent` thay vì endpoint đã mount `/accept`. Learner có nút giữ học phí khi trạng thái vẫn đang chờ Tutor đồng ý. Lỗi nguồn 500 khi đọc yêu cầu thiếu mã yêu cầu và hành động thử lại trên màn tương ứng. [Log baseline](baseline.txt)

Lát S2 kiểm đến bước đủ điều kiện giữ học phí. Luồng giữ tiền, BIND và gia hạn giữ mốc tích hợp đã nêu trong kế hoạch. [Đặc tả vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit)
