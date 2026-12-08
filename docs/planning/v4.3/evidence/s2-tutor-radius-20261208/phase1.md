# S2 · Pha 1 · Bán kính Gia sư desktop

Run `s2-tutor-radius-before-e1bcd90-20261208` dùng Chromium 1440×900, PostgreSQL và GoTrue loopback. Fixture lưu hồ sơ và hai tài khoản Gia sư độc lập. Ca UI dùng tài liệu địa chỉ tổng hợp và HERE giả lập. [Bản dựng](../s2-integrated-desktop-20261208/build.json)

Hai ca đỏ đúng mục tiêu. API từ chối cả 12.500 mét vì DTO chưa nhận trường ghi. Website thiếu trường km. Test khóa giá trị nguyên dương, trường bỏ thiết lập, tài khoản ngoài quyền, các trường ngoài tập thay đổi, thao tác địa chỉ/hình thức và dữ liệu đọc lại sau F5. [Baseline 0 PASS, 2 FAIL, 0 SKIP](baseline.txt) · [Quyết định và hợp đồng](../../tutor-travel-radius-errata.md)
