# TutorNearMe Auth V5 — kiến trúc và trạng thái triển khai

Baseline: 11/11/2026; cập nhật OAuth: 12/11/2026. Branch `rebuildallsrouce`, HEAD `8c6ef9fe9213c54fd5c632d8493862434343eba4`; working tree sạch trước tác vụ.

**Trạng thái: PARTIAL — đã triển khai và kiểm tra nền tảng, chưa cutover runtime.** Chủ dự án đã chọn giữ UID chung và cho ứng dụng tự quản lý hash mật khẩu theo role; đây là chỉ thị thay thế quy định password-only-in-Supabase của bản V5 ban đầu. Đã viết migration foundation, password/session service và gateway xác minh Google/Facebook. Chưa áp dụng migration V5, chưa nối các service mới vào guard/controller/Web/Mobile; không coi baseline hay PostgreSQL nhúng là bằng chứng V5 hoạt động trên Cloud.

## 1. Kiến trúc canonical được chọn

Kết luận audit: phương án A với `public.users.id` là Account ID nghiệp vụ phù hợp dependency hiện tại. `auth.users.id` là UID chung; `account_auth_state` giữ password hash/revision theo Account ID. Một UID có tối đa một Learner/một Tutor. Admin/SuperAdmin tiếp tục độc lập, không được dùng việc tạo role thứ hai để mở rộng quyền quản trị. Các bảng mới chưa được triển khai lên Cloud.

Lý do dựa trên dependency thực tế:

- 97 FK từ 74 bảng đã tham chiếu Account ID của `public.users`, không phải Auth UID. Wallet, lịch, lesson, tài liệu, audit và các service đã dùng ID này làm chủ sở hữu.
- `tutor_profiles.id` là Tutor Profile ID, vẫn khác Account ID. Giữ nguyên cả hai loại PK và ý nghĩa quan hệ.
- Tách thêm bảng account rồi đổi toàn bộ FK không cung cấp thêm invariant định danh trong codebase hiện tại; thay ngữ nghĩa resolver/session/grant mới là phần cần chuyển đổi.
- Prisma mô hình hóa 59 FK tại 40 public models; phần còn lại cần kiểm tra cả các bảng RPC/private bằng inventory PostgreSQL, không chỉ Prisma.

Đây là một mô hình account thống nhất, không phải fallback sang UID→account cũ. Cutover chỉ được hoàn tất khi không còn resolver chọn account đầu tiên hoặc `findUnique(auth_user_id)` cho request nghiệp vụ.

### Trách nhiệm dữ liệu

| Dữ liệu | Nguồn canonical |
|---|---|
| UID, primary email/phone, provider identities | Supabase Auth |
| Password hash/revision riêng từng role | `tnm_private.account_auth_state`; import bcrypt cũ một lần, nâng scrypt khi đăng nhập đúng; không dùng password Supabase làm fallback nghiệp vụ |
| Account ID, role, trạng thái, username, hồ sơ và ownership | `public.users` cùng profile/bảng nghiệp vụ theo Account ID |
| Secondary contacts | Dữ liệu theo account; không phải login/recovery/grant/ownership proof |
| Quyền dùng từng phương thức | Grant theo account và credential/provider identity đã chứng minh |
| Auth session và revocation generation | Registry hiện có, mở rộng có kiểm soát |
| Account đang chọn/phương thức đã chứng minh | Binding của session; backend xác minh, không nhận role/account tự khai làm quyền |

Các cột contact hiện có trong `public.users` không được tiếp tục là nguồn primary độc lập. Migration phải đối soát và bảo toàn các giá trị hiện có; contact phụ không được tự nâng thành credential. Kiểu response cũ có thể được giữ bằng projection đọc nguồn canonical, không duy trì hai nơi ghi primary.

## 2. Contract bảo mật cần triển khai đồng bộ

