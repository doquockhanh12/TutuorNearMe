# Quyền rút tiền, xét thưởng và đối soát Quỹ Trẻ Em

Dùng bản dựng desktop, API cùng cơ sở dữ liệu thử trên máy. Mọi thao tác thanh toán được mô phỏng hoặc bị tắt theo cấu hình từng bài kiểm tra. Không thực hiện giao dịch thật.

- TE-E07-04 kiểm tra từ chối khoản rút vượt thu nhập đủ điều kiện, không tính khoản giữ hoặc tín dụng thử vào nguồn rút. Kiểm tra quyết định cấp lớp trên trang quản trị, đối chiếu các phần phân bổ với phí đã ghi sổ và kiểm tra lần chạy lặp không tạo thêm bút toán.
- TE-E11-04 kiểm tra trang Quỹ cho khách, học viên và gia sư. Khách được mời đăng nhập và API trả 401. Với tài khoản thử đã đăng nhập, đối chiếu tổng VND thực ghi sổ sau chu kỳ thưởng, phân biệt số dư bằng 0 với trường hợp dịch vụ lỗi 503. Khoản đóng góp của một chu kỳ không thay thế số dư ròng của quỹ.
- FIN-20 kiểm tra chỉ lấy phí đủ điều kiện đã ghi sổ, tổng phân bổ bằng nguồn phí, ngưỡng trần và làm tròn. [29 kiểm tra backend về thưởng và quỹ](vitest-rewards.json) bao gồm cả chu kỳ không phát sinh tiền, không ghi biên nhận chi giả.

Có kèm kiểm tra nghiệp vụ xếp hạng, quyền xem dữ liệu quản trị và các trường hợp tắt nhà cung cấp. Phạm vi chỉ là môi trường cô lập trên máy. Chưa nghiệm thu trên Staging hoặc Production.

## Bằng chứng

- [b8-rewards.tap](b8-rewards.tap) · 18/18 ca đạt
- [b8-payout.tap](b8-payout.tap) · 14/14 ca đạt
- [b8-fund.tap](b8-fund.tap) · 6/6 ca đạt
- [b8-disabled.tap](b8-disabled.tap) · 3/3 ca đạt
- [b8-rank.tap](b8-rank.tap) · 5/5 ca đạt
- [b8-cross.tap](b8-cross.tap) · 5/5 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
