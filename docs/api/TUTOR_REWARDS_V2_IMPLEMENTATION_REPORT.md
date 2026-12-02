# Báo cáo triển khai và nghiệm thu Tutor Rewards V2.0

Ngày nghiệm thu 30/11/2026, giờ Việt Nam. Phạm vi gồm Class Assessment, Rank, Qualified Weeks Pool, Rewards, Ledger Sandbox, API, đối soát và kiểm thử hồi quy vòng đời lớp học. Nhánh `rebuildallsrouce`, SHA gốc `9db010d9dcd5cec389ff947e3e29b0303ee29d46`, trùng đầu nhánh GitHub vào thời điểm đối chiếu. Thay đổi của đợt này nằm trong working tree. Cache `apps/api/tsconfig.build.tsbuildinfo` và `artifacts/backend-supabase-review-20261127/` đã có từ trước. [Commit gốc](https://github.com/doquockhanh12/TutuorNearMe/commit/9db010d9dcd5cec389ff947e3e29b0303ee29d46)

QA độc lập đạt **91,5/100**, dưới ngưỡng 95/100. Supabase Staging đã áp dụng cả tám migration. Quy trình chi bên ngoài và nghiệm thu vòng đời thưởng trọn vẹn trên Staging vẫn còn thiếu bằng chứng.

## Nguồn nghiệp vụ

| Tài liệu | Phiên bản Drive đã đối chiếu | Mục |
|---|---|---|
| [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) | `AHj4eMQcE5v2azsJgoJc7Ka_QwyftyGW16fP4EFU5z-qwzLp1yp8TOvE-JnCRcZz4aHkYntH-VAM4CldUNnewb7FQMjGAAyZHmIPXxTsDxY` | §§4.7, 4.11, 4.13–4.14, 4.18–4.19 |
| [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) | `AHj4eMRaLQujhRI3qw41RosxWmyPt12uzhLRh_ehYXB9lFbKEzNf1rnwylbq3T17cJC1gYTko8rVJUADlO5dtHuCws6Vg77EdcPnBzbTwL8` | J, L, LC-AUD-07 |
| [Thể lệ Tutor Rewards V2.0](https://docs.google.com/document/d/1vhPu6jqd5L9DcaB7EqOQ4uNIxpwxK4Gul1XTLSNWGFg/edit) | `AHj4eMSqYgTDfc3zwaP8sdJkq2g1npPICjtF7ECLeRYe1vpWXmlZMgqMnkMD6nX8YKh7NlUF0ZRhW82z-5I2sSseaMeiBfYfZqkiWGUA1B4` | Điều 1–15, bản thiết kế nội bộ |
| [Chính sách & Điều khoản](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit) | `AHj4eMRpAh5D7pkZbqcCi5E1uR2V0RVK0wZfYx1jSnVQkrCNaBiEZuOEH1KE4rZtErW5uvjdOHhmlqz4yDsHzgi1462lcjDHXU6WSAYeevI` | H, nguồn phí, khấu trừ và điều kiện áp dụng |

## Các sai lệch đã xử lý

- Tách kết quả Rank chính thức khỏi dự báo. Giá trị chính thức chỉ dựa trên lịch sử đã ghi. Kỳ có sự kiện `promoted` cộng bốn tuần. Các tiêu chí đánh giá có trạng thái đạt, không đạt, thiếu dữ liệu hợp lệ và chờ chứng cứ. Chốt sau finality, kiểm tra nhóm điểm danh và bằng chứng phí từ Ledger.
- Bổ sung bể tuần suy ra theo tập sự kiện, khóa đồng thời với ghi Rank. Dành toàn bộ 12 kỳ theo thứ tự, giữ khóa từng kỳ, lớp và Ledger nguồn. Ghi lại kết quả đóng và giải phóng quyền có căn cứ. Bảo lưu tuần chưa tiêu thụ.
- Thay thế chính sách ước tính 20% trong runtime và OpenAPI bằng Rewards V2.0. Lưu snapshot, kết quả xác định tỷ lệ, ngân sách tối đa, dấu vết nguồn vốn và chứng từ đóng. Hạch toán Sandbox và tiêu thụ tuần trong cùng giao dịch. Luồng xét có HOLD, thu hồi quyền, chờ đối soát và tái sử dụng kết quả tỷ lệ trong trường hợp đủ căn cứ.
- Bổ sung năm endpoint Tutor/Admin và tiến trình xét nền được kích hoạt riêng cho Sandbox. API chỉ công bố kết quả sau khi có bản ghi xét. Admin ghi quyết định theo hồ sơ và `operationId`. RPC xác thực phiên với tài khoản ứng dụng, RLS và quyền thực thi bảo vệ dữ liệu nghiệp vụ riêng.

Sơ đồ trước/sau, ERD, tên bảng và endpoint nằm trong [tài liệu kiến trúc](TUTOR_REWARDS_V2_ARCHITECTURE.md). Hợp đồng HTTP được xuất vào [OpenAPI](openapi.json). Bản ERD cập nhật nằm trong workspace của dự án, có danh sách bảng và quan hệ để đồng bộ với kho sơ đồ.

## Migration và artifact triển khai

| Phiên bản | Thay đổi |
|---|---|
| `20261130100000` | Class Assessment, kỳ Rank chính thức, đối chiếu lịch sử và phí Ledger |
| `20261130101000` | Qualified Weeks Pool, claim từng kỳ và lớp, quyết định chứng cứ, khóa và ràng buộc duy nhất |
| `20261130102000` | Lịch xét giờ Việt Nam, phân phối ngẫu nhiên và công thức tài chính |
| `20261130102400` | Policy Sandbox, chu kỳ, kết quả xét, nguồn dành và chứng từ đóng |
| `20261130102500` | Loại tài khoản và giao dịch Rewards Sandbox, ràng buộc hạch toán trên Ledger hiện có |
| `20261130102600` | Worker, kiểm soát đủ điều kiện, draw, HOLD, thu hồi và quyết toán |
| `20261130102700` | RPC đọc dữ liệu có kiểm quyền và lưu quyết định Admin |
| `20261130102800` | Worker ghi dấu lần xử lý thất bại sau rollback để lượt lỗi không chiếm toàn bộ hàng đợi |

Các file ngoài nhóm migration được thay đổi như sau.

| Vị trí | File |
|---|---|
| `apps/api/src/` | `app.module.ts` |
| `apps/api/src/lessons/` | `tutor-evaluation-policy.ts`, `tutor-evaluation-policy.spec.ts`, `class-termination-rank.migration.spec.ts` |
| `apps/api/src/tutor-rewards/` | `tutor-rewards.controller.ts`, `tutor-rewards.module.ts`, `tutor-rewards.service.ts`, `qualified-weeks-pool.migration.spec.ts`, `tutor-rewards-runtime.migration.spec.ts`, `tutor-rewards-policy.migration.spec.ts`, `tutor-rewards-independent.spec.ts` |
| `apps/api/test/` | `export-openapi.mjs`, `openapi-responses.mjs`, `openapi.spec.ts`, `tutor-rewards-staging-preflight.mjs`, `tutor-rewards-staging-http.mjs` |
| `docs/api/` | `openapi.json`, `full-api-conformance.json`, `TUTOR_REWARDS_V2_ARCHITECTURE.md`, `TUTOR_REWARDS_V2_IMPLEMENTATION_REPORT.md` |

Nhánh gốc có 191 migration và Staging có 185 trước thay đổi. Sáu phiên bản cũ chênh lệch là `20261129131000`, `20261129132000`, `20261129133000`, `20261129134000`, `20261129135000`, `20261129136000`. Kiểm tra phụ thuộc Rewards trên hàm onboarding chuẩn có sẵn ở cả hai phiên bản. Các migration chênh lệch cũ nằm ngoài danh sách đồng bộ của đợt này.

Bảy migration đầu được ghi lên `gxplhjprdiomwdrmjwge` lúc 20:46:15, sau lần chạy thử rollback lúc 20:45:49. Migration worker `20261130102800` được ghi lúc 20:50:37 sau lần chạy thử riêng lúc 20:50:12. QA xác nhận tám phiên bản và đúng bảy RPC dành riêng cho role backend. Cả 10 bảng mới bật RLS. Các vai trò `anon`, `authenticated` và `tnm_backend` không có quyền đọc trực tiếp các bảng đó. Schema được áp dụng trên Staging, còn source của đợt này chưa được commit hoặc push.

## Bằng chứng kiểm thử

| Môi trường | Nhóm kiểm thử | Kết quả |
|---|---|---|
| PGlite cục bộ | `class-termination-rank.migration.spec.ts` trên migration cuối | 12/12. Chốt 12 assessment, ghi đúng 12 sự kiện và 48 tuần, lên `tutor_of_the_year`, dành đúng 12 kỳ/lớp và 12 giao dịch nguồn. Phí nguồn là 78 đơn vị 1/100 VND. Replay giữ nguyên reservation và Ledger. |
| PGlite cục bộ | `qualified-weeks-pool.migration.spec.ts` | 9/9. Bảo lưu 0/8/48/52 tuần, tích lũy khi đang dành, chặn khóa trùng và nguồn cần đối soát, giải phóng kỳ hợp lệ và giữ lineage. |
| PGlite cục bộ | `tutor-rewards-runtime.migration.spec.ts` | 9/9. Điều kiện Sandbox, ngân sách, credit cân bằng, chu kỳ 0đ, hạ rank, `UNKNOWN`, HOLD và tái sử dụng R, V1 có/thiếu nguồn, xoay lượt sau 20 lỗi. |
| PGlite cục bộ | `tutor-rewards-policy.migration.spec.ts` | 3/3. Công thức và lịch xét, 35.007 tổ hợp kiểm tra mức làm tròn/trần, 50.000 mẫu xét SQL đạt phân phối kiểm tra. |
| HTTP cục bộ | `tutor-rewards-independent.spec.ts` | 4/4. Guard và controller thật, lớp ghi/đọc dữ liệu được thay bằng bộ kiểm thử. |
| Hợp đồng API | `test/openapi.spec.ts` | 29/29. Đã đồng bộ năm endpoint mới, trường assessment và Rank, phân trang Admin, sơ đồ phản hồi và inventory. |
| Hồi quy vòng đời cục bộ | Rà soát độc lập 12 file Class/Payments/Lessons | 272/272 cho chọn Tutor, nhận lớp, giữ tiền, điểm danh, tài liệu, xử lý vắng, khiếu nại, chốt buổi và nguồn chi. Đợt riêng 6 file Rank, đánh giá và class settlement đạt 79/79, có phần giao với các đợt Rank chạy lại. |
| API local + Supabase Staging | `tutor-rewards-staging-http.mjs`, bản build cuối lúc 20:52:49 giờ Việt Nam | 6/6 qua phiên Supabase Auth thật. Khách 401. Tutor đọc bể của mình 200, chu kỳ không tồn tại 404. Learner nhận 403. Admin đọc hàng đợi và tài khoản hợp lệ đều 200. |
| Hai kết nối PostgreSQL Staging | `tutor-rewards-staging-preflight.mjs --verify-applied`, 20:51:47 giờ Việt Nam trên đủ tám migration | Đối chiếu nội dung SQL ghi trong lịch sử và thứ tự đủ tám version. Hai PID thật trong hai giao dịch. Phiên đang chờ nhận `55P03`, lấy khóa được sau khi phiên trước kết thúc. Tutor fixture chưa đủ tuần nên chưa tạo reservation. Hai giao dịch thử đã rollback. |

Chạy Vitest từ `apps/api` với `npm.cmd run test -- --no-file-parallelism --testTimeout=30000` và truyền tên suite ở bảng. Bộ hồi quy 12 file dùng `--testTimeout=45000 --hookTimeout=45000`. Kiểm tra mã TypeScript với `.\node_modules\.bin\tsc.cmd -p tsconfig.build.json --noEmit --incremental false`. Kết quả Staging dùng `node test/tutor-rewards-staging-preflight.mjs --verify-applied` và `node test/tutor-rewards-staging-http.mjs`.

## Đối chiếu Ledger và hàng đợi

- Staging có 3 quyết toán lớp đã posted trước thay đổi. Tất cả 3 tham chiếu phí vẫn đối chiếu được sau đồng bộ. Staging ghi nhận 0 cycle, 0 policy Sandbox Rewards và 0 giao dịch Ledger Rewards trong lượt kiểm tra. Việc giữ khóa ở hai phiên và sáu ca HTTP không phát sinh bút toán.
- Ca Rewards cục bộ dùng 12 lớp với tổng phí đủ điều kiện `148140` đơn vị 1/100 VND. Kết quả được dành một lần. Chi Sandbox ghi đúng một giao dịch cân bằng gồm giảm phí nền tảng và ghi có các tài khoản nghĩa vụ tương ứng. Replay giữ nguyên một giao dịch posted và 48 tuần đã tiêu thụ. Chu kỳ 0đ đóng với chứng từ đối soát 0đ và không tạo giao dịch chi.
- Ca thu hồi sau khi đã xác định tỷ lệ kiểm chứng HOLD, quyết định được lưu, giải phóng 11 kỳ còn hợp lệ, chọn thêm một kỳ và kế thừa đúng tỷ lệ cũ. Chỉ cycle thay thế được ghi Ledger một lần. Ca `payout_unknown` dùng trạng thái fixture để kiểm tra hàng rào giữ reservation, chưa kiểm được phản hồi từ nhà cung cấp.
- Ca thiếu công bằng của worker kiểm chứng 20 giao dịch xử lý lỗi đều rollback. Dấu lần thử được ghi bằng giao dịch riêng. Tutor thứ 21 được chọn và đủ điều kiện, không sinh bút toán trong ca này.

## Điểm QA độc lập

| Gate | Điểm | Lý do trừ |
|---|---:|---|
| A · Ranking | 14,75/15 | Đã nối assessment, Rank và 12 kỳ ở cục bộ. Staging chưa có lớp trưởng thành cho một ca xác lập Rank thật theo luồng nghiệp vụ. |
| B · Qualified Weeks Pool | 19/20 | Bằng chứng bảo lưu, dành và tiêu thụ đạt. Entitlement lịch sử thiếu gắn nguồn vẫn cần đối soát thủ công khi có dữ liệu. |
| C · Tutor Rewards | 18,5/20 | Đã kiểm công thức, phân phối, HOLD và kế thừa tỷ lệ. Chưa có vòng đời chi qua môi trường thử nhà cung cấp. |
| D · Tài chính và Ledger | 12/15 | Đã kiểm phí Ledger thật trên Staging và credit cân bằng trong fixture. Chứng từ chi bên ngoài, khấu trừ và đối soát cuối chưa xác minh. |
| E · Đồng thời và idempotency | 8,5/10 | Đã kiểm khóa hai phiên, replay và vòng quét vượt nhóm lỗi. Chưa kiểm được đua với thao tác chi đã gửi ra ngoài hoặc mất kết nối sau commit nhà cung cấp. |
| F · Phân quyền | 9,75/10 | Đã kiểm Auth thật và ACL Staging. Staging chưa có cycle của một Tutor khác để đối chiếu HTTP đọc sai chủ trên bản ghi tồn tại. |
| G · Hồi quy và tài liệu | 9/10 | Đã chạy hồi quy, xuất OpenAPI và vẽ ERD trong workspace. Chưa có một ca Staging nối từ tạo lớp đến chứng từ chi hoàn tất. |
| **Tổng** | **91,5/100** | **Dưới ngưỡng 95/100.** |

## Các điều kiện cần trước khi ban hành

- Cần thời điểm hiệu lực và phê duyệt pháp lý của chương trình, ngân sách chi chính thức, cơ chế khấu trừ, biên bản xét và đối tác nhận đóng góp. Hồ sơ đang giữ trạng thái nội bộ.
- Cần phương thức chi và đối soát được xác nhận để kiểm được chứng từ đúng chu kỳ, tiền và tiền tệ, nghĩa vụ dưới mức chi tối thiểu, kết quả `UNKNOWN` và replay sau timeout. Bút toán credit Sandbox nằm trong tài khoản nghĩa vụ riêng của Ledger và có nguồn từ phí đã posted.
- Khi lịch sử trước V2 có kỳ kiểm chứng được nhưng không có quyền thưởng lịch sử chưa gắn nguồn, bể tuần có thể dùng kỳ hợp lệ sau khi revalidate. Các entitlement V1 thiếu chứng cứ gắn từng lớp đưa tài khoản vào đối soát để bảo vệ tài chính; Staging ghi nhận 0 entitlement V1 khi kiểm tra.
- `qualifiedAt` là lúc hệ thống khóa và ghi được quyền thưởng. Worker tiếp tục các snapshot đã đến hạn sau downtime. Việc xác lập ngày đủ điều kiện trước lần quét đầu tiên cần bằng chứng lịch sử ở thời điểm đó.
- Staging hiện chưa có Tutor fixture tích lũy đủ 48 tuần theo luồng dạy thật. Bằng chứng nối assessment đến reservation và bằng chứng ghi Ledger thưởng đến từ các fixture cục bộ. Quy trình ghi cảnh cáo điểm danh riêng §4.12.1 vẫn giữ nguồn cũ. Class Assessment trong phạm vi Rank đã dùng hiệu lực điểm danh theo khối và xác nhận Learner.
