# S1 baseline đăng ký và chính sách

Run ID `s1-signup-phase1-20261207` dùng nhánh `rebuildallsrouce` tại HEAD `9447aa9d68f2b3dd675ab1afe2f8237a3461ab47` cùng các thay đổi S0 đã có trong working tree. Build Website dùng chế độ API và có 387 tệp. SHA-256 của danh sách cặp tên tệp tương đối và hash, sắp theo tên, là `6e05fb964eb6124fc3d02d7fdb4974f705752b82bdcf448df7e6bd1cf4447af6`. SHA-256 của `index.html` là `94b21d9b4c23bd0b1b0220570f5d943b41d46d1a121ea4c5325e4734ffdf7b6b`.

## API và PostgreSQL cô lập

Chạy trong `apps/api` với Node `24.22.3` và PostgreSQL `17.12`.

```powershell
node node_modules/vitest/vitest.mjs run test/v4/s1-signup.v4.spec.ts --reporter=verbose --no-color
```

14/14 ca PASS. SHA-256 của spec là `0443a26b7a458e5697cd8a6b2ac6c8b71b5759d20f9909ea6ee6f2dea087ef66`. Suite tự tạo và hủy cụm loopback riêng, áp dụng các migration qua hạ tầng S0 và chạy các transaction API bằng `tnm_backend`. Dữ liệu định danh, kết quả liên hệ đã xác minh, role và văn bản được tạo riêng cho suite. Ca biên tuổi lấy một ngày tại Việt Nam từ đồng hồ của PostgreSQL để tạo ngày sinh đủ 18 và ngày sinh ngay sau ngưỡng. Kết quả thô nằm trong [api-signup-policy.txt](api-signup-policy.txt).

- API-204 kiểm phản hồi kích hoạt, chỉ cấp phương thức đã chọn, hai receipt hiện hành, thu hồi phiên onboarding, scope của phiên mới, tuổi đủ 18, thiếu từng điều kiện hồ sơ đã chọn, CSRF, DTO và hai yêu cầu đồng thời.
- API-070 kiểm role, tài liệu hiệu lực, hash nội dung và `acceptedAt` riêng của account. API-216 kiểm trạng thái DB và audit, replay đúng, replay xung đột, phiên bản cũ, CSRF và DTO.
- API-214, API-215 và API-303 kiểm response 404 trong HTTP harness AuthModule với phiên fixture hợp lệ. Phần truy vết caller Web của cùng ID cần bằng chứng riêng.

## Website chạy với API fixture

Chạy trong `apps/web`.

```powershell
$env:VITE_DATA_MODE = 'API'
$env:VITE_API_BASE_URL = '/api'
$env:S0_WEB_DIST = '../../tmp/v4-s1-signup-web-dist'
node node_modules/vite/bin/vite.js build --mode production --outDir $env:S0_WEB_DIST --logLevel warn
node --test tests/v4/s1-signup.api.test.js
```

SHA-256 của spec là `bfc9581575b7e30e0f85ea9570bee1bc90aec2cf872ad072b95c86e066bb906a`. Browser dùng clock `2026-12-06T17:01:00Z`, Website đã build và API fixture trên loopback. Hai ca đỏ theo đúng kỳ vọng. Trang onboarding thiếu thao tác kích hoạt sau khi role đã được tạo. Trạng thái eKYC vẫn có một nút bắt đầu xác minh trên Web. Kết quả thô nằm trong [web-signup.txt](web-signup.txt).

Các ca trình duyệt dùng fixture và các ca HTTP bắt đầu từ dữ liệu provider tổng hợp. Nghiệm thu E01 Live, luồng xác minh provider stub từ đầu và các mục checklist còn phụ thuộc lớp kiểm tra khác cần kết quả riêng.
