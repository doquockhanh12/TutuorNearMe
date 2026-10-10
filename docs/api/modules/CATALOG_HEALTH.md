# Catalog Health — API specification

> Ưu tiên: **P1** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Ba Catalog GET và ba system GET đã tồn tại. Hiện Global Auth Guard khiến tất cả đang yêu cầu access JWT trừ khi thêm `@Public`; policy công khai catalogue/health vẫn cần quyết định.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [CAT-01](#cat-01) | `GET /api/catalog/disciplines` | Có trong source |
| [CAT-02](#cat-02) | `GET /api/catalog/education-levels` | Có trong source |
| [CAT-03](#cat-03) | `GET /api/catalog/skill-levels` | Có trong source |
| [SYS-01](#sys-01) | `GET /api/health` | Có trong source |
| [SYS-02](#sys-02) | `GET /api/health/db` | Có trong source |
| [SYS-03](#sys-03) | `GET /api` | Có trong source |

## Chi tiết từng API

<a id="cat-01"></a>
### CAT-01 — `GET /api/catalog/disciplines`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/catalog/catalog.controller.ts#getDisciplines; catalog.service.ts#getDisciplines`  
**Mục đích:** Trả danh sách lĩnh vực/môn học đang hoạt động để sử dụng trong tìm kiếm và hồ sơ.  
**Đối tượng/quyền:** Hiện tại private do global guard; chưa có role restriction riêng.  
**Đầu vào:** Không nhận body/query trong code hiện tại.  
**Đầu ra:** HTTP 200 array `[{ id, name, slug, level_scheme, supports_age_filter }]`, sắp `sort_order ASC`, `name ASC`.  
**Lỗi dự kiến/đã xử lý:** 401/403 từ AuthGuard, 429, 500 khi DB lỗi.  
**Bảo mật/quy tắc:** Chỉ `is_active=true`; dữ liệu đọc chỉ là các field được select.  

- [x] Prisma `disciplines.findMany` và định dạng fields đã có.
- [ ] Quyết định catalog này nên `@Public()` cho trang đăng ký không.
- [ ] Test empty list, sort order, DB connection, role/no-auth.

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="cat-02"></a>
### CAT-02 — `GET /api/catalog/education-levels`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/catalog/catalog.controller.ts#getEducationLevels; catalog.service.ts#getEducationLevels`  
**Mục đích:** Trả danh mục cấp học để chọn khi tìm gia sư/khai báo hồ sơ.  
**Đối tượng/quyền:** Hiện tại private do global guard.  
**Đầu vào:** Không có query/body.  
**Đầu ra:** HTTP 200 array `[{ id, parent_id, code, name, sort_order, is_selectable }]` theo `sort_order ASC`.  
**Lỗi dự kiến/đã xử lý:** 401/403, 429, 500 DB.  
**Bảo mật/quy tắc:** Chỉ `is_active=true`; `is_selectable` giúp frontend khóa nhóm cha không thể chọn.  

- [x] Prisma `education_levels.findMany` đã có.
- [ ] Duyệt quyền truy cập công khai hay private.
- [ ] Test phân cấp parent_id, duplicate code và thứ tự kết quả.

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="cat-03"></a>
### CAT-03 — `GET /api/catalog/skill-levels`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/catalog/catalog.controller.ts#getSkillLevels; catalog.service.ts#getSkillLevels`  
**Mục đích:** Trả danh mục mức kỹ năng/kiến thức.  
**Đối tượng/quyền:** Hiện tại private do global guard.  
**Đầu vào:** Không có query/body.  
**Đầu ra:** HTTP 200 array `[{ id, code, name, sort_order }]`, `sort_order ASC`.  
**Lỗi dự kiến/đã xử lý:** 401/403, 429, 500 DB.  
**Bảo mật/quy tắc:** Chỉ `is_active=true`.  

- [x] Prisma `skill_levels.findMany` đã có.
- [ ] Duyệt trạng thái Public/private.
- [ ] Test danh sách rỗng, sorting và response shape.

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="sys-01"></a>
### SYS-01 — `GET /api/health`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/health/health.controller.ts#check`  
**Mục đích:** Liveness/health cơ bản cho backend.  
**Đối tượng/quyền:** Hiện tại private do global guard; có thể gây bất tiện cho monitor/load balancer.  
**Đầu vào:** Không body.  
**Đầu ra:** HTTP 200 `{ "status": "ok", "service": "tutornearme-api", "timestamp": "ISO-8601" }`.  
**Lỗi dự kiến/đã xử lý:** 401 nếu không cookie, 429.  
**Bảo mật/quy tắc:** Không chứa thông tin DB; cân nhắc @Public cho liveness và giữ rate limit.  

- [x] Route trả timestamp và status đã có.
- [ ] Quyết định public health cho monitor.
- [ ] Kiểm tra monitoring kịch bản không có auth.

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="sys-02"></a>
### SYS-02 — `GET /api/health/db`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/health/health.controller.ts#checkDatabase`  
**Mục đích:** Readiness/kiểm tra kết nối PostgreSQL bằng `SELECT 1`.  
**Đối tượng/quyền:** Hiện tại private do global guard; nên cân nhắc chỉ nội bộ/vận hành.  
**Đầu vào:** Không body.  
**Đầu ra:** HTTP 200 `{ "status": "ok", "database": "connected", "timestamp": "ISO-8601" }` khi query thành công.  
**Lỗi dự kiến/đã xử lý:** 401/403, 429, 500 khi Prisma/DB lỗi.  
**Bảo mật/quy tắc:** Không tiết lộ connection string; không mở public tùy tiện.  

- [x] `$queryRaw` SELECT 1 đã có.
- [ ] Xác định policy readiness theo hạ tầng (internal/private).
- [ ] Test DB unavailable và readiness response mapping.

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="sys-03"></a>
### SYS-03 — `GET /api`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/app.controller.ts#getHello; src/app.service.ts`  
**Mục đích:** Starter endpoint mặc định của NestJS.  
**Đối tượng/quyền:** Hiện tại private do global guard.  
**Đầu vào:** Không có.  
**Đầu ra:** HTTP 200 chuỗi trả bởi `AppService.getHello()` (nội dung không cần làm public contract).  
**Lỗi dự kiến/đã xử lý:** 401 nếu không login; 429.  
**Bảo mật/quy tắc:** Không cần cho nghiệp vụ TutorNearMe.  

- [x] Root route đã khai báo.
- [ ] Quyết định xóa starter route, thay bằng info endpoint hay giữ để debug.
- [ ] Nếu giữ thì test không lộ thông tin nhạy cảm.

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---
