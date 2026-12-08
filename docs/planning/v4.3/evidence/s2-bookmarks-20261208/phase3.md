# S2 · Nghiệm thu bookmark trên desktop

Run `s2-bookmarks-acceptance-bb80502-20261208` đạt 2/2 Playwright trên cặp artifact `8212ac1`, khớp source của `bb80502`. Chromium 1440×900 gọi Nest, GoTrue và PostgreSQL cô lập. [Bản dựng](../s2-selection-20261208/build.json) · [Log theo ca và bước](acceptance.txt)

| Ca bắt buộc | Đối chiếu |
|---|---|
| `T-API-010`, `011`, `300`, `301` · `MUTATION`, `AUTH-CSRF`, `DTO-400`, `SCOPE-OWN`, `RACE-STATE` | Route thật trả `204` khi lưu và bỏ lưu đúng. Thiếu phiên trả `401`, sai vai trò hoặc thiếu CSRF trả `403`. UUID, body hoặc query sai trả `400`. Ngữ cảnh phiên sai trả `409` theo đính chính Auth. Hai lần PUT song song tạo một dòng, DELETE lặp giữ kết quả và mỗi tài khoản chỉ đổi được dòng của mình. Ledger giữ nguyên. |
| `T-API-145` · `CONTRACT`, `AUTH-RBAC`, `QUERY-EDGE` | Danh sách riêng tư trả `200` và `private, no-store`. Kiểm `page`, `limit`, `order`, `from`, `to` và `tutorIds`, gồm hai trang và khoảng thời gian sai. B không đọc được bookmark của A. |
| `T-API-010`, `011`, `300`, `301` · `WEB-SYNC` và `T-API-145-WEB-LIVE` | Tìm kiếm, hồ sơ, Offering khác cùng Tutor và dashboard giữ đúng trạng thái qua tải lại. Nhận một PUT và một DELETE đúng `offeringId`. Có GET bookmark Offering. Không có GET, PUT hoặc DELETE tới `/api/users/me/saved-tutors`. [Đính chính V4.3](../../bookmark-errata.md) |

Hồi quy trên cùng bản dựng đạt 39/39 ca API và 14/14 ca Website. [Pha 2](phase2.md) · [Đính chính phạm vi phiên](../../auth-context-errata.md)
