> **HISTORICAL EVIDENCE ONLY — không phải yêu cầu Codex.** Nghiệp vụ lấy từ prompt hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Mốc thời gian, policy cũ, PASS/BLOCKED và báo cáo kiểm thử dưới đây chỉ là bằng chứng giai đoạn trước, không xác nhận production hoặc mâu thuẫn với đặc tả mới.

# Staging Admin & P0 Financial E2E Closeout

Ngày thực hiện: 19/10/2026, Asia/Bangkok. Project duy nhất: **`axluynjbepziayabjlnv` — TutorNearMe-Staging**, PostgreSQL 17.

**Kết luận: P0 FINANCIAL E2E PASSED — phạm vi Staging closeout của nhiệm vụ này.** Đối soát cuối lúc 14:18 ngày 19/10/2026 (07:18 UTC). **35/35 scenario groups bắt buộc PASS ở lần kiểm chứng cuối**, không còn FAIL/BLOCKED trong ma trận closeout bên dưới. Lịch sử lỗi và các giới hạn ngoài phạm vi vẫn được giữ rõ. Đây không phải nghiệm thu Production hoặc khả năng khôi phục thảm họa. Không Docker, database local, Production, commit, push hoặc deploy API Cloud. NestJS/Vite chạy thông thường tại loopback và dùng PostgreSQL/Auth/Storage Staging thật.

## 1. Năm Admin đã tạo và kiểm chứng

| Email | Auth + app link / email confirmed | Role/status | Login | Dashboard/Finance | Super Admin / participant Wallet |
|---|---|---|---|---|---|
| `dquockhanh2005+tnm-admin02@gmail.com` | PASS | admin / active | 200 | 200 / 200 | 403 / 403 |
| `dquockhanh2005+tnm-admin03@gmail.com` | PASS | admin / active | 200 | 200 / 200 | 403 / 403 |
| `dquockhanh2005+tnm-admin04@gmail.com` | PASS | admin / active | 200 | 200 / 200 | 403 / 403 |
| `dquockhanh2005+tnm-admin05@gmail.com` | PASS | admin / active | 200 | 200 / 200 | 403 / 403 |
| `dquockhanh2005+tnm-admin06@gmail.com` | PASS | admin / active | 200 | 200 / 200 | 403 / 403 |

Tạo bằng **POST `/api/super-admin/admins`**, qua cookie/CSRF/JWT/session registry của Super Admin thật. Năm POST đều 201; không insert `auth.users`, giả actor SQL, nâng role tài khoản cũ hay dùng service-role thay quyền HTTP. Kiểm tra trước từng create: cả Auth và app chưa có email mục tiêu. Supabase giữ năm alias riêng biệt. Tổng sau provisioning: **6 Admin active + 1 Super Admin active**.

Thông tin đăng nhập nằm trong **`apps/api/.env.staging.admin-tests.local`**, khóa `AUTH_STAGING_ADMIN02_EMAIL/PASSWORD` đến `ADMIN06`. Năm mật khẩu khác nhau, sinh bằng `crypto.randomBytes`, 36 ký tự, đủ bốn nhóm ký tự. File đã được xác nhận Git ignore trước khi ghi, Windows ACL chỉ cấp quyền cho tài khoản người dùng hiện tại. Chỉ lưu credential sau khi xác nhận Auth/app đã tạo. File Super Admin cũng được Git ignore và đặt ACL riêng. Không có mật khẩu trong báo cáo này.

Evidence: [admin-provisioning.json](../../artifacts/staging-test/p0-closeout-20261019T052200/admin-provisioning.json), `admin02-identity.json` đến `admin06-identity.json` và HTTP requestIds trong `checks.json` cùng thư mục.

## 2. Phạm vi, fixture và migration

Namespace chính: **`p0-closeout-20261019T052200`**; các subrun riêng `-security`, `-admin-routes`, `-evidence`, `-provider`, `-deadlines`, `-token-expiry` để tách evidence. HTTP dùng phiên thật của Learner02/Tutor02, năm Admin mới và Super Admin hiện có. Tutor03 đã active/verified/approved từ trước; chỉ thêm allowlist sandbox cho đúng fixture này, có audit. Không thay role, KYC, approval hoặc hạn chế tài khoản để vượt quyền. Hai Tutor ứng tuyển qua API; hai lệnh Learner Accept cạnh tranh, vì quyền chọn ứng viên thuộc Learner.

