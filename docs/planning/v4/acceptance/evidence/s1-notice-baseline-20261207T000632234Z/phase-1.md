# S1 NOTICE — Baseline Pha 1

Run ID `s1-notice-baseline-20261207T000632234Z`. Định danh source và hash của bản build Web API mode được lưu trong [candidate.json](candidate.json) và [web-assets.json](web-assets.json).

## Kết quả baseline

API PASS 37/37, gồm 12 ca có 10 ID API của NOTICE và 25 ca hồi quy. Nest chạy controller, guard và filter thật trên loopback. Phiên và hàng Prisma là fixture trong bộ nhớ, đồng hồ thời điểm đánh dấu đọc được cố định. Luồng SSE HTTP nhận hai event `ready` và `notifications.changed` với payload rỗng. [API Vitest log](api-vitest.txt)

| Kết quả browser fixture | Ca | Quan sát |
|---|---|---|
| RED | TF-NOTICE-01, TF-NOTICE-03 | Không có GET `/api/auth/realtime` sau khi bảng học tập đã hiển thị. Các bước push và reconnect phía sau chưa được thực thi. |
| RED | TF-NOTICE-04, ca mở màn hình | Badge chưa có trước khi mở chuông dù fixture học viên có hai thông báo chưa đọc. Các bước ở tuyến và viewport sau chưa được thực thi. |
| GREEN | TF-NOTICE-02, nhánh liên kết cũ | Click thông báo về bảng học tập, đóng panel và không gọi API Chat V2. |
| RED | TF-NOTICE-04, ca chuyển vai trò | Đã chuyển sang Gia sư nhưng badge chưa có trước khi mở chuông. Các đối chiếu danh sách sau đó chưa chạy. |
| RED | T-API-100-WEB-LIVE, biến thể fixture lỗi nguồn | Web hiển thị lỗi nguồn nhưng chưa hiện request ID từ API. |

Web chạy trình duyệt thật trên bundle API mode, dùng fixture HTTP/SSE tổng hợp. [Browser TAP](web-node-test.tap)

## Tái hiện

```powershell
# apps/api
node node_modules/vitest/vitest.mjs run test/v4/s1-notice.v4.spec.ts src/auth/auth-realtime.controller.spec.ts test/wallet-notifications-read.spec.ts --reporter=verbose

# apps/web
$env:VITE_DATA_MODE='API'
$env:TNM_LOCAL_API_URL='http://127.0.0.1:3000'
node node_modules/vite/bin/vite.js build --outDir ../../tmp/s1-notice-web-dist
$env:S0_WEB_DIST='../../tmp/s1-notice-web-dist'
node --test --test-reporter=tap tests/v4/flow-notice.test.js
```

Nghiệm thu còn cần DB cô lập để chứng minh lưu trạng thái và RLS, luồng browser FE+BE thật TE-E02-03, các báo cáo `*-WEB-LIVE` và `*-WEB-SYNC` trên cùng ứng viên, đối chiếu tổng unread qua phân trang, kết thúc SSE theo vòng đời phiên và mọi nhánh áp dụng TF-NOTICE.
