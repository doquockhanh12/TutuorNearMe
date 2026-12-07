# Đối chiếu baseline V4.2 với luồng Auth theo UID

## OPEN · Tiêu chí nghiệm thu API-200

`T-API-200-AUTH-CSRF` yêu cầu HTTP 401 khi chưa có phiên. `T-API-200-SCOPE-OWN` giả định actor đã có vai trò và đang ghi vào tài khoản của actor khác qua `/api/auth/login`. Quyết định dùng cổng đăng nhập chung và API §4.15 yêu cầu người dùng mở phiên trước chọn vai trò bằng credential hợp lệ, kể cả khi chưa có phiên. API kế tiếp mới kiểm UID, grant và vai trò để cấp App Session. [Manifest V4.2](../integration-manifest.json#L26793) · [API §4.15](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Kiểm thử đã xác thực luồng mới trên DB cô lập. Màn hình hiển thị chọn vai trò sau đăng nhập và `/api/auth/me` vẫn trả 401 trước khi chọn. Cần quyết định cách thay tiêu chí và giữ truy vết từ bộ V4.2 đã khóa. Mục này ảnh hưởng `API-200`, `FLOW-SESSION`, `C-03`, `C-04`, `C-07`, `SDD-2` và điều kiện đóng S1.

## OPEN · Endpoint bằng chứng API-196

`T-API-196-WEB-SYNC` cố định trace `POST /api/auth/accounts` cho thao tác mở vai trò. Theo luồng Website mới, việc tạo vai trò bắt đầu trước khi cấp App Session và đi qua `POST /api/auth/account/select/create-role`. Endpoint `POST /api/auth/accounts` yêu cầu App Session. Cần quyết định giữ ca cũ làm regression HTTP và phê duyệt ca Web thay thế cho đường gọi mới. [Manifest V4.2](../integration-manifest.json#L26299) · [API §4.15](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

## OPEN · Mã trạng thái khi cookie và account context lệch nhau

`CC-SEC-04` yêu cầu 401 khi header account/context sai với cookie. Backend trả 401 cho header thiếu hoặc phiên bị thu hồi và 409 `AUTH_ACCOUNT_CONTEXT_CHANGED` khi cookie hợp lệ nhưng context thuộc tài khoản khác. Web dùng 409 để báo tab cũ cần xác thực lại. Ca HTTP cô lập xác nhận cả hai đường từ chối trước mutation. Cần chốt tiêu chí 401 hoặc 409 cho cặp context hợp lệ về định dạng nhưng khác phiên. [Tiêu chí V4.2](checklist-v4.2.json) · [Log HTTP](evidence/s1-auth-browser-20261207/http.log.txt)