Một class mới được chuẩn bị moderation bằng SQL có điều kiện đúng ID/owner/namespace, kèm `staging.fixture.class.moderated`. Source chưa có mutation API duyệt class; đây là **fixture setup**, không phải positive test Admin moderation API.

| Migration | Thực hiện trên Staging | Mục đích |
|---|---|---|
| `20261018222651_staging_closeout_transaction_fault_guards.sql` | Đã apply sau dry-run chỉ có đúng file này | Trigger fail-only cho năm điểm lỗi native PostgreSQL; chỉ đúng namespace, fixture, runtime session và thời hạn thử nghiệm |
| `20261018222959_remove_staging_closeout_fault_guards.sql` | Đã apply sau dry-run riêng | Gỡ đúng năm trigger và function thử lỗi; không xóa bảng, ledger hoặc migration history |

CLI tạo version thật bằng `supabase migration new`; không đặt timestamp giả. Migration nền `20261018081009` và bản sửa `20261018144152` đã có từ trước, không apply lại. Sau cleanup: function/trigger thử lỗi còn **0/0**; kiểm tra cuối xác nhận **42/42 local/remote migration versions khớp**, dry-run trả `upToDate=true`, không migrations/seeds/roles pending. Không nới grants/RLS; function thử lỗi đã REVOKE EXECUTE khỏi runtime/anon/authenticated/service_role, `search_path=pg_catalog`, và chỉ được kích hoạt bởi temporary Nest test host đã qua guards thật.

Checkpoint trước instrument: **161 ledger transactions / 322 entries** tại `pre-fault-checkpoint.local.json`; baseline trước closeout: **155 / 310**. Đây là checkpoint tài chính, **không phải full backup**. Phục hồi instrument là migration cleanup đã thực hiện; không sửa posted ledger.

## 3. Các ca đã có bằng chứng thực tế

