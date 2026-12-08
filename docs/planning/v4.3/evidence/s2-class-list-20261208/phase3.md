# S2 · Nghiệm thu API-075

Bản dựng Website `b4d8e7c` và Nest `42e64f6` dùng GoTrue, PostgreSQL cô lập và Chromium desktop 1440×900. [Bản dựng và SHA-256](build.json)

| Ca bắt buộc | Quan sát |
|---|---|
| `T-API-075-CONTRACT` | GET learner/tutor trả 200 JSON, bản ghi và số phân trang đúng theo phạm vi. Cùng truy vấn từ Learner thứ hai trả danh sách rỗng. |
| `T-API-075-AUTH-RBAC` | Guest hoặc phiên hết hạn trả 401. Admin và SuperAdmin trả 403 trước khi đọc dữ liệu. |
| `T-API-075-QUERY-EDGE` | Các trường lọc hợp lệ đã kiểm theo từng biến thể trên nhiều bản ghi. Phiên bản có phí cao hơn đứng đầu trang 1, cấp khác bị loại, trang 2 trả đúng tin còn lại. Query sai trả 400. |
| `T-API-075-WEB-LIVE` | Khi nguồn trả 500, Learner và Tutor thấy mã yêu cầu và phục hồi dữ liệu từ API. Màn Tutor ẩn số đếm và trạng thái danh sách rỗng trong lỗi nguồn. Nút thử lại dùng tiếp bộ lọc đang áp dụng. Truy vấn hợp lệ không khớp bản ghi mới hiện trạng thái rỗng. |

Run `s2-class-list-acceptance-b4d8e7c-20261208` kiểm bốn ca liên quan trên desktop. Hồi quy gồm 7/7 ca tin lớp, 4/4 ca E04 S2, 11/11 ca HTTP và dịch vụ đọc, 30/30 ca Website và 12/12 ca S0. [Nghiệm thu](acceptance.txt) · [Tin lớp](live.txt) · [E04](e04.txt) · [API](api.txt) · [Website](web.txt) · [S0](s0.txt)