- Password service tìm đúng primary credential đã verified trong Auth, chỉ lấy account có đúng grant; xác minh password hash của từng account. Không dùng secondary contacts hoặc xác thực password chung của Supabase để mở role.
- OAuth dùng flow/state/PKCE do server quản lý. PKCE riêng lẻ chưa chứng minh Google hay Facebook vì authorize URL có thể bị sửa provider. Bằng chứng provider phải đến từ token nhận trực tiếp khi server exchange code, được kiểm tra với provider và đối chiếu subject bất biến với Auth identity của UID trả về. Không nhận provider token độc lập từ client để cấp quyền.
- Hook/JWT hiện chỉ cung cấp method thô như `password`, `oauth`, `recovery`, `token_refresh`; không đủ phân biệt bốn phương thức V5. `app_metadata.provider`, danh sách linked identities và `user_metadata` không được thay thế bằng chứng phương thức vừa dùng.
- Registry phải thêm account/method/provider/grant/context version; method đã chứng minh không được tự đổi khi refresh. Onboarding/recovery session không có quyền nghiệp vụ.
- Mỗi request phải có expected account/context version và binding hợp lệ. Switch làm vô hiệu context cũ; tab cũ không được tự replay request dưới account mới do cookie trình duyệt thay đổi chung.
- Revoke grant và account suspension phải được kiểm tra từ trạng thái hiện tại. Các điểm admission trong transaction cần kiểm tra race với revoke, giữ nguyên lock order, ledger và lịch.
- Cho phép/tắt grant theo role khác với unlink identity toàn UID. Không được vô tình làm account anh em mất phương thức cuối cùng.
- Facebook không đăng ký mới: phải chặn trước khi tạo Auth user, không chỉ từ chối callback sau khi UID đã được tạo.
- Regula upload grant đã có `sub=Account ID`, `authSub=Auth UID`, session và verification ID. Giữ Authorization của proxy; chỉ sửa authorizer để kiểm tra binding/grant/account cụ thể, không đè bằng JWT thông thường.

