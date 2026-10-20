> **HISTORICAL EVIDENCE ONLY.** Không giao nhiệm vụ cho agent. Yêu cầu hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) ưu tiên. Các gate và trạng thái ở thời điểm kiểm thử bên dưới không đại diện cho kiến trúc nghiệp vụ mới hay chứng nhận Production; tránh hồi sinh D-07 Tutor shared availability.

# Staging Wallet, Booking & Lesson Financial E2E

Ngày kiểm thử: 18–19/10/2026 (Asia/Bangkok). Namespace: `pre-match-20261018-1792334572575`.

**Kết luận: `P0 FINANCIAL E2E NOT PASSED` theo toàn bộ matrix yêu cầu.** Các luồng tài chính chính đã chạy thật và đối soát đạt; vẫn thiếu một số danh tính kiểm thử và điểm failure injection liệt kê ở mục H. Không kết luận production-ready hoặc 100% PASS.

Không Docker, không Production, không reset/xóa ledger, không thay đổi role/RLS/grants để vượt lỗi. NestJS chạy thông thường tại loopback, kết nối PostgreSQL/Supabase **Staging thật**. Không triển khai API lên Cloud.

## A. Deployment và phục hồi

| Hạng mục | Kết quả thực tế |
|---|---|
| Project liên kết | `axluynjbepziayabjlnv`, đối chiếu project-ref, URL Auth và username pooler trước kết nối |
| Project Production | Không kết nối hoặc thay đổi |
| `20261018081009_pre_match_tuition_reservations.sql` | Đã tồn tại trong migration history khi bắt đầu; không apply lại, không nhận là deployment do lượt này thực hiện |
| Migration sửa lỗi mới | **Đã apply** `20261018144152_fix_tuition_allocation_record_shadowing.sql` bằng CLI trên Staging |
| Dry-run trước apply | Chỉ có đúng migration sửa lỗi trên; không seeds, roles hoặc migration ngoài phạm vi |
| Dry-run sau cùng | `upToDate=true`, migrations/seeds/roles đều rỗng; 40 versions local/remote khớp |
| Schema/security | Hai bảng funding bật RLS; 24 native constraints + một constraint trigger được kiểm tra; 7 indexes ready/valid; 8 funding triggers enabled, gồm 3 deferred commit triggers |
| Immutability/security functions | 18 triggers bảo vệ lịch sử; 13 internal functions không được runtime gọi trực tiếp theo metadata review |
| Hàm sửa lỗi | Body live khớp source; `SECURITY DEFINER`, `search_path=pg_catalog`; ACL chỉ owner và `tnm_backend` EXECUTE, không PUBLIC/anon/authenticated/service_role |
| Runtime DB role | Đăng nhập thật `session_user=current_user=tnm_backend`, không superuser/BYPASSRLS/inherit/membership |

Đã đọc CLI `--help`, migration history, function bodies và metadata thực tế. Metadata chi tiết tại [postdeploy-metadata.json](../../artifacts/staging-test/pre-match-20261018-1792334572575/postdeploy-metadata.json).

Backup listing trả `pitr_enabled=false`, `backups=[]`. Đã lưu checkpoint tài chính trước test: 109 ledger transactions, 218 entries, 43 financial accounts và function definitions tại file Git-ignored `artifacts/staging-test/live-financial-20261018-r1/preflight-finance-checkpoint.local.json`. Đây **không phải** full physical backup hoặc bằng chứng restore đã thử thành công. Migration chỉ thay body hàm, không đổi dữ liệu/ACL; phương án phục hồi là roll-forward bằng migration mới và đối soát, không sửa/xóa posted ledger. Gate restore/PITR đầy đủ còn chưa xác minh.

## B. Root causes và thay đổi source

