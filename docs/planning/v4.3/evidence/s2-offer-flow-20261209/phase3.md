# S2 · Pha 3 · Hồ sơ nghề và vòng đời Offering

Chromium desktop 1440×900, Nest, GoTrue và PostgreSQL cô lập. Cùng cặp bản dựng dùng Web API và số dư test sandbox. E03 đạt 2/2, lưu trữ và giữ lớp cũ 1/1, hồ sơ và đánh giá 6/6, hồi quy API 38/38, Web 30/30, S0 10/10. Tám ca Offering đạt qua lượt đầu 7/8 và lượt chạy riêng 1/1 trên cùng bản dựng. Ca thử lại ở lượt đầu dừng ở bước vào vai trò tổng hợp. [Bản dựng](build.json) · [Ca lưu trữ](archive.txt) · [E03](e03.txt) · [Hợp đồng](contracts.txt) · [Chạy lại](contracts-retry.txt) · [Hồ sơ và đánh giá](profile-reviews.txt) · [API](api.txt) · [Web](web.txt) · [S0](s0.txt)

| Ca | Bằng chứng nghiệm thu |
| --- | --- |
| `TF-OFFER-01` | Offering cùng Gia sư giữ môn, học phí VND và lịch tuần riêng. Tạo nháp, bổ sung lịch và công bố qua Website. Công bố thiếu lịch bị từ chối, trường hợp trùng đưa vào chờ duyệt. |
| `TF-OFFER-02` | Hai API lịch dùng chung trả 410 theo hợp đồng. Website gọi 0 lần. Ca ghi kiểm quyền sở hữu, DTO, từ chối thay đổi trái phép khi đã công bố, revision và lặp yêu cầu. |
| `TF-OFFER-03` | Khi lưu trữ thắng lượt gửi đã mở trong trình duyệt, yêu cầu cũ bị từ chối, giữ form và nhận thông báo tiếng Việt. DB không tạo hàng mới. |
| `TF-OFFER-04` | Kết quả tìm kiếm và hồ sơ công khai sau F5 bỏ lớp đã lưu trữ, giữ Offering cùng môn khác. Lớp đã ký quỹ giữ yêu cầu, học phí, bốn buổi, Gia sư, khoản giữ và ledger. Lỗi đọc 5xx giữ mã lần gọi và phục hồi từ API. |

Bộ 14 API trong chuỗi đã có bằng chứng trên checklist gồm `007`, `129`, `133`–`136`, `166`–`168`, `288`–`291` và `299`. Lượt chạy trên cặp này kiểm lại nguồn hồ sơ và đánh giá, API ghi và đọc Offering, tương thích bộ môn, cùng 0 caller lịch cũ.
