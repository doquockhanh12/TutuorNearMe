# S1 V4.3 · Cổng tích hợp trên một bản dựng

Website và API `cf028b4-web-d555348989b64214-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`, Chromium desktop 1440 và PostgreSQL 17.12 loopback. API có 213 migration ứng dụng. PayOS thật tắt, OTP và danh tính dùng fixture.

- `C-06` sáu luồng S1 với 24 ID, cùng tám ID E01/E02. E01 thực thi bốn ca, E02 thực thi sáu ca gồm hai ca bổ sung cho Admin SSE và phiên limited. UID thực thi một ca tạo vai trò thứ hai. [E01](e01-live.txt) · [E02](e02-live.txt) · [UID](../s1-core-providers-20261208/uid-live.txt)
- `SDD-2` 227 ca API, 24 ca luồng, tám ID E2E và khóa SHA-256. HTTP SIGNUP/METHOD 49/49, Web desktop 42/42, hồi quy các luồng desktop 29/29, Auth Provider 128/128. Phiên bản cuối kiểm trên cùng artifact API, Website và migration. Chỉ mục giữ thông tin run gốc và lượt hồi quy tương ứng. [Hợp đồng](contract-acceptance.md) · [HTTP](../s1-core-providers-20261208/http.txt) · [Desktop](../s1-primary-profile-20261208/desktop-after.txt)
- `SDD-3` SDD PASS 35 spec/4 scope, BASE V4.3 và giới hạn tích hợp S0 12/12. Cổng lỗi transport và dữ liệu nguồn đã qua, gồm lỗi mạng và đáp 500/503. Kiểm CC-429-01, CC-SEC-02, CC-SEC-04 và hồi quy canonical/RLS. [SDD](sdd-lock.txt) · [S0](../s1-primary-profile-20261208/s0-regression.txt) · [CC-SEC](security-live.txt) · [API](../s1-auth-boundaries-20261208/contract-http.txt)

Lượt E02 lấy sáu test từ báo cáo chạy chung. Phần E01 của lượt đó có một 429 ở kết nối SSE thứ bảy, sau khi bài kiểm tải lại nhiều trang. E01 chạy trọn lại trên cùng artifact sau commit `7816559`. Bài kiểm dùng kết nối SSE khi mở khu vực nghiệp vụ. Cách cấu hình giới hạn không đổi. [Baseline](e01-sse-baseline.txt)
