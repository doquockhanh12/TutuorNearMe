# RBAC / resource ownership — quyết định + dự thảo ma trận quyền

## Role & thực thể

- [x] Role hiện có trong code: `learner`, `tutor`, `admin`.
- [x] **Phụ huynh = Learner**; không có role parent.
- [x] `@Roles` là mức kiểm tra vai trò; mỗi service phải áp dụng **object-level auth** theo `request.auth.userId` và liên kết DB.
- [ ] Permissions chi tiết của admin (identity-review, finance, catalog, moderation, audit) là policy **đề xuất**, cần chốt trước khi code; role `admin` hiện chưa có granular permission schema trong source Controller.

| Tài nguyên / Hành động | Public | Learner | Tutor | Admin | Quy tắc sở hữu |
|---|---|---|---|---|---|
| Catalog/Health | Quyết định | Quyết định | Quyết định | Có | Chỉ public data allowlist |
| Login/register | Có + CSRF | Có | Có | Không register public | Server gán role |
| CCCD của tutor | Không | Không | Chỉ self | Identity reviewer | Private object key, field masking |
| Hồ sơ gia sư public | Có nếu duyệt | Có | Có | Có | Không lộ PII/CCCD |
| Sửa hồ sơ/giá niêm yết | Không | Không | Self | Policy riêng | Không hồi tố request/lesson |
| Lịch rảnh | Public projection | Xem slot công khai | Sửa slot của mình | Read theo quyền | Không xem private booking PII |
| Tạo request | Không | Self | Không | Không mặc định | Request learner_id từ auth |
| Đọc request | Không | Self | Assigned tutor | Đúng quyền | Lookup luôn scope participant |
| Accept/reject request | Không | Không | Tutor của request | Policy riêng | Trạng thái pending + atomic |
| Lesson / notes | Không | Participant (read) | Participant (write permission) | Theo quyền | IDOR test |
| Review lesson | Không | Participant sau completed | Không | Moderation | Unique reviewer/lesson |
| Wallet/ledger | Không | Self | Self | Finance permission | Số dư authoritative |
| Chat | Không | Participant | Participant | Support theo quyền | Conversation participant |
| Appeals | Không | Self, kể cả bị hạn chế theo policy | Self | Case reviewer | Evidence visibility scoped |
| Admin status/catalog/audit | Không | Không | Không | Role+permission cụ thể | Privileged audit |

## Checklist trước khi implement một endpoint

- [ ] Không nhận role/userId từ URL/body làm authority.
- [ ] ID không tồn tại vs không có quyền: chính sách 403/404 đồng nhất, tránh lộ tồn tại.
- [ ] Query lọc ownership trước `findMany`, tránh fetch-all rồi filter frontend.
- [ ] Admin action ghi audit actor/target/old/new + reason, có quy tắc chống self-escalation.
- [ ] Test learner A đọc B, tutor A sửa B, impersonation, role mismatch, inactive/suspended accounts.
- [ ] Suspended learner/tutor vẫn được appeal chỉ qua flow hạn chế được phê duyệt, không tạo bypass AuthGuard tùy tiện.
