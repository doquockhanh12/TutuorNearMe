# Full API test evidence — 22/10/2026

## Kết quả thực tế

| Lệnh / phép kiểm tra | Kết quả | Phạm vi chứng minh |
|---|---|---|
| API `npm run build` | PASS | Compile NestJS; không deploy/listen |
| API `npx tsc --noEmit --incremental false` | PASS | Source + test TypeScript |
| API `npx prisma validate` | PASS | Prisma schema hợp lệ; không chứng minh Cloud migration |
| API `npm run lint` | PASS exit 0, có warnings | Không coi warnings là zero; log riêng |
| API `npm test -- --exclude '**/identity/**' --exclude '**/identity*.spec.ts' --exclude '**/authorization/**' --reporter=json --outputFile=../../docs/api/conformance-final-results.json --maxWorkers=2` | **1737 PASS / 0 FAIL / 138 SKIP** | Batch trước cập nhật policy mới; không coi là chạy lại toàn hệ thống sau thay đổi xếp hạng |
| API focused policy/evaluation/rank/HTTP/OpenAPI | **109 PASS / 0 FAIL / 0 SKIP** | Batch mới: 20 policy, 8 service unit, 14 HTTP guard/DTO với RPC doubles, 22 SQL adjudication + integration rank/evaluator thật, 18 SQL rank, 27 OpenAPI |
| Web `npm test -- --test-reporter=junit` | **360 PASS / 0 FAIL / 0 SKIP** | Node frontend regression, bao gồm DEMO và API adapters |
| Web `npm run build` | PASS | Có warning chunk lớn; không phải đo hiệu năng thực tế |
| Browser Learner/Tutor/Admin × 390/1280px | 6 view mocked PASS | Không overflow/browser error; appeal, evaluation, revisioned Admin decision; không phải E2E Cloud |
| HERE thật: Search + timed matrix | 2 HTTP 200 | Hai truy vấn địa danh công cộng, không dữ liệu người dùng; không suy ra SLA |
| Native Staging `tnm_backend`, verified TLS | PASS kết nối/read-only | Không superuser/bypass RLS; không chứng minh mọi business function |
| Staging business E2E / real two-session races | **BLOCKED** | Chưa được duyệt apply 4 migration/fixture; thiếu bộ account hợp lệ |

Tham chiếu [policy/rank JSON mới nhất](conformance-course-rank-results.json), [API batch trước](conformance-final-results.json), [web JUnit](conformance-web-results.xml), [lint log](conformance-lint-results.txt), [DB audit](database-conformance.json), [HERE live](conformance-here-live.json).

## Đợt cập nhật quy tắc khóa 4 tuần và thưởng 48 tuần

Lệnh đã chạy:

```text
apps/api: npm test -- src/lessons/tutor-evaluation-policy.spec.ts src/lessons/tutor-evaluation.service.spec.ts src/lessons/tutor-evaluation.migration.spec.ts src/lessons/tutor-rank.migration.spec.ts src/lessons/tutor-evaluation.http.spec.ts test/openapi.spec.ts --maxWorkers=1 --no-file-parallelism --reporter=json --outputFile=../../docs/api/conformance-course-rank-results.json
apps/web: node --test tests/tutor-evaluation-api.test.js
apps/api: npx tsc --noEmit --incremental false
apps/api: npm run build
apps/api: npm run lint
apps/web: npm run build
```

Focused API: **109 PASS**; frontend adapter: **5 PASS**. Build/typecheck PASS; lint exit 0 vẫn có warnings, frontend build vẫn cảnh báo chunk lớn. Native Staging probe chỉ đọc được chạy lại; 53 local / 48 Cloud / 5 pending và 13 dependency thiếu trên Cloud. Không apply migration hay ghi fixture/ledger trên Cloud.

Regression mới bao gồm: A ngày 1/1 – B ngày 5/1; cùng mốc nhiều lớp chỉ cộng 4 tuần; mất một badge làm hỏng kỳ; +4 reset trước khi +0 bị hạ bậc; 8/16/24 tuần; same-instant NY/UTC qua DST; thiếu nguyên nhóm buổi; khóa hủy chưa từng dạy không đặt anchor; fact review thay đổi không có revision mới phải yêu cầu đối soát; audit/idempotency/ownership/restricted grants. Money test giữ phần lẻ chính xác, không làm tròn hoặc thực sự chuyển tiền phạt/thưởng.

Giới hạn: SQL PostgreSQL nhúng sử dụng dependencies tối thiểu; suite rank riêng có double cho evaluator, còn suite adjudication có một regression dùng actual evaluator và actual rank SQL. Chưa replay toàn bộ migration Supabase, chưa test nhiều connection cạnh tranh hay HTTP Cloud happy path. Chưa chạy lại browser với nội dung policy mới; các ảnh bên dưới thuộc batch trước.

148 HTTP guard cases được chạy lại với tên route đầy đủ (không bị formatter rút gọn), tất cả PASS và ánh xạ được một-một với inventory: [auth boundary evidence](conformance-auth-boundaries.json). `git diff --check` trên các file thuộc batch này PASS; kiểm tra toàn working tree còn báo whitespace ở các file dirty ngoài batch (KYC/Mobile/Admin và một số màn hình khác), được giữ nguyên.

Lần chạy rộng đầu tiên: 1677 PASS, 29 FAIL, 138 SKIP. Các lỗi đã được xử lý qua vòng regression: payload ngày cụ thể/global availability cũ, route tạo lớp gộp cũ, acceptance thiếu operation ID, retirement contract; thêm một lỗi thực do DTO invitation terminal dùng nhầm acceptance DTO. Không bỏ test hay nới assertion authorization/KYC. Payload tích hợp được cập nhật theo route/weekly proposal hiện hành.

## Giới hạn của test database

PGlite chạy PostgreSQL nhúng thật cho SQL mới; fixture chỉ chứa dependencies tối thiểu và một số helper cũ được stub rõ trong test. Kết quả này **không** chứng minh replay toàn bộ migration chain, RLS của toàn bộ schema Supabase, hoặc concurrency nhiều PostgreSQL connection.

Các test atomic money dùng transaction adapters không thay thế PostgreSQL financial E2E. 148 case guard có JWT/session adapters inject; không gọi chúng là phiên đăng nhập Supabase thật.

## UI evidence

- [Learner 390](../../artifacts/api-conformance-20261022/learner-390.png), [Learner 1280](../../artifacts/api-conformance-20261022/learner-1280.png).
- [Tutor 390](../../artifacts/api-conformance-20261022/tutor-390.png), [Tutor 1280](../../artifacts/api-conformance-20261022/tutor-1280.png).
- [Admin 390](../../artifacts/api-conformance-20261022/admin-390.png), [Admin 1280](../../artifacts/api-conformance-20261022/admin-1280.png).

Ảnh dùng dữ liệu tổng hợp/mocked; không chứa bằng chứng KYC hoặc vị trí cư trú thật. Các badge mới hiển thị trực tiếp từ kết quả đánh giá lớp của backend; chưa được dùng để tuyên bố rank toàn cục.

## Chưa chạy

Live authenticated happy path trên Staging mới; đầy đủ rollback/deadlock/2–20 workers; payout/refund/settlement race với ledger thật; email/SMS/provider tiền thật; benchmark dữ liệu lớn. Không Docker, không Production, không seed hoặc migration Cloud trong đợt này.
