# Nối web với API trên máy Windows · ngày 15/12/2026

Mốc kiểm thử trước khi sửa menu Admin. Dữ liệu PostgreSQL và trình duyệt cục bộ. Không chuyển tiền thật, không bật PayOS. Các lượt đo có giao nhau.

- S4 C-09 và S5 REPLAY-E07 dùng các lần chạy c2-e07, c2-s5, c2-expiry2 và c2-rewards. Nạp thử qua bộ mô phỏng có chữ ký, phát lại không ghi có lần hai. Quyết toán, rút, xét thưởng và các chu kỳ được kiểm tra với số liệu thử. Kiểm tra Quỹ Trẻ Em cục bộ gồm khách chưa đăng nhập, số dư 0, số lẻ và lỗi 503.
- S5 TE-E07-03 dùng ca 2 trong c2-s5 và c2-expiry2. Một bên chấp nhận vẫn giữ tiền. Hai bên chấp nhận vẫn phải đủ nghĩa vụ. Hết hạn khi im lặng, giữ tiền khi còn yêu cầu xem xét, quá hạn mở vụ trả DISPUTE_WINDOW_CLOSED. Chỉ một bút toán quyết toán, tổng cân bằng và thu nhập gia sư khớp. c2-s5 còn kiểm tra chứng cứ gửi từ hai bên, hỗ trợ sau quyết toán và chấm dứt. Mã nguồn ca báo vắng trong bản kê là phiên bản mở rộng đã chạy riêng ở c2-absence3.
- S5 DV-19, DV-20, LES-18 và TE-E06-01 dùng c2-absence3 cho hai vai trò, sát hạn thu hồi, lịch sử buổi đã hủy và giới hạn theo tháng.
- CC-SEC-01 đạt cả năm ca. Màn hình quản trị chỉ đọc danh sách kháng cáo, giữ nguyên lý do dạng văn bản sau khi tải lại và không hiện nội dung riêng tư.
- Chưa xác nhận API-306 qua phiên staging. Plugin đối chiếu số dư với tổng bút toán đã ghi sổ thành công. Backend local bị từ chối kết nối 28P01, đăng nhập trả 503. Kết quả này không xác nhận toàn bộ S4, S5 hoặc S6.

## Bằng chứng

- [c2-absence3.tap](c2-absence3.tap) · 1/1 ca đạt
- [c2-s5.tap](c2-s5.tap) · 6/6 ca đạt
- [c2-expiry2.tap](c2-expiry2.tap) · 1/1 ca đạt
- [c2-e07.tap](c2-e07.tap) · 8/8 ca đạt
- [c2-coverage.tap](c2-coverage.tap) · 25/25 ca đạt
- [c2-rewards.tap](c2-rewards.tap) · 18/18 ca đạt
- [c2-encoding2.tap](c2-encoding2.tap) · 5/5 ca đạt
- [c2-renew.tap](c2-renew.tap) · 10/10 ca đạt
- [c2-domain.tap](c2-domain.tap) · 12/12 ca đạt
- [c2-media.tap](c2-media.tap) · 7/7 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
