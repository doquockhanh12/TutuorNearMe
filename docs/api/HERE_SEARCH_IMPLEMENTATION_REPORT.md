# HERE Geocoding & Marketplace Distance — 2026-10-21

## Kết luận

Đã triển khai source backend/frontend cho HERE Geocoding và Matrix ở hai màn hình tìm kiếm. Unit/HTTP contract tests dùng HERE/DB fixtures; chưa nghiệm thu HERE live hoặc E2E Staging. Không dùng Docker, không seed/reset, không sửa `.env`, không ghi Staging/Production, không chạy backfill hay apply migration.

Nguồn nghiệp vụ: [API Spec hiện tại](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit), các mục 1.1, 2.4 và bảo mật địa chỉ 1.2/2.3, cùng yêu cầu HERE mới nhất. Không thay đổi scheduling/booking/financial rules trong nhiệm vụ này.

## API và luồng đã nối

| API | Thay đổi | Bằng chứng/giới hạn |
|---|---|---|
| `GET /api/tutors` | Mỗi Offering vẫn là một kết quả; `maxDistanceKm=0.1..200`, `sort=distance_asc`; Learner default address lấy từ session; nhiều Tutor origins → một Learner destination | Unit và HTTP contract PASS; chưa gọi HERE live |
| `GET /api/classes` | Tutor base address → nhiều Class Post addresses; radius/sort trước pagination | Unit PASS; Staging thiếu hàm lịch của migration khác, xem blocker |
| `GET /api/classes` với Learner | Giữ scope lớp của chính Learner và SQL pagination; không áp dụng marketplace distance | Unit regression PASS |
| `PATCH /api/learners/me/profile` | Normalize địa chỉ, geocode sau authorization preflight và trước transaction; lưu tọa độ đáng tin cậy vào address thuộc chủ sở hữu | Unit PASS; không gọi provider thật |
| `PATCH /api/tutors/me/profile` | Geocode base address tương tự; vẫn revalidate và lock bên trong transaction | Unit PASS; không thay quyền KYC/moderation |

Search trả `distanceKm`, `travelMinutes`, `distanceStatus`. Status: `available`, `online`, `missing_coordinates`, `unavailable`, `unreachable`. Không trả địa chỉ, address ID, latitude hoặc longitude trong search. Owner profile mutation có `geocodingStatus=resolved|unresolved`; không trả tọa độ. Không nhận Learner ID hay tọa độ tùy ý qua search query.

Geocode chỉ nhận một kết quả house-number đủ tin cậy, không nội suy: query score ≥0.9, house number score 1, street score ≥0.9. Địa chỉ mơ hồ/không đạt trả unresolved; không đoán tọa độ. Đây là ngưỡng kỹ thuật bảo thủ, không phải xác minh danh tính/địa chỉ cư trú. Tọa độ làm tròn 6 chữ số thập phân theo schema hiện có. Learner lưu lại cùng địa chỉ có tọa độ quá hạn sẽ tạo address mới khi geocode thành công; không sửa lịch sử address cũ.

## Pipeline và giới hạn

1. PostgreSQL áp dụng visibility, môn/cấp học/format/fee/text và quyền sở hữu hiện hành.
2. Radius dùng bounding box bảo thủ trên tọa độ còn hạn để giảm ứng viên. Bounding box không được trả thành quãng đường đường bộ.
3. Khi radius/sort ảnh hưởng toàn bộ tập kết quả: đọc tối đa 201 ứng viên; vượt 200 trả `422 DISTANCE_SEARCH_TOO_BROAD`, yêu cầu thu hẹp bộ lọc. Không âm thầm cắt tập rồi báo đã sắp xếp toàn hệ thống.
4. Lấy tọa độ theo lô và kiểm tra address owner. Không query/call HERE từng Offering.
5. Matrix tối đa 50 cặp mới mỗi lần, deduplicate cặp có hướng. Lọc road distance chính xác, sort deterministic theo ID, rồi mới pagination/hasMore. Không làm tròn khoảng cách trước kiểm tra radius.
6. Không dùng radius/sort distance: giữ pagination SQL rồi bổ sung estimate cho trang và một hàng lookahead của pagination hiện hữu.