| ID | Scenario | Actual | Trạng thái |
|---|---|---|---|
| A01–A05 | Năm Admin riêng biệt | Create 201; login/Admin GET 200; sai quyền 403 | PASS |
| A06 | Super Admin thật không kế thừa quyền tài chính | Admin Finance / participant Wallet đều 403 | PASS |
| F01 | Request chưa trả tiền không được match | Accept 409 `TUITION_NOT_FUNDED`; pending, 0 lesson/confirmed; hủy không ledger | PASS |
| F02 | Hai Tutor hợp lệ cạnh tranh một class | Một Accept 200, một 409; hai lessons, full reservation 400.000, chỉ một debit | PASS |
| F03 | Lỗi sau ledger leg đầu | SQL marker ghi đúng 1 leg trước exception; HTTP 503; rollback hoàn toàn | PASS |
| F04 | Lỗi sau ledger leg sau | SQL marker ghi đúng 2 legs; HTTP 503; rollback hoàn toàn | PASS |
| F05 | Lỗi ngay khi insert receipt | Receipt/hold đã tạo bên trong transaction; toàn bộ rollback | PASS |
| F06 | Lỗi sau escrow allocation đầu | Đúng 1 allocation bên trong SQL; booking/escrow rollback; retry đủ ba lessons/escrows | PASS |
| F07 | Lỗi tại deferred pre-commit | Receipt tồn tại bên trong transaction nhưng commit bị hủy; không mất tiền/receipt mồ côi | PASS |
| F08 | HTTP response mất sau commit | Proxy cắt socket sau upstream 200 và receipt đã tồn tại; cùng operationId retry chỉ một hold | PASS |
| F09 | Provider timeout/response loss/retry thật | Timeout 5s trước callback không credit; callback đã commit nhưng mất response; retry cùng payment không credit lần hai | PASS sau sửa contract |
| C01 | Năm Admin, cùng quyết định | Một 201, bốn 409; kết quả refund | PASS |
| C02 | Mười lượt, năm Admin, quyết định đối nghịch | Một 201, chín 409; **refund thắng**; không đồng thời release | PASS |
| C03 | Hai Admin cố đổi kết quả terminal | Hai 409; ledger và receipts không đổi | PASS |
| S01 | Role guard toàn bộ 36 Admin/Super Admin operations | 180 cặp operation/role có kết quả đúng; positive reads và invalid DTO/UUID probes được phân biệt | PASS |
| S02 | CSRF, IDOR, forged input/JWT | 403/404/400/401; không đổi financial rows/receipts | PASS |
| S03 | Runtime DB role thật | `tnm_backend`, không superuser/BYPASSRLS; direct writes sáu bảng bị `42501`; internal functions không được EXECUTE | PASS |
| S04 | Ảnh private tồn tại thật | Owner có một row; hai user khác HTTP 404/RLS 0; hash/size khớp; public URL bị chặn; signed URL 60s hết hạn | PASS |
| S05 | JWT ký thật hết hạn tự nhiên | Trước exp 200; sau exp+10s 401; refresh 200 → wallet 200; DB revocation xảy ra sau lần 401 hết hạn | PASS |
| S06 | Logout và revoked-cookie replay | Các phiên mới logout 204; replay 401, gồm lượt final audit | PASS |
| S07 | Expiry vs Accept | Accept 409; expiry thắng, 0 lessons, đúng một refund 200.000 | PASS |
| S08 | Expiry vs Cancel | Cancel 200; expired/cancelled, 0 lessons, đúng một refund 200.000 | PASS |
| B01 | Backup/PITR inventory | API/CLI thật: PITR tắt, không backup được liệt kê; không suy ra restore đã PASS | PASS inventory |
| UI01 | Explicit funding → Tutor Accept → reload | Cookie/CSRF API thật; double-click chỉ một fund request | PASS |
| UI02 | Learner nạp và hoàn tiền sandbox | Nạp 1.000 rồi hoàn 1.000 bằng UI, số dư trở lại chính xác | PASS |
| UI03 | Tutor payout | Rút 30 triệu fixture bị chặn; 10.000 từ earnings hợp lệ được paid sandbox | PASS |
| UI04 | PNG/report → Learner assessment/approve | Ảnh private thật; settlement; reload giữ trạng thái; rating 1 không giảm học phí | PASS |
| UI05 | Tutor03 report → Learner contest → Admin refund | Disputed/open đã lưu; Admin02 UI resolve 201; đăng nhập mới xem private image/refunded, không còn nút quyết định | PASS |
| UI06 | PNG hỏng | Thông báo tiếng Việt; không tạo upload intent | PASS sau sửa |
| UI07 | Tên Tutor của lesson | Dùng display name có sẵn từ API lesson, không tải toàn bộ profile | PASS sau sửa |
| R01 | Đối soát cuối và audit từng quyết định | 184 posted / 368 entries; net 0; bốn workflows terminal mỗi cái đúng một audit/posting | PASS |

Đây là **scenario groups**, không cộng raw HTTP retries thành số scenario mới. `admin-release-race.json` là tên fixture; kết quả thực tế của cuộc đua là refund, không được diễn giải thành release PASS. Positive release đã có ở baseline trước, không được nhận là một release mới của closeout.

Role coverage: 14 list/summary operations đã kiểm tra Admin 200 và bốn loại caller còn lại; 22 operations còn lại kiểm tra role guards với UUID/DTO không hợp lệ để không sửa bản ghi ngoài fixture. **400 của role hợp lệ không chứng minh nghiệp vụ mutation đã hoàn tất.** Create Admin, funding/booking, completion/assessment, resolve/refund và payout có positive HTTP/DB evidence riêng.

