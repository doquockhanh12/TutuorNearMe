# Nghiệm thu S0 · V4.2

Chạy trên loopback với dữ liệu tổng hợp. Hai migration eKYC theo lịch sử một tài khoản Staging được đánh dấu ngoài profile S0.
Schema cho phép một SuperAdmin tại một thời điểm. Reset/seed xác nhận hai định danh SuperAdmin theo lượt trong transaction rollback và giữ index nguyên vẹn.
Clock chạy API/worker/browser trên PGlite PostgreSQL 17.5, đối chiếu cùng instant ở ba mốc. Hai lượt reset/seed dùng PostgreSQL native 17.12.
Browser dùng fixture cho phiên, 429 và thông báo. Readiness chạy AppModule và Prisma thật qua PostgreSQL wire với Vite proxy.

[Kết quả theo ID](s0-validated-tests.json) · [Bản build và SHA-256](candidate.json) · [Reset/seed](reset-seed-proof.json) · [Browser](web-final.txt) · [Backend](api-regressions.txt)

# S0/SDD-1

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Chuyển API, ca luồng, E2E và cross-cutting của lát thành test thực thi. Với phần còn thiếu, lưu RED đúng kỳ vọng; hành vi đã có được ghi GREEN với run ID. Khóa file test đã duyệt bằng SHA-256 trước khi chuyển Pha 2. File chạy đúng checkout; mỗi ca có ID, seed, oracle và baseline; verify-sdd-lock chạy sau khi QA cập nhật lock. Nếu đặc tả đổi, duyệt bộ test và khóa lại trước khi sửa tiếp.

Ca S0 có ID, nội dung, fixture và oracle; bằng chứng RED trước sửa được lưu ở lượt S0 cũ. Kiểm khóa đọc lại thành công.

- SDD-LOCK — sdd-lock.txt

# S0/SDD-2

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Sửa source và hợp đồng đúng scope đã giao. Giữ file test đã khóa, không bỏ ca hoặc nới assertion; thay đổi hợp đồng cần quay lại Pha 1 với QA. Ca áp dụng đạt, không loại ca để qua gate. verify-sdd-lock xác nhận checksum đúng bản đã duyệt.

Các ca nghiệp vụ S0 theo chính xác ID trong checklist đạt; source V1 duy trì quyền và cô lập provider.

- SDD-LOCK — sdd-lock.txt
- T-API-012-OK — readiness-proxy.log
- T-API-012-DB-FAIL — readiness-proxy.log
- T-API-078-WEB-0CALL — web-final.txt
- T-API-078-BOUNDARY — api-regressions.json
- T-API-079-WEB-0CALL — web-final.txt
- T-API-079-BOUNDARY — api-regressions.json
- T-API-080-OK — readiness-proxy.log
- T-API-080-DB-FAIL — readiness-proxy.log
- T-API-081-OK — readiness-proxy.log
- T-API-081-DB-FAIL — readiness-proxy.log
- T-API-227-WEB-0CALL — web-final.txt
- T-API-227-BOUNDARY — api-regressions.json
- T-API-228-WEB-0CALL — web-final.txt
- T-API-228-BOUNDARY — api-regressions.json
- T-API-229-WEB-0CALL — web-final.txt
- T-API-229-BOUNDARY — api-regressions.json
- T-API-230-WEB-0CALL — web-final.txt
- T-API-230-BOUNDARY — api-regressions.json
- T-API-231-WEB-0CALL — web-final.txt
- T-API-231-BOUNDARY — api-regressions.json
- T-API-232-WEB-0CALL — web-final.txt
- T-API-232-BOUNDARY — api-regressions.json
- T-API-233-WEB-0CALL — web-final.txt
- T-API-233-BOUNDARY — api-regressions.json
- TF-OPS-01 — readiness-proxy.log, api-regressions.json
- TF-OPS-02 — web-final.txt, readiness-proxy.log
- TF-OPS-03 — readiness-proxy.log
- TF-OPS-04 — web-final.txt, readiness-proxy.log
- TF-OPS-05 — reset-seed-proof.json, worker-clock.log, readiness-proxy.log
- TF-DEFER-01 — web-final.txt
- TF-DEFER-02 — api-regressions.json
- TF-DEFER-03 — web-final.txt
- TF-DEFER-04 — web-final.txt