| ID | Bằng chứng / nguyên nhân | Đã sửa và kiểm tra lại |
|---|---|---|
| FIN-E2E-01 | Tutor Accept trả 503: Prisma 7 không deserialize PostgreSQL `void` (OID 2278) từ `$queryRaw` | Cast kết quả `assert_request_tuition_reserved`, `bind_request_tuition` và upload authorization sang `::text`; thêm regression assertions. Accept và upload sau sửa chạy HTTP thật thành công |
| FIN-E2E-02 | Accept vẫn rollback với SQLSTATE `55000`: `record "l" is not assigned yet` | Biến PL/pgSQL `l record` che SQL alias `l` trước vòng FOR trong bind. Migration mới đổi riêng loop record thành `lesson_row`, giữ nguyên posting/locks/ACL. Cả ba nguồn matching và rollback tests đã chạy lại |
| FIN-E2E-03 | Harness đọc trực tiếp audit bằng runtime bị `42501` | Giữ nguyên quyền bị từ chối. Audit quan sát riêng bằng Management API/CLI SELECT; mọi HTTP Learner/Tutor vẫn dùng session thật và DB runtime restricted |
| FIN-E2E-04 | Fixture mới trùng lesson confirmed hoặc slot của fixture hết hạn, API trả 409 đúng D-07 | Factory kiểm tra cả confirmed slots và availability; tách phạm vi lịch tương lai; chỉ soft-cancel các slot của fixture expired đã xác minh qua Tutor API. Không sửa confirmed lessons |
| FIN-E2E-05 | Test đòi 409 cho evidence UUID không tồn tại, nhưng SQL contract `TF001` trả 400 | Sửa assertion theo source contract, không thay nghiệp vụ hoặc bỏ kiểm tra. Ảnh không hợp lệ vẫn không tạo submission |
| FIN-E2E-06 | CLI reconciliation nhận SQL bắt đầu bằng `--` như flag | Dùng `--file`; lưu đúng các SELECT đã chạy để tái hiện. Reconciliation sau sửa đạt |

`ClassesService` giữ cause khi trả lỗi hệ thống để log kỹ thuật có thể xác định stage; response người dùng vẫn không chứa SQL/token/stack.

## C. Test matrix thực tế

HTTP bên dưới đi qua cookies, CSRF, JWT/session registry, guards, NestJS service và PostgreSQL thật. Privileged SELECT chỉ phục vụ quan sát/audit/metadata, không thay thế quyền người gọi API.