Đối chiếu OpenAPI xác nhận **180/180 cặp role/operation duy nhất**, lưu tại `admin-role-coverage.json`. Tổng **35 scenario groups cuối: 35 PASS, 0 FAIL, 0 BLOCKED, 0 NOT RUN**. Raw events riêng: **791 PASS / 14 FAIL / 0 BLOCKED / 1 NOT RUN**, bao gồm login, cleanup, retries, regression RED và harness/setup failures; không được diễn giải 766 thành số ca nghiệp vụ. Một NOT RUN lịch sử là class chờ moderation, sau đó setup đúng scope và class race đã PASS. Xem `raw-event-accounting.json`; không xóa lịch sử để trình bày toàn bộ lượt chạy đều xanh.

| Bằng chứng | Scenario tương ứng |
|---|---|
| `admin-provisioning.json`, `admin02-identity.json` … `admin06-identity.json` | A01–A05, Auth/app links và positive Admin calls |
| `admin-role-coverage.json`, subrun `-security/`, `-admin-routes/` | A06, S01–S03; HTTP status/code/requestId và restricted-role probes |
| `objects.json.twoTutors.result`, `checks.json` | F01–F02, unpaid admission và hai Tutor |
| `sql-fault-evidence.json`, `pre-fault-checkpoint.local.json` | F03–F07, marker SQL thực và rollback/retry |
| `objects.json`, `checks.json`, subrun `-provider/` | F08–F09, committed response loss và signed provider callback |
| `admin-refund-race.json`, `admin-release-race.json`, `p0-final-audit.json` | C01–C03, actor thắng khớp DB decision/audit |
| subrun `-evidence/evidence-access.json` | S04, ảnh thật, hash/size/RLS và signed URL hết hạn |
| subrun `-token-expiry/checks.json`, `session-expiry-proof.json` | S05–S06, genuine JWT exp và refresh/revocation |
| subrun `-deadlines/checks.json` | S07–S08, bốn worker, DB timestamps và một refund/request |
| `browser-closeout/checks-*.json`, `ui-dispute-locked.json`, `ui-admin-refund-reloaded.json`, PNG | UI01–UI07; mutations và reload thực, 1440/1024/390/320 px |
| `final-reconciliation.json`, `p0-final-audit.json` | R01 và toàn bộ số liệu đối soát cuối |
| `backup-inventory-final.json`, `migration-history-final.txt`, `migration-dry-run-final.txt` | B01 và deployment/cleanup cuối |

### Concurrency cuối

| Race | Workers | Thành công / conflict | Kết quả DB | Thời gian |
|---|---:|---|---|---:|
| Cùng refund, năm Admin khác nhau | 5 | 1 × 201 / 4 × 409 | Một refund; Admin03 thắng | 3.206 ms |
| Release/refund đối nghịch, năm Admin | 10 | 1 × 201 / 9 × 409 | Một refund; Admin04 thắng | 3.539 ms |
| Hai Tutor, Learner Accept hai application | 2 | 1 × 200 / 1 × 409 | Một pairing, 400.000 full funding, hai lesson/escrow | Xem HTTP events |
| Expiry/Accept + Expiry/Cancel | 4 | Accept 409, cancel 200, hai expiry true | Tổng refund 400.000, 0 lesson, không double refund | 1.245 ms |

Không có deadlock/lock-timeout hoặc duplicate posting được ghi nhận trong các race này. Các loser trả conflict `LESSON_FUNDING_REQUIRED` khi winner đã refund, không được xem là một refund khác. Hai Admin replay terminal đều 409 và financial digest/receipts không đổi. Đây là concurrency có giới hạn, không phải capacity/stress benchmark.

## 4. Lỗi xác nhận và sửa

### FIN-CLOSEOUT-01 — mã kết quả provider chưa xác nhận bị mất

- **Root cause:** `ApiErrorFilter` chỉ cho hai mã 5xx đi qua. `PaymentsService.deliver()` trả `SANDBOX_PROVIDER_DELIVERY_PENDING` nhưng HTTP thành `SERVICE_UNAVAILABLE`, khiến mapping hướng dẫn retry cùng payment không được sử dụng.
- **RED CONFIRMED:** live provider timeout thất bại assertion về code; regression HTTP `preserves the safe provider pending classification...` thất bại trước sửa.
- **Fix:** chỉ thêm mã công khai này vào allowlist; message cố định an toàn, không echo provider payload. Unknown 5xx vẫn bị che. Không thay posting/authorization.
- **Verification:** 14 HTTP error-contract tests PASS; live timeout trước callback, mất response sau callback commit, retry và full deposit refund PASS. Intent cũ được dùng lại, không tạo intent mới để che lỗi.
- **Invariant:** không được biến trạng thái kết quả chưa xác nhận thành khẳng định thanh toán thất bại; không post lại một payment đã hoàn tất.

