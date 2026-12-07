# V4.3 · đính chính tiêu chí kiểm phạm vi phiên Auth

Áp dụng quy tắc cụ thể của `CC-SEC-04` cho nhánh kiểm ngữ cảnh phiên trong các ca `T-API-…-SCOPE-OWN`. Mẫu ca tổng quát ghi chung `403/404` cho hai tình huống có điểm kiểm tra khác nhau. [Manifest V4.3](integration-manifest.json)

- Phiên hoặc bằng chứng xác thực thiếu, hết hạn hoặc không hợp lệ trả `401`.
- Phiên hợp lệ nhưng `X-Account-Id` hoặc `X-Account-Context` thuộc ngữ cảnh khác hay đã cũ trả `409 AUTH_ACCOUNT_CONTEXT_CHANGED`.
- Phiên và ngữ cảnh hợp lệ nhưng tài nguyên được yêu cầu nằm ngoài quyền trả `403/404` theo hợp đồng của route.

Mỗi ca phải chứng minh dữ liệu ngoài quyền giữ nguyên. Với route lấy toàn bộ phạm vi từ phiên và không nhận định danh tài nguyên đích, ca dùng tình huống ngữ cảnh phiên sai. Với route nhận ID tài nguyên hoặc tài khoản đích, phải kiểm thêm tình huống có ngữ cảnh hợp lệ nhưng đích nằm ngoài quyền.

Phạm vi rà soát S1 gồm `T-API-002`, `003`, `162`, `195`, `196`, `197`, `201`, `202`, `203`, `204`, `205`, `208`, `209`, `213` và `216` với hậu tố `-SCOPE-OWN`. Kiểm tra từng route trước khi ghi kết quả. Biên bản đính chính bổ sung cho các tài liệu V4.3 đã khóa. [Quy tắc theo phiên Auth V5](https://docs.google.com/document/d/1Vxa74mgNXzPyTBm1TXIqhF834UWwzEfkKKtCco66F2o/edit) · [Hồ sơ đối chiếu](evidence/s1-open.md)
