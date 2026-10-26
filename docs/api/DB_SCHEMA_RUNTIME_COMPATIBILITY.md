# Database/schema/runtime compatibility — 22/10/2026

**Target duy nhất: `gxplhjprdiomwdrmjwge`. Chưa áp dụng migration mới.**

## Runtime đã khắc phục

Sau khi người dùng cho phép tự cấu hình role runtime, đã kiểm tra role `tnm_backend` tồn tại nhưng chưa có login password, tạo credential ngẫu nhiên riêng và đổi duy nhất `DATABASE_URL` runtime sang role này qua pooler 6543. Không đổi flags/grants/RLS hoặc dữ liệu ứng dụng.

- TLS client → pooler xác thực CA và hostname; không dùng `rejectUnauthorized=false`.
- CA công khai: `apps/api/certs/supabase-root.crt`; secret riêng tại `apps/api/.env.staging.runtime.local`, đã Git-ignore. Không ghi secret trong báo cáo.
- URL migration đặc quyền được giữ riêng, không sử dụng làm role runtime.
- Probe thực: `current_user=tnm_backend`, read-only on, superuser=false, bypass RLS=false.
- `pg_stat_ssl` tại backend pooler trả false; đây là quan sát kết nối pooler → DB, không phải bằng chứng TLS client thất bại và cũng không chứng minh TLS toàn tuyến.

## Schema và lịch sử

- 53 migration local, 48 đã áp dụng Cloud, **5 pending**.
- 48 migration đã áp dụng khớp fingerprint sau chuẩn hóa comment/wrapper; không có version Cloud thiếu file local.
- So sánh 77 Prisma model public: chưa phát hiện lệch column/native type/nullability/named-index columns/order/unique trong snapshot. Không khẳng định predicate/CHECK expression equivalence toàn bộ.
- Snapshot quan sát 163 function, 109 relation, 944 column, 312 index, 140 policy. Metadata snapshot và native runtime probe có timestamp riêng trong [artifact](database-conformance.json).
- **13 tên function mà backend cần chưa có trên Cloud**, có định nghĩa trong migration local pending. Không có tên function thiếu cả local lẫn Cloud trong kiểm kê này. Native probe chỉ đọc đã xác nhận lại tình trạng thiếu `tutor_rank_projection`.

| Version | Migration | Mục đích |
|---|---|---|
| 20261020214738 | api_spec_contract_alignment | Weekly class contract, attendance, điều kiện hoàn thành và cửa sổ tài chính theo đặc tả |
| 20261020224447 | scheduling_authoritative_batch_contract | Snapshot/lease/participant locks, schedule source và full four-week validation |
| 20261021163415 | lesson_adjudication_and_class_evaluation | Append-only evidence decisions/appeals, teaching closeout/deadline, per-class metrics/warnings và admission predicate |
| 20261021213648 | tutor_new_class_restrictions | Trigger phòng bypass nhận nghĩa vụ mới sau no-show thứ 5, sorted participant locks |
| 20261022032146 | tutor_rank_four_week_projection | Lịch sử xếp hạng append-only theo kỳ 4 tuần; kiểm tra hợp đồng/lịch sử timezone, current-vs-saved evaluation, reset/hạ bậc, audit và metadata thưởng chưa chi |

Hai migration đầu có version thấp hơn migration Appeals đã áp dụng `20261021120000`. Không dùng `db push` để tự đẩy mọi file hoặc sửa history. Cần review dependency và áp dụng đúng thứ tự ở trên với phạm vi riêng đã được duyệt.

## Restricted-role evidence

Probe native read-only đã chạy 5 projection `LIMIT 0` và 5 `EXPLAIN FORMAT JSON` (không ANALYZE). Stable function read có case trả NULL đúng và case từ chối actor/ownership. Private reservation read và các RPC nội bộ không được cấp EXECUTE trả SQLSTATE 42501 đúng.

Sáu bảng tài chính nhạy cảm được kiểm tra metadata: RLS bật; runtime không có INSERT/UPDATE/DELETE/TRUNCATE hoặc column INSERT/UPDATE trực tiếp. Browser roles không có quyền ghi ledger để lách stored procedure. Không dùng quyền quản trị làm bằng chứng quyền của `tnm_backend`.

Preflight count chỉ đọc mới nhất: **1 application user, 1 Auth user, 0 user-available wallet account; bucket `lesson-evidence-private` tồn tại và private**. Không sửa account này, không nhập manifest của project cũ sang project mới.

## Gate trước deployment

1. Phê duyệt riêng cho 4 migration và fixture namespace trên Staging; không bao gồm KYC hoặc Production.
2. Xác nhận backup/PITR/snapshot có thể phục hồi; backup artifacts chứa dữ liệu phải local/Git-ignore. CLI `backups list` chỉ đọc không liệt kê backup nào và trả `pitr_enabled=false`; **khả năng restore hiện chưa được xác minh**. [Backup preflight](conformance-backup-preflight.json).
3. Replay đầy đủ migration chain trên môi trường PostgreSQL/Supabase tương đương được duyệt; test hiện tại mới là SQL nhúng với dependencies tối thiểu.
4. Kiểm tra lại target, history và drift ngay trước thay đổi; không áp dụng migration ngoài danh sách.
5. Migration theo transaction, có lock/statement timeout; khi lỗi rollback migration đó, dùng forward fix mới, không sửa/xóa history.
6. Postflight function signatures/triggers/constraints/indexes/RLS/grants, restricted runtime; sau đó mới chạy HTTP fixtures và đối soát ledger.

Không có migration, fixture, wallet posting hoặc KYC mutation Cloud nào được thực hiện trong đợt này. Ngoại lệ được người dùng phê duyệt riêng là thiết lập credential/config của role runtime hiện có.