Tham khảo chính thức: [Custom Access Token Hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook), [Identity Linking](https://supabase.com/docs/guides/auth/auth-identity-linking), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [Before User Created](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook). Phương án gateway/provider-proof là thiết kế suy ra từ các trust boundary này, chưa được nghiệm thu bằng OAuth thật.

## 3. Dependency map cần chuyển đổi

| Phạm vi | Điểm cần sửa |
|---|---|
| Backend Auth | Controller login/refresh/establishSession, JWT projection, SessionValidity/Revocation, guards, cookie/CSRF context |
| Provisioning và Users | Bỏ singular UID resolver, bảo đảm role uniqueness/concurrent provisioning, primary/secondary contact và onboarding |
| Database | Bỏ UID unique đơn, thêm unique UID+role và chặn Admin mix-role; grant/session constraints; contact triggers, RLS/RPC; audit và backfill |
| eKYC identity ownership | Unique document hash và lifetime fingerprint owner hiện khóa theo account; cần quyết định sibling-account policy trước khi sửa mapping |
| eKYC upload authorizer | `ekyc-upload-grant.service.ts` đang giải lại account duy nhất từ UID; phải dùng exact Account ID + UID + binding/grant |
| Business transaction admission | `common/active-actor.ts`, `authorization/identity-verification.policy.ts` và admission helpers; không sửa thuật toán tài chính/lịch |
| Web Auth | ApiAuthProvider, Login/Registration/Reset, role selection, settings/grants/contacts, API client và account context |
| Web dữ liệu | LiveDomainContext đã cache theo Account ID; cần chặn response cũ hydrate sau switch |
| Mobile Auth | Direct Supabase JWT không còn đủ quyền nghiệp vụ; cùng gateway/binding contract; SecureStore và SDK refresh không tự mở quyền |
| Mobile eKYC client state | Xóa state phiên/document/face/chip khi đổi account, không sửa kết luận eKYC |

Không phát hiện policy Cloud hiện tại phân quyền bằng `auth.uid()`; đây là kiến trúc trusted NestJS/runtime role và RPC theo `tnm.actor_user_id`. Không được máy móc đổi ownership sang UID. Các bảng private đang đóng quyền browser vẫn phải được giữ đóng.

## 4. Preflight/migration foundation đã thực hiện

Đã bổ sung `supabase/verification/auth_v5_preflight.sql` và chạy thật bằng kết nối chỉ đọc trên đúng Staging `gxplhjprdiomwdrmjwge`. Script dùng transaction `REPEATABLE READ READ ONLY`, UTC và SHA-256, xuất schema/count/digest, không xuất credential/contact values, token hoặc dữ liệu định danh cá nhân.

Đã viết `apps/api/test/auth-v5-reconciliation.mjs` cùng 12 unit tests: so sánh mapping, ledger, ownership lesson/eKYC, audit và các FK cũ trước/sau cửa sổ migration. Chạy trước khi tạo account hoặc giao dịch E2E mới; cho phép bổ sung FK grant, không cho đổi/mất quan hệ sở hữu cũ. Đây là gate toàn vẹn dữ liệu, không phải bộ xác nhận Auth V5 đã triển khai.

Kết quả trước chuyển đổi:

| Bất biến | Giá trị |
|---|---:|
| App accounts / Auth UIDs đã map | 9 / 9 |
| Account thiếu Auth owner | 0 |
| Learner / Tutor / Admin / SuperAdmin | 3 / 4 / 1 / 1 |
| Learner/Tutor confirmed email + có password | 7 |
| Learner/Tutor confirmed primary phone | 0 |
| Provider identity | 9 email; chưa có Google/Facebook |
| FK account / bảng phụ thuộc | 97 / 74 |
| Posted ledger mất cân bằng | 0 |
| Ledger transactions / entries | 2 / 4 |
| Lessons / identity documents | 12 / 3 |
| Primary contact cache khác Auth tại snapshot | 0 |

Cloud history mới nhất vẫn `20261107123805`. Chưa áp dụng migration V5, chưa đổi grants/RLS/Auth config, chưa backfill hoặc thu hồi phiên. Hash mapping, lesson ownership, identity ownership và ledger đã lưu tại `artifacts/auth-v5/staging-preflight-2026-11-11-sha256.json` được Git ignore để đối soát sau này.

Cutover cần preflight→constraint/grant/session foundation→backfill được duyệt→chuyển toàn bộ callers→reauthentication/context mới→đối soát ownership/ledger/eKYC→xóa resolver legacy. Không giữ chế độ fail-open hoặc fallback một UID/một account. Recovery phải là forward migration có kiểm soát, giữ PK/ledger/evidence/audit; không xóa lịch sử để rollback.

## 5. Baseline đã chạy

| Lệnh/phạm vi | Kết quả |
|---|---|
| API `npx vitest run src/auth src/authorization --maxWorkers=1 --no-file-parallelism` | PASS: 16 files, 249 tests |
| SQL Tutor admission + scheduling contract + eKYC workflow | PASS: 3 files, 27 tests; PostgreSQL nhúng/dependency fixtures, không phải live V5 |
| Web auth-errors/API transport/Admin guards | PASS: 36 tests |
| Mobile authRedirect/apiClient | PASS: 5 tests; adapter/source tests |
| Playwright auth-regressions | PASS: 7 tests, chỉ DEMO UI; không chứng minh OAuth thật |
| Full backend baseline `npm test -- --maxWorkers=1 --no-file-parallelism` | PASS: 2.392 tests/158 files; SKIP:155 tests/10 files; FAIL:0. Chưa bật external DB/GoTrue/NFC prerequisites |
| New Auth V5 reconciliation unit tests | PASS:12/12; kiểm tra gate dữ liệu, chưa phải migration cutover |
| Cloud preflight SQL + Auth settings GET | PASS read-only; không chứng minh login grant V5 |

Logs được Git ignore tại `artifacts/auth-v5/`. Các test cần Docker/live DB không tự bật; không thay mock/PGlite thành tuyên bố integration Cloud đã PASS.

## 6. Các quyết định đã nhận và blocker hiện tại

Đã chốt:

1. Giữ quyền hoạt động tài khoản cũ; chỉ account mới bắt buộc verified primary phone. Không tự mở thêm các phương thức chưa được account đó cho phép.
2. eKYC riêng theo role, không sao chép verified state; cùng CCCD được phép trong cùng UID. Migration đổi lifetime owner sang UID, giữ tài liệu/status riêng theo account; UID khác vẫn bị chặn.
3. Logout-all chỉ account đang thao tác.
4. SMS để chủ dự án nối sau, giữ fail-closed. Google Web và Facebook đã được cung cấp credential; xem mục8. Chủ dự án cho phép lưu Facebook vào `.env` backend; file đã xác nhận Git ignore. Không tự chọn dịch vụ trả phí hoặc giả PASS provider.
5. Chủ dự án muốn cùng định danh đăng nhập nhưng mật khẩu Learner/Tutor khác nhau, đổi mật khẩu độc lập theo role.

**Đã giải quyết xung đột:** chủ dự án chọn (b), giữ UID chung và ứng dụng quản lý hash mật khẩu theo role. Không còn blocker quyết định kiến trúc password. Phần còn thiếu là implementation/cutover các callers và lifecycle, không phải yêu cầu người dùng chọn lại quyết định này.

## 7. Giới hạn và kết luận

Chưa cutover runtime Auth V5 hoặc thay Web/Mobile; chưa xóa legacy resolver vì nền tảng thay thế chưa đủ điều kiện. Không đổi financial/KYC decision logic, không thay Production và không chạy Docker. V5 phải bổ sung kiểm tra mật khẩu bị lộ ở chính password boundary của ứng dụng; bật riêng bảo vệ password của Supabase không bảo vệ được hash riêng theo account. Chưa tuyên bố mức bảo mật production.

**Không DONE. PARTIAL ở giai đoạn foundation và provider gateway.** Phải hoàn thiện controller/guard, signup/onboarding/recovery, grant/contact management, Prisma và Web/Mobile, rồi review/apply migration theo đợt cutover được duyệt và chạy Cloud regression. Không áp dụng migration foundation đơn lẻ cùng legacy guard vì legacy guard vẫn giả định một UID/một account.

## 8. Source mới và Google OAuth Staging

| Thành phần | Đã triển khai | Trạng thái |
|---|---|---|
| `20261111105513_auth_v5_account_identity_credentials_sessions.sql` | Account password/grant/contact/receipt; registry; account-scoped revoke/change; refresh; UID+role uniqueness; eKYC fingerprint cùng UID; hook chặn Facebook signup; giới hạn một Facebook identity/UID | Có source và PostgreSQL nhúng; **chưa apply Cloud** |
| `account-password.ts` | Scrypt N=131072/r=8/p=1; random salt, bounded concurrency; import bcrypt 4–14; không nhận truncation >72 UTF-8 bytes | Focused tests PASS |
| `app-session-token.ts` | HS256, issuer/audience/type V5; Account ID/UID/grant/method/context/revisions; HKDF tách khóa JWT, AES receipt và operation HMAC | Focused tests PASS |
| `account-session.service.ts` | Password login; chỉ chọn các role có password+grant đúng; context check; refresh encrypted receipt; switch bằng password role đích; revoke/change account-scoped | Service→RPC trên PostgreSQL nhúng PASS; chưa wire HTTP |
| `identity-provider.gateway.ts` | Server PKCE; Google userinfo; Facebook token introspection đúng App ID/USER/expiry + `/me` và appsecret proof; đối chiếu immutable Auth identity; cleanup identity-only session | Provider doubles PASS; chưa OAuth thật |
| `configure-google-staging.mjs`, `configure-facebook-staging.mjs`, `oauth-staging-management.mjs` | Pin project; đọc JSON Google hoặc `.env` Facebook; PATCH đúng ba trường provider bằng Management API, kiểm tra Client ID và cấu hình khác; không in secret | HTTP config write được chấp nhận; secret readback opaque, chưa xác minh giá trị bằng OAuth |
| `configure-oauth-staging.ps1` | Dùng credential CLI hiện có qua Windows Credential Manager; chỉ đọc đúng namespace/tài khoản Supabase CLI; token chỉ ở environment tiến trình con và được phục hồi sau chạy | Đã chạy trên máy; không lưu Management token vào source/`.env` |

**Sửa kết luận cấu hình ban đầu:** CLI `config diff/push` đánh dấu Client ID OAuth là `unmanaged`; không được dùng “0 diff” làm bằng chứng provider đã được cấu hình. Đã thay hẳn đường triển khai này bằng Management API được tài liệu Supabase hỗ trợ. Hai PATCH Google/Facebook đã được chấp nhận; GET readback xác nhận đúng Client ID, `enabled=false`, và các trường Auth ngoài provider không đổi. Secret được API trả dưới dạng opaque, không khớp plaintext hoặc SHA-256 của input; kết quả ghi chính xác `credentials_write_accepted`, `secretReadback=opaque_unverified`, **không tuyên bố secret/OAuth đã VERIFIED**. Không thử thay secret khác để ép test PASS.

Google/Facebook đều giữ `enabled=false` đến khi guard V5/grant/callback và hook chặn Facebook signup được cutover. Chưa tạo identity OAuth hoặc đăng nhập người dùng thật; chưa có E2E Web/Mobile. Facebook chỉ được linked login, không tự tạo account/grant. File Google gốc vẫn ở vị trí người dùng cung cấp; `FACEBOOK_APP_ID`/`FACEBOOK_APP_SECRET` chỉ lưu trong `.env` backend được Git ignore. Đã xóa sáu file cấu hình/cache CLI do tác vụ tạo; không xóa `.env`, file Google gốc hoặc evidence baseline. Không thể xóa nội dung tin nhắn đã gửi trong hội thoại; không lặp lại secret trong báo cáo.

Callback Google→Supabase đã kiểm tra trong file OAuth: `https://gxplhjprdiomwdrmjwge.supabase.co/auth/v1/callback`. Facebook cần cùng URI trong **Valid OAuth Redirect URIs**, quyền `email`/`public_profile`, cùng tài khoản tester/Live mode phù hợp; chưa kiểm chứng cấu hình Meta Console. Callback Supabase→ứng dụng trong gateway là `/auth/callback` của frontend; route, durable flow nonce/TTL/one-use storage và allowlist tương ứng chưa triển khai. Native OAuth chưa cấu hình; gateway từ chối thay vì tự chọn deep-link URI. Nguồn: [Supabase Facebook Auth](https://supabase.com/docs/guides/auth/social-sign-in/auth-facebook).

Các gate tiếp theo: durable OAuth/recovery flow và explicit grant linking; guard/controller duy nhất; stale-tab/context Web/Mobile; review migration/cutover và cấu hình before-user-created hook; sau đó mới bật provider, kiểm chứng secret/consent/code exchange/session thật. Đây là công việc còn thiếu, không được coi là Google/Facebook login đã hoàn tất.

## 9. Kết quả sau implementation foundation

| Gate thực thi | Kết quả |
|---|---|
| `npm run build` tại `apps/api` | PASS; đã sửa việc dùng `String.isWellFormed()` ngoài target ES2023 bằng kiểm tra surrogate tương đương, không đổi tsconfig |
| `npx tsc --project tsconfig.build.json --noEmit --incremental false` | PASS; typecheck source backend |
| Oxlint type-aware cho source/test mới và script Google | PASS |
| Vitest focused regression, 13 files | **191 PASS, 0 FAIL, 0 SKIP**; evidence JSON `artifacts/auth-v5/focused-final-2026-11-12.json` được Git ignore |
| SQL foundation | 19 tests trên PostgreSQL nhúng; service gọi RPC bằng `tnm_backend`; hook gọi bằng `supabase_auth_admin`, không dùng quyền owner để chứng minh truy cập runtime |
| Google/Facebook Staging config | Management API chấp nhận PATCH; Client ID đọc lại khớp; cấu hình khác giữ nguyên; secret opaque chưa VERIFIED; providers=false |
| Migration Cloud / OAuth người dùng thật / Web-Mobile V5 / concurrency nhiều kết nối PostgreSQL | **NOT RUN**; không suy diễn PASS từ embedded PostgreSQL hoặc provider doubles |

Lệnh focused:

```powershell
cd D:\IE106_tutor_near_me\apps\api
npm test -- src/auth/google-provider-config.spec.ts src/auth/account-password.spec.ts src/auth/app-session-token.spec.ts src/auth/identity-provider.gateway.spec.ts src/auth/facebook-provider.gateway.spec.ts src/auth/auth-v5-foundation.migration.spec.ts src/auth/auth-v5-reconciliation.spec.ts src/auth/auth.controller.spec.ts src/auth/auth-lifecycle.service.spec.ts src/auth/session-validity.service.spec.ts src/auth/session-revocation.service.spec.ts src/auth/csrf.service.spec.ts src/auth/roles.guard.spec.ts --maxWorkers=1 --no-file-parallelism
```

Các lỗi phát hiện rồi sửa: timeout test quá ngắn với scrypt thực; API String ngoài target; guard trigger đa bảng tham chiếu cột không tồn tại; SQLSTATE Prisma adapter cần helper chuẩn; CLI bỏ qua OAuth Client ID nên không dùng diff/push làm nghiệm thu; chuyển Management API với kiểm tra scope và kết quả secret opaque chưa verified; test tham số mảng phải giữ nguyên toàn bộ path. Không bỏ test hoặc giảm assertion. Không apply migration V5 hay thay đổi dữ liệu tài khoản/ledger/Production.

Chạy lại cấu hình credential-only bằng tài khoản CLI đang đăng nhập (không đưa secret lên command line):

```powershell
cd D:\IE106_tutor_near_me\apps\api
.\test\configure-oauth-staging.ps1 -Provider facebook -Apply
# Google: thêm -Provider google -GoogleCredentialFile <đường dẫn JSON local> -Apply
```

Các script chỉ ghi ba trường của provider đã chọn lên Staging và giữ `enabled=false`; không hỗ trợ kích hoạt vội qua cờ CLI. Cần hoàn thiện cutover trước khi bổ sung bước kích hoạt có kiểm chứng. Kết quả secret opaque được ghi `credentials_write_accepted`, không phải bằng chứng đăng nhập provider PASS.