# S0/SDD-3

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Chạy `node docs/planning/v4/sdd-gates/verify-sdd-lock.mjs` (đối chiếu SHA-256 + `git diff` nếu đã commit + cấm `.skip`/`.only`), chạy cổng C-13/C-14/C-15 và các ca Behavioral Test + Regression của các Slice trước. 0 sửa đổi trái phép file test khóa, 0 fallback Demo, 100% Slice trước giữ xanh mới ký đóng Slice.

Chạy lại khóa SDD, ca hợp đồng, transport, nhóm trình duyệt và các hồi quy LGC/DF áp dụng.

- SDD-LOCK — sdd-lock.txt
- TF-OPS-01 — readiness-proxy.log, api-regressions.json
- TF-OPS-02 — web-final.txt, readiness-proxy.log
- TF-OPS-03 — readiness-proxy.log
- TF-OPS-04 — web-final.txt, readiness-proxy.log
- TF-OPS-05 — reset-seed-proof.json, worker-clock.log, readiness-proxy.log
- TF-DEFER-01 — web-final.txt
- TF-DEFER-02 — api-regressions.json
- TF-DEFER-03 — web-final.txt
- TF-DEFER-04 — web-final.txt
- CC-429-05 — web-final.txt
- CC-SEC-03 — api-regressions.json
- CC-SEC-06 — web-final.txt, api-regressions.json

# S0/C-01

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Khóa SHA nhánh tích hợp duy nhất (rebuildallsrouce) + revision Google Docs đặc tả; xác nhận quy tắc AGENTS.md (KYC/CCCD/NFC ngoài phạm vi Web, không đụng Prod DB/tiền thật).

Đã ghim HEAD, fingerprint working tree, artifact API/Web và 13 nguồn V4.2. Hash của 10 file baseline được xác nhận.

- V4-ARTIFACTS — artifacts.txt
- S0-CONTRACT — contract-baseline.tap.txt
- SDD-LOCK — sdd-lock.txt

# S0/C-02

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Xuất OpenAPI đủ endpoint đang mount và khớp danh mục API V4; giữ nhãn loại trừ theo phạm vi.

298 operation khớp metadata AppModule, schema phản hồi và 266/266 Web Core; ba tuyến legacy vắng mặt.

- S0-CONTRACT — contract-baseline.tap.txt

# S0/C-03

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Mọi API đang mount có vai trò, lớp guard thực tế, request/response và mã lỗi được đối chiếu theo route. Route public, CSRF miễn trừ, webhook và Binary/SSE có hợp đồng riêng.

9 tuyến hoãn trả đúng 403 cho actor hợp lệ Core V1. Liveness và readiness giữ quyền, trả 200 hoặc 503 theo kết nối và lọc JSON lỗi.

- T-API-012-OK — readiness-proxy.log
- T-API-012-DB-FAIL — readiness-proxy.log
- T-API-078-WEB-0CALL — web-final.txt
- T-API-078-BOUNDARY — api-regressions.json
- T-API-079-WEB-0CALL — web-final.txt
- T-API-079-BOUNDARY — api-regressions.json
- T-API-080-OK — readiness-proxy.log
- T-API-080-DB-FAIL — readiness-proxy.log
- T-API-081-OK — readiness-proxy.log
- T-API-081-DB-FAIL — readiness-proxy.log
- T-API-227-WEB-0CALL — web-final.txt
- T-API-227-BOUNDARY — api-regressions.json
- T-API-228-WEB-0CALL — web-final.txt
- T-API-228-BOUNDARY — api-regressions.json
- T-API-229-WEB-0CALL — web-final.txt
- T-API-229-BOUNDARY — api-regressions.json
- T-API-230-WEB-0CALL — web-final.txt
- T-API-230-BOUNDARY — api-regressions.json
- T-API-231-WEB-0CALL — web-final.txt
- T-API-231-BOUNDARY — api-regressions.json
- T-API-232-WEB-0CALL — web-final.txt
- T-API-232-BOUNDARY — api-regressions.json
- T-API-233-WEB-0CALL — web-final.txt
- T-API-233-BOUNDARY — api-regressions.json

