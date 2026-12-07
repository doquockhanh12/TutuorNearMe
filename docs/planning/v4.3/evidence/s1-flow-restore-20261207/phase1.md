# S1 V4.3 · khóa ca đọc flow xác thực và nonce phiên

Ca T-API-066-WEB-LIVE mở bộ chọn vai trò với flow còn hiệu lực, mô phỏng HTTP 500 khi tải lại rồi khôi phục phản hồi tốt. Bản nền đưa người dùng về thông báo xác thực lại và bỏ mất mã yêu cầu của lỗi nguồn. [Lượt Chromium](flow-web-baseline.txt)

HTTP dùng Nest và Postgres cô lập. Flow hợp lệ khôi phục đúng vai trò, chưa cấp phiên nghiệp vụ. Flow thiếu bằng chứng, thuộc trình duyệt khác hoặc hết hạn trả 401. Lượt lọc chỉ chạy ca T-API-066. Các ca ngoài bộ lọc sẽ chạy lại cùng bộ S1. [Lượt HTTP](flow-http.txt)

Ca T-API-065-WEB-LIVE đọc nonce phiên khi bấm đăng xuất các phiên của vai trò. HTTP 500 giữ phiên và hiển thị mã yêu cầu. Thử lại dùng nonce mới và ghim đúng vai trò. [Lượt Chromium](csrf-web.txt)

Fixture E02-01 bổ sung hồ sơ lớp đủ điều kiện, văn bản đã chấp thuận và học phí khớp dữ liệu lớp trước khi kiểm hai vai trò. E02-03 ghi sự kiện mạng và trạng thái HTTP của luồng thông báo để phân biệt kết nối lại với cập nhật dữ liệu. [Lượt chẩn đoán](notify-fixture-baseline.txt)

Lượt `s1-v43-e02-baseline-1208` chạy đúng fixture cuối trên bản nguồn `bda0288`. E02-01 đạt với dữ liệu ví và lớp tách theo vai trò. E02-03 hết 20 giây khi chờ luồng SSE mới. Cùng hai ca trên bản sửa đạt 2/2. [Đối chiếu bản nền](e02-stable-before.txt) · [Đối chiếu bản sửa](e02-stable-candidate.txt)
