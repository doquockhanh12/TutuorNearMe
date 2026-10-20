# TutorNearMe — Codex guardrails (không phải prompt giao việc)

**Nghiệp vụ:** prompt người dùng mới nhất → [API Spec Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Source/DB/tests chỉ chứng minh trạng thái triển khai, không đặt luật mới. Mục cố ý để trống không được tự bịa.

## Giới hạn đọc context — áp dụng cho mọi subagent
- Bắt đầu với **file này, prompt hiện tại, git status**. Không mặc định mở README, `codextask.txt` lưu từ phiên cũ, mọi `*.md`, full OpenAPI, reports hay log dài.
- Tìm **tên file/route/hàm** trước; đọc đúng file/**đoạn liên quan**, giới hạn/paginate kết quả. Với IE-Farm search phải giới hạn **`path`/`glob`**; connector có thể bỏ qua `.rgignore`. Không dump/log hoặc quét toàn bộ nội dung repo khi không cần.
- Mỗi worker nhận **mục tiêu + trích đoạn đặc tả cần thiết + file ownership + tests**. Không lặp lại toàn bộ Google Docs hoặc đọc lại kết quả của mọi agent; handoff ngắn gọn.
- Mặc định bỏ qua `.agents/`, `tmp/`, `artifacts/`, `test-results/` và các báo cáo `docs/api/*REPORT*.md`, `*STAGING*.md`. **Ngoại lệ:** cần bằng chứng để điều tra bug/audit; mở đúng tài liệu cần thiết.
- Khi user yêu cầu **audit toàn hệ thống**, phải đọc đầy đủ phạm vi cần thiết và không bỏ sót API; chia module theo agent để giảm đọc trùng. Không hy sinh độ đúng vì giới hạn token. Nếu không đọc được đặc tả, báo thiếu nguồn.

## Hàng rào an toàn
- Giữ mọi thay đổi chưa commit; không reset/clean, ghi đè tác vụ khác hoặc tự commit/push/deploy.
- Bảo vệ auth, ownership/RBAC, RLS, privacy, escrow/ledger, concurrency, transactions và idempotency. Không làm giả test/production PASS.
- Không đổi Production DB/migration/grants/provider tiền thật khi chưa được phép; KYC/CCCD/NFC/face ngoài scope nếu user không giao.
- Multi-agent: **một writer/file**, review và kiểm thử tích hợp; báo DONE/FAIL/BLOCKED đúng bằng chứng.