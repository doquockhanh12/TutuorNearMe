# API engineering conventions — guardrails

Nguồn nghiệp vụ: [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). File này chỉ bảo vệ compatibility/bảo mật; không quyết định route nghiệp vụ thay cho prompt người dùng.

- Đối chiếu hiện trạng `apps/api/src`, `docs/api/openapi.json` và frontend client trước khi đổi HTTP contract; route source không chứng minh E2E/production.
- HTTP verbs/status/DTO phù hợp REST hiện có; validate allowlist, reject unknown fields, bounded query/pagination, deterministic sorting; lưu UTC và hiển thị đúng múi giờ.
- Actor/role/ownership từ session xác thực; không nhận userId, status, amount, verified/admin flag do client tự cấp. Chống IDOR; role guard phải kèm object ownership.
- Cookie writes cần Origin/CSRF phù hợp; webhook phải kiểm ký; session/token không đưa vào log. Ảnh/bằng chứng trong private storage với quyền truy cập hẹp; signed links ngắn hạn.
- Lịch và tài chính: database constraint, transaction/locks/version recheck, idempotency receipts, handling race/retry. Tiền nguyên đơn vị minor/decimal string; không dùng JS floating point.
- Không phá các response consumers đang dùng chỉ để 'chuẩn hóa'. Cập nhật OpenAPI theo implementation thực và chạy unit/HTTP/DB/auth/performance theo rủi ro.
- Không tự chọn provider, migration Production, nới RLS/grant để pass test. PASS source, PASS staging và production readiness là các mức khác nhau.
