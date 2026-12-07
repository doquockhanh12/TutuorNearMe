# TutorNearMe vNext — Kế hoạch Tích hợp Frontend & Backend Thống nhất + Bộ Kiểm thử V4

> **Git Baseline:** `rebuildallsrouce` @ `9447aa9` · **Single Source of Truth:** [integration-manifest.json](file:///d:/TutuorNearMe/docs/planning/v4/integration-manifest.json) · **Bộ Test Excel V4:** [TutorNearMe_vNext_Testcase_Web_V4.xlsx](file:///d:/TutuorNearMe/docs/planning/v4/TutorNearMe_vNext_Testcase_Web_V4.xlsx) · **Bản Word V4:** [TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx](file:///d:/TutuorNearMe/docs/planning/v4/TutorNearMe_vNext_Ke_hoach_Tich_hop_Web_V4.docx)

## 1. Mục tiêu tối thượng & Nâng cấp cốt lõi từ V3 → V4

Bản **V4.2** có **306 dòng API** (266 Web Core), **33 luồng**, **12 bộ E2E**, 68 tuyến Website và 173 caller lịch sử. Số ca dưới đây là thiết kế. Hiện có 0/33 file luồng V4 và 0/12 file Live E2E V4. Evidence S0, test hiện có và nghiệm thu phát hành được ghi riêng theo SHA, snapshot, clock và profile.

| Trục nâng cấp | V3 (Cũ) | V4 (Thống nhất & Thực thi) |
|---|---|---|
| **Nguồn sự thật (SSOT)** | 2 file Word + Excel rời rạc, dễ lệch ngay khi code | 1 manifest `integration-manifest.json` sinh tự động cả `.md`, `.docx`, `.xlsx` |
| **Thứ tự triển khai** | Thác nước ngang `G0 → G1..G5 → G6 → G7` | **7 Lát cắt dọc (`S0`–`S6`)**: mỗi lát cắt xong trọn **API + UI + Test API + Test Luồng + E2E thật** |
| **Khóa hợp đồng & Guard** | 252/305 API ghi *"cần đối chiếu"*, 26 API *"cần khóa role"* | Đã quét trực tiếp 55 file controller thực tế + Guard pipeline `AuthAdmission → SupabaseAuth → Csrf → Roles` |
| **Mẫu số OpenAPI & Route** | Chỉ dấu V3 | 266/266 Web Core hiện có trong OpenAPI. 68 path duy nhất và 80 thẻ Route. |
| **Bộ Test API (1372 ca)** | 2,581 ca rập khuôn (rải `RACE/RETRY` lên cả `GET /health`) | Sát bản chất từng API (`L1-Supertest` + `L2-WebAdapter` + `L3-Playwright` + `L4-Security`), gắn với 256 file spec API & 107 file test Web có sẵn |
| **Bộ Test Luồng & E2E** | Baseline V3 | 142 ca luồng, 48 ca E2E, 290/291 ca Legacy áp dụng Website. |
| **Cổng nghiệm thu** | `C-01..C-12` | **15 Cổng `C-01..C-15`** (thêm `C-13 OpenAPI↔Web Zero Drift`, `C-14 Zero-Demo-Fallback`, `C-15 DF-01..06 & LGC-06`) |

---

## 2. Kết quả đối chiếu trực tiếp với Codebase (9447aa9)

| Hạng mục | Khai báo V3 | Thực tế repo `d:\TutuorNearMe` | Hành động chốt trong V4 |
|---|---|---|---|
| **Git Baseline** (`AUD-01`) | Tham chiếu kép rebuildallsrouce 9447aa9 & redesign-vnext c5843c9 | Branch rebuildallsrouce @ 9447aa9 (đã merge redesign-vnext qua 9020887) | Chốt 1 nhánh duy nhất rebuildallsrouce; loại bỏ so sánh kép ở S0. |
| **Backend Endpoints** (`AUD-02`) | 305 API (301 rebuild + 2 redesign + 2 Regula) | 55 file nguồn / 300 decorators thực tế; 300 mục mount, gồm API-306 đọc số dư quỹ; 2 Provisioning chưa mount, 2 khác nhánh và 2 Regula ngoài. | Đối chiếu Guard, quyền và DTO cho 300 API đang mount; API-306 đọc số dư Staging qua phiên nghiệp vụ hợp lệ. |
| **OpenAPI Spec Coverage** (`AUD-03`) | Baseline V3 chưa gộp đủ Web Core. | 298 operation, 266/266 Web Core; 0 thiếu. | Giữ C-02 và C-13 trên cặp METHOD + path và xác nhận không có lại API-214, API-215, API-303. |
| **Web Routes Count** (`AUD-04`) | 68 URL trong sheet UI (55-route ở Legacy Web) | App.jsx có 80 thẻ <Route> tương ứng 68 path duy nhất (12 bản sao nằm trong khối cô lập super_admin); AGENTS.md nhắc baseline 54 | V4 đối chiếu rõ 68 unique paths = 54 màn cốt lõi + error/redirect/alias + 12 bản sao cô lập super_admin. |
| **Frontend API Client & Registry** (`AUD-05`) | 173 caller snapshot V3, 48 dòng từng được gắn cờ. | Registry hiện có 79 cặp mà bộ quét nhận diện. C-13 kiểm caller trong lớp API và các mốc registry cụ thể. | Dùng tab caller như lịch sử; mỗi lát bổ sung evidence từ network trace Web hiện hành, gồm API-306, báo cáo tin, lỗi Admin và ranh giới Chat V2. |
| **Playwright Live API Config** (`AUD-06`) | 12 bộ được đưa vào thiết kế. | Config hiện tham chiếu 1 file, 0 path bị thiếu. 0/12 file Live V4 đã có trên đĩa. | Viết và khóa spec tại Pha 1, kiểm Playwright --list chứng minh ca được thu thập rồi mới chạy và ký S6. |
| **Test Depth vs Boilerplate** (`AUD-07`) | 2,581 API test (rải đều RACE/RETRY lên cả GET health) + E01 trùng lặp TE-E01-02/03 | Repo có sẵn 256 file API spec + 107 file Web test nhưng chưa gắn mã API-xxx | Tinh gọn thành 1372 ca API sát bản chất HTTP + 142 ca Luồng chuyên biệt + 48 ca E2E tách biệt hoàn toàn. |
| **Tuân thủ AGENTS.md** (`AUD-08`) | Giữ Regula/eKYC trong tổng 305 để truy vết | AGENTS.md đưa KYC/CCCD/NFC/Face ra ngoài phạm vi nếu chưa được giao, bảo vệ Prod DB và giữ DF-01..06 & LGC-06. | Tách start và API native khỏi Web. OTP/eKYC dùng fixture phù hợp, PayOS sandbox, C-15 giữ DF-01..06 & LGC-06. |

---

## 3. Kiến trúc "Lớp keo kết dính FE–BE" (Bắt buộc cho hệ thống thông suốt)

1. **Contract Sync (C-02/C-13).** 266/266 Web Core hiện có trong OpenAPI. Giữ export tự động và so method/path khi source đổi; gate này kiểm lớp API hiện hành, cần bổ sung trace trình duyệt theo lát.
2. **Caller và UI.** 48 dòng có cờ thuộc snapshot V3. Đối chiếu từng CTA với caller hiện hành và route backend, bao gồm tab trường ở /admin/subjects. Giữ biên Chat V2 và thông báo lỗi Admin.
3. **Phiên Auth V5, CSRF & Context Pinning (C-07):** Mọi request đi qua [client.js](file:///d:/TutuorNearMe/apps/web/src/api/client.js) đều ghim `X-Account-Id` / `X-Account-Context`, quay vòng CSRF qua `/api/auth/csrf/session`, khóa single-flight `refreshSession`, và vô hiệu hóa tab cũ qua sự kiện `tnm:context-stale`.
4. **Cổng Zero-Demo-Fallback (C-14):** Khi `VITE_DATA_MODE=API` ([mode.js](file:///d:/TutuorNearMe/apps/web/src/api/mode.js)), mọi lỗi mạng/401/403/404/500 tuyệt đối không rơi về `canonicalDemoData` hay `DemoDomainContext`. Khôi phục đủ spec cho [playwright.api.config.js](file:///d:/TutuorNearMe/apps/web/playwright.api.config.js).
5. **Đồng bộ liên màn hình & UI Hygiene (C-15):** Mọi mutation lớp/buổi học/ví/kháng cáo tự invalidate đồng bộ qua `Lớp của tôi ↔ Chi tiết lớp ↔ Thời khóa biểu ↔ Ví ↔ NotificationBell` đạt 100% `DF-01..DF-06`, đồng thời giữ pass `LGC-06` ([legal-compliance-ui.test.js](file:///d:/TutuorNearMe/apps/web/tests/legal-compliance-ui.test.js)).

---

## 4. Lộ trình 7 Lát cắt dọc (Vertical E2E Slices S0–S6)

```mermaid
flowchart LR
  S0["S0: OpenAPI, Harness, Zero-Demo & Defer Guard"] --> S1["S1: Auth V5, Policy, Multi-Role & SSE (E01-E02)"]
  S1 --> S2["S2: Public, Search, Offering, Class & Request (E03-E04)"]
  S2 --> S3["S3: Timetable, 4-Step Attendance, Homework & Rank (E05)"]
  S3 --> S4["S4: Wallet, Ledger, Escrow, PayOS Sandbox & Rewards (E07)"]
  S3 --> S5["S5: Absence, Termination & 24h Dispute/Appeals (E06-E07)"]
  S4 --> S5
  S4 --> S6["S6: Admin Blind 15m, SuperAdmin, File T1-T5, WebQA & Release (E08-E12)"]
  S5 --> S6
```

| Slice | Tên lát cắt | Số API (Core V1) | Luồng | Bộ E2E | Test V4 (API/Luồng/E2E/CC + Legacy) | Tiêu chí đóng lát cắt |
|---|---|---|---|---|---|---|
| **S0** | Khóa hợp đồng, Hạ tầng kiểm thử & Lớp keo FE–BE | 12 (0) | OPS, DEFER | E12 (TE-E12-01, readiness riêng S0) | **36** (24/9/0/3) + 6 Legacy | C-02/C-13 so khớp 266/266 Web Core với OpenAPI theo cặp METHOD + path, bỏ route legacy và giữ ranh giới V2. Chạy gate S0, build, health, reset/seed và kiểm soát clock. Kiểm transport C-14 ở S0; trình duyệt chạy ở S6. Chưa đóng E12 toàn bộ ở S0. |
| **S1** | Auth V5, Onboarding, Policy, Multi-Role & Thông báo SSE | 57 (38) | SESSION, SIGNUP, METHOD, POLICY, IDENTITY, NOTICE | E01, E02 | **256** (221/24/8/3) + 82 Legacy | Khóa Auth V5 theo từng phương thức và vai trò: activate trả reloginRequired, phiên onboarding không truy cập nghiệp vụ; kiểm ngày sinh theo giờ Việt Nam, receipt policy theo account, refresh/CSRF, role switch và SSE. Web chỉ đọc eKYC status; OTP và OAuth chạy fixture/stub. |
| **S2** | Public, Khám phá, Hồ sơ Tutor/Offering, Tin lớp, Ứng tuyển & Yêu cầu học | 79 (79) | PUBLIC, FIND, LEARNER, POST, OFFER, MEDIA, APP, REQUEST | E03 (TE-E03-02), E04 (TE-E04-02,03), Báo cáo và chuyển giao sang S3/S6 | **415** (379/32/3/1) + 71 Legacy | Chốt Public, tìm kiếm, hồ sơ, Offering, media, đăng tin/ứng tuyển và direct request đến trạng thái sẵn sàng ghép. Kiểm quyền, revision và consent bằng API thật; dùng fixture duyệt cho tin thử nghiệm. Ghép BIND và lịch chạy ở S3; hành trình Admin kiểm duyệt nối lại ở S6. |
| **S3** | Lịch chính thức, Ghép lớp Micro-batch, Điểm danh 4 bước, Bài tập & Đánh giá | 34 (34) | CAL, MATCH, ATT, HOME, DONE | E03 (TE-E03-01,03,04), E04 (TE-E04-01), E05 (4/4) | **211** (179/23/8/1) + 45 Legacy | Xếp lịch nguyên tử theo micro-batch, giữ tiền trước BIND, không trùng lịch; điểm danh theo hình thức học, khóa phiên bản bài nộp và xác nhận buổi theo deadline gốc. Chứng minh tiền vẫn HOLD sau xác nhận buổi. Chạy E03 đầy đủ, phần ghép lớp E04 và DF áp dụng tại S3; điểm sao sau quyết toán và DF-04 chạy tích hợp ở S4–S6. |
| **S4** | Ví, Sổ cái Ledger, Escrow, Nạp Sandbox/PayOS, Rút tiền & Tutor Rewards | 30 (28) | WALLET, REWARDS | E07 (TE-E07-01,02,04), E11 (TE-E11-04) | **138** (123/9/4/2) + 27 Legacy | Chứng minh nạp mô phỏng ghi có một lần, đường quyết toán không tranh chấp, thu nhập posted đủ điều kiện rút, snapshot phí và T+D+P=F theo từng chu kỳ. Kiểm số dư Quỹ từ VND posted qua phiên nghiệp vụ. Đóng TE-E07-01,02,04 và TE-E11-04. |
| **S5** | Báo vắng, Chấm dứt lớp, Tranh chấp 24h & Kháng cáo hậu quyết toán | 40 (40) | ABS, TERM, APPEAL | E06 (4/4), E07 (TE-E07-03) | **224** (204/15/5/0) + 10 Legacy | Tách báo vắng và kháng cáo (DF-04); kiểm đúng các đồng hồ báo vắng, chấm dứt, hoàn thành và claim. Đối với tranh chấp trong 24h từ classCloseoutAt, khóa khoản liên quan và khoản phụ thuộc đến khi hồ sơ đóng hợp lệ; chạy nhánh chấp thuận hai bên, hết hạn và xem xét lại. Chạy E06 trọn bộ và E07 hồi quy đủ 4 ca. |
| **S6** | Admin Blind Review 15m, Kiểm duyệt, SuperAdmin, FilePolicy T1–T5 & Release Gate | 54 (47) | ADM, MOD, BLIND, SUPER, FILE, WEBQA, RELEASE | E04 (TE-E04-04 + hồi quy cả bộ), E08, E09, E10, E11 (TE-E11-01..03 + hồi quy cả bộ), E12 (4/4) | **298** (242/30/20/6) + 50 Legacy | Nghiệm thu Admin và SuperAdmin bằng ma trận quyền, Blind Review, FilePolicy theo từng route/profile, browser C-14, DF-01..06 và LGC-06. Chạy đủ các ca Web áp dụng, 12 bộ E2E, 15 cổng và rollback N/N−1 trong môi trường cô lập trước khi ký phát hành. |

---

## 5. Kiến trúc Kim tự tháp Kiểm thử 4 tầng & Hạ tầng thực thi

* **Tầng 1 — `L1-Supertest` (306 API · Vitest + Supertest):** Kiểm schema OpenAPI, RBAC, Ownership `:id`, Validation `400`, Concurrency `409`/Idempotency, Ledger invariant và FilePolicy. Ánh xạ trực tiếp vào 256 file spec hiện có ở `apps/api`.
* **Tầng 2 — `L2-WebAdapter` (Node test & Component integration):** Kiểm hàm gọi tường minh trong `apps/web/src/api/`, mapping mã lỗi `financialError()`, không fallback Demo ở `VITE_DATA_MODE=API`, `LGC-06`.
* **Tầng 3 — `L3-Playwright` (33 Luồng · 142 ca + 12 Bộ E2E · 48 ca):** Chạy trình duyệt thật nối Backend thật (`npm run test:e2e:api`), kiểm cross-screen sync `DF-01..06`, multi-tab switch role, SSE reconnect, reload F5.
* **Tầng 4 — L4-Security & Release.** Kiểm profile provider/scanner, 290 ca Legacy áp dụng Website, ledger từng journal và rollback.

**Yêu cầu hạ tầng kiểm thử bắt buộc dựng ở Slice S0:**
1. **DB Seed & Reset Deterministic:** Snapshot PostgreSQL cô lập có đủ 5 role sạch + cặp đa vai trò cùng UID + dữ liệu boundary, reset < 10 giây giữa các bộ E2E.
2. **Clock Control Harness:** Điều khiển thời gian cho TTL capture 5 phút, checkout sau giờ kết thúc, lease blind review 15 phút, cửa sổ tranh chấp 24h và chu kỳ 4 tuần.
3. **Sandbox Provider Test Kit:** PayOS HMAC webhook simulator, Google/Facebook OAuth mock, HERE distance fixture, Mailpit/OTP stub, File scanner EICAR fixture (tách rõ bằng chứng test vs production per `AGENTS.md`).

---

## 6. Chuẩn Điều kiện Nghiệm thu 3 Cấp

* **Cấp 1 — Nghiệm thu từng API (Definition of Done per API):**
  Đạt hợp đồng theo method/path, role/guard, DTO/status/media, dữ liệu trước/sau và tất cả ca áp dụng. Với endpoint có CTA, đính kèm request/response và trạng thái UI. Với bước backend hoặc route ranh giới, dùng bằng chứng của luồng hoặc ca 0-call tương ứng.
* **Cấp 2 — Nghiệm thu từng Luồng (Definition of Done per Flow):**
Đạt tất cả ca nền và ca biên trong Test Luồng V4. Lấy kết quả API phụ thuộc từ lát được giao, giữ run ID và kiểm API thật trong các bước xuyên tầng.
* **Cấp 3 — Nghiệm thu Hệ thống & Phát hành (15 Cổng `C-01..C-15`):**

| Mã cổng | Góc kiểm | Slice | Điều kiện ĐÓNG bắt buộc |
|---|---|---|---|
| **C-01** | Nguồn & Đặc tả | S0 | Khóa SHA nhánh tích hợp duy nhất (rebuildallsrouce) + revision Google Docs đặc tả; xác nhận quy tắc AGENTS.md (KYC/CCCD/NFC ngoài phạm vi Web, không đụng Prod DB/tiền thật). |
| **C-02** | Inventory OpenAPI | S0 | Xuất OpenAPI đủ endpoint đang mount và khớp danh mục API V4; giữ nhãn loại trừ theo phạm vi. |
| **C-03** | Hợp đồng & Guard thật | S0–S6 | Mọi API đang mount có vai trò, lớp guard thực tế, request/response và mã lỗi được đối chiếu theo route. Route public, CSRF miễn trừ, webhook và Binary/SSE có hợp đồng riêng. |
| **C-04** | Phân rã ca test API | S0–S6 | Mọi API trong danh mục có ca kiểm phù hợp hợp đồng và phạm vi. API ghi/chuyển trạng thái có ca xung đột và chạy lặp khi hợp đồng yêu cầu. |
| **C-05** | Ánh xạ CTA & Route UI | S0–S6 | Mỗi tuyến/CTA hiện hành có hành vi và endpoint đúng scope, vai trò, DTO và error state. Danh mục 173 caller là dữ liệu V3 dùng đối chiếu. Chạy quét caller hiện hành và kiểm thao tác bằng Network trace. |
| **C-06** | Chuỗi API → Luồng → E2E | S1–S6 | Nối các API trong phạm vi Web với 33 luồng có ca nền và ca biên và 12 bộ E2E (48 ca). Chạy các bộ E2E trên Playwright Live FE+BE. |
| **C-07** | Bảo mật, RBAC & RLS | S1–S6 | Kiểm cách ly accountId/contextId cùng UID, ownership theo :id, CSRF rotation, zero secret leak trong response/error, và Storage/Signed URL access control. |
| **C-08** | Hiện trạng vs Đặc tả | S0–S6 | Áp dụng quyết định mới nhất của người dùng, đặc tả Drive, API backend và cuối cùng là UI. Ghi sai khác có bằng chứng và đánh dấu OPEN khi nguồn chưa chốt. Giữ biên Chat V2 và lỗi Admin 404/501. |
| **C-09** | Sandbox Provider & Ngoại vi | S1,S2,S4,S6 | Dùng fixture hoặc profile kiểm thử phê duyệt của OAuth/HERE/scanner; OTP/eKYC chỉ stub/fixture. PayOS tắt trong profile chính; phân biệt /webhooks/provider ký HMAC với PayOS mock riêng. |
| **C-10** | Khả năng tái lập & Build SHA | S0,S6 | Mỗi lượt chạy nghiệm thu gắn chặt Git SHA, file DB seed snapshot, clock config và log Playwright/Vitest/Supertest tái lập được. |
| **C-11** | Tài chính, Ledger & Rollback | S4–S6 | Toàn bộ kịch bản tiền/escrow/payout/dispute/rewards kiểm tra sổ cái cân 100% (drift = 0, F = T + D + P); có kịch bản diễn tập rollback build. |
| **C-12** | Hồi quy Legacy Web & Ngoài phạm vi | S6 | Đóng các ca Legacy áp dụng Website. Ghi nhận TUT-22, eKYC start/native và Chat/AI V2 ngoài phạm vi Web V4, kèm ca kiểm ranh giới thích hợp. |
| **C-13** | Zero Contract Drift (OpenAPI ↔ Web) | S0 | Cặp METHOD + PATH ở lớp API Web khớp OpenAPI. Registry phản ánh phạm vi tích hợp và ranh giới hoãn/410; kiểm đủ 266 API Web Core trong OpenAPI, kể cả API backend trung gian không có CTA riêng. |
| **C-14** | Zero-Demo-Fallback (Transport + UI Playwright) | S0–S6 | Hai lớp chứng minh ở VITE_DATA_MODE=API: (1) Tầng transport (client.js/mode.js) trả ok:false khi 500/503/network error; (2) Kiểm thử UI Playwright (TE-E10-03 & playwright.api.config.js) chứng minh màn hình không rơi về canonicalDemoData/DemoDomainContext. |
| **C-15** | Đồng bộ liên màn & UI Hygiene | S3–S6 | Pass 100% DF-01..DF-06 trên Lớp của tôi ↔ Chi tiết lớp ↔ Thời khóa biểu ↔ Ví; giữ pass LGC-06 (legal-compliance-ui.test.js): 0 lộ spec ID/raw schema field, 0 pre-rendered role="alert". |

---

## 7. Danh mục 33 Luồng nghiệp vụ & Tiêu chí nghiệm thu từng Luồng

| Luồng | Slice | Tên luồng nghiệp vụ | Số API (Core) | Ca Luồng | Bộ E2E | Điều kiện nghiệm thu Luồng |
|---|---|---|---|---|---|---|
| **OPS** | S0 | Khởi động, health và khả năng sẵn sàng | 3 (0) | TF-OPS-01, TF-OPS-02, TF-OPS-03, TF-OPS-04, TF-OPS-05 | E12 | 3/3 API OPS pass L1+L2; openapi.json export thành công; DB reset <10s; 0 lộ secret hoặc fallback Demo. |
| **SESSION** | S1 | Đăng nhập, phiên, CSRF và đăng xuất | 13 (13) | TF-SESSION-01, TF-SESSION-02, TF-SESSION-03, TF-SESSION-04 | E01, E02 | 13/13 API SESSION pass L1+L3; single-flight refresh đạt 100%; 0 rò rỉ dữ liệu liên tài khoản qua 2 tab. |
| **SIGNUP** | S1 | Đăng ký và kích hoạt theo vai trò | 8 (5) | TF-SIGNUP-01, TF-SIGNUP-02, TF-SIGNUP-03, TF-SIGNUP-04 | E01 | 5/5 API CORE V1 SIGNUP pass + 3/3 non-mounted guard (API-214, API-215, API-303); boundary DOB & OTP stub fixture verified 100%. |
| **METHOD** | S1 | OAuth và quản lý phương thức, contact, recovery | 15 (14) | TF-METHOD-01, TF-METHOD-02, TF-METHOD-03, TF-METHOD-04 | E01, E02 | 14/14 Web Core METHOD + biên webhook SMS nội bộ pass; bảo vệ được phương thức cuối cùng và OAuth link-only rule của Facebook. |
| **POLICY** | S1 | Đọc điều khoản hiệu lực và chấp thuận | 2 (2) | TF-POLICY-01, TF-POLICY-02, TF-POLICY-03, TF-POLICY-04 | E01, E11 | 2/2 API POLICY pass; gate chấp thuận policy hoạt động đúng khi nâng version; pass LGC-06. |
| **IDENTITY** | S1 | Bắt đầu và đọc trạng thái xác minh trên Web | 16 (1) | TF-IDENTITY-01, TF-IDENTITY-02, TF-IDENTITY-03, TF-IDENTITY-04 | E01 | Web đọc đúng trạng thái trên fixture; OTP/SMS thật, start Mobile và Regula/NFC/Face không thuộc nghiệm thu Web V4. |
| **NOTICE** | S1 | Thông báo, không đọc và SSE | 3 (3) | TF-NOTICE-01, TF-NOTICE-02, TF-NOTICE-03, TF-NOTICE-04 | E02, E03, E04, E05, E06, E08, E10 | 3/3 API NOTICE + SSE reconnect pass; 0 leak thông báo chéo role/tài khoản. |
| **PUBLIC** | S2 | Trang công khai, danh mục và điều hướng | 4 (4) | TF-PUBLIC-01, TF-PUBLIC-02, TF-PUBLIC-03, TF-PUBLIC-04 | E03, E12 | 4/4 API PUBLIC pass; toàn bộ tuyến public + 404/403/500/505 render chuẩn không Console Error. |
| **FIND** | S2 | Tìm offering, hồ sơ Tutor và lưu gói | 12 (12) | TF-FIND-01, TF-FIND-02, TF-FIND-03, TF-FIND-04 | E03, E10 | 12/12 API FIND pass; race-safe search filter; ẩn 100% Offering/Media chưa publish. |
| **LEARNER** | S2 | Hồ sơ người học, trường và địa chỉ | 3 (3) | TF-LEARNER-01, TF-LEARNER-02, TF-LEARNER-03, TF-LEARNER-04 | E03, E04 | 3/3 API LEARNER pass; valid school/geo guard hoạt động 100%; UI hygiene sạch. |
| **POST** | S2 | Đăng tin lớp, sửa, hủy và xử lý báo cáo | 6 (6) | TF-POST-01, TF-POST-02, TF-POST-03, TF-POST-04 | E04, E08 | 6/6 API POST pass; DF-01 pass; bất biến học phí & ranh giới hủy/sửa giữ nguyên. |
| **OFFER** | S2 | Hồ sơ nghề và vòng đời Offering | 14 (14) | TF-OFFER-01, TF-OFFER-02, TF-OFFER-03, TF-OFFER-04 | E04, E08 | 14/14 API OFFER pass; giá bất biến đúng D-07; 0 request tới retired /availability. |
| **MEDIA** | S2 | Chứng chỉ, video và avatar | 24 (24) | TF-MEDIA-01, TF-MEDIA-02, TF-MEDIA-03, TF-MEDIA-04 | E08, E09 | 24/24 API MEDIA pass; Range streaming 206 hoạt động; publication gate chặn 100% media chưa duyệt. |
| **APP** | S2 | Ứng tuyển, từ chối và chọn ứng viên | 6 (6) | TF-APP-01, TF-APP-02, TF-APP-03, TF-APP-04 | E04 | 6/6 API APP pass; single-winner atomicity & paymentConsent gate pass 100%. |
| **REQUEST** | S2 | Yêu cầu học trực tiếp, phản hồi và gia hạn | 9 (9) | TF-REQUEST-01, TF-REQUEST-02, TF-REQUEST-03, TF-REQUEST-04 | E03, E04, E07 | 9/9 API REQUEST có kết quả theo vai trò; S2 chốt consent/điều kiện fund, S3 chốt fund/BIND/hủy. Gia hạn chạy đủ vòng ở S5. |
| **CAL** | S3 | Lịch chính thức và liên kết đúng buổi | 5 (5) | TF-CAL-01, TF-CAL-02, TF-CAL-03, TF-CAL-04 | E03, E04, E05, E06, E10 | 5/5 API CAL đạt; S3 đối soát lịch/đếm theo DF áp dụng; S5–S6 chạy đầy đủ báo vắng, kháng cáo và đối soát liên màn. |
| **MATCH** | S3 | Ký quỹ, microbatch và bind nguyên tử | 3 (3) | TF-MATCH-01, TF-MATCH-02, TF-MATCH-03, TF-MATCH-04, TF-MATCH-05 | E03, E04, E07 | 3/3 API MATCH pass; zero double-booking & atomic rollback khi trùng slot. |
| **ATT** | S3 | Điểm danh và nhóm buổi liên tục | 8 (8) | TF-ATT-01, TF-ATT-02, TF-ATT-03, TF-ATT-04, TF-ATT-05 | E05, E10 | 8/8 API ATT và API evidence dùng chung đạt; kiểm tại nhà lẫn trực tuyến, 5m TTL, anti-reuse & continuous group pass. |
| **HOME** | S3 | Tài liệu và vòng đời bài tập | 9 (9) | TF-HOME-01, TF-HOME-02, TF-HOME-03, TF-HOME-04, TF-HOME-05 | E05, E09 | 9/9 API HOME pass; homework-web-ui + FilePolicy ownership pass 100%. |
| **DONE** | S3 | Xác nhận hoàn thành, đánh giá và rank lớp | 7 (7) | TF-DONE-01, TF-DONE-02, TF-DONE-03, TF-DONE-04, TF-RATING-01 | E05, E07 | 7/7 API DONE pass; DF-03 parity + guard thiếu điểm danh pass 100%. |
| **ABS** | S5 | Báo vắng, thu hồi, no-show và cảnh cáo | 10 (10) | TF-ABS-01, TF-ABS-02, TF-ABS-03, TF-ABS-04, TF-ABS-05 | E06, E08 | 10/10 API ABS pass; DF-04 pass 100%; restriction flag chính xác. |
| **TERM** | S5 | Chấm dứt lớp, gia hạn và kết thúc nghĩa vụ | 6 (6) | TF-TERM-01, TF-TERM-02, TF-TERM-03, TF-TERM-04, TF-TERM-05 | E06, E07 | 6/6 API TERM pass; lịch & tiền khớp 100% sau chấm dứt hoặc gia hạn. |
| **APPEAL** | S5 | Tranh chấp, kháng cáo và hậu quyết toán | 24 (24) | TF-APPEAL-01, TF-APPEAL-02, TF-APPEAL-03, TF-APPEAL-04, TF-APPEAL-05 | E06, E07, E08 | 24/24 API APPEAL pass; 24h lock, escrow freeze & hậu quyết toán chuẩn xác 100%. |
| **WALLET** | S4 | Ví, nạp/rút, callback, ledger và đối soát | 24 (22) | TF-WALLET-01, TF-WALLET-02, TF-WALLET-03, TF-WALLET-04 | E03, E04, E07, E11 | 24/24 API WALLET pass (PayOS dùng sandbox/HMAC test kit); Ledger invariant 0 drift 100%. |
| **REWARDS** | S4 | Tutor Rewards và số liệu Quỹ | 6 (6) | TF-REWARDS-01, TF-REWARDS-02, TF-REWARDS-03, TF-REWARDS-04 | E07, E11 | 6/6 API REWARDS pass (gồm API-306 đọc số dư Quỹ Trẻ Em cần phiên đăng nhập hợp lệ trên Staging); invariant T + D + P = F kiểm chứng tự động 100%. |
| **ADM** | S6 | Admin hồ sơ và danh sách nghiệp vụ | 11 (10) | TF-ADM-01, TF-ADM-02, TF-ADM-03, TF-ADM-04 | E08, E11 | 11/11 API ADM pass; tách xong 100% dynamic paths AdminApiWorkspace & loại bỏ fallback lỗi 404/501. |
| **MOD** | S6 | Kiểm duyệt tin, Offering, trường và nội dung | 17 (17) | TF-MOD-01, TF-MOD-02, TF-MOD-03, TF-MOD-04, TF-MOD-05 | E04, E08 | 17/17 API MOD pass; stale-revision protection & catalog FK integrity pass 100%. |
| **BLIND** | S6 | Duyệt mù, thời hạn lease và bằng chứng | 19 (13) | TF-BLIND-01, TF-BLIND-02, TF-BLIND-03, TF-BLIND-04 | E08, E09 | 19/19 API BLIND pass (gồm 6 API 410 guard); 15m lease + view-before-decide pass 100%. |
| **SUPER** | S6 | SuperAdmin, fee revision, whitelist và audit | 7 (7) | TF-SUPER-01, TF-SUPER-02, TF-SUPER-03, TF-SUPER-04 | E08, E11 | 7/7 API SUPER pass; strict SuperAdmin isolation, fee bounds & microsecond revision lock pass 100%. |
| **FILE** | S6 | FilePolicy, Storage và scan T1–T5 | 3 (3) | TF-FILE-01, TF-FILE-02, TF-FILE-03, TF-FILE-04, TF-FILE-05 | E05, E09 | 3/3 API FILE + ma trận T1–T5 pass; 0 rò rỉ file chưa duyệt/quarantine. |
| **WEBQA** | S6 | Tích hợp và hồi quy giao diện Web đa vai trò | 0 (0) | TF-WEBQA-01, TF-WEBQA-02, TF-WEBQA-03, TF-WEBQA-04 | E10 | 68/68 tuyến Web pass đa vai trò & đa viewport; tất cả ca Legacy áp dụng Web đạt; DF-01..06 & LGC-06 xanh 100%. |
| **RELEASE** | S6 | Kiểm tra phát hành, fallback, SLO và rollback | 0 (0) | TF-RELEASE-01, TF-RELEASE-02, TF-RELEASE-03, TF-RELEASE-04 | E12 | 15/15 cổng C-01..C-15 ĐẠT; 100% ca bắt buộc xanh trên cùng SHA; ledger cân & rollback verified. |
| **DEFER** | S0 | Ranh giới nhắn tin và AI Core V2 | 9 (0) | TF-DEFER-01, TF-DEFER-02, TF-DEFER-03, TF-DEFER-04 | E02, E03, E12 | 9/9 API DEFER có 0 request phát sinh từ UI V1; 100% route /messages redirect đúng 4 role. |

---

## 8. Hàng rào an toàn bắt buộc theo [AGENTS.md](file:///d:/TutuorNearMe/AGENTS.md)

* **Không đụng Production DB / Migration Prod / Cổng tiền thật:** Toàn bộ tích hợp & E2E chạy trên DB test cô lập và PayOS sandbox HMAC simulator.
* **Ranh giới KYC / CCCD / NFC / Face:** 15 API khởi tạo/nội bộ/native thuộc `OUT_OF_WEB_NATIVE_KYC`. Web chỉ đọc `status` và kiểm Admin Blind Review bằng fixture.
* **Bảo toàn công việc chưa commit & tính năng nền tảng:** Không xóa tính năng đã có trong 54/68 tuyến Web, không làm giả test PASS, giữ nguyên mọi test `DF-01..DF-06` và `LGC-06`.

## 9. Phạm vi đã chốt ngày 06/12/2026

- **Đăng ký và eKYC.** OTP stub, trạng thái danh tính và chứng cứ eKYC dùng fixture trong DB test. Web chỉ đọc status. Giữ nguyên guard kích hoạt; start, SMS thật và SDK để sau. Ca liên quan: TF-SIGNUP-01, TF-IDENTITY-01..04, TE-E01-01, TE-E01-04, TE-E08-01.
- **Số dư Quỹ Trẻ Em.** Yêu cầu phiên đăng nhập nghiệp vụ hợp lệ để xem số dư VND đã ghi sổ trên Staging. Khách chỉ thấy thông tin giới thiệu và lời mời đăng nhập. Ca liên quan: API-306, FIN-22, TE-E11-04.
- **Rating gia sư.** Web V4 dùng rating từ các lớp học. Điểm và thang sao năng lực đầu vào, công thức trộn điểm, AI và bảo chứng chất lượng định lượng đóng ở giai đoạn này. Ca liên quan: REQ-078, REQ-110, TF-DONE-01..04.

## 10. Bộ Kiểm thử Xuyên tầng Phi chức năng & Bảo mật (Cross-Cutting: 16 ca)

| Mã ca | Nhóm | Slice | Tầng | Mục tiêu kiểm | Tiêu chí ĐẠT | File đích |
|---|---|---|---|---|---|---|
| **CC-429-01** | 429-Throttle | S1 | `L4-Security` | POST /api/auth/login (@Throttle limit 5 req / 60s tại auth.controller.ts:92) tách biệt AuthModule global default (120 req / 60s) | Request thứ 6 tới POST /api/auth/login trả HTTP 429 ApiErrorFilter rõ Retry-After (không áp nhầm trần 120/phút); không khóa vĩnh viễn sai scope; không lỗi 500. | `apps/api/test/v4/cc-rate-limit.v4.spec.ts` |
| **CC-429-02** | 429-Throttle | S4 | `L4-Security` | PaymentsController POST /api/payments/intents & /process (@Throttle 20 req / 60s) | Hai limiter đều chặn vượt quota bằng 429 theo cửa sổ đã cấu hình; không ghi tiền ngoài hợp đồng hoặc lặp. | `apps/api/test/v4/cc-rate-limit.v4.spec.ts` |
| **CC-429-03** | 429-Throttle | S4 | `L4-Security` | Giới hạn webhook theo route ở profile simulator ký và PayOS mock riêng | Vượt quota trả đúng 429; callback không ghi có lần hai. PayOS tắt không đi qua xử lý tài chính thật. | `apps/api/test/v4/cc-rate-limit.v4.spec.ts` |
| **CC-429-04** | 429-Throttle | S3 | `L4-Security` | CompletionController upload-intent (10/60s), evidence/content (10/60s), gps-attempts & attendance (20/60s) | Trả HTTP 429 đúng ngưỡng từng endpoint; trạng thái capture/điểm danh đang hợp lệ trước đó không bị hỏng. | `apps/api/test/v4/cc-rate-limit.v4.spec.ts` |
| **CC-429-05** | 429-Throttle | S0 | `L2-WebAdapter` | Frontend client.js & UI xử lý HTTP 429 (không retry storm, không fallback Demo) | client.js không tự retry ngầm vô hạn (0 loop retry storm); UI hiện thông báo tiếng Việt thân thiện, không rơi về canonicalDemoData. | `apps/web/tests/v4/cc-web-resilience.test.js` |
| **CC-SEC-01** | Security | S2 | `L3-Playwright` | Stored & Reflected XSS trên tiểu sử gia sư, tin lớp, nhận xét bài tập và kháng cáo | React/UI escape an toàn 100%; `window.__xss` luôn undefined; không thực thi script hay tiêm HTML thô. | `apps/web/tests/e2e/live-v4-security-a11y.spec.js` |
| **CC-SEC-02** | Security | S1 | `L3-Playwright` | Điều hướng sau login bằng query redirect và callback OAuth | Frontend & Backend từ chối URL ngoài origin; chỉ chuyển hướng về đường dẫn nội bộ hợp lệ cùng nguồn. | `apps/web/tests/e2e/live-v4-security-a11y.spec.js` |
| **CC-SEC-03** | Security | S0 | `L1-Supertest` | Global ValidationPipe (whitelist + forbidNonWhitelisted) & ParseUUIDPipe chống SQLi/Mass Assignment | ValidationPipe từ chối HTTP 400 trường lạ; ParseUUIDPipe từ chối HTTP 400 UUID sai định dạng trước khi chạm Prisma. | `apps/api/test/v4/cc-security-boundaries.v4.spec.ts` |
| **CC-SEC-04** | Security | S1 | `L1-Supertest` | Header Forgery (X-Account-Id / X-Account-Context), SameSite Cookie, Helmet & CORS | 401 đối với account/context thiếu, không hợp lệ hoặc cũ theo phiên; 403 khi xác thực hợp lệ nhưng sai vai trò. Không truy cập hoặc ghi vào account khác. | `apps/api/test/v4/cc-security-boundaries.v4.spec.ts` |
| **CC-SEC-05** | Security | S6 | `L2-WebAdapter` | client.js Path Traversal block & maxResponseBytes memory DoS protection | client.js chặn ngay (`INVALID_API_URL`) trước khi fetch; stream blob vượt ngưỡng bị cancel trả `FILE_TOO_LARGE`. | `apps/web/tests/v4/cc-web-resilience.test.js` |
| **CC-SEC-06** | Security | S0 | `L4-Security` | Anti-Leak Error & Log Hygiene (không lộ stacktrace, SQL, secret, spec ID trên UI/API) | Chỉ chứa `{statusCode, error, code, message, requestId}`; 0 stacktrace/POSTGRES URL/secret; 0 lộ spec ID (`API x.y`) hoặc raw schema field (`schoolId`) đạt chuẩn AGENTS.md. | `apps/api/test/v4/cc-security-boundaries.v4.spec.ts` |
| **CC-A11Y-01** | A11y | S6 | `L3-Playwright` | Keyboard Navigation & Focus Trap (useDialogFocus) trên toàn bộ Modal chính | Focus bị giữ an toàn trong dialog khi mở; Escape đóng sạch và trả focus về nút kích hoạt ban đầu. | `apps/web/tests/e2e/live-v4-security-a11y.spec.js` |
| **CC-A11Y-02** | A11y | S6 | `L2-WebAdapter` | Semantic Form Labels & Zero Pre-Rendered role="alert" (LGC-06 Guard) | 0 pre-rendered `role="alert"` lúc chưa thao tác; 100% input & icon-only button có accessible name; `legal-compliance-ui.test.js` pass. | `apps/web/tests/legal-compliance-ui.test.js` |
| **CC-A11Y-03** | A11y | S6 | `L3-Playwright` | Prefers-Reduced-Motion (WCAG 2.3.3) trên MotionSystem & 3D/Lottie | Chuyển động transition/parallax tắt hoặc giảm về ngưỡng an toàn; chức năng chuyển route và modal không bị kẹt timeout. | `apps/web/tests/e2e/live-v4-security-a11y.spec.js` |
| **CC-A11Y-04** | A11y | S6 | `L3-Playwright` | Touch Targets >= 44x44px & viewport hẹp Website (390×844) Zero Horizontal Overflow | 0 lỗi tràn ngang; các CTA chính đạt kích thước chạm an toàn >= 44px chiều cao hoặc vùng bấm. | `apps/web/tests/e2e/live-v4-security-a11y.spec.js` |
| **CC-A11Y-05** | A11y | S6 | `L3-Playwright` | Color Contrast & Trạng thái Dark/Light Mode (DayNightSwitch) | Không mất chữ (chữ tối trên nền tối), contrast đủ đọc rõ >= 4.5:1 và giữ trạng thái theme qua reload F5. | `apps/web/tests/e2e/live-v4-security-a11y.spec.js` |

## 11. Quy trình thực thi Spec-Driven / Test-First 3 Pha (Khóa Đề → Làm Bài → Chấm Bài)

> *Bắt buộc tách biệt **Người ra đề** và **Người làm bài** khi giao việc cho AI Agents. Mọi bộ test được duyệt theo từng Slice (`docs/planning/v4/sdd-gates/`, `apps/api/test/v4/`, `apps/web/tests/v4/`, `apps/web/tests/e2e/live-v4-*.spec.js`) được khóa SHA-256 trong [sdd-gates.lock.json](file:///d:/TutuorNearMe/docs/planning/v4/sdd-gates/sdd-gates.lock.json) và kiểm chứng bởi [verify-sdd-lock.mjs](file:///d:/TutuorNearMe/docs/planning/v4/sdd-gates/verify-sdd-lock.mjs).*

| Pha | Vai trò phụ trách | Quy tắc bất biến | Cổng kiểm chứng |
|---|---|---|---|
| **Pha 1 · Khóa Đề (Test-Author)** | QA / Spec Agent (chỉ ghi vào tests/ hoặc docs/planning/v4/sdd-gates/) | Chuyển API, ca luồng, E2E và cross-cutting của lát thành test thực thi. Với phần còn thiếu, lưu RED đúng kỳ vọng; hành vi đã có được ghi GREEN với run ID. Khóa file test đã duyệt bằng SHA-256 trước khi chuyển Pha 2. | File chạy đúng checkout; mỗi ca có ID, seed, oracle và baseline; verify-sdd-lock chạy sau khi QA cập nhật lock. Nếu đặc tả đổi, duyệt bộ test và khóa lại trước khi sửa tiếp. |
| **Pha 2 · Làm Bài (Implementer)** | Dev Agent (sửa apps/api/src, apps/web/src, docs/api/openapi.json, export-openapi.mjs & playwright.api.config.js theo đầu việc Slice) | Sửa source và hợp đồng đúng scope đã giao. Giữ file test đã khóa, không bỏ ca hoặc nới assertion; thay đổi hợp đồng cần quay lại Pha 1 với QA. | Ca áp dụng đạt, không loại ca để qua gate. verify-sdd-lock xác nhận checksum đúng bản đã duyệt. |
| **Pha 3 · Chấm Bài Chống Gian Lận (Gate Audit)** | Reviewer / CI Gate | Chạy `node docs/planning/v4/sdd-gates/verify-sdd-lock.mjs` (đối chiếu SHA-256 + `git diff` nếu đã commit + cấm `.skip`/`.only`), chạy cổng C-13/C-14/C-15 và các ca Behavioral Test + Regression của các Slice trước. | 0 sửa đổi trái phép file test khóa, 0 fallback Demo, 100% Slice trước giữ xanh mới ký đóng Slice. |

## 12. Bằng chứng bàn giao theo lát

Mỗi ca cần ID, fixture/clock/profile, oracle trước/sau, lệnh, run ID và artifact/SHA. Một yêu cầu đạt khi từng nhánh áp dụng được chạy. Mục chưa chốt giữ OPEN; phần bị chặn giữ BLOCKED.

- S3 dùng API-093/256/257 trước ATT/DONE. S6 chạy lại trong ma trận FilePolicy. TERM/S5 dùng lại API gia hạn thuộc REQUEST qua consent/fund/BIND mới.
- Pha 1 xác nhận response Status/Media/DTO và ca role × ownership × state áp dụng từng endpoint. Ghi bằng chứng và người duyệt nếu chọn N/A; khóa SHA-256 file thực thi. Thay đổi nghiệp vụ cần đối chiếu nguồn và duyệt lại baseline.
- Pha 3 gom kết quả trên cùng build, ghi riêng static, fixture/mock và Live Staging. Kiểm Playwright --list, log/trace và ledger oracle trước khi ký.

- **S0** — Chốt nhánh rebuildallsrouce và revision đặc tả; xác định working tree của lượt chạy; DB test PostgreSQL cô lập, build API/Web và cấu hình thử nghiệm có thể tái lập. Ca E2E đóng ở lát này: chỉ chạy readiness TE-E12-01.
- **S1** — Slice S0 ĐẠT; Supabase Auth local/sandbox + Mailpit/OTP stub sẵn sàng; Google/Facebook OAuth sandbox mock. Ca E2E đóng ở lát này: TE-E01-01, TE-E01-02, TE-E01-03, TE-E01-04, TE-E02-01, TE-E02-02, TE-E02-03, TE-E02-04.
- **S2** — Slice S1 ĐẠT; Seed danh mục trường/môn/cấp học, tọa độ HERE sandbox, fixture chứng chỉ PNG/PDF & video MP4 hợp lệ. Ca E2E đóng ở lát này: TE-E03-02, TE-E04-02, TE-E04-03.
- **S3** — S2 ĐẠT. Seed số dư hợp lệ vào DB/ledger test để chạy giữ học phí thật và BIND, độc lập với nạp/rút ở S4. Clock kiểm mốc buổi gốc và classCloseoutAt. Ca E2E đóng ở lát này: TE-E03-01, TE-E03-03, TE-E03-04, TE-E04-01, TE-E05-01, TE-E05-02, TE-E05-03, TE-E05-04.
- **S4** — S3 ĐẠT; ví Staging/test dùng /process hoặc provider simulator với fixture ký. PayOS tắt trong profile chính; kiểm hợp đồng PayOS bằng mock nội bộ cô lập, không chạm dịch vụ tiền thật. Ca E2E đóng ở lát này: TE-E07-01, TE-E07-02, TE-E07-04, TE-E11-04.
- **S5** — Slice S3 & S4 ĐẠT; Worker clock tua được qua mốc classCloseoutAt + 24h. Ca E2E đóng ở lát này: TE-E06-01, TE-E06-02, TE-E06-03, TE-E06-04, TE-E07-03.
- **S6** — S0–S5 hoàn thành điều kiện theo từng lát; tập hợp kết quả và fixture theo bản build ứng viên; xác định profile T5 và giải quyết mục OPEN ảnh hưởng release. Ca E2E đóng ở lát này: TE-E04-04, TE-E08-01, TE-E08-02, TE-E08-03, TE-E08-04, TE-E09-01, TE-E09-02, TE-E09-03, TE-E09-04, TE-E10-01, TE-E10-02, TE-E10-03, TE-E10-04, TE-E11-01, TE-E11-02, TE-E11-03, TE-E12-01, TE-E12-02, TE-E12-03, TE-E12-04.

Chi tiết 306 API và ca nghiệm thu trong [Workbook](TutorNearMe_vNext_Testcase_Web_V4.xlsx) và [manifest](integration-manifest.json).