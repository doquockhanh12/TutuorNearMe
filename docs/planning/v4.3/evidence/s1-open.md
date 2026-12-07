# Mục OPEN của S1 V4.3

## Mã HTTP khi ngữ cảnh phiên đổi · đã đính chính

`CC-SEC-04` quy định phiên hợp lệ nhưng account context khác hoặc cũ trả `409 AUTH_ACCOUNT_CONTEXT_CHANGED`. Các định nghĩa `T-API-196-SCOPE-OWN` và `T-API-216-SCOPE-OWN` vẫn chứa mẫu V4.2 chờ `403/404` cho cả tài nguyên khác chủ và trường hợp header account context khác. Khi chạy cùng một request mang phiên hợp lệ và ngữ cảnh thuộc phiên khác, API chặn mọi thay đổi và trả `409`. [Manifest V4.3](../integration-manifest.json) · [Kiểm thử Auth và policy](s1-auth-runtime-20261207/http-validation.txt)

Hồ sơ đính chính ưu tiên quy tắc cụ thể của CC-SEC-04 khi kiểm ngữ cảnh. Với route nhận định danh tài nguyên đích, chạy thêm ca quyền trên tài nguyên bằng phiên và ngữ cảnh hợp lệ. Hai cổng `C-03` và `C-04` vẫn cần các lượt kiểm của từng route. [Biên bản đính chính](../auth-context-errata.md)
