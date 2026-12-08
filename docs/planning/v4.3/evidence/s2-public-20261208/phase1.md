# S2 · Public · Pha 1

Baseline chủ động kiểm đỏ là `5351b399ef0787cc2066d15e1be139999c170d21`. API build `2218cb9b7c0f00bafe97cd5404c57351b758c98f816c7ae50df17a979e90d029` và Website API build `d555348989b64214e19bd69a08c81714d6c76daf47edbf4cb6d0067df9930b63` từ nghiệm thu S1. Chromium desktop 1440×900. Các fixture tổng hợp chạy với API, GoTrue và PostgreSQL trên loopback hoặc phản hồi HTTP cô lập tùy ca. [Quyết định về danh mục](../../public-catalog-errata.md)

| Run ID | Kết quả baseline | Nguyên nhân đỏ đã đối chiếu |
|---|---|---|
| `s2-public-p1-http-20261208` | 5 PASS, 5 FAIL | 4 route danh mục trả `401` cho khách. OpenAPI yêu cầu thông tin xác thực cho danh mục. Ba route chi tiết và hai route Admin vẫn từ chối khách và phiên hết hạn đúng tiêu chí. |
| `s2-public-p1-desktop-20261208` | 3 PASS, 9 FAIL | `/learner` và `/tutor` chưa có danh mục API và chưa dùng tham số tiếp nối để lọc sau Auth. Không có trạng thái nguồn danh mục. Quỹ hiện số tiền ở phiên onboarding/limited và trả `0 đ` ở phiên nghiệp vụ khi fixture có số tiền khác 0. |
| `s2-public-p1-live-20261208` | 0 PASS, 1 FAIL | Sau khi seed PostgreSQL cô lập và xác minh API Admin trả `401`, `GET /api/catalog/schools?q=S2-school-lookup` nhận `401` thay cho `200`. Ca dừng tại ranh giới Auth trước bước trình duyệt. |

Fixture desktop cố định môn, cấp học, kỹ năng và trường. Fixture Quỹ dùng `9007199254740993.25`, `0.00` và lỗi `503` kèm mã yêu cầu. Trường hoạt động và trường lưu trữ dùng cùng alias để kiểm truy vấn và quyền dữ liệu. Với S2 Public, timestamp của phiên hết hạn là `2000-01-01`, nằm trước thời điểm chạy.

```powershell
# apps/api
node node_modules/vitest/vitest.mjs run --maxWorkers=1 test/v4/s2-public.v4.spec.ts --reporter=verbose
# apps/web với S0_WEB_DIST và S1_WEB_DIST trỏ vào build Website API của baseline, S1_API_DIST trỏ vào build API
node --test --test-concurrency=1 tests/v4/flow-public.test.js tests/v4/s2-public.api.test.js
node --test tests/v4/s2-public.live.test.mjs
```

Trích kết quả được lưu ở [baseline.txt](baseline.txt). Các lỗi có chủ đích chỉ thuộc baseline trước triển khai. Checklist chưa nhận điểm từ các run này.
