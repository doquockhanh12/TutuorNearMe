> **HISTORICAL EVIDENCE ONLY — không phải yêu cầu Codex.** Nghiệp vụ lấy từ prompt hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Mốc thời gian, policy cũ, PASS/BLOCKED và báo cáo kiểm thử dưới đây chỉ là bằng chứng giai đoạn trước, không xác nhận production hoặc mâu thuẫn với đặc tả mới.

# Wallet & Payments — kết quả triển khai Staging, 17/10/2026

> Cập nhật mới nhất: xem mục **Lesson Evidence, Completion Confirmation, Dispute Resolution & Earnings-Based Payout** bên dưới. Mục này thay thế contract tự hoàn thành/tự settlement và payout từ available balance của bản sandbox trước; giữ nguyên bằng chứng lịch sử để đối soát.

**Đã triển khai và chạy các luồng tiền sandbox end-to-end trên Staging. Chưa tuyên bố 100% STAGING READY hoặc production-ready:** chưa kiểm thử một JWT Staging còn chữ ký hợp lệ tự hết hạn theo thời gian thực; còn phụ thuộc độ ổn định Auth upstream. Các cổng thanh toán/ngân hàng thật và chính sách tiền thật vẫn BLOCKED có chủ đích.

Các run cuối có **149 request HTTP thật PASS**, kèm kiểm tra SQL/concurrency/rollback; **15 kiểm tra trình duyệt PASS** và **90 test case tập trung PASS**. Không gắn PASS runtime cho endpoint chỉ có source/OpenAPI. Các lỗi ở vòng trước được giữ và giải thích bên dưới.

Chỉ dùng project `axluynjbepziayabjlnv`, PostgreSQL 17.11, role DB `tnm_backend`, backend đang có sẵn ở `http://127.0.0.1:3000`, Vite ở `http://127.0.0.1:5173`. Không truy cập project Production `pwvvbcmdgepxetczlbvg`, không Docker, không reset database, không full suite, không cài dependency. Mật khẩu được đọc từ manifest Git-ignored, không ghi vào code/log/báo cáo.

## 1. Hợp đồng sandbox và phạm vi quyền

- Chỉ hai fixture được chỉ định (`tnm-stage-learner02@example.test`, `tnm-stage-tutor02@example.test`) được ghi tiền sandbox. Kiểm tra lại active, KYC trusted, Tutor approved và restrictions trong SQL. Không tạo KYC hay giấy tờ/ngân hàng verified giả.
- Adapter từ chối `NODE_ENV=production`, Supabase origin khác Staging hoặc DB user khác `tnm_backend.axluynjbepziayabjlnv` trên Supabase pooler. Chặn connection-string query override và callback port có thể đổi host. Không có secret provider ở frontend.
- Intents/holds/payouts/events sandbox dùng các bảng private `tnm_private.wallet_sandbox_*`; **không được xem là receipt ngân hàng hay payout thật** trong các bảng public chưa có contract. Chúng ghi bút toán thật vào ledger Staging hiện hữu, namespace `wallet-staging-v1`, reference type `wallet_staging_sandbox`. Available balance vẫn do posted ledger quyết định.
- Client chỉ gửi lệnh/amount nạp-rút/lesson ID. Không được gửi trạng thái thành công hoặc số dư. `process` gọi adapter backend; adapter tự tạo kết quả mô phỏng và gửi callback HMAC qua loopback. Không gọi ngân hàng/cổng thanh toán ngoài. Worker tự động chỉ bật khi `PAYMENTS_SANDBOX_AUTOPROCESS=on`; mặc định UI gọi process và pending state vẫn lưu bền trong DB.
- Top-up tối đa 5.000.000 VND, payout tối đa 50.000.000 VND mỗi thao tác. Canonical decimal integer string → PostgreSQL bigint; không tính tiền bằng float; không P2P.
- Escrow lấy đúng giá snapshot của lesson/request đã xác nhận. Phí sandbox **0%**, không thay phí production. Tutor participant chỉ settle khi lesson completed, có completed_at và DB ends_at đã qua. Completion không tự tạo ledger/settlement.
- Refund sandbox bảo thủ: đảo top-up đã thành công khi available đủ; giải phóng toàn bộ khoản giữ chưa settle chỉ khi lesson còn scheduled và chưa đến giờ bắt đầu. Giải phóng tiền sandbox **không hủy booking**. Chính sách cancellation/refund/compensation/settlement production không bị tự suy ra từ quy tắc này.
- Payout sandbox không dùng tài khoản ngân hàng thật: pending giữ available vào payout_pending; thành công chuyển đối ứng sang clearing; thất bại/hủy trả lại available. Chủ sở hữu chỉ hủy khi pending.
- Webhook xác minh exact raw bytes, HMAC SHA-256, cửa sổ thời gian 5 phút; event ID/payload hash lưu bền, unique và row locks chặn ghi trùng/out-of-order. Key được tách miền từ backend CSRF key và không trả cho client.

## 2. Endpoint đã thêm/sửa

Tất cả route có prefix `/api`. Các API mới ghi tiền chỉ hoạt động trong sandbox đã khóa môi trường; Wallet đọc vẫn giữ production contract hiện hữu.