### UI-P0-IMG-01 — lỗi decode ảnh hiển thị tiếng Anh nội bộ

- **RED CONFIRMED:** browser chọn file giả PNG, nhận `The source image could not be decoded.`.
- **Fix:** `LessonCompletionPanel` đổi DOMException thành hướng dẫn tiếng Việt; giữ kiểm tra MIME/size và quy trình upload.
- **Verification:** browser rerun PASS, upload intent không được gọi khi decode thất bại; bốn viewport không overflow.
- **Invariant:** ảnh hỏng không tạo evidence intent và không hiện thông báo trình duyệt khó hiểu cho người dùng.

### UI-P0-NAME-01 — tên Tutor bị mất trong chi tiết lesson

- **Root cause:** API và `mapLesson` đã có `tutorName`, nhưng calendar/modal chỉ tìm trong global profiles không được preload.
- **RED CONFIRMED:** browser đối chiếu display name từ authorized lesson API với dialog, assertion thất bại trước sửa.
- **Fix:** ưu tiên `lesson.tutorName` ở calendar, conflict labels và modal; không tải thêm database/profile list.
- **Verification:** browser rerun PASS và screenshot bốn viewport; frontend build và adapter tests PASS.
- **Invariant:** tên participant của lesson không phụ thuộc việc mở màn hình discovery trước đó.

### FIN-CLOSEOUT-02 — đọc ảnh private gặp transaction hết thời gian trả 500

