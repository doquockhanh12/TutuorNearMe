# S2 · Nghiệm thu Offering và lịch cũ trên desktop

Bản Website dựng từ `7b55efb` cùng thay đổi đã đối chiếu với commit `3977a7e`. Source API và migration khớp bản Nest `8212ac1`. Chromium 1440×900 dùng PostgreSQL, GoTrue và tài khoản tổng hợp trên loopback. [Bản dựng và SHA-256](build.json)

| Run ID | Kết quả |
|---|---|
| `s2-offer-acceptance-3977a7e-20261208` | 3/3. `API-129` và `API-299` trả `410 GLOBAL_AVAILABILITY_REMOVED`. `API-168` trả `400 EMPTY_TUTOR_SUBJECT_UPDATE` cho môn đã đăng ký và `404` khi chưa đăng ký. Trace có 0 lượt gọi tới ba thao tác cũ khi mở Hồ sơ, alias lịch và làm việc với Offering. Cập nhật bản nháp đi qua PATCH, công bố đủ điều kiện trả trạng thái hoạt động, Offering trùng nội dung vào chờ duyệt, lưu trữ giữ giá và dữ liệu lịch sử. [Log](live.txt) |
| `s2-offer-schedule-3977a7e-20261208` | 18/18. `TUT-04` kiểm hai Offering cùng Tutor và giá vượt miền số nguyên an toàn của JavaScript. Bản nháp lưu đúng chuỗi VND. `TUT-06` kiểm bảy ngày, giữ lịch Việt Nam qua ba múi giờ, khung 06:00–24:00 và điều kiện liền kề hoặc trùng giờ. [Log](schedule.txt) |
| `s2-offer-regression-3977a7e-20261208` | 268/268 kiểm tra API và 28/28 kiểm tra Website về lịch, học phí, transport và `LGC-06`. [API](api.txt) · [Website](web.txt) |

Giữ `TUT-05` mở để kiểm thêm điểm vào từ Hồ sơ và ca công bố bản nháp thiếu lịch. Các API ghi mới còn cần bộ ca CSRF, DTO, sở hữu và replay theo từng endpoint. [Baseline đỏ](phase1.md)