| Method | Endpoint | Role | Source thay đổi | Kết quả runtime |
|---|---|---|---|---|
| GET | `/wallet/me` | learner,tutor | Giữ available posted; thêm held/pending/incoming sandbox | PASS 200 cả hai; balance khớp DB |
| GET | `/wallet/me/transactions` | learner,tutor | Giữ aggregation trước page, category/date/order/summary | PASS: dữ liệu không rỗng, lọc trước page, thứ tự, trang không trùng |
| GET | `/wallet/me/transactions/{id}` | learner,tutor owner | Mới, chỉ own posted movement, tiền string | PASS 200 own / 404 tài khoản khác |
| POST | `/payments/intents` | learner,tutor | Mới, pending sandbox + idempotency | PASS 201; body sai 400; thiếu CSRF 403; payload key xung đột 409 |
| GET | `/payments/intents` | learner,tutor owner | Mới, page/status/date/order | PASS 200, lọc succeeded có dữ liệu |
| GET | `/payments/{id}` | owner hoặc escrow participant | Mới, field tối thiểu, không secret | PASS 200 / cross-account 404 |
| POST | `/payments/{id}/process` | learner,tutor owner | Mới, server adapter callback có chữ ký | PASS 201; timeout thật 503 đúng code, retry không cộng lại |
| POST | `/payments/webhooks/provider` | Chữ ký provider | Mới, route riêng miễn JWT/cookie CSRF và bắt buộc HMAC guard | PASS 200; signature sai/hết cửa sổ 401; amount sai 400; event payload xung đột 409 |
| POST | `/payments/{paymentId}/refund-request` | learner owner | Mới, số tiền server lấy từ intent/hold, reason/key/audit | PASS 201, replay cùng key; lần hoàn mới/sau settle 409; Tutor 403 |
| POST | `/payout-requests` | tutor | Mới, reserve available, key, verified/approved/active | PASS 201; Learner 403; thiếu tiền 409; hai request cạnh tranh chỉ một thành công |
| GET | `/payout-requests` | tutor owner | Mới, page/status/date/order, không bank PII | PASS 200, lọc paid đúng dữ liệu |
| POST | `/payout-requests/{id}/cancel` | tutor owner | Mới, chỉ pending, đảo reserve atomic | PASS 201; paid 409 |
| GET | `/wallet/me/escrows` | learner,tutor participant | Mới, own/beneficiary scope, page/filter | PASS 200 cả hai |
| POST | `/wallet/me/escrows` | learner owner | Mới, lesson price authoritative, giữ tiền một lần | PASS 201; client fee giả 400 |
| POST | `/wallet/me/escrows/{id}/settle` | tutor participant | Mới, completed/ends_at/held/state/locks/key | PASS 201 đồng thời cùng key ghi một lần; buổi tương lai/lặp key mới 409 |

OpenAPI hiện có **127 operations / 143 schemas** cho toàn ứng dụng; không có nghĩa cả 127 API đã được runtime verify trong đợt này. [Inventory](PRODUCTION_ENDPOINT_INVENTORY.md), [OpenAPI](openapi.json). Security scheme của webhook là hai header provider, không mô tả nhầm là cookie session.

## 3. Migration và phục hồi

Đã kiểm tra đúng project, trạng thái healthy, history, schema/constraints/triggers/RLS/grants và baseline trước khi ghi. Chỉ áp dụng hai migration Wallet sau, không push cả hàng migration chờ:

| Version đã xác nhận trên Staging | File | Nội dung / trạng thái |
|---|---|---|
| `20261017125303` | `supabase/migrations/20261017125303_wallet_staging_sandbox_v1.sql` | APPLIED: private state/config/allowlist/events, narrow functions, SELECT RLS owner/beneficiary, hai control accounts còn thiếu |
| `20261017130410` | `supabase/migrations/20261017130410_wallet_sandbox_receipts_and_audit.sql` | APPLIED: mở rộng whitelist receipt đúng sáu sandbox kinds, giữ mọi kind cũ; audit reason hoàn tiền |

Tên file được đồng bộ version thực do MCP ghi vào migration history. Không sửa Prisma models public hiện có hoặc regenerate client; private models dùng Prisma parameterized raw queries như kiến trúc session hiện hành.

Trước DDL và giao dịch, đã lưu financial accounts, ledger transactions/entries và authoritative balances vào **Git-ignored** `artifacts/staging-test/wallet-baseline.local.json` bằng transaction read-only trên Staging. Đây là snapshot tài chính theo phạm vi, **không phải tuyên bố đã xác minh Cloud PITR/full backup**.

DDL chạy atomic; không bỏ trigger/constraint tài chính. Constraint receipt được thay bằng whitelist có tất cả giá trị cũ cộng sáu loại mới. Không cấp raw ledger INSERT/UPDATE cho backend; không thêm grants cho anon/authenticated. SECURITY DEFINER chỉ dùng cho narrow private financial commands, search_path cố định, revoke PUBLIC/anon/authenticated và kiểm tra actor/state/allowlist; không dùng để mở truy cập bảng tùy ý.

Phục hồi: dừng worker hoặc vô hiệu hóa private sandbox config để chặn ghi mới, giữ audit/events. Trước khi có dữ liệu mới có thể gỡ riêng objects mới theo dependencies. Sau khi có posted transactions/receipts, **không xóa/sửa ledger hoặc blind-rollback whitelist cũ**; dùng fix-forward và bút toán bù cân bằng có key riêng cho đúng hai fixture, đối chiếu baseline. Không reset/restore toàn DB dùng chung và không xóa lịch sử để làm số dư trông đúng.

## 4. Kết quả kiểm thử thật

| Nhóm / script | PASS | FAIL cuối run | Bằng chứng |
|---|---:|---:|---|
| Auth/Wallet/security/top-up/refund/payout/concurrency/DB rollback — `node test/wallet-staging.mjs` | 119 checks, trong đó 80 HTTP | 0 | [HTTP/DB run](../../artifacts/wallet-staging/http-1792242285684.json) |
| Historical lesson completion → settlement, out-of-order/event collision, retry — `node test/wallet-staging-lifecycle.mjs` | 41 checks, trong đó 34 HTTP | 0 | [Lifecycle run](../../artifacts/wallet-staging/lifecycle-1792242547135.json) |
| Callback timeout thật → unknown result → tiếp tục xử lý → retry/refund — `node test/wallet-staging-timeout.mjs` | 13 checks, trong đó 12 HTTP | 0 | [Timeout run](../../artifacts/wallet-staging/timeout-1792243777325.json) |
| Đối soát cuối, immutability, 38 ví khác, actual filter/page/order — `node test/wallet-postflight.mjs` | 38 checks, trong đó 23 HTTP | 0 | [Postflight](../../artifacts/wallet-staging/postflight.json) |
| Browser Learner/Tutor, nạp/rút, 4 viewport, JS/API và logout — `node tests/e2e/wallet-staging.smoke.mjs` tại apps/web | 15 checks | 0 | [Browser checks](../../artifacts/wallet-staging/browser/checks.json) |