| Test ID | Scenario | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|
| A1 | Deposit đúng, hai intents cùng operationId | Một intent, chưa credit trước callback | 201/201, cùng ID, số dư giữ nguyên | PASS | `checks.json`, payment `d26d3e57-0dbc-4a7c-bbd1-290828adbfab` |
| A2 | Zero, âm, decimal/scientific, vượt cap, currency/opId sai, status giả | Từ chối input | 400; không credit | PASS | `checks.json` |
| A3 | Chữ ký callback sai / quá hạn | Không tạo tiền | 401 `INVALID_PROVIDER_SIGNATURE` | PASS | `checks.json` |
| A4 | Callback trùng đồng thời, terminal/out-of-order, payment thất bại | Chỉ credit một lần | 200; tăng đúng 100.000 VND; failed không tăng | PASS | Transaction `da8817a0-52ae-4468-85e0-158a4245cdc0` |
| A5 | Posted ledger, idempotency keys, overdraft, orphan escrow | Không vi phạm | 155 transactions / 310 entries; tất cả kiểm tra lỗi bằng 0 | PASS | `final-reconciliation.json` |
| A6 | History page/date/category/order, detail, limit sai | Server filter/paginate và ownership | 200; hai trang không trùng; 400 invalid query; 404 foreign detail | PASS | HTTP + browser evidence |
| B1 | Create request | Pending, chưa debit/lesson | 201; unfunded, không posting/booking | PASS | `pre-match-staging.mjs`, scoped reconciliation |
| B2 | Đủ tiền / bằng đúng toàn bộ học phí | Full hold, không partial | 200; 5 × 200.000 = 1.000.000; số dư thử bằng 0 | PASS | `checks.json` |
| B3 | Thiếu tiền | Không hold/receipt/lesson/audit một phần | 409 `INSUFFICIENT_BALANCE`, DB không đổi | PASS | HTTP + SQL snapshots |
| B4 | Same operation retry / đổi operation khi đã funded | Không debit lần hai | 200; chỉ một hold; receipt replay ổn định | PASS | `receiptEdges`, `lostResponse` trong `objects.json` |
| B5 | Cùng operation, request khác / amount/sessionCount/owner giả | Không vượt trust boundary | 409 cross-resource replay; 400 unknown fields | PASS | `checks.json` |
| B6 | Tutor fund / Learner khác fund | Sai role/ownership bị chặn | 403 / 404 | PASS | Security checks |
| B7 | Fund canceled / accepted / expired | Từ chối đúng trạng thái | 409 `INVALID_REQUEST_STATE` / `REQUEST_ALREADY_MATCHED` / `FUNDING_EXPIRED` | PASS | `checks.json` |
| C1 | Tutor Accept chưa fund | Không confirmed lesson | 409 `TUITION_NOT_FUNDED` | PASS | `checks.json` |
| C2 | Direct full-course Accept + retry | Đủ 5 lessons/escrows, không debit thêm | 200, bound đủ 1.000.000, retry không đổi ledger | PASS | Request `8d2e0ce0-645e-4d30-9206-3cb1446de543` |
| C3 | Class application acceptance | Consent và funding/bind atomic | Thiếu tiền 409, thiếu/sai consent 400, đủ tiền 200 | PASS | Application `4f3f7432-2e78-4c0d-9f9d-6417a75b9498` |
| C4 | Commercial invitation acceptance | Cùng bất biến với application | 409 / 400 / 200; không debit khi bind | PASS | Offer `1b3a4ddb-ea55-4ecd-b850-ac267439dc59` |
| C5 | Hủy pending chưa fund / đã fund / retry | Không refund giả; funded refund một lần | 200, một refund và một audit release | PASS | `checks.json`, SQL reconciliation |
| D1 | Hai request 800k trên ví 1m | Một thành công, còn 200k | 200 + 409; 200.000 VND | PASS | Requests `72bc0d12…`, `06ebda42…` |
| D2 | Accept vs Cancel | Accepted+full escrows hoặc canceled+full refund | 200 + 409; accepted/bound, không refund | PASS | Request `2d3b0d5f-c4d9-4a18-ae38-288672419d2d` |
| D3 | Năm cancel đồng thời | Một refund | 5 HTTP 200 idempotent, một posting | PASS | `D3` trong checks |
| D4a | Worker tự expire, không mutation từ traffic | Tự refund và late fund bị chặn | Expired/refund một lần; late fund 409 | PASS | Request `bf42a60a-a019-4b35-b88d-028751a61268` |
| D4b | Expiry SQL procedure vs Tutor HTTP Accept sát deadline | Không vừa refund vừa matched | Expired, Accept 409, không lesson; refund đúng một lần | PASS | Request `47269975-2dcf-4b8c-b406-8af91aa0f868` |
| D5 | Learner approve vs dispute đồng thời | Chỉ một transition | 200 + 409, đo được HTTP overlap, approve thắng | PASS | Lesson `f32e382b-f12d-4980-9d42-ade35e832892` |
| D6 | Hai payouts vượt tổng earnings | Không double spend | 201 + 409; cancel khôi phục eligibility | PASS | `completion-objects.local.json` |
| D7 | 2/5/10/20 HTTP workers, request khác nhau | Mỗi vòng một winner | Một 200, N−1 `INSUFFICIENT_BALANCE`; không overdraft/duplicate | PASS | Concurrency table dưới đây |
| E1 | Completion/evidence trước DB ends_at | Không nhận trước giờ | HTTP 409 thực sự trước giờ, không backdate | PASS | `artifacts/staging-test/pre-match-20261018-pre-end-admission/checks.json` |
| E2 | PNG thật / giả / MIME khác / >5MiB / thiếu report/ảnh | Chỉ bằng chứng hợp lệ | 201 / 400 / 413; submit hợp lệ 200 | PASS | Completion checks |
| E3 | Thay byte ảnh / replay byte giống | Immutable, replay an toàn | 409 `EVIDENCE_IMMUTABLE` / 201 replay | PASS | Completion checks |
| E4 | Evidence lesson/account khác; Learner xem trước submit | Không truy cập trái phép | 404; sau submit truy cập hợp lệ 200 | PASS | Completion + security checks |
| E5 | Private signed URL | Participant đọc; public/expired không đọc | Private 200; public và URL sau 60s trả 4xx | PASS | Real Storage fetch assertions |
| E6 | Tutor tự settle / giả completion status | Bị chặn | 403 `LEARNER_CONFIRMATION_REQUIRED`; forged body 400 | PASS | `checks.json` |
| F1 | Learner approve, repeated receipt | Một full-fee settlement | Một posting 200.000, Learner không debit lại | PASS | Approval lesson + reconciliation |
| F2 | Tutor/stranger review hoặc không CSRF | Không giải ngân | 403 / 404, snapshot unchanged | PASS | Security + completion checks |
| G1 | Dispute, phản hồi evidence | Escrow khóa; evidence đúng quyền | Disputed; trước attach Tutor không đọc, sau attach đọc được | PASS | Refund lesson `b37f0646…` |
| G2 | Admin full refund / full release, opposite decision retry | Một kết quả cuối | 201/replay 201; opposite 409; một posting mỗi lesson | PASS | Disputes `95bd8c05…`, `8a369bfe…` |
| G3 | Resolve đồng thời bởi cùng Admin | Một quyết định tác động tiền | Một 201, một 409 | PASS | Completion checks |
| G4 | Learner/Tutor tự resolve; mở dispute sau settlement | Không chuyển tiền | 403; settled dispute 409 `DISPUTE_NOT_ALLOWED` | PASS | `checks.json` |
| H1 | Rút 30m fixture / vượt confirmed earnings | Không lấy wallet tổng làm hạn mức | 409 `INSUFFICIENT_CONFIRMED_EARNINGS` | PASS | Completion checks |
| H2 | Hai lesson hợp lệ, một full refund | Earnings chỉ từ hai settlements | +400.000 earnings, refund không tạo earning lot | PASS | Earning history SQL + API |
| H3 | Payout failed, paid, duplicate callback, cancel terminal | Không chi hoặc trả lại trùng | Failed khôi phục; paid 10.000; duplicate không chi lại; cancel paid 409 | PASS | Completion payout objects |
| I1 | Anonymous, invalid JWT, revoked cookie | 401 | 401; cookie đã logout không replay được | PASS | Security + logout checks |
| I2 | Admin gọi participant wallet; Learner rút earnings | 403 | 403 | PASS | Security checks |
| I3 | Actual runtime INSERT/UPDATE trực tiếp sáu bảng tài chính | `42501` | Role login thật `tnm_backend`, tất cả bị từ chối | PASS | Security checks + metadata |
| I4 | CSRF giả/mất, foreign Origin, forged body, IDOR | Không sửa dữ liệu | 400/403/404, snapshot tài chính không đổi | PASS | Security checks |
| X1 | Lỗi sau lesson đầu tiên / full escrow bind / trước commit qua HTTP | Rollback toàn bộ | HTTP 503 chủ động; đã đến đúng điểm inject; snapshot request/hold/slots/lessons/escrows giữ nguyên | PASS | `objects.json` → `httpFailure` |
| X2 | Mất service response sau funding commit | Retry không debit lần hai | Một hold/debit/receipt; retry HTTP thật 200 | PASS | `objects.json` → `lostResponse` |
| X3 | Rollback completion review/Admin resolve | DB không còn posting/decision sau rollback | Workflow thật + `SELECT 1/0`, rollback và snapshots bằng nhau | PASS DB | Không gọi đây là HTTP failure injection |
| UI1 | Wallet và completion trên trình duyệt | API data, private evidence, không self-settle | Hai role, filters thật, 8 responsive wallet screenshots, 2 completion screenshots, không uncaught page errors | PASS | `browser/checks.json` |

