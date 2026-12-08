# V4.3 · Bán kính di chuyển trong hồ sơ Gia sư

Ngày 08/12/2026, chủ sản phẩm xác nhận Gia sư được sửa bán kính di chuyển. Quyết định áp dụng cho `TUT-02` và hợp đồng ghi `API-167`. [Đặc tả API §4.1 và §4.19.1](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

- `PATCH /api/tutors/me/profile` chấp nhận `maxTravelDistanceMeters` là số nguyên dương tính bằng mét hoặc `null` khi bỏ thiết lập. Bỏ trường khỏi PATCH giữ giá trị đang lưu. Khoảng nhận khớp kiểu `integer` dương hiện có trong PostgreSQL.
- Website hiển thị km, giữ độ chính xác đến mét, gửi trường đã sửa và đọc lại giá trị từ hồ sơ Gia sư đang đăng nhập. Địa chỉ và hình thức học dùng các trường PATCH đã có. Học phí lấy từ từng Offering.
- API kiểm quyền theo phiên của Gia sư và áp dụng cùng giao dịch cập nhật hồ sơ. Test dùng PostgreSQL cô lập và kiểm cập nhật, bỏ thiết lập, phạm vi tài khoản, giá trị sai và F5.