Tổng **149 request HTTP thật** trong các run cuối ở trên, cùng 62 assertion SQL/giá trị/state khác. Browser checks có thêm HTTP qua Vite/NestJS, không cộng trùng vào 149. Đây là kết quả sandbox, không phải ngân hàng thật.

### Learner

- Login qua Auth thật + cookie/CSRF, đọc balance/history/detail; own 200, transaction của Tutor 404; thiếu session 401, CSRF thiếu 403; body tiền sai/giả trạng thái/currency sai/limit quá mức 400.
- Hai create cùng key trả cùng intent; cùng key khác amount 409; hai webhook đồng thời chỉ cộng một lần. Sai chữ ký hoặc timestamp quá 5 phút 401. Pending/failed đến sau success không downgrade. Cùng event ID khác payload 409. Payment failed không tăng balance.
- Top-up refund cùng key replay không hoàn thêm; key mới sau hoàn 409. Escrow giữ đúng 140.000 VND snapshot, release trước giờ học trả lại tiền; refund sau settlement 409. Client gửi fee giả bị 400.
- Filter deposits kiểm tra từng row; date range không có dữ liệu trả rỗng trước pagination; trang 1/2 có dữ liệu không trùng; order desc kiểm tra timestamp từng cặp. Không chỉ kiểm tra HTTP 200.

### Tutor

- Login thật, đọc ledger/income summary, tiền chính xác; không xem được transaction Learner. Learner không tạo payout, Tutor không gọi refund Learner.
- Payout hold trừ available đúng một lần; failed trả reserve một lần; success/duplicate callback không trả lại hoặc trả hai lần; hủy pending được, hủy paid bị 409.
- Hai withdrawal tổng vượt balance chạy đồng thời cho kết quả **201 + 409**, không âm available. Request 50m khi thiếu tiền trả `409 INSUFFICIENT_BALANCE` và rollback toàn bộ.
- Tutor complete lesson sau DB ends_at; replay completion không tạo tiền. Settlement đồng thời cùng key credit đúng 140.000 một lần; lần mới sau settled 409; held về 0. Pending/incoming và income summary lấy từ server.

### Fixture lịch sử và giới hạn chứng minh

Các lesson ban đầu đều tương lai. `test/wallet-historical-fixture.sql` đã tạo **một fixture lịch sử mới** chỉ cho hai tài khoản được cấp, giá lấy `class_listing_prices`, đủ request/availability/source slot/confirmed slot/lesson, giữ toàn bộ triggers và các lớp cũ. Marker `wallet-staging-v1:historical-settlement-fixture`; lesson ID `0c7a6128-3b60-4285-af9b-3386ded800e7`.

Việc dựng lịch sử là privileged fixture SQL có kiểm tra scope và transaction, **không phải bằng chứng API tạo booking cho phép lịch quá khứ**. Sau setup, completion và settlement đều thực hiện bằng JWT/session thật qua NestJS. Không sửa ends_at của lesson cũ, không backdate DB clock, không bypass completion guard hoặc KYC.

### Timeout và rollback

- Giữ row lock đúng tài khoản test bằng role `tnm_backend`, gọi process qua API: callback vượt deadline trả `503 SANDBOX_PROVIDER_DELIVERY_PENDING` với requestId. Sau release lock, callback vẫn commit; process retry không credit thêm; đã refund khoản 1.000 VND thử nghiệm.
- Gây `22012 division by zero` sau narrow posting trong cùng transaction thật: operation/entries/transaction đều rollback, count không tăng. Đây là DB test thật, không mock rollback.
- Logout thật rồi gọi Wallet nhận 401. JWT/session-expiry unit tests được chạy; **JWT Staging hợp lệ tự hết hạn theo đồng hồ: NOT RUN**, không giả mạo token để gắn PASS.

## 5. Ledger cuối cùng

| Chỉ số | Kết quả |
|---|---:|
| User wallets được giữ nguyên số lượng | 40 |
| Ví của 38 tài khoản ngoài scope | 30.000.000 VND mỗi ví, không đổi |
| Learner02 available | **29.900.000 VND** |
| Tutor02 available | **30.040.000 VND** |
| Operations có namespace | 21 |
| Posted sandbox transactions / entries | 31 / 62 |
| Events / audit tài chính sandbox | 22 / 45 |
| Escrow liability / payout pending cuối | 0 / 0 VND |
| Clearing cuối | -1.199.940.000 VND đối ứng test money |
| Tổng balances của tất cả accounts | **0 VND** |
| Posted transactions mất cân bằng / ví available âm | **0 / 0** |

Phân bổ operations: 7 deposit succeeded, 3 refunded, 2 failed; 1 escrow refunded, 1 settled; 4 payout paid, 2 failed, 1 cancelled. Mọi biến động hai ví đều giải thích được từ operations và ledger; không cập nhật balance trực tiếp. Snapshot transaction/entry ban đầu được so sánh toàn bộ field và **không thay đổi**. Không còn pending ledger posting bị bỏ dở. Idempotency keys không trùng; mọi sandbox transaction link được về operation có namespace.

## 6. Frontend

