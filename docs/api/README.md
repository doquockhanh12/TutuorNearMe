# API documentation — navigation only

**Nghiệp vụ:** [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). **Nhiệm vụ:** prompt hiện tại. **Guardrails:** `../../AGENTS.md`. Không tự đọc toàn bộ tài liệu được liệt kê ở đây.

- `apps/api/src`, Prisma schema, SQL migrations và frontend: **hiện trạng implementation**, chỉ đọc file/đoạn liên quan.
- `openapi.json`: generated snapshot lớn; tra **operation cụ thể**, không nạp toàn file vào context; khi cần đối chiếu phải tái tạo từ source.
- `API_CONVENTIONS.md`, `RBAC_MATRIX.md`, `DATABASE_MAPPING.md`: chỉ xem khi nghiệp vụ có liên quan đến transport, quyền, schema.
- `DECISIONS_PENDING.md`: chỉ đọc nếu đặc tả thực sự chưa quyết định một dependency.
- `*REPORT*.md`, `*STAGING*.md`, `*PHASE*.md`, `*REMEDIATION*.md`: bằng chứng cũ, không phải task hoặc chính sách; mở đúng báo cáo khi điều tra.
- Việc không còn các danh mục API Markdown cũ **không có nghĩa endpoint đã mất**: lấy source/OpenAPI/tests làm nguồn thực tế.

Bảo vệ dữ liệu và không tự nhận đã kiểm thử/production từ tài liệu lịch sử.