Hai class fixture mới ban đầu pending moderation. Không có API mutation duyệt class trong source hiện hành; chỉ hai class ID + exact namespace mới được chuẩn bị bằng SQL đặc quyền, có audit `staging.fixture.class.moderated`. Đây là **fixture setup**, không phải bằng chứng Admin moderation API đã chạy. Không thay KYC, role, grants hoặc approval của tài khoản.

## D. Financial reconciliation

Snapshot SELECT cuối: `2026-10-18T20:47:01.815391+00:00`; thời gian chính xác nằm trong `final-reconciliation.json`. Đơn vị VND, integer strings/BigInt; tất cả là **TEST MONEY — NO REAL VALUE**.

| Chỉ số | Kết quả |
|---|---:|
| Deposit sandbox thành công mới của lượt này | 100.000 |
| Tổng posted deposit toàn DB, bao gồm 1,2 tỷ fixture gốc và lịch sử trước test | 1.200.397.000 |
| Available toàn bộ 40 ví | 1.195.320.000 |
| Learner02 available / held | 24.440.000 / 4.600.000 |
| Tutor02 available | 30.880.000 |
| Tutor02 confirmed-attributed total / withdrawable | 960.000 / 840.000 |
| Tutor02 balance chưa attribution, không được rút | 30.040.000 |
| Reservation đang reserved/chưa bind | **0** |
| Escrow held / disputed toàn DB | 4.600.000 / **0** |
| Escrow settled / refunded toàn DB, gồm lịch sử | 1.100.000 / 1.235.000 |
| Payout pending / paid toàn DB, gồm lịch sử | 0 / 250.000 |
| Posted refund toàn DB, gồm reservation và lịch sử | 61.542.000 |
| Tổng signed posted ledger | **0** |
| Unbalanced / duplicate keys / negative wallets / orphan escrows / thiếu reservation audit | **0 / 0 / 0 / 0 / 0** |
| Original transactions / entries so với checkpoint | **109 / 218, nội dung giữ nguyên** |
| Tổng sau test | 155 transactions / 310 entries |
| Ví ngoài phạm vi được bảo toàn | **38/38** |