Online miễn radius. Thiếu tọa độ thì null; không được coi là 0 km. Radius loại kết quả offline chưa có tọa độ. Nếu provider thất bại làm tập radius/sort không thể tính đầy đủ, trả `503 DISTANCE_SERVICE_UNAVAILABLE`, không trả một trang kết quả đã lọc thiếu. Tìm thông thường vẫn trả kết quả với estimate null.

Routing dùng `car`, `fast`, `departureTime=any`: đây là ước lượng đường đi, không phải dự báo giao thông theo giờ học hoặc chứng minh khả thi lịch di chuyển. Không nối service này vào scheduling engine.

## HERE contract, quota và cache

- [Matrix v8 endpoint](https://docs.here.com/routing/reference/postmatrix-1): `POST https://matrix.router.hereapi.com/v8/matrix?async=false`, API key chỉ phía backend. Flexible/world, không trộn `profile` với tham số không tương thích.
- [Matrix modes/limits](https://docs.here.com/routing/docs/matrix-v8-intro): world flexible hỗ trợ hình dạng nhỏ phù hợp 1×50 và 50×1 đang dùng; [row-major indexing](https://docs.here.com/routing/docs/matrix-v8-get-started). Không dùng giá trị của cell có lỗi, kể cả route-with-violations.
- [Geocode v1](https://docs.here.com/geocoding-and-search/reference/get_geocode), [scoring](https://docs.here.com/geocoding-and-search/docs/code-geocode-scoring): `/v1/geocode`, giới hạn VNM và 2 kết quả để kiểm tra mơ hồ.
- [Public RPS guidance](https://www.here.com/get-started/pricing/rps-limits-excluded-use-cases): code giới hạn một request provider đồng thời/process, khoảng cách Matrix ≥1100 ms, Geocode ≥210 ms. **Chưa xác minh plan, entitlement, quota còn lại hoặc mức phí của tài khoản HERE thực tế.** Không khẳng định miễn phí.
- Không thấy Redis hiện hữu. Dùng hai process caches giới hạn 1.000 entry/cache, TTL tối đa 5 phút; cache key chứa direction/mode/departure/coordinates. Timer tự xóa cả keys/values kể cả khi idle; cleanup khi module đóng. Không ghi cache vào disk/log.
- Queue trong process tối đa 8 request chờ/chạy; quá tải trả unavailable. Queue wait tối đa 10 giây; network timeout Matrix 8 giây, Geocode 6 giây. Một chuỗi Matrix không bắt đầu batch mới sau budget 15 giây; một call đang chạy có thể kết thúc muộn hơn budget đó.
- 401/403 cooldown 30 giây; 429 dùng Retry-After dạng giây, tối đa 60 giây; network/5xx cooldown 5 giây. Không tự retry request gây thêm quota. Request mới của người dùng sau cooldown có thể thử lại.
- [HERE Platform terms](https://legal.here.com/us-en/terms/here-platform-terms) có giới hạn lưu kết quả và ngoại lệ theo sản phẩm/khu vực. Code dùng cache ngắn và chỉ dùng tọa độ DB có `updated_at` trong 29 ngày; tọa độ cũ trả null. **Hết hạn sử dụng không tự xóa tọa độ đã lưu trong DB.** Vận hành phải phê duyệt maintenance refresh/purge và kiểm tra hợp đồng/quy định áp dụng trước triển khai live. Chưa có bằng chứng xác nhận điều khoản/headers của thuê bao cụ thể.
- Giới hạn là per-process; triển khai nhiều replica phải có quota/rate limiter chia sẻ trước khi tăng tải. Không thêm Redis/Docker trong task này.

### Số HTTP request HERE được unit test xác nhận

| Trường hợp cache lạnh, provider thành công | Matrix requests |
|---|---:|
| 1 cặp tọa độ | 1 |
| 20 điểm đến khác nhau | 1 |
| 51 điểm đến khác nhau | 2 |
| 200 điểm đến khác nhau | 4 |
| Hai Class Post cùng cặp tọa độ | 1, dùng chung cell |
| Hai Offering cùng Tutor | Một lookup Tutor/address theo lô; một cell đường đi, vẫn hai Offering |
| Cặp có hướng đã có cache | 0 request bổ sung |
| Thiếu key hoặc tọa độ | 0 |

Tối đa 4 Matrix calls/search, không phải 4 calls/trang bắt buộc. Mỗi lần geocode một địa chỉ: 0 khi cache hit/thiếu key/input không hợp lệ; tối đa 1 khi cache miss được admission. Toàn bộ số trên là mock call counts, không phải đo quota live.

## Database Staging — kiểm tra read-only

Đã xác minh target `gxplhjprdiomwdrmjwge` bằng Supabase MCP, chỉ SELECT metadata/counts:

| Kiểm tra | Kết quả |
|---|---|
| `user_addresses.latitude/longitude` | Có sẵn numeric(9,6) |
| `user_addresses_lat_lon_idx` | Tồn tại |
| Address RLS | Bật |
| `tnm_backend` SELECT/INSERT latitude | Có |
| `tnm_backend` UPDATE latitude | Không; không cấp thêm quyền |
| PostGIS | Chưa có; không tự cài |
| Address rows / geocoded rows | 0 / 0 |
| Migration history | 48 migrations |
| `tnm_private.class_post_schedule_public(uuid)` | Không tồn tại |

Không cần migration HERE mới vì schema và INSERT grants hiện hữu đáp ứng luồng profile append-address. Không apply hai migration attendance/scheduling đang pending. Hàm lịch lớp thiếu làm API Class Search source hiện tại chưa thể nghiệm thu Staging, độc lập với Matrix.

Kết nối riêng qua `apps/api/.env` đã qua guard xác nhận target Staging và username `tnm_backend`, nhưng pooler trả PostgreSQL code **XX000 ở bước kết nối**. Chưa chạy được truy vấn bằng connection runtime đó. Metadata grants từ MCP không được coi là bằng chứng runtime DB authentication/RLS PASS. Không thay mật khẩu, grants, role, port hay URL để vượt lỗi.

`HERE_API_KEY` đã xác nhận có cấu hình bằng boolean; không in giá trị, không gọi provider live. Không kết nối Production.

## Backfill riêng, chưa chạy

File `apps/api/test/here-address-maintenance.mjs`:

```powershell
cd D:\IE106_tutor_near_me\apps\api
node test/here-address-maintenance.mjs --dry-run
# Chỉ sau khi được phép, có credential bảo trì phù hợp và chấp thuận quota:
npm run build
node test/here-address-maintenance.mjs --apply
# Dùng nextCursor của lô trước nếu có:
node test/here-address-maintenance.mjs --apply --after=<nextCursor>
```

Mỗi lô tối đa 20 address, provider giới hạn tốc độ như trên. Guard chặn sai project/protocol và connection-string override qua query. Không nhận key/credential từ CLI. Mặc định dry-run không gọi HERE/ghi DB; apply cần `HERE_BACKFILL_DATABASE_URL` trong secret environment nếu runtime credential thiếu UPDATE. Không tự cấp quyền runtime. Conditional update theo ID/address/timestamp tránh ghi đè sửa đổi đồng thời. Lỗi refresh không biến tọa độ cũ thành hợp lệ; lần bảo trì được phép sẽ clear giá trị cũ không xác minh được. Không chạy khi Nest khởi động. Script không phải cron job tự động; chủ dự án phải duyệt lịch bảo trì/retention riêng.

Đã chạy bốn test guard bằng URL tổng hợp để chứng minh từ chối trước khi kết nối. Chưa chạy dry-run có DB, chưa chạy apply/backfill do runtime connection đang lỗi và chưa có phê duyệt tiêu quota/quyền bảo trì.

## Files thuộc thay đổi HERE

Tạo mới:

- `apps/api/src/common/here-location.service.ts` (hoàn thiện bản khởi tạo chưa commit), `here-location.service.spec.ts`.
- `apps/api/src/common/marketplace-distance.service.ts`, `marketplace-distance.spec.ts`, `location.module.ts`.
- `apps/api/test/location-fixture.ts`, `here-address-maintenance.mjs`, `here-address-maintenance.spec.ts`.
- `apps/web/src/api/distance.js`, `apps/web/tests/here-search.test.js`.
- Báo cáo này.

Sửa source:

- `apps/api/src/tutors/discovery/tutor-discovery.controller.ts`, `tutor-discovery-query.dto.ts`, `tutor-discovery.service.ts`.
- `apps/api/src/classes/classes-read.service.ts`, `dto/class-search-query.dto.ts`, `classes.module.ts`.
- `apps/api/src/learners/learners.service.ts`, `learners.module.ts`.
- `apps/api/src/tutors/tutors.service.ts`, `tutors.module.ts`.
- `apps/web/src/api/search-query.js`, `learner.js`.
- `apps/web/src/features/learner/LearnerSearch.jsx`, `TutorCard.jsx`.
- `apps/web/src/features/tutor/TutorClassSearch.jsx`.
- `apps/api/test/export-openapi.mjs`, `openapi-responses.mjs`, `openapi.spec.ts`; tái xuất `docs/api/openapi.json` và `PRODUCTION_ENDPOINT_INVENTORY.md` (tên file có sẵn, không hàm ý đã deploy Production).

Tests/fixtures tương thích DI và contract hiện tại:

- `apps/api/src/learners/learners.service.spec.ts`.
- `apps/api/src/tutors/tutor-profile-update.spec.ts`, `tutor-profile-read.spec.ts`, `tutor-subjects.service.spec.ts`, `tutor-setup.spec.ts`.
- `apps/api/src/tutors/discovery/tutor-discovery.service.spec.ts`, `offering-detail.spec.ts`.
- `apps/api/src/classes/classes-read.service.spec.ts`.
- `apps/api/test/backend-driven-core.spec.ts`, `discovery-query.http.spec.ts`, `discovery-phase2.http.spec.ts`, `offering-lifecycle.integration.spec.ts`, `profiles-phase2-availability.spec.ts`, `profiles-phase2.http.spec.ts`, `tutor-setup.integration.spec.ts`, `read-api.db.e2e-spec.ts`.

Các thay đổi dirty khác của tác vụ trước/UI đồng thời được giữ nguyên; không nhận là thay đổi HERE. Không sửa migration cũ trong task này.

## Kết quả kiểm thử thực tế

| Gate | Kết quả |
|---|---|
| Backend focused Vitest, 19 files | **207 PASS, 20 SKIP, 0 FAIL**; lần cuối 18:46:45, duration 35.10 giây |
| HERE provider tests sau mở rộng 1/20/51/200 điểm | 20 PASS |
| Frontend Node tests, 8 files | 43 PASS, 0 FAIL, 0 SKIP |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` | PASS |
| Backend `npm run build` | PASS |
| Frontend `npm run build` | PASS, 2075 modules; còn warning chunk >500 kB |
| Oxlint type-aware trên các TS HERE/callers/tests đã sửa | PASS |
| `node --check test/here-address-maintenance.mjs` | PASS |
| OpenAPI export + contract tests | PASS, 149 operations / 169 schemas; không thêm route HTTP |
| Diff whitespace trong phạm vi HERE | PASS; toàn worktree có whitespace ngoài scope, không tự sửa |
| Supabase metadata read-only | PASS theo bảng trên |
| Runtime `tnm_backend` DB connection | BLOCKED, PostgreSQL XX000 |
| HERE live request / browser E2E / backfill / Cloud migration | NOT RUN |

20 SKIP là các bài DB-gated trong `offering-lifecycle.integration.spec.ts` và phần PostgreSQL thật của `discovery-query.http.spec.ts`. Không bật disposable/local harness, không đổi điều kiện skip và không coi mock là DB integration PASS.

Các lỗi test ban đầu được sửa gồm fixture DI HERE, HTTP contract đang dùng Tutor-profile rows thay vì Offering rows và kỳ vọng endpoint availability đã retired. Vẫn giữ assertions authentication/role/KYC, visibility và private-field projection; thay kỳ vọng availability bằng 410 theo source/spec hiện tại. Không bật lại global availability để làm test PASS.

Lệnh tái hiện focused backend (chạy từ `apps/api`):

```powershell
npm test -- --maxWorkers=1 --no-file-parallelism src/common/here-location.service.spec.ts src/common/marketplace-distance.spec.ts src/learners/learners.service.spec.ts src/tutors/tutor-profile-update.spec.ts src/tutors/tutor-profile-read.spec.ts src/tutors/tutor-subjects.service.spec.ts src/tutors/discovery/tutor-discovery.service.spec.ts src/tutors/discovery/offering-detail.spec.ts src/classes/classes-read.service.spec.ts src/tutors/tutor-setup.spec.ts test/backend-driven-core.spec.ts test/discovery-query.http.spec.ts test/discovery-phase2.http.spec.ts test/tutor-setup.integration.spec.ts test/profiles-phase2-availability.spec.ts test/profiles-phase2.http.spec.ts test/offering-lifecycle.integration.spec.ts test/openapi.spec.ts test/here-address-maintenance.spec.ts
```

Frontend (từ `apps/web`):

```powershell
node --test tests/here-search.test.js tests/learner-api.test.js tests/tutor-route-loaders.test.js tests/tutor-api-adapters.test.js tests/attendance-api.test.js tests/invitations-api.test.js tests/weekly-schedule-contract.test.js src/features/scheduling/weeklySchedule.test.js
npm run build
```

## Kiểm thử thủ công sau khi gỡ blocker

1. Sửa kết nối runtime Staging bằng credential hợp lệ qua kênh secret, không nới quyền. Migration lịch ngoài scope cần review/phê duyệt riêng trước API classes live.
2. Sau khi duyệt quota HERE: lưu địa chỉ đầy đủ trong hồ sơ Learner và Tutor; kiểm tra owner response `geocodingStatus`. Unresolved cần bổ sung địa chỉ rõ hơn, không nhập tọa độ giả. Cần Class Post chọn đúng địa chỉ thuộc Learner.
3. Mở Learner Search: chưa bấm Search thì không có `/api/tutors` request. Chọn điều kiện, bán kính, khoảng cách gần nhất rồi bấm Search. Kiểm tra các Offering cùng Tutor vẫn riêng biệt và có estimate; đổi trang giữ nguyên query. Network response không có địa chỉ/tọa độ riêng tư.
4. Mở Tutor Find Students: chưa bấm Search thì không có marketplace classes fetch. Search radius/sort, đổi trang; so sánh hướng Tutor→Class address. Learner xem lớp mình không chịu radius.
5. Online hiển thị “Trực tuyến”, radius không áp dụng. Thiếu tọa độ hiển thị “Chưa xác định khoảng cách”. Provider lỗi ở radius/sort phải hiện lỗi, không hiển thị trang lọc thiếu như thành công; search thường có thể trả null estimates.
6. Xác minh plan/quota, cách thức refresh/xóa tọa độ theo terms, rate limiting chung nếu có nhiều replica. Chưa có benchmark trên dữ liệu lớn/latency live; không tuyên bố production-ready.
