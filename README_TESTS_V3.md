# TutorNearMe V3.0 — bổ sung bộ kiểm thử local (KHÔNG bao gồm migration)

Bộ này tạo dựa trên 4 migration V3 Hardened RC1 của dự án. **Không tự động sửa source, không deploy, không nối vào Supabase cloud.**

## Thư mục đích

Sao chép nguyên thư mục `supabase/tests/` vào `D:\IE106_tutor_near_me\supabase\tests\`.

Thư mục `supabase/verification/database_v3_verify.sql` và 4 migration V3 **đã có trong project**, không cần chép lại.

```text
supabase/
  migrations/                       [ĐÃ CÓ]
  verification/database_v3_verify.sql [ĐÃ CÓ]
  tests/
    test_v3_sql_contracts.py         [66 kiểm thử tĩnh đã sửa đường dẫn]
    sql/
      01_regression_smoke.sql         [trigger/index, JSON PII]
      02_identity_address_negative.sql [DOB, email, phone, address]
      03_scheduling_negative.sql      [duration, overlap, source, accepting]
      04_finance_negative.sql         [zero-entry, unbalanced, immutable ledger]
      05_security_permissions.sql     [RLS, grants, PII]
      06_class_application_workflow.sql [multi-session class; partial/full accept]
      07_provider_events.sql          [signature flag, event replay, immutability]
    scripts/
      run_local_v3.ps1               [runner PowerShell + rollback tests]
      test_v3_concurrency.py         [2 processes concurrently, schedule & ledger]
      local_backup_check.ps1         [pg_dump + archive listing, NOT restore test]
```

## Yêu cầu

- Windows PowerShell, Docker Desktop, local Supabase PostgreSQL healthy (`npx supabase db start`).
- Thực thi tại workspace có **V1 → V3 Hardened RC1 đã áp dụng**.
- `python`/`py` để chạy pytest và concurrency; pytest chỉ dùng cho static test.
- Script PowerShell dùng `docker cp`/`docker exec`, **không dùng `--linked`, cloud URL, hay credentials của cloud**.
- **Chỉ chạy trên Supabase Local dùng cho test, không phải nơi chứa dữ liệu người thật**.

### A. Verification + negative / rollback SQL (bước nên chạy ngay)

PowerShell tại root project:

```powershell
.\supabase\tests\scripts\run_local_v3.ps1
```

Script chạy `database_v3_verify.sql` từ project và 7 file SQL. Các SQL được bọc `BEGIN ... ROLLBACK`, nên không để lại synthetic users hay ledger transactions nếu thành công. **Nếu một bài thất bại, runner dừng tại file đó** và trả lỗi gốc của PostgreSQL.

### B. Concurrency thật — chạy hai client psql đồng thời

```powershell
.\supabase\tests\scripts\run_local_v3.ps1 -RunConcurrency -Iterations 10
```

Để kiểm tra stress thử 100 lần:

```powershell
py .\supabase\tests\scripts\test_v3_concurrency.py --container supabase_db_IE106_tutor_near_me --confirm-local --iterations 100 --case all
```

Phép đo gồm: 2 learner cạnh tranh cùng tutor slot → chỉ 1 confirmed, nguyên slot bị invalidated; 2 ledger `payout_hold` độc lập cùng trừ tiền → chỉ 1 posted, số dư user_available không âm.

**CẢNH BÁO:** Vì cần nhiều transaction độc lập nhìn thấy cùng dữ liệu, công cụ concurrency `COMMIT` dữ liệu giả (`example.invalid`) vào database **local**. Nó không thanh toán thật. Kết thúc nếu muốn xóa sạch dữ liệu test: `npx supabase db reset --local` (xóa toàn bộ database local!).

Đây là test tầng `ledger` cho số dư, **không phải test payout end-to-end**: nó không đưa ra kết luận rằng payout provider hoặc `payout_requests` đã đúng.

### C. Static test (đã được ChatGPT chạy 66/66; chạy lại nếu đổi migration)

```powershell
py -m pytest -q .\supabase\tests\test_v3_sql_contracts.py
```

### D. Snapshot backup thử nghiệm

```powershell
.\supabase\tests\scripts\local_backup_check.ps1
```

Kiểm tra tạo và liệt kê nội dung backup archive thành công **KHÔNG chứng minh đã restore được**. Phải có bài tập restore vào database sạch riêng trước khi coi là production-ready.

## Kết quả cần lưu

- Log PowerShell (pass/fail + stacktrace), checksum dump, số phiên concurrency và outcome.
- Mọi `FAIL` ở **một trong các suite này phải được phân loại và sửa**, không bỏ qua chỉ vì 66 test tĩnh pass.
- SQL test báo FAIL nghĩa là có thể có bug trong fixture/test *hoặc* migration. Không kết luận lỗi migration trước khi xem thông báo cụ thể.

## Những mảng chưa tự động hóa trong gói này

- Chuyển đổi V2 có dữ liệu thật sang V3 (V3 có preflight từ chối case nguy hiểm), rollback/restore vào DB sạch và PITR.
- KYC file/storage/OTP, encryption key rotation, audit giá trị trong text tự do.
- HTTP NestJS authorization/IDOR, rate-limit, roles, payment webhook signature cryptography.
- Provider sandbox funding/refund/payout, reconciliation, real dispute/chargeback, payment state machine end-to-end.
- Payout request, bank cooldown, verified KYC, escrow allocations toàn luồng.
- Concurrency stress với đủ các lớp/tutor/hủy-sửa lịch, crash recovery.

Những mục trên vẫn bắt buộc trước khi chốt **Database Level 2 / có tiền thật**; không nên diễn giải sự tồn tại của thư mục test thành chứng nhận production.
