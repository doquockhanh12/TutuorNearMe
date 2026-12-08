# S2 · Khóa bổ sung ca E04 và API-226

Run `s2-e04-expanded-baseline-9fa45ac-20261208` dùng bản dựng Website API `9fa45ac` và bản API `084a38e` đã ghi SHA-256. Chromium 1440×900 chạy cùng Nest, GoTrue và PostgreSQL cô lập. Fixture giữ mỗi vai trò trong một browser context. Tin tổng hợp có một lịch thứ Ba lúc 16:00 Việt Nam, 45 phút và 180.000 VND mỗi buổi. Hạn chế của Tutor C có hiệu lực từ 07/12/2026. [Bản dựng](build.json) · [Log baseline](expanded-baseline.txt)

| Ca | Kết quả baseline |
|---|---|
| `TE-E04-03` | FAIL đúng điểm cần sửa. Learner mở modal ứng viên và xác nhận giữ học phí, Tutor rút đơn qua Website, Learner bấm chọn từ modal đã mở và nhận `409`. Giao diện hiện thông báo chung nên chưa giải thích đơn hết hiệu lực. |
| `T-API-226-WEB-SYNC` | PASS. Modal chưa có cảnh báo khi mở. Phản hồi DTO `400` từ fixture hiện tiếng Việt, sau khi mở lại thì báo cáo đúng revision qua Nest. Tin bị ẩn sau báo cáo thứ hai và tải lại trả trạng thái đúng. |
| `T-API-226-MUTATION`, `-AUTH-CSRF`, `-DTO-400`, `-SCOPE-OWN`, `-RACE-STATE` | PASS. Khách, thiếu CSRF, chủ tin tự báo, payload sai và revision sai đều bị từ chối. Hai lần gửi song song một mã ghi một báo cáo, actor khác có thể đưa tin sang ẩn, replay có biên nhận cũ và ledger giữ nguyên. |
