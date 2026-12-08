# S2 · Nghiệm thu hợp đồng tin lớp desktop

Bản dựng API và Website của commit `489da7a` dùng Chromium 1440×900, GoTrue và PostgreSQL cô lập. Fixture có hai Learner, một Tutor và danh mục tổng hợp. Ca E04 chạy cùng bản dựng. [Định danh bản dựng](build.json)

| Checklist | Bằng chứng trên bản dựng |
|---|---|
| `API-004` | Thiếu phiên 401, sai vai trò và thiếu CSRF 403, Learner khác 404. ID sai, body thừa và query thừa trả 400 với tin vẫn mở. Hủy bằng CTA, bỏ phản hồi đầu sau khi server ghi, gửi lại và F5 thấy trạng thái hủy. Replay song song trả cùng ID, DB giữ một bản ghi, 0 ký quỹ và 0 bút toán. Tin hết hạn trả 409. [Desktop](acceptance.txt) · [Kiểm thử dịch vụ](api.txt) |
| `API-076` | Chủ tin và Tutor được phép nhận dữ liệu theo phạm vi, Learner khác và ID không tồn tại trả 404, Admin và SuperAdmin trả 403, phiên thiếu/hết hạn trả 401. Phản hồi JSON giữ đúng giá VND và không trả ID Learner hoặc địa chỉ. Website giữ tiêu đề qua F5, hiện mã tra cứu khi nguồn trả 500 và tải lại đúng tin. [Desktop](acceptance.txt) · [Quyền API](api.txt) · [E04](e04.txt) |
| `API-157` | Sửa qua CTA và GET đọc lại sau F5. CSRF, quyền sở hữu và trường sửa được kiểm. Hai lần cùng nội dung ghi một revision. Mức học phí giữ nguyên. Server trả 409 khi sửa sau khi hủy hoặc khi đã có ứng tuyển. [Desktop](acceptance.txt) · [E04](e04.txt) |
| `API-221` · `LRN-12` | Form thật gửi ID môn/cấp học, giá chuỗi VND và lịch tuần đúng lựa chọn. Ca mapper kiểm danh mục sai, lớp trực tiếp thiếu địa chỉ và thiếu lịch. POST kiểm phiên, vai trò, CSRF, ngữ cảnh tài khoản, dữ liệu sai và replay. Hai lượt cùng operation ID trả một ID; đổi nội dung của cùng operation ID trả 409. Tin sạch được tìm thấy, tin trùng đi chờ duyệt. [Desktop](acceptance.txt) · [Website](web.txt) |

Run `s2-post-acceptance-489da7a-20261208` có 5/5 ca browser. Hồi quy gồm 4/4 E04 S2, 255/255 API, 40/40 Website, 10/10 hợp đồng S0 và 1/1 readiness S0. Lượt readiness đầu ghi nhận pool còn một request chờ tại thời điểm lấy mẫu. Lượt chạy riêng trên cùng bản dựng xác nhận 20 yêu cầu health, pool rỗng sau burst và phản hồi 503 khi mất kết nối DB. [Hợp đồng S0](s0-contract.txt) · [Readiness lượt đầu](s0-readiness-first.txt) · [Readiness chạy lại](s0-readiness.txt)

`API-075` đã có bằng chứng đọc danh sách theo phạm vi, phân trang và lỗi nguồn ở màn Learner. Nghiệm thu còn cần đối chiếu riêng hiệu lực các tổ hợp lọc trên nhiều bản ghi và trạng thái lỗi ở màn Tutor. `FLOW-POST` còn cần kiểm tích hợp badge và số lượng xuyên màn hình kiểm duyệt. [Checklist](../../checklist-v4.3.json)