Scope namespace có 57 requests: 8 accepted, 48 canceled, một pending chưa fund. Có 20 reservations (8 bound, 10 refunded, 2 expired), 26 allocations; `violations=[]`, không thiếu request ID được đối chiếu. Reservation `bound` là lịch sử phân bổ, không phải số tiền còn giữ; không cộng nó lần nữa vào held.

Khoản 4,6 triệu còn held thuộc 23 lesson fixture đã matching với lịch tương lai. Đây không phải reservation hết hạn bị kẹt. Không tự refund lesson đã ghép để khôi phục số dư, vì chính sách hủy sau ghép chưa được duyệt. Gross hold/refund có cả các khoản giữ tạm để giới hạn số dư kiểm thử; không phải tiền mới được tạo.

Bằng chứng: [final-reconciliation.json](../../artifacts/staging-test/pre-match-20261018-1792334572575/final-reconciliation.json), các SELECT `reconciliation-1.sql`, `reconciliation-2.sql` cùng thư mục. Observer là role đặc quyền chỉ đọc; HTTP authorization và SQL write-denial được kiểm tra riêng bằng role runtime thật.

## E. Concurrency

| Scenario | Workers / requests | Success / conflict hợp lệ | Deadlock/timeout quan sát qua kết quả | Duplicate postings | Số dư/trạng thái cuối | Thời gian đo |
|---|---|---|---|---|---|---|
| Funding 1m/request trên ví 1m | 2 / 2 | 1 / 1 | 0 / 0 | 0 | 0 available; refund xong về 1m | Không ghi duration vòng đầu |
| Tương tự | 5 / 5 | 1 / 4 | 0 / 0 | 0 | Như trên | Không ghi duration vòng đầu |
| Tương tự | 10 / 10 | 1 / 9 | 0 / 0 | 0 | Như trên | Không ghi duration vòng đầu |
| Tương tự | 20 / 20 | 1 / 19 | 0 / 0 | 0 | Như trên | Không ghi duration vòng đầu |
| Funding 800k/request trên ví 1m | 2 / 2 | 1 / 1 | 0 / 0 | 0 | 200k available | 1.424 ms, toàn ca đo |
| Cancel đồng thời | 5 / 5 | 5 idempotent / 0 | 0 / 0 | Một refund | Khôi phục đúng 800k | 1.960 ms, toàn ca đo |
| Accept vs Cancel | 2 / 2 | 1 / 1 | 0 / 0 | 0 | Accepted, đủ 5 escrows | Không đo duration |
| Expiry vs Accept | 2 / 2 | Expiry true / HTTP 409 | 0 / 0 | Một refund | Expired, không lesson | 2.837 ms, gồm quan sát/cleanup |
| Approve vs Dispute | 2 / 2 | 1 / 1 | 0 / 0 | Một settlement | Approve thắng, overlap=true | Không đo duration |
| Same-Admin Resolve | 2 / 2 | 1 / 1 | 0 / 0 | Một release | Resolved release | Không đo duration |
| Payout vs Payout | 2 / 2 | 1 / 1 | 0 / 0 | Một hold | Cancel hoàn lại eligibility | Không đo duration |

