# S2 · Nghiệm thu khai báo Học viên theo từng tin

Hai ca `LRN-11` đạt trên Chromium desktop 1440×900, API, PostgreSQL và GoTrue cô lập. Hồi quy đạt 61/61 ca API, 20/20 ca Web và 12/12 ca S0. Bộ kiểm tra migration đạt 1/1 với rollback và quyền dữ liệu riêng. [Bản dựng](build.json) · [LRN-11](live.txt) · [API](api.txt) · [Web](web.txt) · [S0](s0.txt) · [Migration](migration.txt)

- Học viên mở form, thấy tên pháp lý của tài khoản đã xác minh và có thể dùng khai báo đã lưu để điền. Đổi tên hoặc đổi trường của Học viên làm thay đổi khai báo cho tin đang đăng và giữ nguyên hồ sơ mặc định.
- Máy chủ kiểm trường còn hoạt động, đúng cấp và điều kiện tiểu học. Hai tin của cùng người đăng ký giữ hai khai báo riêng. Gửi lại cùng operationId trả cùng định danh. Tìm kiếm và phần chi tiết phía Gia sư loại dữ liệu khai báo riêng. Học viên ngoài phạm vi bị từ chối.
- Lượt hồi quy tin lớp sau tách tài khoản tổng hợp đạt 8/8. Hồi quy hồ sơ và lớp đã ghép đạt 15/15. Bốn trường OpenAPI khớp bản xuất từ source. [Hồi quy tin lớp](fixture-regression.txt) · [Hồi quy hồ sơ và lớp](native-regression.txt) · [OpenAPI](openapi.txt)
