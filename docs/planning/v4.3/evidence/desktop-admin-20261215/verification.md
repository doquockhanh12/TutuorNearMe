# Web API local · Phân quyền và luồng lớp học

Ngày 15/12/2026 trên rebuildallsrouce. Phiên bản này gồm bản sửa menu Admin. Dùng tài khoản thử trên PostgreSQL cô lập. Các lần kiểm có thể trùng nhau.

- c3-s6 và c3-adminCheck xác nhận API-019, 057, 058, 302, ADM-02, ADM-03, DV-26, DV-29. Số liệu trang tổng quan đối chiếu cơ sở dữ liệu. Danh sách giới hạn vai trò trước phân trang. Kiểm tra lỗi 500 trên giao diện bằng phản hồi lỗi có kiểm soát. Chi tiết, tạm khóa, mở khóa, lịch sử được tải lại. Với tài khoản quản trị, yêu cầu ngoài phạm vi trả 404 và tài khoản giữ nguyên trạng thái. Menu Admin đã bỏ hai mục chỉ SuperAdmin được dùng. Lịch sử hồ sơ nghiệp vụ vẫn trong phạm vi quyền.
- c3-super xác nhận DV-28 bằng hai yêu cầu cùng revision, một thành công và một bị từ chối. Ghi một nhật ký thành công. Đã kiểm tra cả trang cài đặt, lọc và phân trang nhật ký.
- c3-s5 và c3-queue kiểm tra giữ tiền, hết hạn, yêu cầu xem xét lại, phản hồi của hai bên, hàng chờ quản trị, chấm dứt và hỗ trợ sau quyết toán. Kháng cáo kết quả giảng dạy chưa đủ để kết luận về mọi luồng vắng mặt và điểm danh. c3-attend kiểm riêng điểm danh. c3-e07 kiểm lại ví, nhà cung cấp mô phỏng và số dư quỹ. c3-renew kiểm tra gia hạn.
- Lỗi 500 của phần hỗ trợ sau quyết toán đang được kiểm tra riêng. Các ca trên không xác nhận toàn bộ các giai đoạn. Chưa chạy quy trình phát hành hoặc thay đổi cơ sở dữ liệu cloud.

## Bằng chứng

- [c3-s6.tap](c3-s6.tap) · 5/5 ca đạt
- [c3-super.tap](c3-super.tap) · 1/1 ca đạt
- [c3-adminCheck.tap](c3-adminCheck.tap) · 5/5 ca đạt
- [c3-s5.tap](c3-s5.tap) · 7/7 ca đạt
- [c3-queue.tap](c3-queue.tap) · 1/1 ca đạt
- [c3-e07.tap](c3-e07.tap) · 8/8 ca đạt
- [c3-renew.tap](c3-renew.tap) · 10/10 ca đạt
- [c3-encoding.tap](c3-encoding.tap) · 5/5 ca đạt
- [c3-attend.tap](c3-attend.tap) · 3/3 ca đạt
- [c3-user-menu.tap](c3-user-menu.tap) · 15/15 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
