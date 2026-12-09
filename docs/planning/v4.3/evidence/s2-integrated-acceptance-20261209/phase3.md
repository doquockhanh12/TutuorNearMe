# S2 · Nghiệm thu Website desktop V4.3

API và Website API dựng từ commit `396131f`, đối chiếu SHA-256 cả artifact và migration. Chromium desktop. Test native chạy PostgreSQL, GoTrue và dữ liệu tổng hợp cô lập. Các cổng và từng mục con có bằng chứng gắn cùng định danh bản dựng trong tracker. [Bản dựng](../s2-lesson-actions-20261209/build.json) · [Toàn vẹn artifact](integrity.txt) · [Checklist](../../checklist-v4.3.json)

| Phạm vi | Kết quả |
| --- | --- |
| API và guard | 79 operation, 379 ID C-03/C-04, 135 ID C-07, với kiểm mã hóa đầu ra bằng dữ liệu trơ. [API/SDD](../s2-api-gates-20261209/phase3.md) |
| Website desktop | 32/32 tuyến, 35/35 ID luồng và E2E, 70/70 Legacy. [Tuyến](../s2-desktop-gate-20261209/phase3.md) · [Luồng](../s2-flow-gates-20261209/phase3.md) · [Legacy](../s2-legacy-integrated-20261209/phase3.md) |
| Một bản dựng | E03–E04 đạt 6/6. Bộ đăng tin E04 đạt 3/3, lưu trữ Offering E03 đạt 1/1. Hai vai trò giữ đúng ID buổi và bút toán thử. [E03–E04](../s2-flow-gates-20261209/e03-e04.txt) · [Đăng tin](../s2-flow-gates-20261209/post.txt) · [Offering](../s2-flow-gates-20261209/offer.txt) |
| Hồi quy | S0 tĩnh 10/10, tích hợp 4/4, desktop 3/3. S1 desktop 44/44 và E01–E02 native 10/10. [S0 tĩnh](s0-static.txt) · [S0 tích hợp](s0-integration.txt) · [S0 desktop](s0-desktop.txt) · [S1 desktop](s1-desktop.txt) · [E01–E02](s1-live.txt) |
| SDD-3 | 132 tệp khớp SHA-256. Kiểm C-13 với OpenAPI, C-14 theo tám ca kết thúc luồng S2 và C-15 theo DF-01–DF-06 áp dụng S2. Lượt desktop sáng và tối 5/5 mỗi bộ, lớp đã đóng native 2/2. [SDD](sdd-audit.txt) · [Sáng](df-light.txt) · [Tối](df-dark.txt) · [Native](df-native.txt) |

Lượt xác nhận PNG bị lỗi 422 khi tiến trình giám sát giải mã Windows hết thời gian khởi động trong sandbox. Tiến trình kiểm tổng hợp đạt ngoài sandbox. Bộ avatar chạy lại với chính artifact đó và các dịch vụ cô lập, đạt 4/4. [Lượt thử lại](avatar-replay.txt) · [Fixture metadata](../s2-avatar-gate-fixture-20261209/phase1.md)

TE-E10-03 và các ca C-15 xuyên toàn hệ thống theo mốc S6. TUT-17 sử dụng xác nhận Storage của tệp tổng hợp từ lượt Staging đã được cho phép, cùng kiểm tải lại trên bản dựng tích hợp. [Kế hoạch](../../TutorNearMe_Web_V4.3.md) · [TUT-17](../s2-verified-credential-delete-20261209/phase3.md)