Workers là HTTP requests thực sự đồng thời, không phải mocked Promises; pool/row locks vẫn giới hạn và serialize PostgreSQL đúng thiết kế. Không gọi số trên là benchmark hoặc chứng minh global DB deadlock counter bằng 0. Ca deadline dispatch trước 100ms theo DB clock, **không** chứng minh đúng microsecond equality.

## F. Endpoint inventory trong phạm vi chạy

| Method | Endpoint | Role | Kiểm thử Staging hiện tại |
|---|---|---|---|
| GET | `/api/wallet/me` | learner/tutor | PASS balance, held, earnings/source và ownership |
| GET | `/api/wallet/me/transactions`, `/:id` | learner/tutor | PASS filters/pagination/detail/foreign denial |
| GET | `/api/wallet/me/earnings` | tutor | PASS attributed earnings và history |
| POST / GET | `/api/payments/intents` | learner/tutor | PASS create/invalid/duplicate/list |
| GET / POST | `/api/payments/:id`, `/:id/process` | learner/tutor | PASS own/foreign; process chỉ replay terminal, chưa inject provider-delivery timeout qua route |
| POST | `/api/payments/webhooks/provider` | signed provider | PASS real HMAC, replay, failure/out-of-order/duplicate |
| POST | `/api/payments/:id/refund-request` | learner | PASS denial với lesson escrow/foreign; positive lesson refund qua Admin resolve, không nhận là positive deposit-refund API test |
| POST / GET | `/api/payout-requests` | tutor | PASS earnings limit, concurrency, listing |
| POST | `/api/payout-requests/:id/cancel` | tutor | PASS pending cancellation, terminal/foreign denial |
| GET | `/api/wallet/me/escrows` | learner/tutor | PASS owned listing |
| POST | `/api/wallet/me/escrows` | learner | PASS deprecated bypass bị từ chối 409 |
| POST | `/api/wallet/me/escrows/:id/settle` | tutor | PASS tự settlement bị chặn 403 |
| POST | `/api/requests` | learner | PASS pending, immutable price/schedule, chưa debit |
| POST | `/api/requests/:id/fund` | learner | PASS full reservation, ownership, receipt, errors |
| POST | `/api/requests/:id/accept`, `/:id/cancel` | tutor / learner | PASS bind/cancel races, rollback, retries |
| POST | `/api/classes/:id/applications/:applicationId/accept` | learner | PASS consent, underfunded rollback, full matching |
| POST | `/api/commercial-offers/:id/accept` | learner | PASS cùng invariant |
| POST | `/api/lessons/:id/evidence/upload-intent`, `/evidence/:eid/content` | participant | PASS private evidence/time/validation/IDOR |
| GET | `/api/lessons/:id/evidence/:eid` | authorized participant | PASS audited signed access, unauthorized denial |
| GET / POST | `/api/lessons/:id/completion`, `/completion-submit`, `/completion-review` | participant / tutor / learner | PASS reports, confirmation, immutable settlement |
| POST | `/api/lessons/:id/complete` | tutor | PASS forged legacy body denial; positive new submission qua completion-submit |
| GET / POST | `/api/lessons/:id/disputes` | participant / learner | PASS read/settled denial; positive dispute qua completion-review |
| POST | `/api/lessons/:id/disputes/evidence` | learner | PASS attach đúng quyền |
| GET | `/api/admin/finance`, `/escrows`, `/payouts` | admin | PASS actual read contracts |
| GET | `/api/admin/finance/disputes`, `/:id`, `/:id/evidence/:eid` | admin | PASS actual reads và evidence authorization |
| POST | `/api/admin/finance/disputes/:id/resolve` | admin | PASS release/refund/replay/race, wrong-role denial |

