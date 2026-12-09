# S2 · C-09 · Tìm kiếm, media và nhà cung cấp

Dùng [cặp API và Website tích hợp](../s2-lesson-actions-20261209/build.json), Chromium desktop, GoTrue và PostgreSQL cô lập. E03–E04 đạt 6/6. Hai ca quyền riêng tư tìm kiếm đạt 2/2, ba ca media native đạt 3/3, hồi quy desktop đạt 55/55 và hợp đồng nhà cung cấp đạt 93/93. [E03–E04](e03-e04.txt) · [Quyền riêng tư](find-privacy.txt) · [Media](media.txt) · [Desktop](extra-fixtures.txt) · [Nhà cung cấp](providers.txt)

- TF-FIND-01 và TF-FIND-02 kiểm lọc, định tuyến HERE từ fixture, quyền xem chi tiết, Offering đã lưu trữ, và nội dung riêng trước BIND. TF-FIND-03 và TF-FIND-04 kiểm dữ liệu cũ về trễ, thao tác lưu và bỏ lưu, F5 và dashboard. [Ca tìm kiếm bổ sung](search.txt)
- TF-MEDIA-01 đến TF-MEDIA-04 kiểm tải MOV, transcode, phạm vi quyền đọc, duyệt mù, giới hạn và vòng đời nội dung. Storage và hồ sơ duyệt dùng fixture tổng hợp.
- OAuth, OTP, eKYC, HERE và scanner chạy theo dữ liệu tổng hợp. Bộ hợp đồng kiểm riêng chữ ký HMAC của webhook mô phỏng và SDK PayOS dùng phản hồi giả lập. Profile desktop giữ PayOS thật ở trạng thái tắt.