# S0/C-04

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Mọi API trong danh mục có ca kiểm phù hợp hợp đồng và phạm vi. API ghi/chuyển trạng thái có ca xung đột và chạy lặp khi hợp đồng yêu cầu.

Đã chạy từng ID bắt buộc cho 12 API S0; các tuyến hoãn có ca HTTP cookie/Bearer và bằng chứng zero-call; liveness và readiness có nhánh hoạt động và DB hỏng.

- T-API-012-OK — readiness-proxy.log
- T-API-012-DB-FAIL — readiness-proxy.log
- T-API-078-WEB-0CALL — web-final.txt
- T-API-078-BOUNDARY — api-regressions.json
- T-API-079-WEB-0CALL — web-final.txt
- T-API-079-BOUNDARY — api-regressions.json
- T-API-080-OK — readiness-proxy.log
- T-API-080-DB-FAIL — readiness-proxy.log
- T-API-081-OK — readiness-proxy.log
- T-API-081-DB-FAIL — readiness-proxy.log
- T-API-227-WEB-0CALL — web-final.txt
- T-API-227-BOUNDARY — api-regressions.json
- T-API-228-WEB-0CALL — web-final.txt
- T-API-228-BOUNDARY — api-regressions.json
- T-API-229-WEB-0CALL — web-final.txt
- T-API-229-BOUNDARY — api-regressions.json
- T-API-230-WEB-0CALL — web-final.txt
- T-API-230-BOUNDARY — api-regressions.json
- T-API-231-WEB-0CALL — web-final.txt
- T-API-231-BOUNDARY — api-regressions.json
- T-API-232-WEB-0CALL — web-final.txt
- T-API-232-BOUNDARY — api-regressions.json
- T-API-233-WEB-0CALL — web-final.txt
- T-API-233-BOUNDARY — api-regressions.json

# S0/C-05

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Mỗi tuyến/CTA hiện hành có hành vi và endpoint đúng scope, vai trò, DTO và error state. Danh mục 173 caller là dữ liệu V3 dùng đối chiếu. Chạy quét caller hiện hành và kiểm thao tác bằng Network trace.

Kiểm phương thức/đường dẫn và ma trận Network của Web API mode; /messages đúng vai trò khi tải lạnh và reload.

- WEB-038 — web-final.txt, web-regression.txt

# S0/C-08

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Áp dụng quyết định mới nhất của người dùng, đặc tả Drive, API backend và cuối cùng là UI. Ghi sai khác có bằng chứng và đánh dấu OPEN khi nguồn chưa chốt. Giữ biên Chat V2 và lỗi Admin 404/501.

Giữ Chat V2 đóng theo API §4.3 và V4.2, Admin giữ lỗi 404/501 rõ ràng. Sai khác đã có bằng chứng RED/GREEN.

- V4-ARTIFACTS — artifacts.txt

# S0/C-10

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Mỗi lượt chạy nghiệm thu gắn chặt Git SHA, file DB seed snapshot, clock config và log Playwright/Vitest/Supertest tái lập được.

Lưu fingerprint artifact, log API/browser và fingerprint hai lượt seed; clock có ba mốc tại biên của DB worker.

- S0-CONTRACT — contract-baseline.tap.txt
- TF-OPS-05 — reset-seed-proof.json, worker-clock.log, readiness-proxy.log

# S0/C-13

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Cặp METHOD + PATH ở lớp API Web khớp OpenAPI. Registry phản ánh phạm vi tích hợp và ranh giới hoãn/410; kiểm đủ 266 API Web Core trong OpenAPI, kể cả API backend trung gian không có CTA riêng.

266/266 API Web Core, method/path và registry đạt, 0 route legacy.

- S0-CONTRACT — contract-baseline.tap.txt

# S0/C-14

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Đạt phần transport S0. Kiểm trình duyệt TE-E10-03 tại S6.

Lớp transport API-mode không rơi sang Demo. Nhánh E10-03 của S6 giữ đúng lịch chạy.

- S0-CONTRACT — contract-baseline.tap.txt

# S0/API-012

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [L1+Provider] Chỉ chạy nội bộ / server-to-server; xác thực chữ ký HMAC/Guard hoặc health readiness; 0 rò rỉ connection string/secret; replay webhook idempotent 100%.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-012-OK — readiness-proxy.log
- T-API-012-DB-FAIL — readiness-proxy.log