Không tạo endpoint mới hoặc controller stub trong lượt này; sửa các lỗi có bằng chứng của implementation hiện có. OpenAPI export thành công: 142 operations, 157 schemas; **không đồng nghĩa 142 endpoints đều runtime PASS**.

## G. Files và lệnh kiểm tra

Source sửa trong lượt live remediation:

- `apps/api/src/classes/classes.service.ts`: void result casts và giữ cause chẩn đoán lỗi.
- `apps/api/src/classes/classes.service.spec.ts`: regression cho casts.
- `apps/api/src/lessons/completion.service.ts`: void cast trước privileged Storage boundary.
- `supabase/migrations/20261018144152_fix_tuition_allocation_record_shadowing.sql`: fix loop record, không sửa migration đã apply.
- `apps/api/test/pre-match-migration.spec.ts`: regression correction SQL.
- `docs/api/openapi.json`: tái export theo source hiện tại.
- Báo cáo này và liên kết evidence trong checklist/inventory.

Harness mới: `apps/api/test/live-wallet-e2e.mjs`, `staging-wallet-runtime.mjs`, `pre-match-staging.mjs`, `staging-marketplace-fixtures.mjs`, `staging-deposits-e2e.mjs`, `staging-extra-races-e2e.mjs`, `staging-completion-e2e.mjs`, `staging-financial-failure-e2e.mjs`, `staging-pre-match-security.mjs`, `staging-read-contracts-e2e.mjs`, `staging-final-reconciliation.mjs`, `staging-pre-match-reconciliation.sql`; browser: `apps/web/tests/e2e/staging-wallet-live.smoke.mjs`.

Các thay đổi implementation pre-match khác đã tồn tại trong working tree được giữ nguyên, không reset/stash/clean/commit/push. Không sửa UI components trong lượt live này.

| Command / nhóm | Kết quả đã chạy |
|---|---|
| Vitest: classes.service, pre-match-funding, completion.service, pre-match-migration (`--maxWorkers=1`) | 209 PASS, 0 FAIL |
| Vitest: request-funding-expiry, learner-class-cancellation, funding-http, pre-match-contract-regression | 52 PASS, 0 FAIL |
| Frontend Node tests: pre-match-funding, payments-api, income-api, completionDomain, completionCommerce, walletSafetySchedule | 34 PASS, 0 FAIL; có legacy DEMO coverage, không dùng làm bằng chứng banking thật |
| Backend `tsc --noEmit --incremental false --pretty false` | PASS |
| Backend `npm run build` | PASS |
| Frontend `npm run build` | PASS; existing warning bundle >500KB |
| Focused type-aware oxlint | Exit 0, 0 errors; một warning unbound-method tại classes.service.spec.ts:892 |
| OpenAPI export | PASS, 142 operations / 157 schemas |
| Browser standalone | 18 PASS, 0 FAIL; 8 wallet screenshots + 2 completion screenshots đã xem thực tế |
| Full suites / Docker integration harness | NOT RUN theo giới hạn tài nguyên; không dùng mock để thay live financial tests |

Evidence raw được giữ cả lỗi ban đầu và rerun: `checks.json`, `summary.json`, `objects.json`, `completion-objects.local.json`, `browser/checks.json`, `final-reconciliation.json`. Không có mật khẩu/token/cookie/signed URL trong các file báo cáo. Manifest mật khẩu vẫn chỉ ở file local Git-ignored, không commit.

Raw event counts cuối: **1049 PASS, 12 FAIL, 5 BLOCKED, 1 NOT RUN**. Đây là số events/HTTP assertions, gồm setup và rerun, không phải số test scenarios độc lập. 12 FAIL events được giữ nguyên: một logout 503 và cleanup tương ứng; audit observer sai quyền; hai fixture conflicts; expectation evidence sai; một near-term fixture collision; CLI SQL argument parse failure và các stop events. Các lỗi harness đã sửa và các scenario liên quan đã chạy lại đạt. Không xóa FAIL để tạo báo cáo xanh.

## H. BLOCKED / NOT RUN và rủi ro còn lại

