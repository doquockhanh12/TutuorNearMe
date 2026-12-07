# S1 — Bàn giao baseline Pha 1

Nhánh `rebuildallsrouce`, HEAD `9447aa9d68f2b3dd675ab1afe2f8237a3461ab47`. Run `s1-session-baseline-20261207T000904Z` chạy từ working tree có phần bàn giao S0. Manifest và Excel khớp 57 API, 221 ca API, 24 ca luồng, 8 ca E2E, 3 ca xuyên tầng và 82 ca Legacy của S1. Tracker giữ S0 37/37 và S1 0/174. [Định danh source và spec](candidate.json) · [Tracker](checklist.txt)

## Kết quả đã chạy

| Phạm vi | Kết quả baseline |
|---|---|
| SESSION và hồi quy API | 86/86 PASS, gồm `CC-429-01` với đồng hồ cố định. Lượt đầu có 2 assertion cũ cho `/api/auth/me`. Hợp đồng OpenAPI hiện có `accessScope` và, với fixture nghiệp vụ, test đã được cập nhật để xác nhận giá trị `business`. [API](api.txt) |
| SESSION và hồi quy Web | 34/34 PASS. Checkpoint `TF-SESSION-03` xác nhận 5 lượt đọc hết hạn dùng chung một refresh rồi gửi lại đúng context. `LGC-06` PASS. [Web](web.tap.txt) |
| Điều hướng đăng nhập và OAuth | Trình duyệt 2/2 PASS với fixture, gồm `/help` nội bộ và đích ngoài origin. Hai suite gateway có 47/47 PASS với provider doubles. Đây là checkpoint của `CC-SEC-02`. [Browser](web-redirect.txt) · [Gateway](api-redirect.txt) |
| SIGNUP và POLICY | 14/14 PASS trên PostgreSQL 17.12 cô lập. Browser có 2 RED đã xác nhận. Luồng sau khi cấp phiên onboarding thiếu thao tác gọi activate và còn nút bắt đầu eKYC. [SIGNUP và POLICY](../s1-signup-phase1-20261207/baseline.md) |
| METHOD | 4 PASS và 1 RED trên PostgreSQL 17.12 cô lập. `T-API-207-MUTATION` xác nhận sau khi Learner khôi phục mật khẩu, Tutor cùng UID vẫn dùng được mật khẩu cũ. Các grants theo vai trò giữ nguyên. [METHOD](../s1-method-20261207T000915575Z/result.json) |
| NOTICE | API 37/37 PASS với Nest và fixture hàng DB. Browser 1 PASS và 4 RED về mở stream SSE, tải badge ở hai điểm vào, và hiển thị mã yêu cầu khi API trả lỗi. [NOTICE](../s1-notice-baseline-20261207T000632234Z/phase-1.md) |
| E01 Live | Website, Nest, PostgreSQL và GoTrue cùng chạy trên loopback. Đăng ký và xác minh OTP đạt `201` và `200`. Playwright ghi 2 RED cho `TE-E01-01`. Learner và Tutor có phiên onboarding và fixture đủ điều kiện nhưng màn hình thiếu thao tác kích hoạt. Giai đoạn đăng nhập lại chưa chạy tới. [Đăng ký live](live-phone-smoke.txt) · [Run E01](live-e01-run.json) · [Playwright](live-e01-activation-playwright.txt) |
| S0 và SDD | 10/10 kiểm tra hợp đồng S0 PASS. SDD xác nhận 18 file, giữ 9 hash S0 và đăng ký 9 spec S1 đã chạy. [S0](s0-contract.tap.txt) · [SDD](sdd-lock.txt) |
| Hồi quy Web mở rộng | 457/457 PASS sau khi cài Chrome Headless Shell v1243 vào thư mục test cục bộ. Lượt trước cài thiếu browser nên 4 ca chưa khởi chạy được. [Trước khi cài](web-regression.tap.txt) · [Chạy lại](web-regression-rerun.tap.txt) |
| Hồi quy migration Auth V5 | 30/30 PASS sau khi helper test chuẩn hóa CRLF về LF giống runner S0. Lỗi trước đó nằm ở fixture PGlite khi áp migration trên checkout Windows. [Lượt baseline](api-auth-migration.txt) · [Chạy lại](api-auth-migration-rerun.txt) |

Mỗi báo cáo cục bộ mô tả loại fixture và phạm vi kiểm tra. Các lần chạy trên trình duyệt với HTTP fixture chưa xác nhận chuỗi Playwright Live FE+BE. Hệ thống test dùng định danh tổng hợp và PostgreSQL cô lập. Kiểm tra TypeScript API bằng `node node_modules/typescript/bin/tsc -p tsconfig.build.json --noEmit` tại `apps/api` đã đạt.

## Chạy lại E01 Live

Chạy lệnh sau tại `apps/web` với bản build API-mode dùng trong baseline và binary GoTrue cục bộ đã đối chiếu hash. Biến đường dẫn được giới hạn cho runner test.

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = 'D:/TutuorNearMe/tmp/s1-playwright-browsers'
$env:S1_WEB_DIST = 'tmp/s1-notice-web-dist'
node node_modules/@playwright/test/cli.js test --config tests/v4/s1-live/playwright.config.mjs
```

## Việc còn chặn Pha 1

- `TE-E01-01` đã có baseline RED trên FE+BE. `TE-E01-02`–`TE-E01-04` và `TE-E02-01`–`TE-E02-04` còn cần chuỗi Live đầy đủ. Môi trường GoTrue v2.197.0 dựng trong workspace đã chạy 210 migration trên PostgreSQL 17.12 cô lập và xác minh OTP stub. Mailpit cũng đã nhận một thư tổng hợp qua loopback. [GoTrue cô lập](gotrue-readiness.md)
- Cặp mật khẩu khác nhau của cùng UID cũ cần quy tắc chuyển đổi được duyệt trước khi khóa ca dữ liệu cũ. Test UID mới đã tái hiện sai lệch nghiệp vụ. [Quyết định OPEN](../../s1-open.md)
- Các mục S1 còn cần kết quả cho API, luồng, tuyến và Legacy chưa được chứng minh. Pha 1 chưa đóng. Khóa SDD hiện hành, checklist, hạ tầng S0 và các thay đổi S0 có sẵn vẫn nằm trong working tree. Chưa có commit pha và chưa sang Pha 2.