- **RED CONFIRMED live:** GET Admin evidence trả 500 `INTERNAL_ERROR`, requestId `8b1ea534-305c-4064-b59c-eb90ed3a1283`; log backend ghi `P2028`, duration 6.316 ms. Không có thay đổi tiền/decision ở request đọc này.
- **Root cause trong source:** transaction authorization của `signedEvidence()` chưa đặt budget, dùng mặc định Prisma 5 giây; `PaymentsService.run()` không ánh xạ `P2028`, nên lỗi transaction đi ra 500. [Prisma 7 transaction options](https://www.prisma.io/docs/orm/v7/reference/prisma-client-reference#transactionoptions) cho phép cấu hình timeout riêng từng transaction.
- **Fix:** chỉ transaction đọc quyền ảnh dùng `maxWait=5s`, `timeout=15s` như financial command hiện có; Storage HTTP vẫn nằm ngoài transaction và giữ timeout riêng. Shared financial error handler đổi `P2028` thành 503, giữ cause cho log đã redaction, **không tự retry** và không suy đoán mutation đã commit hay chưa. Không tăng timeout toàn Auth/DB.
- **Regression:** unit budget đã RED đúng options sau khi bổ sung `getOrThrow` còn thiếu trong test fixture; error-mapping RED vì plain Error chưa thành 503. GREEN 67/67 tests của completion, payment summary, pre-match funding và HTTP errors; có test authorization fail thì không gọi Storage, work chỉ thực hiện một lần khi P2028. Live UI được chạy lại sau rebuild; xem `evidence-transaction-regression.json` và browser logs.

Các FAIL setup/harness được giữ: dialog xác nhận mặc định bị Playwright dismiss; tên nút payout chọn sai; fixture Tutor03 trùng lịch Learner; rate limit create tính cả denied probes. UI Admin đã POST resolve 201 nhưng bước sau dùng label exact không khớp accessible name của select lồng options. Đã sửa locator `combobox`, kiểm tra lại cùng dispute terminal bằng phiên Admin mới, không resolve/refund lần nữa. Đã sửa pacing/locator/fixture và chạy lại; không sửa business rules để đạt PASS.

Final audit có hai lượt chưa đạt trước lần PASS: một observer CLI không hoàn tất (artifact chỉ xác nhận `Error`, không kết luận nguyên nhân); lượt kế tiếp wallet GET 503 có log đã lọc bí mật: requestId `403163c6-9afc-4078-9001-c5dd4d69719c`, `AUTH_SESSION_VALIDATION_UNAVAILABLE`, stage `session_lookup`, cause `ETIMEDOUT`, 21.735 ms. Đây là lỗi kết nối khi kiểm tra session; không bỏ registry, tăng quyền hay retry financial mutation để che lỗi. Lượt cuối login/read/reconcile/logout đều PASS. Độ ổn định đường mạng/pooler vẫn là rủi ro vận hành, chưa được chứng minh bằng một lượt thành công.

## 5. Kiểm thử kỹ thuật đã chạy

| Command | Actual |
|---|---|
| Vitest sáu file: super-admin.service, auth.controller, classes.service, pre-match-funding, completion.service, pre-match-migration; `--maxWorkers=1` | 257 PASS |
| Vitest `test/api-error.http.spec.ts --maxWorkers=1` | RED 1 FAIL/13 deselected trước fix; GREEN đầy đủ 14 PASS/0 skip sau fix |
| Vitest completion.service, payments-summary, pre-match-funding, api-error.http sau FIN-CLOSEOUT-02 | 67 PASS/0 FAIL/0 skip; tổng backend **281 test duy nhất** tính cả các nhóm trước, không cộng lại các test rerun |
| Backend `tsc --noEmit --incremental false --pretty false` | PASS sau fix |
| Backend `npm run build` | PASS |
| Type-aware oxlint `api-error.filter.ts` và `api-error.http.spec.ts` | Exit 0 |
| Frontend Node tests: payments-api, completionDomain, completionCommerce, walletSafetySchedule | 25 PASS; có DEMO regression, không thay live financial proof |
| Frontend Node tests: learner-api, backend-driven-pages | 12 PASS |
| Frontend `npm run build` | PASS; existing warning chunk >500 kB |
| Standalone Playwright `staging-p0-closeout.smoke.mjs` | Các phase UI PASS; Admin refund reload/private evidence đã kiểm chứng sau lỗi locator |
| Node `--check` các harness mới | PASS các file đã kiểm tra |

Không chạy full heavy suite hoặc Docker harness. Không cài dependencies mới. OpenAPI không thêm route/schema; mã lỗi dùng trường `code` hiện có. Không đánh dấu 142 operations toàn hệ thống là runtime PASS.

## 6. Ledger, audit và bảo toàn dữ liệu

Đối soát cuối đã PASS sau deadline và UI refund. Các tổng bên dưới là toàn Staging, gồm cả lịch sử trước closeout; không cộng lặp các trạng thái terminal hoặc gross ledger movements như số dư hiện tại.

| Chỉ số | Actual VND / count |
|---|---:|
| Posted transactions / entries | 184 / 368 |
| Tổng signed posted ledger | 0 |
| Available toàn bộ user wallets | 1.194.310.000 |
| Reservation còn reserved / quá hạn chưa xử lý | 0 / 0 |
| Escrow held / disputed | 5.600.000 / 0 |
| Tổng escrow đã settled / refunded | 1.300.000 / 1.835.000 |
| Tổng reservation bound / refunded / expired | 7.000.000 / 59.680.000 / 2.000.000 |
| Payout pending / paid | 0 / 260.000 |
| Gross deposits posted / gross refunds posted | 1.200.399.000 / 63.744.000 |
| Payment clearing | −1.199.910.000 |
| Unbalanced / duplicate ledger keys / duplicate receipts | 0 / 0 / 0 |
| Negative available / orphan escrow / missing reservation audit | 0 / 0 / 0 |
| New payout-allocation mismatches / invalid earnings attribution | 0 / 0 |
| Learner02 available / held | 23.240.000 / 5.600.000 |
| Tutor02 available / withdrawable earnings | 31.070.000 / 1.030.000 |
| Tutor02 settled earnings / paid attributed earnings | 1.160.000 / 130.000 |
| Tutor03 wallet / withdrawable earnings | 30.000.000 / 0 |

Available 1.194.310.000 + escrow liability 5.600.000 = 1.199.910.000, cân bằng với clearing; payout pending = 0. Hai deposit UI/provider mới tổng 2.000 đều đã refund đầy đủ. Một UI payout mới 10.000 được trừ đúng earnings. Tutor03 payout 30 triệu trả 409 `INSUFFICIENT_CONFIRMED_EARNINGS`, DB digest/receipts không đổi.

Scope closeout: **14 requests = 7 accepted + 7 cancelled**, 13 reservations (7 bound, 4 refunded, 2 expired), 10 lesson allocations, `violations=[]`. Cả bốn lesson terminal đều kết thúc theo server time, báo cáo đủ, ít nhất một PNG private đã upload sau ends_at, một assessment; một lesson settled + earning lot, ba lesson refunded không tạo earnings. Mỗi lesson đúng một final posted transaction hai legs/net 0 và một finalize audit. Ba dispute đúng một Admin decision, đúng actor của HTTP winner và đúng audit actor. Toàn bộ **161 transactions/322 entries** trong checkpoint trước instrument được so nguyên row không thay đổi; cả checkpoint cũ 109/218 cũng nguyên vẹn. **38 ví ngoài Learner02/Tutor02 giữ nguyên số dư**, bao gồm Tutor03.

CLI observer của reconciliation đọc metadata/audit bằng role quản trị (`observerRole=postgres`), chỉ dùng SELECT và không phải bằng chứng phân quyền. Các HTTP financial/authorization tests đi qua NestJS với phiên thật và runtime `tnm_backend`; grants/RLS còn được probe riêng bằng chính role hạn chế này. Không dùng observer để thay thế Learner/Tutor/Admin trong mutation tests.

Có **130.000 VND payout sandbox lịch sử từ 17/10 trước workflow earnings**, chưa có earning allocation. Không xóa, backfill thành earnings hoặc đảo ledger để làm sạch báo cáo. Kiểm tra payout mới được tách khỏi di sản này; Tutor03 đủ eligibility nhưng không có settlement hợp lệ phải có withdrawable earnings bằng 0 dù ví có 30 triệu.

Ảnh/report đều tổng hợp; kiểm thử chứng minh state machine, quyền và tính toàn vẹn, không chứng minh buổi dạy thật đã diễn ra hay KYC/provider ngân hàng thật hoạt động. Tất cả tiền là **TEST MONEY — NO REAL VALUE**.

## 7. Backup, logout cũ và giới hạn

Backup API/CLI kiểm tra thật: trước đó `backups=[]`; kiểm tra cuối trả `backups=null`, `physical_backup_data={}`, `pitr_enabled=false`, `walg_enabled=true`. Cả hai không liệt kê backup có thể restore. Không thử restore đè Staging. **Full restore NOT RUN; isolated restore target BLOCKED nếu cần provision trả phí/chưa có quyền**. Đây là giới hạn DR, không phải scenario backup-inventory bị bỏ qua. Database backup cũng không thay thế backup object Storage, theo [tài liệu Supabase](https://supabase.com/docs/guides/platform/backups). Không gọi scoped financial checkpoint là full backup.

Logout 503 cũ, requestId `a5865f25-ee27-47b5-900d-940a1184c4d9`: đã đọc source local/upstream revocation và truy vấn Auth logs trong cửa sổ 14:00–21:00 UTC ngày 18/10; 77 `/logout` được ghi nhận đều 204. Không có log backend đủ để nối requestId cũ với nguyên nhân. Các lần logout/replay mới PASS, nhưng **nguyên nhân sự cố cũ NOT ESTABLISHED, không tuyên bố đã sửa**.

Không điều khiển clock DB/JWT để ép đúng microsecond; deadline tests ghi thời điểm thực và giới hạn này. Không tự phát minh hủy sau matching, partial refund/penalty, post-settlement adjustment hoặc auto-win khi Learner im lặng. Những lesson fixture tương lai còn held được giữ lịch sử, không hoàn tiền trái policy để khôi phục số dư.

## 8. File thay đổi trong closeout

- Production: `apps/api/src/common/api-error.filter.ts`, `apps/api/src/payments/payments.service.ts`, `apps/api/src/lessons/completion.service.ts`; `apps/web/src/features/wallet/LessonCompletionPanel.jsx`; `apps/web/src/features/learner/LearnerSchedule.jsx`.
- Regression: `apps/api/test/api-error.http.spec.ts`, `apps/api/src/lessons/completion.service.spec.ts`, `apps/api/src/payments/payments-summary.spec.ts`.
- Harness mới: `staging-admin-closeout.mjs`, `staging-p0-closeout.mjs`, `staging-p0-boundaries.mjs`, `staging-p0-sql-faults.mjs`, `staging-p0-provider-timeout.mjs`, `staging-p0-security.mjs`, `staging-p0-evidence-admin.mjs`, `staging-p0-token-expiry.mjs`, `staging-p0-deadlines.mjs`, `staging-p0-final-audit.mjs` trong `apps/api/test/`; `apps/web/tests/e2e/staging-p0-closeout.smoke.mjs`.
- Helper hiện có: `apps/api/test/pre-match-staging.mjs`, `staging-wallet-runtime.mjs`, `staging-financial-failure-e2e.mjs`, `staging-marketplace-fixtures.mjs` cho phép đúng namespace closeout; `staging-final-reconciliation.mjs` bao gồm đúng hai Tutor fixture và các subrun có cùng parent namespace.
- Hai migration instrument/cleanup liệt kê ở mục 2 và báo cáo này.
- Credentials/evidence local được Git ignore. Các thay đổi có sẵn của người dùng được giữ nguyên; không reset/stash/clean/commit/push.

## 9. Evidence và chạy lại an toàn

Root evidence: `artifacts/staging-test/p0-closeout-20261019T052200/`, các subrun cùng prefix, và `browser-closeout/checks-*.json`. Phase snapshots được giữ riêng trước khi hợp nhất logs để không mất events của admission và Admin runner chờ giờ kết thúc. Không đếm bản sao checkpoint/retry thành scenario mới.

Kiểm tra cuối `git diff --check` PASS cho source/tests đã sửa; build cache ban đầu sạch đã được trả đúng bytes ban đầu. Secret scan **86 file evidence/report, 0 secret/token/signed-URL matches**; credentials vẫn Git ignore và ACL riêng. Đã dừng đúng NestJS/Vite do lượt closeout khởi động; không còn listener trên 3000/3001/3002/3003/5173 sau kiểm thử. Source chưa commit/push/deploy; muốn mở giao diện lại cần khởi động tiến trình ứng dụng thông thường, không cần Docker.

Không chạy lại mù các phase mutation đã terminal. `staging-p0-sql-faults.mjs` cần instrument còn tồn tại và đúng time window; script fail-closed trước fixture writes khi guards đã bị cleanup. Không apply lại migration lịch sử để chạy test. Dùng namespace/fixture mới được review nếu cần một lượt mutation mới; giữ mọi ledger/audit.

Để chạy lại các bước đọc an toàn: khởi động NestJS/Vite thông thường với cấu hình hiện có đã pin Staging; chạy `node test/staging-p0-final-audit.mjs` trong `apps/api`, rồi `node tests/e2e/staging-p0-closeout.smoke.mjs --admin-refund-check` trong `apps/web`. Final audit đọc số liệu, login/logout và gửi một payout cố ý bị từ chối để chứng minh tiền fixture không phải earnings; không tạo payout thành công. Không áp dụng hướng dẫn này cho Production. Dùng `--output-format json` cho CLI migration list/db push dry-run hiện hành; `--output json` không đảm bảo cùng định dạng các commands này.

**GO: P0 FINANCIAL E2E PASSED trên Staging trong phạm vi closeout đã giao. NO-GO Production/DR readiness:** chưa kiểm thử full restore, chưa xác lập nguyên nhân logout 503 cũ, có transient session-lookup network timeout ở lượt audit đã ghi, và 130.000 payout lịch sử trước earnings attribution phải tiếp tục được phân loại riêng. Không có commit/push; việc review/commit/deploy source vẫn chưa thực hiện.