- **BLOCKED:** concurrency giữa hai Admin khác danh tính; chỉ có một Admin credential. Hai request cùng Admin đã PASS, không gọi đó là hai Admin.
- **BLOCKED:** Super Admin runtime denial; không có credential hợp lệ. Không tạo/nâng role để test.
- **BLOCKED:** hai Tutor đủ sandbox eligibility cạnh tranh cùng class; chỉ Tutor02 được allowlist tài chính. Tutor03 chỉ dùng cho negative ownership/read tests.
- **NOT RUN:** injection chính xác ngay sau một ledger leg, trước reservation insert, trong receipt insert, sau đúng escrow thứ nhất, sau quyết định nhưng trước posting bên trong SQL function. Đã kiểm tra rollback sau full reservation, first lesson, full bind, before commit và completion/admin workflow; không đánh tráo các điểm này.
- **NOT RUN:** HTTP response-loss sau commit ở transport layer; đã mô phỏng mất service response sau commit với DB thật và retry HTTP cùng operation ID.
- **NOT RUN:** valid-signed JWT hết hạn theo thời gian thật, provider delivery timeout/retry qua process route, exact microsecond deadline. Invalid JWT, revoked real session, replay và rate limiting đã kiểm tra thật.
- **NOT RUN:** unfunded/canceled lesson fixture cho mọi completion variant; booking guard không cho tạo confirmed lesson thiếu funding. Unit coverage không được gọi là live HTTP coverage cho các trạng thái này.
- **NOT RUN:** UI thao tác approve/dispute/resolve/upload xuyên ba role trong lượt mới; HTTP/Storage thực đã PASS. Browser mới xác minh đọc wallet, filters, confirmed report và private evidence; không gọi đó là toàn bộ UI flow PASS.
- **Chưa xác minh restore/PITR đầy đủ.** Scoped financial checkpoint không thay thế full backup.
- Một logout từng trả 503, requestId `a5865f25-ee27-47b5-900d-940a1184c4d9`. Các lượt cuối logout và revoked-cookie replay đều PASS; chưa đủ bằng chứng kết luận nguyên nhân sự cố Auth transient hoặc coi đã sửa lỗi này.
- Các policies hủy sau matching, partial refund/penalty, post-settlement adjustment, phản hồi quá hạn và tiền thật vẫn nằm ngoài sandbox đã duyệt. Không tự bật provider ngân hàng thật.

## I. Chạy lại an toàn

1. Dùng working tree hiện tại, manifest Git-ignored và cấu hình Staging được pin đúng project. Không in secrets. Khởi động NestJS thường và Vite; không Docker.
2. `supabase migration list --linked` và `supabase db push --linked --dry-run --skip-vault`; không apply nếu có migration ngoài phạm vi. Bản sửa trên đã ở Staging, không apply lại.
3. Tạo namespace mới nếu chạy scenarios tạo dữ liệu. Không chạy lại toàn bộ `--completion-only` trên ba lesson đã settled/refunded; harness cố ý yêu cầu entry state held.
4. Read/denial checks có thể chạy lại với namespace đã lưu: `TNM_E2E_RUN=pre-match-20261018-1792334572575`, rồi `node test/live-wallet-e2e.mjs --read-contracts-only` hoặc `--security-only` từ `apps/api`.
5. Đối soát: cùng biến namespace, `node test/live-wallet-e2e.mjs --reconcile-only`. Chỉ read và các login/logout kiểm thử; SQL được lưu trong artifacts.
6. Browser: từ `apps/web`, cùng biến namespace, `node tests/e2e/staging-wallet-live.smoke.mjs`. Không bật trace/video ghi credential.
7. Muốn nâng verdict: cung cấp identities Staging còn thiếu qua manifest/secret, hoàn thiện fixture-scoped SQL failure injection và transport faults, kiểm thử UI mutation flow cùng backup/restore. Không dùng kết quả sandbox làm bằng chứng thanh toán ngân hàng thật.

Tất cả ledger/audit và lịch sử fixture được giữ để truy vết; không áp dụng thay đổi nào lên Production. Đã dừng hai tiến trình NestJS/Vite do lượt test này khởi động; không để worker kiểm thử chạy nền.