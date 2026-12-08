# S2 · Nghiệm thu ảnh đại diện desktop

Run `s2-avatar-acceptance-71a94cb-20261208` dùng Website `71a94cb`, API `9078fc2`, Chromium desktop 1440×900 và GoTrue/PostgreSQL cô lập. Chỉ Storage dùng fixture. [Định danh bản dựng](build.json)

| Checklist | Quan sát |
|---|---|
| `API-296` | Phiên thiếu nhận 401, thiếu CSRF hoặc sai vai trò nhận 403, ngữ cảnh sai nhận 409. DTO sai và trường chủ sở hữu do client gửi nhận 400. Hai intent đồng thời cùng operationId trả cùng ID, payload thay đổi nhận 409. Website gửi đúng MIME, dung lượng, tên tệp và dùng grant để tải PNG tổng hợp. |
| `API-295` | Kiểm phiên, CSRF, sai vai trò, ngữ cảnh và ID của chủ khác. Thiếu tệp trả 409; byte sai dù khai PNG trả 422. Hai xác nhận song song trả cùng biên nhận và DB chỉ có một ảnh active với SHA-256 đúng. Website chờ xác nhận rồi tải ảnh thật qua phiên đang dùng. |
| `API-009` | Kiểm phiên, CSRF, vai trò, ngữ cảnh và DTO. Hai lần xóa song song cùng operationId trả cùng trạng thái, DB bỏ ảnh active và nội dung bị thu hồi trả 404. Website gỡ ảnh khỏi hồ sơ sau phản hồi. |
| `API-141`, `API-142` | Metadata JSON và nội dung PNG trả 200 private/no-store. Nội dung có nosniff và hash trùng tệp nguồn. HTTP guard chặn khách và Super Admin. Hai lỗi nguồn 500 có mã yêu cầu riêng và nút thử lại tại hồ sơ Tutor. Sau khi đọc lại thành công, ảnh giải mã đúng chiều rộng 4 pixel. |

Desktop đạt 3/3. Hồi quy trên cùng bản dựng đạt 93/93 API, 19/19 Website, 12/12 S0 và 2/2 E03 thuộc S2. Thử nghiệm dừng ở thu hồi truy cập và trạng thái xóa theo hợp đồng, trong khi việc xóa object có cửa sổ dọn dẹp riêng. `API-139` và `API-140` còn cần bằng chứng giao diện đọc ảnh tài khoản khác. [Desktop](acceptance.txt) · [API](api.txt) · [Website](web.txt) · [S0](s0.txt) · [E03](e03.txt)
