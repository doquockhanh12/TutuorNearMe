# S1 V4.3 · nghiệm thu trạng thái xác minh trên desktop

Bản dựng `17f12c7-web-9841dec2162f9d43-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`. SHA-256 Website gồm 398 file là `9841dec2162f9d433487b6967405c14741a06ab3f6a6b3904d59f882aec143b5`. API và migration giữ artifact `4c0e397` và `b6ce904`.

- `TF-IDENTITY-01` Website lấy trạng thái từ API cho vai trò ghim trong phiên và không gọi start, OCR, NFC, Face hoặc API native. `TF-IDENTITY-02` phiên thực trong E01 chưa có eKYC bị chặn nghiệp vụ, guard dành cho tác nhân pending/rejected trả 403 và endpoint authorize nội bộ từ chối phiên Website chuẩn. [API](api-after.txt) · [E01](e01-after.txt)
- `TF-IDENTITY-03` hai vai trò đọc trạng thái đúng nguồn qua hồ sơ và ví. `TF-IDENTITY-04` cùng fixture Blind Review chuyển chờ xét duyệt, đã xác minh, bị từ chối và lỗi 500; cả ba trang bảo mật, ví và hồ sơ gia sư đồng bộ sau tải lại. Log không chứa dữ liệu định danh hay chi tiết lỗi provider. [Desktop](web-after.txt)

Backend 89/89, bộ Website desktop 19/19, E01 tích hợp 4/4 và cổng S0 10/10. Blind Review dùng fixture ngoại tuyến với luật assignment và audit. [API](api-after.txt) · [S0](s0-after.txt)
