# S1 V4.3 · profile kiểm tuyến Website desktop

Run `s1-v43-routes-desktop-only-20261208` trên Website API mode `3d47ce8ccd81da22519c4d5e84c472fea0e547dd8daa956d6d2f2a002421ed00` và fixture API. Đặt `S1_DESKTOP_ONLY=1` khi chạy `node --test tests/v4/s1-auth-routes.test.js` từ `apps/web`. Tất cả ca trong lượt này dùng Chromium desktop, chiều rộng 1440 px.

Kết quả 12/12, gồm mười tuyến S1 và hai ca khách bị chuyển khỏi bảo mật, chọn vai trò dựa trên flow. Lượt ban đầu gọi cấu hình cũ có cả chiều rộng 390 px đã dừng và không được dùng làm bằng chứng. [Log chạy desktop](route-smoke.txt)

Bộ thông báo cũng dùng `S1_DESKTOP_ONLY=1` để chạy riêng chiều rộng 1440 px. Lượt hồi quy rộng từng đăng ký thêm ca chuông ở 390 px qua vòng lặp fixture. Lượt đó được chạy lại với phạm vi desktop và kết quả 390 px không dùng để nghiệm thu.