# S0/API-078

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-078-WEB-0CALL — web-final.txt
- T-API-078-BOUNDARY — api-regressions.json

# S0/API-079

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-079-WEB-0CALL — web-final.txt
- T-API-079-BOUNDARY — api-regressions.json

# S0/API-080

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [L1+Provider] Chỉ chạy nội bộ / server-to-server; xác thực chữ ký HMAC/Guard hoặc health readiness; 0 rò rỉ connection string/secret; replay webhook idempotent 100%.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-080-OK — readiness-proxy.log
- T-API-080-DB-FAIL — readiness-proxy.log

# S0/API-081

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [L1+Provider] Chỉ chạy nội bộ / server-to-server; xác thực chữ ký HMAC/Guard hoặc health readiness; 0 rò rỉ connection string/secret; replay webhook idempotent 100%.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-081-OK — readiness-proxy.log
- T-API-081-DB-FAIL — readiness-proxy.log

# S0/API-227

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-227-WEB-0CALL — web-final.txt
- T-API-227-BOUNDARY — api-regressions.json

# S0/API-228

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-228-WEB-0CALL — web-final.txt
- T-API-228-BOUNDARY — api-regressions.json

# S0/API-229

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-229-WEB-0CALL — web-final.txt
- T-API-229-BOUNDARY — api-regressions.json

# S0/API-230

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-230-WEB-0CALL — web-final.txt
- T-API-230-BOUNDARY — api-regressions.json

# S0/API-231

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-231-WEB-0CALL — web-final.txt
- T-API-231-BOUNDARY — api-regressions.json

# S0/API-232

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-232-WEB-0CALL — web-final.txt
- T-API-232-BOUNDARY — api-regressions.json

# S0/API-233

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: [V1 Boundary] 0 request phát sinh từ mọi màn Web V1 (kể cả thông báo/link cũ); truy cập /messages redirect đúng role; gọi trực tiếp từ ngoài bị chặn theo ranh giới DEFER.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- T-API-233-WEB-0CALL — web-final.txt
- T-API-233-BOUNDARY — api-regressions.json

# S0/FLOW-OPS

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: 3/3 API OPS pass L1+L2; openapi.json export thành công; DB reset <10s; 0 lộ secret hoặc fallback Demo. TF-OPS-01 — Health trả 200 kèm status UP không lộ DATABASE_URL/secret; openapi.json khớp 100% controller đang mount; Vite proxy /api thông suốt không lỗi CORS. TF-OPS-02 — /api/health/db trả mã lỗi degraded/503 chuẩn JSON không rò stacktrace hay connection string; Web hiển thị trạng thái bảo trì sạch, KHÔNG tự chuyển sang Demo data. TF-OPS-03 — Không rò rỉ connection pool, response nhất quán sau khi ready; không treo request ở Vite/Nest. TF-OPS-04 — Mọi response lỗi đều có requestId hợp lệ; trang lỗi hiển thị tiếng Việt sạch chuẩn LGC-06 không lộ nội bộ. TF-OPS-05 — Cùng fingerprint dữ liệu và mốc thời gian. Health phản ánh DB test sẵn sàng hoặc lỗi phụ thuộc đúng hợp đồng. Có log cấu hình đã che bí mật.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- TF-OPS-01 — readiness-proxy.log, api-regressions.json
- TF-OPS-02 — web-final.txt, readiness-proxy.log
- TF-OPS-03 — readiness-proxy.log
- TF-OPS-04 — web-final.txt, readiness-proxy.log
- TF-OPS-05 — reset-seed-proof.json, worker-clock.log, readiness-proxy.log

