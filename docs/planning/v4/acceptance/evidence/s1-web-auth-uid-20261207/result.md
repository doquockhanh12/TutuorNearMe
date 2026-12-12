# Auth Website theo UID

- Nhánh `rebuildallsrouce`, commit nền `cbf7f36`. Bản kiểm tra lấy từ cây làm việc cục bộ.
- Chromium desktop, PostgreSQL và GoTrue cô lập. Các chứng từ eKYC và tài liệu pháp lý dùng dữ liệu tổng hợp. Google và Facebook chạy bằng fixture ở ranh giới nhà cung cấp.
- Migration `20261207090000_auth_web_uid_selection.sql`, SHA-256 `95fe779107f6380468accac4e7c081f5cb2d43219e70799563fa51f101022b1e`.
- Bản API đã biên dịch. SHA-256 của `dist/auth/auth-flow.service.js` là `7ca2f1701067528a5f0baba57c680b2a7afef42ccbb6485412168e717e5efd18`.
- Bản Website ở chế độ API. SHA-256 của `index.html` là `dae99401d86db954438320eb7c53dc6aa31c27c8c7ee58aa4bfa951e5e84a4b8`.

## Kiểm chứng

- Test định danh ban đầu đỏ vì Website chưa có hàm xử lý username. Test trình duyệt bắt được thiếu câu hỏi ở cổng đăng ký và lỗi cạnh tranh khi tải lại trang chọn vai trò với phiên nghiệp vụ chưa được cấp.
- Bài test tích hợp kiểm tra xác thực bằng username của vai trò hiện có, email và số điện thoại chính, Google và Facebook, chưa cấp quyền nghiệp vụ trước khi chọn, giữ trang chọn qua tải lại, thiếu grant, và việc ràng buộc luồng với đúng trình duyệt.
- Tạo vai trò từ cùng UID kiểm tra mật khẩu nhập lại, phiên giới hạn onboarding, grant riêng, khai báo hồ sơ, hai bản chấp thuận, tham chiếu eKYC cùng UID, kích hoạt và đăng nhập lại. Các ca bổ sung kiểm tra đổi mật khẩu chung và xác thực lại Facebook khi UID chưa đặt mật khẩu.
- Playwright API desktop đạt 1/1 kịch bản tích hợp trong hai lần chạy liên tiếp sau khi sửa khôi phục trang chọn vai trò. [Lần đầu](playwright-first-pass.txt) · [Lần cuối](playwright.txt) · [Testcase](../../../../../../apps/web/tests/v4/s1-live/auth-web-uid.spec.js)
- Vitest API đạt 192/192. [Kết quả](vitest.txt)
- Node test đạt 46/46, gồm 10 kiểm tra cổng S0. [Kết quả](node-tests.txt)
- Bộ phiên bản giao diện Demo đạt 8 ca ở lần đầu. Ca đăng ký với tài khoản có sẵn đạt khi chạy lại sau khi khôi phục URL `/login` và giữ nguồn đăng ký trong trạng thái điều hướng. [Lần đầu](demo.txt) · [Chạy lại](demo-retest.txt)

## Checklist

Baseline V4.2 và 18 tệp trong khóa SDD được xác minh lại. S0 đã có 37/37 mục. Đợt chạy này kiểm các thay đổi Auth Website và cổng S0 chịu ảnh hưởng. S1–S6 tiếp tục ở trạng thái chưa đóng. Quyết định chuyển đổi UID cũ có nhiều bản ghi mật khẩu vẫn OPEN. [Kết quả tracker](sdd-checklist.txt) · [Quyết định S1](../../s1-open.md)
