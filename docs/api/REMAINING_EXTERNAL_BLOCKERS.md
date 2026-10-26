# Remaining blockers — 22/10/2026

**Trạng thái: chưa hoàn tất toàn bộ. Không STAGING READY / PRODUCTION READY.**

## Quyền và môi trường

1. **Cần phê duyệt riêng trước Cloud schema/data writes.** Danh sách review được: `20261020214738`, `20261020224447`, `20261021163415`, `20261021213648`, `20261022032146`. Không tự đẩy tất cả migration. Hai version đầu là history gaps, cần kiểm tra dependencies trước apply.
2. **Backup/restore và full-chain replay chưa xác minh.** CLI hiện không liệt kê physical backup và PITR tắt. SQL nhúng pass không thay thế Supabase/PostgreSQL tương đương với toàn bộ extension, RLS và grants. Không dùng Production hoặc Docker để lách gate.
3. **Thiếu bộ account/fixture hợp lệ cho Staging mới.** Hiện 1 Auth/application user, không có wallet user-available. Không sửa account hiện có hoặc tái dùng manifest target cũ. Cần account Learner/Tutor/Admin được duyệt, đủ điều kiện qua KYC hiện hành của chủ sở hữu; tác vụ này không tự cấp verified/approved để vượt guard.
4. **Scheduling transport configuration:** `SCHEDULING_TRANSPORT_MODE` phải được cấu hình rõ (`car`, `pedestrian`, `bicycle`); optional `SCHEDULING_TRAVEL_BUFFER_SECONDS` là integer không âm. Không có cấu hình → multi-location scheduling fail-closed. Chưa có nguồn phương tiện riêng từng Tutor được xác nhận; không coi cấu hình chung là dữ liệu cá nhân thật.

## Quy tắc người dùng đã bổ sung

- Tổng kết theo khóa đủ 4 tuần. Mốc đầu lấy từ khóa dạy đầu tiên; A bắt đầu 1/1 thuộc kỳ đầu, B bắt đầu 5/1 thuộc kỳ 4 tuần tiếp theo. Các lớp trong cùng kỳ đều phải đủ ba danh hiệu; không cộng số lớp song song thành số tuần.
- Khi mất chuỗi: có tuần tích lũy thì giữ bậc, reset về 0; đang ở 0 thì hạ một bậc, không thấp hơn bậc thường. Ví dụ ưu tú +0, lớp kế tiếp không đạt → bậc thường +0.
- **Quyết định mới nhất thay thế cách tính năm dương lịch:** thưởng 20% theo 48 tuần dạy đủ khóa; khóa đang dở (ví dụ thêm 3 tuần) không tính thu nhập. Chốt thu nhập trước thời điểm cấp danh hiệu; đợi đợt 1/1, 1/3, 1/6 hoặc 1/9 kế tiếp. Sau khi nhận thưởng phải dạy thêm đủ 48 tuần mới được xét lần nữa.
- Tiền phạt thụ hưởng bởi Learner của chính lớp vi phạm; không lấy recipient từ frontend. Giữ số tiền chính xác, không tự làm tròn phần lẻ.

## Các gate thực thi tiền còn thiếu

- Nguồn chi thưởng được duyệt, receipt xác nhận đã thực nhận và snapshot course/ledger của mỗi chu kỳ 48 tuần; không dùng `created_at` entitlement làm bằng chứng đã nhận tiền.
- Posting phạt phải đối soát nghĩa vụ tổng 10%/50% với số đã chuyển, kể cả khi bỏ qua ngưỡng hoặc thu nhập thay đổi; khoản nhỏ hơn một minor unit chưa có quy tắc biểu diễn trong ledger integer. Không tự làm tròn, nạp tiền hoặc cho phép overdraft.
- Cơ chế khóa cuối sau khi hoàn thành nghĩa vụ và đường kháng cáo khi account bị khóa vẫn cần kiểm chứng/hoàn thiện.

Các phép toán và response policy không đồng nghĩa đã chuyển tiền. **Reward payment, penalty posting và automatic final account suspension chưa hoàn tất.**

Đã thêm migration và API composition lưu lịch sử xếp hạng theo kỳ 4 tuần, nhưng chưa áp dụng Cloud. Đọc chỉ trả bậc đã lưu cùng projection tạm tính; chỉ Admin có thể ghi lịch sử. Nếu chứng cứ hiện tại khác evaluation đã lưu, projection fail-closed và yêu cầu đối soát, không ghi đè danh hiệu cũ.

## Cần kiểm chứng tiếp sau phê duyệt

HTTP Supabase session thật → funding đủ 100% → batch admission → 4-week lessons/escrow → attendance evidence/adjudication → Learner confirmation/dispute → class closeout +24h → settlement/refund → earnings-based payout. Mỗi bước đối chiếu HTTP/SQL/ledger/receipt/audit và kiểm thử cạnh tranh/rollback/retry.

Không ghi/xóa ledger để sửa kết quả; không giả webhook thành payment provider thật. Staging sandbox PASS sau này cũng không chứng minh ngân hàng/provider production PASS.

## Hồ sơ bằng chứng

[API matrix](FULL_API_CONFORMANCE_MATRIX.md), [test evidence](FULL_API_TEST_EVIDENCE.md), [DB compatibility](DB_SCHEMA_RUNTIME_COMPATIBILITY.md), [security/performance](SECURITY_AND_PERFORMANCE_AUDIT.md), [machine inventory](full-api-conformance.json).