- Giữ Learner/Tutor Wallet và DEMO branches hiện có; API mode không fallback DEMO. Các nút nạp/giữ/rút sandbox đã có handler thật; double-click bị khóa bằng state + in-flight ref, retry cùng payload giữ operationId.
- Form có labels, amount là string, lỗi tiếng Việt theo stable code và requestId. Không hiển thị backend exception. Thành công chỉ hiện trạng thái backend xác nhận; timeout không bị đổi thành thông báo chắc chắn thất bại hoặc thành công.
- Refresh balance/history sau mutation; tab/filter/page gọi server từng trang. Xem own transaction detail. Hiển thị held/incoming/payout pending riêng, và income từ posted ledger, không tự credit theo trạng thái completed.
- Browser đã submit Learner top-up, Tutor top-up/payout qua UI → provider ký callback → ledger → refresh UI. Kiểm tra JS/Wallet API errors và logout session test.
- Ảnh thực tế cho Learner/Tutor tại **1440, 1024, 390, 320px**, không overflow toàn trang. Bảng sandbox dùng khung cuộn riêng có keyboard focus, tránh UUID kéo dài từng ký tự. Không tuyên bố pixel-perfect hoặc audit accessibility đầy đủ.

Ảnh: [Learner 1440](../../artifacts/wallet-staging/browser/learner-wallet-1440.png), [Learner 320](../../artifacts/wallet-staging/browser/learner-wallet-320.png), [Tutor 1440](../../artifacts/wallet-staging/browser/tutor-wallet-1440.png), [Tutor 320](../../artifacts/wallet-staging/browser/tutor-wallet-320.png). Các kích thước còn lại cùng thư mục.

## 7. Source và kiểm tra tĩnh/unit/build

Files mới:

- `apps/api/src/payments/payments.module.ts`, `payments.controller.ts`, `payments.service.ts`, `sandbox-provider.ts`, `dto/payment.dto.ts`: controllers/DTO/service/adapter và boundary ký webhook.
- `apps/api/src/payments/sandbox-provider.spec.ts`, `payment-validation.spec.ts`: environment/HMAC/replay/DTO/SSRF-port tests.
- `apps/api/test/wallet-staging.mjs`, `wallet-staging-lifecycle.mjs`, `wallet-staging-timeout.mjs`, `wallet-postflight.mjs`, `wallet-historical-fixture.sql`: real Staging tests và fixture có scope.
- Hai migration nêu trên.
- `apps/web/src/api/payments.js`, `apps/web/src/features/wallet/WalletSandboxPanel.jsx`, `wallet-sandbox.css`, `apps/web/tests/payments-api.test.js`, `apps/web/tests/e2e/wallet-staging.smoke.mjs`.
- Báo cáo này và `artifacts/wallet-staging/` không chứa credentials/token/cookie.

Files sửa:

- `apps/api/src/app.module.ts`, `src/main.ts`: đăng ký module và raw-body capture.
- `apps/api/src/auth/csrf.guard.ts`: exemption chỉ metadata trên đúng provider route; HMAC guard bắt buộc trước xử lý. JWT/session/CSRF của endpoint khác giữ nguyên.
- `apps/api/src/wallet/wallet.controller.ts`, `wallet.service.ts`, `wallet.module.ts`: detail ownership và sandbox balance breakdown.
- `apps/api/test/export-openapi.mjs`, `openapi-responses.mjs`, `openapi.spec.ts`, `docs/api/openapi.json`, `PRODUCTION_ENDPOINT_INVENTORY.md`, `modules/PAYMENTS.md`: contracts/roles/docs theo source mới.
- `apps/web/src/features/domain/LiveDomainContext.jsx`: map breakdown từ backend.
- `apps/web/src/features/learner/LearnerWallet.jsx`, `apps/web/src/features/tutor/TutorWallet.jsx`: wire handlers, detail, trạng thái và panel.

Các thay đổi Git đã có từ trước được giữ nguyên; không nhận mọi dirty file là thay đổi của task này.

| Lệnh đã chạy | Kết quả |
|---|---|
| `node node_modules/typescript/bin/tsc --noEmit --incremental false --pretty false` tại apps/api | PASS exit 0 sau source cuối |
| `vitest run src/payments/sandbox-provider.spec.ts src/auth/csrf.service.spec.ts --maxWorkers=1` | 18 PASS |
| `vitest run src/payments/sandbox-provider.spec.ts test/backend-driven-lists.http.spec.ts --maxWorkers=1` | 28 PASS; hai provider cases trùng run trước, không cộng trùng |
| `vitest run test/openapi.spec.ts --maxWorkers=1` | 4 PASS |
| `vitest run src/payments/payment-validation.spec.ts test/supabase-jwt.verifier.spec.ts src/auth/session-validity.service.spec.ts --maxWorkers=1` | 40 PASS |
| `node --test tests/payments-api.test.js` tại apps/web | 2 PASS |
| `node test/export-openapi.mjs` | PASS 127 operations, 143 schemas; dùng dist watch server có sẵn, không listen/init server mới |
| `npm run build` tại apps/web | PASS sau chỉnh giao diện cuối; còn cảnh báo bundle >500 kB |
| Vite transformWithOxc trên modules Wallet thay đổi | PASS |
| `git diff --check` theo scope | PASS; chỉ cảnh báo LF/CRLF |

Tổng **88 Backend + 2 Frontend test cases khác nhau PASS**; không cộng mock/unit vào kết quả HTTP Staging. Không chạy full suite hoặc Docker. Backend dùng typecheck và watch compiler hiện hữu, không chạy full rebuild thủ công.

## 8. Lỗi phát hiện và đã sửa

1. Lần tạo intent đầu trả 500: `core_api_mutation_receipts_operation_kind_check` chưa cho sáu loại Wallet mới. Transaction rollback, chưa credit. Đã mở rộng whitelist bằng migration riêng rồi chạy lại: 119 checks PASS. [Run FAIL ban đầu giữ nguyên](../../artifacts/wallet-staging/http-1792242176803.json).
2. Callback timeout trước khi sửa có thể rơi thành lỗi nội bộ chung. Đã đổi sang stable code kết quả chưa xác định, thử timeout thật và retry an toàn: 13 checks PASS.
3. Fixture lịch sử cố cập nhật source slot sau khi đã booked bị trigger từ chối; đã sửa fixture theo thứ tự hiện hành, giữ slot nguồn bất biến. Không nới trigger để seed lọt.
4. Collector browser ban đầu coi 401 của auth/me trước login là lỗi Wallet. Đã giới hạn assertion đúng phạm vi Wallet API; không bỏ kiểm tra lỗi Wallet/JS.
5. 320px có bảng UUID quá hẹp: đã sửa khung cuộn và kiểm tra lại bốn viewport cho cả hai vai trò.
6. Một lần postflight gặp **503 AUTH_UPSTREAM_TIMEOUT** lúc login; không có money mutation. Giữ [evidence](../../artifacts/wallet-staging/postflight-auth-timeout.json). Sửa cleanup test chỉ logout khi login đã thành công; run lại hai vai trò thành công toàn bộ 38 checks. Không tăng timeout toàn bộ Auth hoặc che lỗi upstream.

