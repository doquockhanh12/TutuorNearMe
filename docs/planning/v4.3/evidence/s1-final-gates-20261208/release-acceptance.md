# TutorNearMe Website · Đóng S1 theo V4.3

Ứng viên nghiệm thu `cf028b4-web-d555348989b64214-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`. Mã nguồn đóng gói từ `cf028b4`, test và bằng chứng tích hợp tới `a944935`. Đối chiếu 474 file đầu vào Website với Git trước khi xác nhận. Bản Website API tái dựng có cùng SHA-256 với bản chạy E01 và E02. API giữ SHA-256 đã chạy trên DB PostgreSQL 17.12 cô lập, 213 migration. [Đối chiếu source](source-check.json) · [Hash bản dựng](build-markers.jsonl)

- 58 API với 227 ID, 10 route desktop, 6 luồng, 8 ID E2E, 8 cổng, 3 cổng SDD, 3 ca cross-cutting và 82 ca Legacy S1 đạt. Theo dõi bằng chứng đã duyệt của từng mục, kể cả các lượt trước bản dựng cuối. Xác nhận hiện hành dựa trên các lượt hồi quy theo nhóm trên ứng viên này. [Chỉ mục bằng chứng gốc theo mục](release-sources.json) · [Kiểm hợp đồng](contract-acceptance.md) · [Cổng tích hợp](integration-acceptance.md)
- E01 4/4, E02 6/6, UID 1/1, Website 42/42 và luồng bổ sung 29/29. HTTP SIGNUP/METHOD 49/49, bộ biên provider và guard 128/128, AUTH-01 với PostgreSQL 31/31, NOTICE 12/12, điều hướng bảo mật 4/4 và alias khiếu nại 66/66. [E01](e01-results.json) · [E02](e02-results.json) · [Các lượt hồi quy](integration-acceptance.md)
- Nhóm test dùng dữ liệu tổng hợp và provider fixture. OTP/SMS và eKYC dùng hồ sơ thử. PayOS thật tắt. Source Website chỉ đọc eKYC. SHA-256 V4.2 và V4.3 cùng đạt, bộ hồi quy S0 12/12 và khóa SDD 35/35. [S0](../s1-primary-profile-20261208/s0-regression.txt) · [SDD](sdd-lock.txt) · [Dấu kiểm baseline](baseline-lock.txt)

Lượt desktop nghiệm thu chỉ dùng kích thước 1440. Nhật ký pha trước có một lệnh smoke kèm viewport 390 do cấu hình mặc định. Bằng chứng phát hành dùng lượt desktop.
