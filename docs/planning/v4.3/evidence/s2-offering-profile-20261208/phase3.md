# S2 · Nghiệm thu hợp đồng Offering

Bản dựng `42e64f6` chạy Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. Các ca dùng tài khoản tổng hợp. Fixture HERE và Storage của E03 chạy cục bộ. [Bản dựng và SHA-256](build.json)

| ID | Kết quả quan sát |
|---|---|
| `API-133`, `API-134` | Đọc đúng gói của Tutor. Đối chiếu lọc, phân trang, payload lỗi, phiên hết hạn, vai trò khác và ID của Tutor khác. Trên Website, lỗi đọc danh sách/chi tiết có mã yêu cầu và phục hồi khi thử lại. |
| `API-166` | Bản nháp cập nhật đúng tiêu đề/lịch, học phí giữ nguyên. Trường lạ, CSRF thiếu và Tutor khác bị từ chối. PATCH gói đã công bố trả 409. |
| `API-288` | POST tạo đúng gói từ cả Hồ sơ và Đăng lớp. Hai yêu cầu đồng thời cùng mã thao tác trả cùng ID. Khi mã thao tác cũ đi với nội dung mới, server trả 409. |
| `API-289` | CTA lưu trữ và F5 ghi nhận cùng ID, giá và lịch. Replay song song trả 200. Gói lưu trữ trả 404 trên đường đọc công bố. |
| `API-290` | Bản nháp thiếu lịch bị từ chối với 409 và hướng dẫn thêm lịch. Gói đủ điều kiện công bố đúng trạng thái, replay giữ cùng gói và gói đã lưu trữ trả 409. Gói trùng vào chờ duyệt và giữ `draft`. |
| `TUT-05` | Tạo nháp từ Hồ sơ, đọc lại, thêm lịch, công bố, đối chiếu ở Đăng lớp và lưu trữ. Bản ghi đã lưu trữ đọc lại được với nguyên lịch và giá. |

Run `s2-offering-profile-acceptance-42e64f6-20261208` PASS 6/6 ca desktop. Hồi quy PASS 245/245 API, 28/28 Website, 2/2 ca tích hợp E03 áp dụng và 12/12 cổng hợp đồng và truy vết S0. [Desktop](acceptance.txt) · [API](api.txt) · [Website](web.txt) · [E03](e03.txt) · [S0](s0.txt)

`FLOW-OFFER` còn cần ca cập nhật hồ sơ Tutor và đối soát một yêu cầu học cạnh tranh với thao tác lưu trữ, gồm dữ liệu lớp cũ. [Checklist](../../checklist-v4.3.json)
