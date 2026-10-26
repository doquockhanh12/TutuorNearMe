# Security and performance audit — 22/10/2026

**Không kết luận production-ready.**

## Findings đã sửa

| Finding | Mức | Sửa / bằng chứng |
|---|---|---|
| Static `/tutors/me/offerings/:id` bị public `/tutors/:tutorId/offerings/:id` bắt nhầm | P1 | Module route precedence; owner/public HTTP regression |
| Appeals controller tồn tại nhưng module chưa được mount | P1 | Mount AppealsModule; 5 route được inventory/OpenAPI/guard kiểm tra |
| Routing thiếu departure context | P1 | Directed cache theo departure; giây chính xác; nearest neighbors trước/sau; provider ngoài transaction; snapshot owner/coords revalidate |
| Adjudication khóa riêng actor trước cặp participant | P2 | Một sorted user lock set, lesson reload và reauthorization dưới lock; SQL regression |
| Admin evaluation và Tutor GET có thể khóa user/request/FK ngược thứ tự | P2 | Actor+Tutor user lock theo thứ tự trước request/FK; reload participant rồi authorize lại |
| Căn cứ phạt dùng gross tuition thay vì thu nhập thực nhận | P1 | Chỉ cộng posted Tutor credit từ lesson earning lots; loại tiền nạp/fixture/pending; không tự post phạt |
| Accept DTO làm reject/cancel invitation trả 400 ngoài hợp đồng | P1 | Body rỗng strict riêng như lifecycle khác; giữ role/KYC/ownership/status |
| Có thể nhận thêm nghĩa vụ dù đã 5 no-show đã xác minh trong một lớp | P1 | API admission check + DB trigger cho application/request/offer/confirmed slot; không chặn việc hoàn tất nghĩa vụ cũ |
| Query lọc/unknown-field và privacy contract chưa nhất quán | P2 | Appeals date filter, notification/chat strict query, Admin Finance filter support, private/no-store |

Lock-order regression kiểm tra source/SQL nhúng; **chưa** chứng minh absence of deadlocks trên nhiều connection Cloud. Không bỏ RLS/CSRF/JWT/revocation, không cấp quyền Admin thành Super Admin.

## Privacy / upload

- Search trả distance/time/public fields, không trả raw residential coordinates.
- Điểm danh gốc riêng tư, immutable; Admin decision và participant appeal là bản ghi append-only có reason/revision/audit.
- Participant no-show summary không có private GPS. Chỉ route Admin đã authorize có thể xem dữ liệu xét duyệt tương ứng.
- Upload tiếp tục dùng private bucket và validation PNG/dung lượng/hash từ backend; EXIF không là timestamp đáng tin cậy.
- Số tiền decimal string/BigInt; không ghi balance từ frontend, không dùng fixture/top-up làm earnings.

## Performance đã có bằng chứng và giới hạn

- HERE live: Search HTTP 200 khoảng 778ms; timed matrix HTTP 200 khoảng 77ms trong đúng một lượt có 2 truy vấn. Đây không phải benchmark/SLA.
- Scheduling không gọi provider trong transaction. Route preparation có giới hạn 16 matrix groups, 50 destinations/group, tổng budget; solver có tài nguyên hữu hạn và không trả heuristic như nghiệm tối ưu.
- Cache theo chiều, địa điểm, phương tiện và thời điểm; raw coordinates không được serialize ra public response.
- Commit Serializable có lease check và snapshot revalidation; point ownership bị thay đổi sẽ không commit theo snapshot cũ.
- Database có 5 EXPLAIN không ANALYZE, snapshot ít dữ liệu. Chưa đo N+1/latency/lock contention trên tập dữ liệu đại diện.
- Web build còn chunk trên 500kB; không tự refactor layout/code splitting ngoài phạm vi để che warning.

## Rủi ro / gate còn lại

5 migration chưa áp dụng; 13 dependency chưa có trên Cloud; private Storage happy path/HTTP authorization cần account thật; chưa test 2/5/10/20 workers, double-spend, expiry/accept, settle/dispute/refund/payout races. Xếp hạng đã có projection/lịch sử/audit theo khóa 4 tuần trong migration local; chưa xác minh trên Cloud. Chi thưởng và hạch toán phạt tiếp tục fail-closed khi thiếu receipt, nguồn chi hoặc biểu diễn tiền chính xác.

Review độc lập phát hiện và sửa thêm: (1) hai khóa bắt đầu cùng một instant nhưng khác timezone qua DST bị tính thành hai kỳ; (2) rank dùng evaluation cũ dù review/attendance/material đã thay đổi; (3) thiếu toàn bộ một nhóm buổi vẫn vượt kiểm tra hợp đồng; (4) khóa hủy hoàn toàn chưa dạy làm lệch mốc lớp đầu tiên. Regression SQL kiểm tra các trường hợp này, bao gồm một test dùng actual evaluation SQL sau khi trạng thái review thay đổi mà không tạo evaluation revision mới. Snapshot lịch sử bất biến, actor/ownership và quyền bảng không được nới.

Rank projection gom request trước khi đọc timezone, materialize current evaluation một lần mỗi khóa thay vì mỗi Lesson. Chưa có benchmark trên dữ liệu Tutor nhiều năm; không suy ra SLA hoặc concurrency từ PGlite một connection.

Source KYC có 4 file được thay đổi đồng thời ngoài phần việc này sau khi baseline được chụp; giữ nguyên, không quy chúng thành thay đổi của audit này. Identity/authorization files không được root/worker sửa để làm test pass; KYC workflow không được nghiệm thu.
