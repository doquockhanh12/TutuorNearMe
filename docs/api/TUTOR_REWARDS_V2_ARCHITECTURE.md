# Kiến trúc Tutor Rewards V2.0

Trước thay đổi, luồng đọc Rank còn chứa phần ước tính thưởng 20% và bảng quyền thưởng theo năm. Kiến trúc V2 giữ chuỗi một chiều từ vòng đời lớp, quyết toán, đánh giá đến Rank, rồi dùng các kỳ chính thức để xác lập chu kỳ thưởng riêng. Dữ liệu lịch sử tiếp tục tồn tại để đối soát. Kỳ cũ thiếu bằng chứng chuẩn được thể hiện riêng trong số liệu của bể tuần.

[Đặc tả API §§4.7, 4.11, 4.13–4.14 và 4.18](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Kiểm soát vòng đời lớp học, mục J, L và LC-AUD-07](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) · [Thể lệ Tutor Rewards V2.0, Điều 1–15](https://docs.google.com/document/d/1vhPu6jqd5L9DcaB7EqOQ4uNIxpwxK4Gul1XTLSNWGFg/edit) · [Chính sách & Điều khoản, mục H](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit)

## Luồng dữ liệu

```mermaid
flowchart LR
    A[Finality của lớp và khiếu nại] --> B[Class settlement và Ledger posted]
    B --> C[Đánh giá chính thức từng lớp]
    C --> D[Rank History và bằng chứng kỳ]
    D --> E[Bể tuần đủ điều kiện]
    E --> F[Dành 12 kỳ cùng lớp và Ledger refs]
    F --> G[Kỳ xét, khóa nguồn và kết quả tỷ lệ]
    G --> H[Hạch toán Sandbox hoặc đối soát 0đ]
    H --> I[Đóng chu kỳ và tiêu thụ 48 tuần]
    G --> J[Giữ hoặc thu hồi quyền đã xác minh]
    J --> E
```

Mỗi kỳ `qualified_period` hoặc `promoted` đóng góp bốn tuần. Lịch sử ghi định danh Tutor, T0, timezone, thứ tự kỳ, lớp, đánh giá, rank trước và sau, cùng các bút toán phí đã đối chiếu. Tiến độ dự phóng và tổng tuần chính thức có trường riêng.

Pool tính tổng, đủ điều kiện, đã dành, đã tiêu thụ và khả dụng theo tập sự kiện. Dành kỳ chọn 12 kỳ hợp lệ sớm nhất, cùng toàn bộ lớp của mỗi kỳ. Chỉ mục duy nhất từng kỳ, lớp và giao dịch nguồn ngăn dùng lại trong các reservation đang mở hoặc đã tiêu thụ. Thu hồi giữ lịch sử và giải phóng kỳ đủ điều kiện. Tái sử dụng truyền các chu kỳ tiền nhiệm để truy xuất kết quả tỷ lệ đã ghi.

## ERD cho phần đồng bộ

```mermaid
erDiagram
    USERS ||--o{ RANK_HISTORY : tutor_user_id
    CLASS_SETTLEMENTS }o--|| LEDGER_TRANSACTIONS : ledger_transaction_id
    USERS ||--o{ POOL_RESERVATIONS : tutor_user_id
    POOL_RESERVATIONS ||--|{ PERIOD_CLAIMS : cycle_id
    RANK_HISTORY ||--o{ PERIOD_CLAIMS : rank_history_id
    PERIOD_CLAIMS ||--|{ COURSE_CLAIMS : cycle_id_rank_history_id
    CLASS_SETTLEMENTS ||--o{ COURSE_CLAIMS : request_id
    LEDGER_TRANSACTIONS ||--o{ COURSE_CLAIMS : ledger_transaction_id
    CLASS_SETTLEMENTS ||--o{ COURSE_DECISIONS : request_id
    USERS ||--o{ COURSE_DECISIONS : tutor_and_actor
    USERS ||--o{ REWARD_CYCLES : tutor_account_id
    RANK_HISTORY ||--o{ REWARD_CYCLES : rank_event_key
    POOL_RESERVATIONS ||..|| REWARD_CYCLES : transaction_cycle_id
    REWARD_CYCLES ||--o| REWARD_DRAWS : cycle_id
    REWARD_DRAWS o|--o{ REWARD_DRAWS : origin_cycle_id
    REWARD_DRAWS ||--o| REWARD_FUNDING : cycle_id
    FINANCIAL_ACCOUNTS o|--o{ REWARD_FUNDING : revenue_account_id
    REWARD_CYCLES ||--o| REWARD_CLOSEOUTS : cycle_id
    LEDGER_TRANSACTIONS o|--o| REWARD_CLOSEOUTS : ledger_transaction_id
    USERS ||--o| WORKER_SWEEPS : tutor_account_id
```

| Tên trên sơ đồ | Bảng thật |
|---|---|
| `USERS`, `LEDGER_TRANSACTIONS`, `FINANCIAL_ACCOUNTS` | `public.users`, `public.ledger_transactions`, `public.financial_accounts` |
| `RANK_HISTORY`, `CLASS_SETTLEMENTS` | `tnm_private.tutor_rank_history`, `tnm_private.class_financial_settlements` |
| `POOL_RESERVATIONS`, `PERIOD_CLAIMS`, `COURSE_CLAIMS`, `COURSE_DECISIONS` | `tnm_private.tutor_rewards_pool_reservations`, `tnm_private.tutor_rewards_period_claims`, `tnm_private.tutor_rewards_course_claims`, `tnm_private.tutor_rewards_course_decisions` |
| `REWARD_CYCLES`, `REWARD_DRAWS`, `REWARD_FUNDING`, `REWARD_CLOSEOUTS` | `tnm_private.tutor_rewards_cycles`, `tnm_private.tutor_rewards_draws`, `tnm_private.tutor_rewards_funding`, `tnm_private.tutor_rewards_closeouts` |
| `WORKER_SWEEPS` | `tnm_private.tutor_rewards_worker_sweeps` |

`tnm_private.tutor_rewards_sandbox_policy` giữ điều kiện vận hành Sandbox. Đường nét đứt giữa reservation và cycle biểu diễn liên kết theo `cycle_id` được tạo trong cùng giao dịch. Các snapshot, kết quả tỷ lệ, chứng từ đóng và quyết định nghiệp vụ giữ lịch sử. RLS bật cho các bảng mới. Vai trò kết nối API nhận quyền gọi RPC có kiểm tra actor, quyền và phiên. [Kho sơ đồ IE_104_ERD](https://github.com/doquockhanh12/IE_104_ERD)

## Xét thưởng, đóng chu kỳ và vận hành

Worker tính lịch xét theo `Asia/Ho_Chi_Minh` vào 01/01, 01/03, 01/06 và 01/09. Khóa theo Tutor dùng cùng dòng tài khoản với ghi Rank. Ngân sách và số dư nguồn được kiểm tra trước khi ghi kết quả. Kết quả tăng giảm quyền, HOLD, tỷ lệ và bút toán gắn với cycle. Phần thưởng dùng đúng phí của các lớp trong snapshot, với nguồn đóng góp và khoản đã ghi có Sandbox tách khỏi số dư khả dụng của ví.

| API | Quyền và mục đích |
|---|---|
| `GET /api/tutor/rewards` | Tutor đọc số tuần và trạng thái của tài khoản trong phiên |
| `GET /api/tutor/rewards/cycles/{cycleId}` | Tutor đọc chi tiết một chu kỳ của chính tài khoản |
| `GET /api/admin/tutor-rewards` | Admin đọc danh sách chu kỳ xét và đối soát, phân trang `page`/`limit` |
| `GET /api/admin/tutor-rewards/tutors/{tutorId}` | Admin đọc trạng thái tài khoản được chỉ định |
| `POST /api/admin/tutor-rewards/tutors/{tutorId}/courses/{courseId}/decisions` | Admin ghi quyết định có `operationId`, trạng thái, lý do và tham chiếu bằng chứng |

Worker API cần `TUTOR_REWARDS_SANDBOX_WORKER=on`. Database còn yêu cầu công tắc ví Sandbox đúng project, chính sách Sandbox có tham chiếu phê duyệt và ngân sách, Tutor trong danh sách cho phép, cùng điều kiện nghiệp vụ. Việc áp migration không thêm cấu hình kích hoạt. Các khoản thực nhận bên ngoài, luồng thuế và chuyển giao đóng góp phụ thuộc vào đối tác, phê duyệt và phương thức đối soát đã xác nhận.