# S0/FLOW-DEFER

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: 9/9 API DEFER có 0 request phát sinh từ UI V1; 100% route /messages redirect đúng 4 role. TF-DEFER-01 — /messages chuyển hướng an toàn về dashboard đúng role (MessagesDisabledRedirect trong App.jsx); 0 request tới /api/conversations* hay /api/commercial-offers* trong V1. TF-DEFER-02 — Backend giữ nguyên ranh giới khóa V1 (403/410/FeatureDisabled theo contract); không tạo được tin nhắn hay commercial offer ngoài luồng chính. TF-DEFER-03 — Redirect luôn trỏ đúng dashboard role hiện hành sau chuyển đổi, không vòng lặp vô hạn hay flash màn hình trắng. TF-DEFER-04 — 0 nút CTA chết dẫn tới chat V2; 0 lời gọi ẩn /api/conversations trong API mode (rà lại LiveDomainContext.jsx:130).

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- TF-DEFER-01 — web-final.txt
- TF-DEFER-02 — api-regressions.json
- TF-DEFER-03 — web-final.txt
- TF-DEFER-04 — web-final.txt

# S0/CC-429-05

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: client.js không tự retry ngầm vô hạn (0 loop retry storm); UI hiện thông báo tiếng Việt thân thiện, không rơi về canonicalDemoData.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- CC-429-05 — web-final.txt

# S0/CC-SEC-03

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: ValidationPipe từ chối HTTP 400 trường lạ; ParseUUIDPipe từ chối HTTP 400 UUID sai định dạng trước khi chạm Prisma.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- CC-SEC-03 — api-regressions.json

# S0/CC-SEC-06

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Chỉ chứa `{statusCode, error, code, message, requestId}`; 0 stacktrace/POSTGRES URL/secret; 0 lộ spec ID (`API x.y`) hoặc raw schema field (`schoolId`) đạt chuẩn AGENTS.md.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- CC-SEC-06 — web-final.txt, api-regressions.json

# S0/WEB-038

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Route /messages load trong VITE_DATA_MODE=API không console/pageerror; đúng RBAC role [Theo phiên]; pass F5 reload, responsive 1440/390, DF-01..06 & LGC-06.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- WEB-038 — web-final.txt, web-regression.txt

# S0/BASE-01

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Không có tính năng trong phạm vi thiếu owner/test. Route redirect, chức năng hoãn, hợp đồng OPEN và provider có trạng thái riêng.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- BASE-01 — contract-baseline.tap.txt

# S0/BASE-02

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Cùng bản dữ liệu, cùng checksum/timestamp cấu hình và kết quả so sánh. Tách log test đôi và staging.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- BASE-02 — reset-seed-proof.json

# S0/BASE-03

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Mỗi endpoint phục vụ frontend có ít nhất một case đúng, một case biên hoặc từ chối phù hợp. Mục thiếu API được ghi BLOCKED theo work item.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- BASE-03 — contract-baseline.tap.txt, api-regressions.json

# S0/BASE-04

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Bộ kết quả chuẩn có SHA, môi trường và kết quả thực tế. Defect đã có được gắn mã và tiêu chí xử lý trước phát hành.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- BASE-04 — web-final.txt

# S0/CORE-06

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Không mở UI chat hoặc gọi API chat từ client. Điều hướng fallback an toàn, notification và nghiệp vụ có cấu trúc hoạt động.

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- CORE-06 — web-final.txt

# S0/DV-31

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Link cũ có fallback. Link hồ sơ vẫn hoạt động. Không phát request chat

Đã đối chiếu ca bắt buộc và bằng chứng tương ứng.

- DV-31 — web-final.txt

# S0/E12-READINESS

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: Chốt readiness API/Web, health, reset/seed clock và migration LF. Chạy đủ E12 ở S6.

Đã build API/Web, health qua Vite, chạy migration LF, đối chiếu reset/seed và clock. E12 đầy đủ giao S6.

- S0-CONTRACT — contract-baseline.tap.txt
- TF-OPS-05 — reset-seed-proof.json, worker-clock.log, readiness-proxy.log

# S0

Build: rebuildallsrouce@9447aa9d68f2b3dd675ab1afe2f8237a3461ab47+sha256=7dd242efebf9befcc2c68f3d0a83f6672509e02daa544090005389935e1e43cf

Tiêu chí V4.2: C-02/C-13 so khớp 266/266 Web Core với OpenAPI theo cặp METHOD + path, bỏ route legacy và giữ ranh giới V2. Chạy gate S0, build, health, reset/seed và kiểm soát clock. Kiểm transport C-14 ở S0; trình duyệt chạy ở S6. Chưa đóng E12 toàn bộ ở S0.

Đã kiểm đủ các mục con S0 trên cùng bản build.

