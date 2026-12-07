# Đối chiếu baseline V4.2 với luồng Auth theo UID

Chủ dự án đã chọn ban hành baseline thay thế V4.2 ngày 07/12/2026. Các điều kiện dưới đây đã được chuẩn hóa trong V4.3. V4.2 vẫn khóa SHA-256 và ReadOnly. [Baseline V4.3](../../v4.3/README.md)

## Tiêu chí nghiệm thu API-200 trong V4.2

`T-API-200-AUTH-CSRF` yêu cầu HTTP 401 khi chưa có phiên. `T-API-200-SCOPE-OWN` giả định actor đã có vai trò và đang ghi vào tài khoản của actor khác qua `/api/auth/login`. Quyết định dùng cổng đăng nhập chung và API §4.15 yêu cầu người dùng mở phiên trước chọn vai trò bằng credential hợp lệ, kể cả khi chưa có phiên. API kế tiếp mới kiểm UID, grant và vai trò để cấp App Session. [Manifest V4.2](../integration-manifest.json#L26793) · [API §4.15](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Kiểm thử đã xác thực luồng mới trên DB cô lập. Màn hình hiển thị chọn vai trò sau đăng nhập và `/api/auth/me` vẫn trả 401 trước khi chọn. V4.3 ghi nhận tiêu chí này trong `API-200` và các cổng phụ thuộc.

`T-API-064-AUTH-RBAC` cũng dùng kỳ vọng 401 khi thiếu phiên. `GET /api/auth/csrf` cấp nonce ẩn danh trước đăng nhập và đăng ký. `GET /api/auth/csrf/session` là đường cấp CSRF cho phiên đã xác thực. Hồ sơ E01 dùng cả hai cơ chế trên đúng bước. [Manifest V4.2](../integration-manifest.json) · [Log E01](evidence/s1-auth-browser-20261207/e01.log.txt)

## Endpoint bằng chứng API-196 trong V4.2

`T-API-196-WEB-SYNC` cố định trace `POST /api/auth/accounts` cho thao tác mở vai trò. Theo luồng Website mới, việc tạo vai trò bắt đầu trước khi cấp App Session và đi qua `POST /api/auth/account/select/create-role`. V4.3 thêm `API-307` cho luồng này và giữ hồi quy HTTP cho endpoint `POST /api/auth/accounts` có phiên. [Manifest V4.2](../integration-manifest.json#L26299) · [API §4.15](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

## Mã trạng thái khi cookie và account context lệch nhau

`CC-SEC-04` V4.2 yêu cầu 401 khi header account/context sai với cookie. V4.3 phân biệt 401 cho header thiếu, sai định dạng hoặc phiên đã thu hồi với 409 `AUTH_ACCOUNT_CONTEXT_CHANGED` khi phiên còn hiệu lực nhưng ngữ cảnh sai. Web dùng 409 để báo tab cũ cần xác thực lại. Ca HTTP cô lập xác nhận cả hai đường từ chối trước mutation. [Tiêu chí V4.2](checklist-v4.2.json) · [Log HTTP](evidence/s1-auth-browser-20261207/http.log.txt)
