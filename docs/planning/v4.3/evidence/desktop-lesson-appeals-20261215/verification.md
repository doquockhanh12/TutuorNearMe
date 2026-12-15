# Kiểm tra chuyển tiếp giữa lớp học, lịch và hồ sơ khiếu nại

Ngày 15/12/2026 trên `rebuildallsrouce`. Tất cả lần chạy dưới đây dùng chung các thư mục bản dựng web API, web DEMO và Nest. Các ca có tài khoản dùng dữ liệu thử trên máy, không sử dụng tài khoản khách hàng hoặc tiền thật.

| Phạm vi | Kết quả kiểm tra |
| --- | --- |
| Chi tiết lớp và lịch | Trình duyệt duyệt lớp và buổi học theo dữ liệu từng vai trò. Có kiểm tra trạng thái sau tải lại, cách ly hai vai trò cùng danh tính, bàn phím và điều hướng từ lịch sang buổi học. |
| Đề xuất gia hạn | Học viên và gia sư xem điều khoản, phản hồi hoặc từ chối. Sau khi đồng ý, yêu cầu mới vẫn cần điều kiện tài chính riêng. Phát lại thao tác không tạo thêm yêu cầu. |
| Chấm dứt | Kiểm tra phản hồi, xác nhận theo vai trò, thời điểm hiệu lực do máy chủ trả về và tải lại trên hai trình duyệt. Yêu cầu trùng bị từ chối. |
| Tranh chấp | Một bên đồng ý vẫn giữ học phí. Sau khi cả hai đồng ý và đủ điều kiện, đối soát lại không tạo bút toán trùng. Hồ sơ đã xử lý vẫn cho hai bên gửi minh chứng hợp lệ khi còn quyền. |
| Hỗ trợ sau quyết toán | Học viên gửi và đọc hồ sơ của mình. Người không có quyền bị từ chối. Quản trị viên mở danh sách và chi tiết trong phạm vi quyền. |
| Xét thưởng | Quyết định được ghi một lần kèm lịch sử kiểm toán, không tạo lệnh chi. |
| Thông báo | Đọc phân trang theo phiên và kiểm tra cập nhật trên trình duyệt. |

Máy chủ Nest và PostgreSQL chạy trên máy. Các ca minh chứng dùng dịch vụ lưu tệp giả lập. Những ca dòng tiền dùng bộ mô phỏng và đồng hồ thử. Không xác nhận hoạt động của kho tệp, nhà cung cấp thanh toán hoặc dữ liệu Staging.

Đây là kết quả theo luồng. Cổng phát hành và các điều kiện còn lại của S4–S6 được theo dõi riêng. Trường hợp nộp tranh chấp muộn đã bị từ chối với HTTP 409, nhưng mã xung đột chung chưa trùng mã chuyên biệt trong kịch bản E07.

## Bằng chứng

- [b13-s5.tap](b13-s5.tap) · 5/5 ca đạt
- [b13-renew.tap](b13-renew.tap) · 10/10 ca đạt
- [b13-df.tap](b13-df.tap) · 12/12 ca đạt
- [b13-notify.tap](b13-notify.tap) · 1/1 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
