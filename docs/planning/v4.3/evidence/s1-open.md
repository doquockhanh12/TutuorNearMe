# Mục OPEN của S1 V4.3

## Mã HTTP khi ngữ cảnh phiên đổi · OPEN

`CC-SEC-04` quy định phiên hợp lệ nhưng account context khác hoặc cũ trả `409 AUTH_ACCOUNT_CONTEXT_CHANGED`. Các định nghĩa `T-API-196-SCOPE-OWN` và `T-API-216-SCOPE-OWN` vẫn chứa mẫu V4.2 chờ `403/404` cho cả tài nguyên khác chủ và trường hợp header account context khác. Khi chạy cùng một request mang phiên hợp lệ và ngữ cảnh thuộc phiên khác, API chặn mọi thay đổi và trả `409`. [Manifest V4.3](../integration-manifest.json) · [Kiểm thử Auth và policy](s1-auth-runtime-20261207/http-validation.txt)

Các ca phạm vi áp dụng chung cần đối chiếu theo từng route. Route có ID tài nguyên vẫn có thể kiểm quyền tài nguyên với phiên và context hợp lệ. Route như tạo tài khoản tương thích hoặc đăng xuất chọn tài khoản đích từ phiên nên chỉ có nhánh sai context. Tiêu chí lựa chọn cho ca này cần ghi rõ trong hồ sơ baseline trước khi chấm PASS. Hai cổng `C-03` và `C-04` tổng hợp các ca phụ thuộc. Giữ các mục thiếu bằng chứng ở `false` và tiếp tục chạy những nhóm độc lập.
