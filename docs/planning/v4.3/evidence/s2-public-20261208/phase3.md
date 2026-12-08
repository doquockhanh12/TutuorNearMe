# S2 · Public · Nghiệm thu Website desktop

Nguồn dựng của đợt nghiệm thu lấy từ commit `8e9ca533d6d16acbc529a809df760b484b5e51ae` bằng `git archive`. Nest và Vite dựng từ snapshot này. Fixture PostgreSQL, GoTrue và tài khoản đều tổng hợp trên loopback. Trình duyệt Chromium dùng viewport 1440×900 theo phạm vi desktop đã chốt. [Định danh bản dựng và SHA-256](build.json)

| Run ID | Kết quả và phạm vi |
|---|---|
| `s2-public-http-8e9ca53-20261208` | 51/51. Hợp đồng và trường công khai của bốn API danh mục, truy vấn trường, 401 của chi tiết khi thiếu phiên, ranh giới API Admin, hồi quy discovery và ledger Quỹ cô lập. [Log](http.txt) |
| `s2-public-desktop-8e9ca53-20261208` | 16/16. Danh mục và bộ lọc theo vai trò, chuyển tiếp bộ lọc qua đăng nhập/đăng ký, tải lại, lỗi nguồn, số dư VND chính xác và các hồi quy trình duyệt S0 chịu ảnh hưởng. [Log](desktop.txt) |
| `s2-public-live-8e9ca53-20261208` | 1/1. Browser gọi Nest thật và đọc fixture PostgreSQL qua bốn API, xác minh lọc trường theo alias và cập nhật sau archive. [Log](live.txt) |
| `s2-public-routes-8e9ca53-20261208` | Mở và F5 tám route trên desktop, kiểm CTA đăng ký qua hộp thoại trang chủ và đường vào Gia sư, tiếp nối tìm kiếm Người học qua Auth, Back, alias `/tutor/register`, và chính sách/Quỹ. Không có lỗi console hoặc pageerror trong run. [Browser](route-browser.txt) · [Inventory](routes.json) |
| `s2-public-regression-8e9ca53-20261208` | 18/18. Kiểm khóa baseline, ánh xạ OpenAPI, transport và `LGC-06`. [Log](gates.txt) |

API-071..074 dùng hợp đồng quyền đọc công khai đã quyết định ngày 08/12/2026. Phiên khách, onboarding và limited chỉ đọc phần giới thiệu Quỹ. Phiên nghiệp vụ hiển thị giá trị `balanceExact` từ API-306, giữ chính xác phần thập phân và cho trạng thái riêng khi số dư bằng 0 hoặc nguồn trả 503. [Đính chính quyền đọc](../../public-catalog-errata.md)

Kết quả này dùng để cập nhật các mục API danh mục, route công khai đã kiểm và các ca Legacy `PUB-01`, `PUB-03`, `PUB-08`. `FLOW-PUBLIC` cần thêm kết quả rà soát nội dung ngoài danh mục ở trang chủ. Các cổng áp dụng toàn S2 vẫn cần kết quả từ các luồng còn lại trên cùng bản dựng nghiệm thu cuối.