## 9. Bảo mật, BLOCKED và NOT RUN

- PASS: runtime DB role thật; owner-scoped HTTP và private RLS; sai role/cross-account; DTO/CSRF; signed raw payload, freshness, event collision/replay/out-of-order; concurrency và rollback; balance reconciliation/immutability; environment/production pinning unit tests.
- Bốn bảng private đều bật RLS, anon/authenticated không có SELECT. Backend không có raw ledger INSERT. Không cấp service_role cho frontend, không bỏ RLS, không đổi Auth role/grants để vượt 403.
- Supabase Security Advisors sau migration: **32 INFO RLS enabled/no policy** (bao gồm bảng private chủ đích không mở truy cập) và **1 WARN leaked-password protection** đang tắt. Không tự thay cấu hình Auth hay nới RLS của module không liên quan. Xem [RLS advisor](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
- NOT RUN: JWT Staging tự hết hạn theo đồng hồ với chữ ký còn hợp lệ; unit tests dùng cryptography thực và registry-expiry cases PASS, logout/revocation HTTP thật PASS, nhưng không đánh đồng hai bằng chứng đó với live token expiry.
- NOT RUN: negative KYC bằng một tài khoản Staging chưa verified; hai tài khoản được cấp đều verified. Không hạ/sửa KYC của họ hoặc dùng 38 tài khoản còn lại để giả lập case này. SQL vẫn kiểm tra exact trusted status trước mọi write.
- NOT RUN: full browser accessibility audit, full suite, mọi API ngoài Wallet, production HTTP/DDL/real money, Cloud full-backup/PITR restoration. Không thay đổi Production để kiểm tra fail-closed.
- BLOCKED cho tiền thật: legal/provider/bank verification, phí/rounding/cancellation/compensation/refund/settlement policy, sandbox-to-real rollout và production backup/restore gates. Sandbox không được tự bật cho người dùng Production.
- Staging Auth từng có timeout upstream ngắn hạn; cần theo dõi trước khi đánh giá độ ổn định release. Hiện không còn FAIL tài chính ở các run cuối, nhưng không khẳng định 100% hệ thống đã sẵn sàng production.

## 10. Chạy lại và bước tiếp theo

1. Backend/Vite phải chạy bình thường với cấu hình đúng Staging và API mode, không Docker. Mật khẩu chỉ lấy manifest `artifacts/staging-test/full-run.local.json` đang Git ignore.
2. Đối soát an toàn: trong `apps/api`, `node test/wallet-postflight.mjs` (đọc DB, Auth login/logout, không money mutation).
3. Matrix có money mutations: `node test/wallet-staging.mjs`; positive historical completion: `node test/wallet-staging-lifecycle.mjs`; callback deadline: `node test/wallet-staging-timeout.mjs`. Những script này chỉ nhận Staging, chỉ hai fixture, và sẽ tạo thêm dữ liệu sandbox có namespace.
4. Fixture lịch sử chỉ setup một lần/idempotent bằng `test/wallet-historical-fixture.sql` trên Staging được xác nhận. **Không chạy lại positive lifecycle trên lesson đã settled như thể fixture còn mới**; cần historical fixture mới có marker riêng cho một positive run mới, hoặc chỉ chạy postflight/replay checks. Future hold fixtures cũng không bị reset/xóa để chạy lại; hết fixture chưa dùng thì runner báo BLOCKED, exit 2.
5. Trong `apps/web`, `node tests/e2e/wallet-staging.smoke.mjs` sẽ dùng UI thật, tạo thêm khoản 10.000 VND sandbox, chụp ảnh và logout. Không ghi trace/video có credentials.
6. Trước release: chạy live-expiry check bằng token thật tại thời điểm hết hạn, xử lý độ ổn định Auth, review các giả định sandbox, cùng kế hoạch provider/policy/backup cho tiền thật. Không coi các khoản sandbox PASS là chứng minh chuyển tiền ngân hàng hoạt động.

## Lesson Evidence, Completion Confirmation, Dispute Resolution & Earnings-Based Payout

### Phạm vi và kết luận hiện tại

Đã triển khai và kiểm chứng luồng mới trên **Supabase Staging `axluynjbepziayabjlnv`**, với Auth cookie/CSRF thật của hai tài khoản được cấp và Admin hiện hữu. Không Docker, không Production, không ngân hàng thật, không nâng role/grants người dùng để vượt kiểm tra. Backend chạy NestJS thông thường, runtime DB role `tnm_backend`.

Các chức năng tài chính mới đã có bằng chứng HTTP/DB/UI thực. **Chưa tuyên bố 100% STAGING READY hoặc production-ready**: live-expiry của JWT Staging theo thời gian thực chưa chạy; vẫn lưu một lần logout Admin 503 trong lịch sử, dù các lượt xác minh/đăng xuất sau đều PASS. Những điều này không được đổi thành PASS bằng mock.

### Nguyên nhân và thay đổi nghiệp vụ

- SQL sandbox cũ cho Tutor settlement chỉ dựa vào `lessons.status=completed`; API complete cũ cho Tutor tự ghi trạng thái này. Đã bỏ shortcut, chuyển `/complete` thành alias nộp báo cáo + ảnh; direct settlement trả **403 `LEARNER_CONFIRMATION_REQUIRED`** trước cả replay receipt. Hàm SQL legacy bị thu hồi EXECUTE khỏi runtime, không còn lối gọi trực tiếp.
- Payout cũ chỉ kiểm tra `user_available`, bao gồm 30 triệu fixture. Đã thêm earning lots gắn **một lesson, một escrow, một posted settlement, một xác nhận/quyết định hợp lệ**; payout phân bổ/reserve trên từng lot trong cùng transaction. Không backfill settlement cũ thiếu bằng chứng thành earnings.
- Learner approval có assessment bắt buộc, rating tùy chọn và không dùng sao thấp để tước học phí. Approval + trạng thái + ledger + earning lot + receipt atomic. Learner dispute khóa escrow; Admin active với role `admin` mới được full release/refund. `super_admin` không được kế thừa quyền tài chính này.
- Workflow riêng giữ tương thích `lessons.status`: `scheduled` (chưa nộp), `awaiting_learner_confirmation`, `completion_confirmed`, `disputed`, `resolved_release`, `resolved_refund`. Chỉ sau release hợp lệ mới ghi public lesson completed; không tự sửa lịch/giá snapshot. Refund không tự phát minh cancellation policy.
- Không có auto-approve/auto-settlement khi Learner im lặng. Trường hợp hậu quyết toán cần điều chỉnh, chia tiền từng phần, phạt hoặc bồi thường vẫn BLOCKED, không có đường sửa quyết định đã ghi ledger.
- Phát hiện và sửa trong kiểm thử: audit ảnh ban đầu bị 500 vì runtime không có INSERT audit; thay bằng private function kiểm tra participant/Admin và ghi audit, không nới quyền bảng. Admin detail ban đầu không thấy escrow vì RLS participant; thay bằng accessor chỉ trả 3 trường của lesson đã được phép. Sửa overflow mobile và cập nhật lại Admin finance summary sau phân xử, tránh hiển thị số dư escrow cũ.

### API và bằng chứng thực tế

Tất cả path dưới đây có prefix `/api`. Success/error contracts và role metadata có trong OpenAPI hiện tại **141 operations / 154 schemas**; đây là số source contracts, không phải tuyên bố 141 runtime PASS.

| Method | Endpoint | Role | Kết quả kiểm chứng |
|---|---|---|---|
| POST | `/lessons/:id/evidence/upload-intent` | Tutor; Learner khi phản hồi | 201; trước ends_at 409; lesson khác 404 |
| POST | `/lessons/:id/evidence/:evidenceId/content` | Chính chủ upload | 201 ảnh thật; giả PNG 400; >5 MiB 413; sửa ảnh người khác 404 |
| GET | `/lessons/:id/evidence/:evidenceId` | Participant được phép | 200 signed URL 60 giây; chưa công bố 404; public URL không truy cập được |
| POST | `/lessons/:id/completion-submit` | Tutor participant đã KYC | 200; thiếu ảnh/giả status/amount/owner 400; duplicate cùng operationId không tạo bản thứ hai |
| POST | `/lessons/:id/complete` | Tutor participant | Alias contract mới; request cũ thiếu report/ảnh 400; không còn self-completion/settlement |
| GET | `/lessons/:id/completion` | Participant | 200 report/ảnh/assessment/dispute/escrow tối thiểu; IDOR 404; không có private notes |
| POST | `/lessons/:id/completion-review` | Learner participant đã KYC | 200 approval/dispute; Tutor 403; thiếu CSRF 403; quyết định thứ hai 409; concurrent replay chỉ một settlement |
| POST | `/lessons/:id/disputes` | Learner participant đã KYC | Alias reason → dispute workflow; DTO/role HTTP unit verified; không mở lại quyết định cuối |
| GET | `/lessons/:id/disputes` | Participant | 200 trạng thái/hồ sơ được phép, cùng contract completion |
| POST | `/lessons/:id/disputes/evidence` | Learner participant | 201 gắn ảnh phản hồi bất biến; Tutor chỉ thấy sau khi gắn vào hồ sơ |
| GET | `/admin/finance/disputes` | admin | 200; phân trang, status, order, ngày; 400 limit/status sai; Tutor 403; anonymous 401 |
| GET | `/admin/finance/disputes/:id` | admin | 200 report/assessment/quyết định/escrow tối thiểu |
| GET | `/admin/finance/disputes/:id/evidence/:evidenceId` | admin | 200 URL private ngắn hạn; không trả credential Storage |
| POST | `/admin/finance/disputes/:id/resolve` | admin | HTTP 201 full release/refund, replay cùng key 201, quyết định trái ngược 409; Learner/Tutor 403; thiếu CSRF 403; giả amount/status 400 |
| GET | `/wallet/me` | learner/tutor | 200 posted ledger + breakdown; Admin 403; anonymous/stale revoked cookie 401 |
| GET | `/wallet/me/transactions` và `/:id` | Chủ ví | 200 pagination/filter/order; giao dịch tài khoản khác 404 |
| GET | `/wallet/me/earnings` | tutor | 200 nguồn thu hợp lệ + trang earning lots; limit/sort sai 400; Learner/Admin 403 |
| POST / GET | `/wallet/me/escrows` | learner / participant | Hold đúng snapshot; danh sách gồm disputed; không tin fee client |
| POST | `/wallet/me/escrows/:id/settle` | Tutor gọi đường cũ | **403 cố định**, không phải nút giải ngân. Settlement chỉ do workflow nội bộ |
| POST / GET | `/payout-requests` | tutor đủ điều kiện | 201 reserve earnings hợp lệ; rút fixture 409 `INSUFFICIENT_CONFIRMED_EARNINGS`; concurrent vượt earnings chỉ một lệnh thành công |
| POST | `/payout-requests/:id/cancel` | Chủ yêu cầu | 201 pending reversal; đã paid 409; trả lại đúng allocation eligibility |
| POST / GET | `/payments/intents` | learner/tutor allowlist | 201/200 sandbox, vẫn chính xác/idempotent sau refactor |
| GET | `/payments/:id` | Chủ operation/participant | 200; IDOR 404 |
| POST | `/payments/:id/process` | Chủ operation | Callback HMAC thật; 503 khi chưa xác nhận delivery; retry cùng operation không credit đôi |
| POST | `/payments/:id/refund-request` | learner | Refund topup/future hold theo contract cũ; completion/dispute/final outcome không bypass được adjudication |
| POST | `/payments/webhooks/provider` | Signed sandbox provider | 200 duplicate/out-of-order an toàn; signature/replay sai 401; amount sai 400; payout success/failure cân bằng |

### Database, Storage, migration và phục hồi

Chỉ áp dụng sáu migration mới sau khi xác nhận project ACTIVE_HEALTHY, PostgreSQL 17, lịch sử hiện hành và không có pending payout legacy. Tên file đã khớp version migration history thật:

1. `20261017152422_lesson_confirmation_security_lock.sql`: khóa hai đường cũ trước.
2. `20261017153417_lesson_evidence_earnings_workflow.sql`: private tables, workflow, earning lots, payout allocations, RLS, constraints và internal finalizer.
3. `20261017154209_lesson_evidence_audited_access.sql`: authorization + audit cho ảnh; append-only evidence/assessment/decision/attribution.
4. `20261017154926_confirmed_earnings_history.sql`: lịch sử earnings đã xác nhận, bounded server pagination.
5. `20261017155319_lesson_completion_escrow_visibility.sql`: accessor escrow tối thiểu, có kiểm tra quyền lesson, không mở SELECT tài chính toàn bảng cho Admin.
6. `20261017162146_lesson_workflow_locked_revalidation.sql`: đọc lại trạng thái lesson sau ordered locks, reject null payload, khóa nội dung submission.

Các bảng `tnm_private.lesson_*`, `tutor_earning_lots`, `payout_earning_allocations` có FK/CHECK/unique/index thích hợp; runtime chỉ được SELECT có RLS và EXECUTE các boundary đã review. Runtime không được INSERT ledger/earning lots, không EXECUTE finalizer/legacy command, `anon/authenticated` không có quyền đọc bảng bằng chứng. Không thêm quyền Auth, không tắt RLS.

Bucket **`lesson-evidence-private`**, `public=false`, giới hạn 5 MiB, PNG only. Backend kiểm tra magic bytes, PNG chunks/CRC/dimensions/pixel stream, chống decompression quá lớn, loại metadata phụ, hash SHA-256 bytes lưu thật. UI decode/re-encode ảnh trước upload, không tin EXIF. Chỉ object path/metadata/hash trong DB; signed read 60 giây, audit không chứa URL. Không overwrite ảnh đã nhận; retry cùng bytes/intent không thay ảnh. Không có máy quét malware ngoài hoặc chứng minh thời điểm chụp thật: NOT RUN, không được quảng cáo là đã có AV/NFC/liveness.

Recovery snapshot Git-ignored: `artifacts/staging-test/lesson-earnings-baseline.local.json` lưu function definitions, ledger/entries/balances trước thay đổi. Migrations transactional, không xóa ledger/user data. Khi lỗi: dừng money mutations, giữ wrapper deny settlement/payout, bảo toàn proof/ledger/receipts, đối soát snapshot rồi sửa bằng forward migration. Không rollback về self-settlement cũ, không xóa posted rows. Chưa chạy disaster restore/PITR hoặc destructive rollback rehearsal trên Cloud; không coi logical snapshot là full-project backup đã diễn tập.

### Kết quả test và đối soát

| Nhóm | Kết quả | Bằng chứng |
|---|---|---|
| Workflow real HTTP + restricted-role SQL | 75 PASS, 0 FAIL; 1 BLOCKED Admin HTTP ở thời điểm chưa có secret, đã được gỡ ở lượt sau | `artifacts/lesson-evidence-staging/checks.json` |
| Admin HTTP mutation | 58 PASS; 1 FAIL ở cleanup logout 503, giữ nguyên lịch sử | `artifacts/lesson-evidence-staging/admin.json` |
| Admin xác minh cuối | PASS read/access/terminal conflict/earnings và logout thật | `artifacts/lesson-evidence-staging/admin-verification.json` |
| Wallet/provider/security regression | **119 PASS, 0 FAIL, 0 BLOCKED** | `artifacts/wallet-staging/http-1792253405994.json` |
| Callback timeout và retry | **13 PASS**, gồm delivery 503 có chủ đích rồi credit đúng một lần | `artifacts/wallet-staging/timeout-1792253618954.json` |
| Final postflight | **50 PASS, 0 FAIL**, gồm ảnh không được sửa bởi participant kia, private notes, stale original cookie 401 | `artifacts/wallet-staging/postflight.json` |
| UI Learner/Tutor/Admin | **44 PASS, 0 FAIL**, 28 screenshots ở 1440/1024/390/320px; gồm full UI upload/confirm/dispute/Admin refund/summary refresh | `artifacts/lesson-evidence-staging/browser/checks.json` |
| API focused tests | **77 PASS / 7 files**; DTO, RBAC, super_admin deny, cryptographic expiry, response/OpenAPI, PNG parser | Vitest focused command bên dưới |
| Frontend focused tests | **12 PASS / 3 files** | Node test command bên dưới |
| Backend build/typecheck, focused lint, Prisma validation | PASS; không có lỗi trong scope, lint đã sửa hai warning | Commands bên dưới |
| Frontend build | PASS; còn bundle-size warning có sẵn, không có build error | `npm run build` |

Lỗi trong các vòng đầu được giữ trong artifacts theo timestamp: ảnh 500 do audit permission (đã sửa), selector/wait trong runner, Admin mobile overflow (đã sửa), summary sau decision chưa refresh (đã sửa). Một lần Admin logout 503 với requestId `cffe51b7-6e9f-476c-a5ad-3487a4014744` chưa được quy nguyên nhân chỉ từ status; các lượt cuối Admin HTTP/UI đều logout 204. Không sửa Auth guard hoặc nới quyền để che lỗi này. Có lần backend không lắng nghe sau build; đã khởi động lại NestJS thông thường trên cấu hình Staging và chạy smoke lại.

Đối soát sau các giao dịch kiểm thử:

| Chỉ số | Giá trị VND / số lượng |
|---|---:|
| Ví Learner được cấp | 29.340.000 |
| Ví Tutor được cấp | 30.490.000 |
| Earnings có xác nhận/quyết toán hợp lệ | 560.000 |
| Earnings đã payout | 110.000 |
| Earnings đang payout hold | 0 |
| **Withdrawable earnings** | **450.000** |
| Số dư Tutor không được xem là earnings | 30.040.000 |
| Escrow liability / payout pending cuối | 0 / 0 |
| Các ví ngoài hai participant | **38 ví giữ nguyên** |
| Posted transactions toàn DB / entries | 109 / 218 |
| Trong đó sandbox transactions / entries | 69 / 138 |
| Earning lots hợp lệ | 4 |
| Ảnh ready private / dispute decisions | 10 / 7 |
| Dispute còn mở sau test | 0 |

Tổng mọi financial account bằng 0; mỗi posted transaction có ≥2 entries và tổng bút toán bằng 0. Không có available âm. Tất cả ledger rows từ baseline giữ nguyên; mọi thay đổi số dư hai participant được giải thích bằng operations có namespace. Giữ nguyên 140.000 settlement cũ nhưng không cấp earning lot cho nó; vì vậy không thể rút fixture/tiền không rõ nguồn chỉ vì Tutor đã có một lesson hợp lệ.

### File thay đổi trong đợt này

- Backend: `apps/api/src/lessons/{completion.controller.ts,completion.service.ts,completion.dto.ts,evidence-image.ts,evidence-image.spec.ts,lesson-mutations.dto.ts,lessons.controller.ts,lessons.module.ts,lessons.service.ts}`; `apps/api/src/payments/{payments.service.ts,dto/payment.dto.ts}`; `apps/api/src/wallet/wallet.controller.ts`.
- Frontend: `apps/web/src/api/{lessons.js,payments.js,apiRegistry.js}`; `features/tutor/{TutorApiWorkspace.jsx,LessonDetailModal.jsx,TutorWallet.jsx}`; `features/learner/LearnerSchedule.jsx`; `features/wallet/{LessonCompletionPanel.jsx,TutorEarningsPanel.jsx,WalletSandboxPanel.jsx}`; `features/admin/{AdminApiWorkspace.jsx,FinanceDisputesPanel.jsx,finance-disputes.css}`.
- Tests/harness: `apps/api/test/{completion.http.spec.ts,phase12-lifecycle.http.spec.ts,lesson-earnings-preflight.mjs,lesson-evidence-storage-setup.mjs,lesson-earnings-staging.mjs,lesson-admin-staging.mjs,lesson-workflow-fixtures.sql,lesson-admin-refresh-fixture.sql,wallet-staging.mjs,wallet-staging-lifecycle.mjs,wallet-postflight.mjs,openapi-responses.mjs,export-openapi.mjs,openapi.spec.ts}`; `apps/web/tests/{payments-api.test.js,e2e/lesson-evidence-staging.smoke.mjs}`. Lifecycle runner cũ chuyển sang scenario evidence mới, không giữ test tự settlement sai policy.
- Migration: sáu file ở trên. Private tables dùng reviewed raw SQL boundary theo kiến trúc có sẵn, không sửa Prisma public models không liên quan.
- Docs: báo cáo này, `USER_APPROVED_RULES.md`, OpenAPI và `PRODUCTION_ENDPOINT_INVENTORY.md`.
- Theo chỉ dẫn trực tiếp của người dùng: lưu thêm credential Admin vào **manifest local đang Git-ignore** `artifacts/staging-test/full-run.local.json`, cùng file Learner/Tutor. Không đưa password/token/cookie vào source được theo dõi hoặc báo cáo. Không sửa `.env`.

### Chạy lại an toàn và giới hạn còn lại

Trong `apps/api`:

```powershell
node test/wallet-postflight.mjs
node test/lesson-admin-staging.mjs --verify-only
node node_modules/vitest/vitest.mjs run src/lessons/evidence-image.spec.ts test/completion.http.spec.ts test/phase12-lifecycle.http.spec.ts test/openapi.spec.ts src/payments/payment-validation.spec.ts src/payments/sandbox-provider.spec.ts test/supabase-jwt.verifier.spec.ts --maxWorkers=1
npm run build
node node_modules/prisma/build/index.js validate
```

Focused lint chạy `oxlint --type-aware` trên completion controller/service/DTO, PNG parser, PaymentsService, WalletController. Trong `apps/web`: `npm run build`; `node --test tests/payments-api.test.js tests/tutor-api-adapters.test.js tests/backend-driven-pages.test.js`; browser read/retained-state check: `node tests/e2e/lesson-evidence-staging.smoke.mjs`.

Stateful HTTP scenario `lesson-earnings-staging.mjs` và full Admin mutation scenario cần **fixture namespaced mới** cho lần positive mới, không reset/sửa lesson đã final để ép PASS. Files fixture SQL có guard và marker; không chạy lại baseline snapshot để ghi đè bằng chứng. Postflight và `--verify-only` là lựa chọn lặp lại không tạo money movement. Browser test chỉ tạo money mutation khi lesson fixture còn ở trạng thái tương ứng; không làm lại quyết định đã final.

BLOCKED cho production: real payment/bank provider, legal payout/bank verification, post-settlement adjustments/appeals, partial splits/penalties/compensation, response-timeout policy, storage retention/deletion policy và diễn tập full restore. Không tự xóa chứng cứ hay tự thắng tranh chấp do hết thời gian. Staging AV service và JWT real-time expiry chưa xác minh; expired JWT bằng chữ ký kiểm thử và revoked Staging session thật đã được kiểm tra riêng. Không chạy full suite nặng, load test quy mô lớn hoặc Production tests.