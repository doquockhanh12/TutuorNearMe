# S2 · Pha 3 · Quyền đọc ảnh đại diện đang hoạt động

Cặp bản dựng API `1662a69` và Web `3bb6e3f` dùng dữ liệu tổng hợp. Chromium chạy ở 1440×900. Ca tích hợp chạy trên GoTrue và PostgreSQL cô lập. [Bản dựng](build.json) · [Quyết định về quyền đọc](../../tutor-subject-avatar-errata.md)

| Ca bắt buộc | Kết quả |
| --- | --- |
| `T-API-139-CONTRACT`, `T-API-140-CONTRACT` | Hai tuyến trong OpenAPI của đúng bản API đạt về tham số tài khoản, quyền, trạng thái và định dạng ảnh. Nội dung ảnh có `Cache-Control: private, no-store`. [Đối chiếu](contract.txt) |
| `T-API-139-AUTH-RBAC`, `T-API-140-AUTH-RBAC` | Guard Nest đạt 3/3. Học viên, Gia sư và Admin có phiên được đọc. Khách và Super Admin bị từ chối. [Kiểm quyền](guard.txt) |
| `T-API-139-SCOPE-ID`, `T-API-140-SCOPE-ID` | Tích hợp đạt 1/1. Học viên đọc ảnh đang hoạt động của Gia sư. Sau thu hồi, API trả 404. Khi ảnh còn hoạt động nhưng Storage lỗi, API trả 503. [Tích hợp](scope.txt) |
| `T-API-139-WEB-LIVE`, `T-API-140-WEB-LIVE` | Desktop đạt 4/4. Trang hồ sơ và chi tiết Offering dùng ID tài khoản và URL nội bộ, chỉ đọc sau khi xác định quyền và giữ thao tác thử lại cho lỗi nguồn. [Trình duyệt](desktop.txt) |

Hồi quy Website đạt 20/20 và S0 đạt 12/12. Một lần chạy tích hợp hết thời gian ở bước dựng fixture. Lượt chạy lại cùng bản dựng hoàn tất đủ kiểm tra. [Hồi quy](web-regression.txt) · [S0](s0.txt)
