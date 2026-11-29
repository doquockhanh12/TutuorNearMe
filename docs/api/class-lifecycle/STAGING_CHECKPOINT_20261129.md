# Nghiệm thu Backend và Supabase Staging ngày 29/11/2026

**95/100 trên thang G0–G10.** Ca hai Tutor qua HTTP và Supabase Staging đã nâng điểm từ 94,5. Lượt đối chiếu tiếp theo giữ 95 điểm do phiên limited thật, hai ca quyết toán theo giờ và provider còn thiếu bằng chứng. [Báo cáo mốc trước](FINAL_REPORT.md)

Nhánh `rebuildallsrouce`, HEAD `2ac2794fde3fcf10d2cf0949fafd353eb677976d`. Worktree còn thay đổi chưa commit từ các đợt trước và đợt này. Phần đợt này gồm API tiếp nhận riêng, migration `20261129126000`, hợp đồng API, các ca hồi quy BIND, gộp/tách buổi và bằng chứng báo cáo. Backend được chạy local. Supabase Staging đã ghi migration. Phạm vi nghiệm thu loại frontend, eKYC, Rank, Tutor Rewards và quyên góp theo yêu cầu đã chốt.

So với mốc 94,5, phần mới của lượt này là chế độ `--require-limited` của [harness Staging](../../../apps/api/test/post-settlement-support-staging.mjs#L39), cập nhật ma trận và báo cáo, cùng script/bằng chứng LC-031 trong `artifacts/` được Git bỏ qua. Không có migration hoặc thay đổi business source mới trong lượt này. Ca LC-031 tạo hai lớp fixture, hoàn đúng một khoản giữ tạm của A và giữ hai khoản của các lớp đã BIND để đối chiếu.

| Gate | Mốc trước | Hiện tại | Căn cứ và phần còn thiếu |
|---|---:|---:|---|
| G0 · Đặc tả và truy vết | 4,75/5 | 4,75/5 | Hai bản Drive giữ đúng revision dưới đây. Open Code Review Delegate đã rà 18 tệp ưu tiên ở mốc trước và 8/8 tệp ở lát cắt mới. Trừ 0,25 cho độ phủ từng tệp toàn phạm vi còn thiếu. [Ma trận](TRACEABILITY.md) · [Lượt OCR](#lượt-kiểm-thử-đợt-này) |
| G1 · Hợp đồng và dữ liệu nền | 9,25/10 | 9,25/10 | Bốn văn bản nội bộ có phiên bản, mã băm, vai trò và biên nhận trên Staging. Khai báo dùng trường có sẵn. Giữ mức trừ 0,75 do API §4.19 còn yêu cầu scope onboarding riêng và chuỗi đăng ký đến kích hoạt chưa được nghiệm thu đầy đủ. Lượt này chỉ kiểm điều kiện tham gia lớp, giữ nguyên trọng số. [Scope](../../../apps/api/src/auth/account-session.service.ts#L54) · [Cổng scope](../../../supabase/migrations/20261129115000_auth_v5_discipline_limited_sessions.sql#L23) |
| G2 · Tạo lớp, kiểm duyệt và consent | 14,75/15 | 15/15 | Direct, Class Post, snapshot, hồ sơ và kiểm duyệt đã chạy thực. Hai Tutor đủ hồ sơ đã ứng tuyển qua HTTP. Tutor không được chọn. Hai yêu cầu Learner đồng thời nhận 200 và 409, chỉ tạo một yêu cầu và một khoản giữ. [Bằng chứng LC-031](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lc031-two-tutor-stage-20261129-evidence.json) |
| G3 · Funding và reserve | 8/10 | 8/10 | Sandbox nội bộ đã xác minh phục hồi trước và sau callback trên Staging. Replay pre-BIND chỉ hoàn một lần trong bộ migration cô lập. Trừ 2 do chưa thể kiểm nạp payOS, chốt chi ngân hàng và đối soát qua môi trường thử được xác nhận. [Lượt tài chính](FINANCE_APPEALS_CHECKPOINT.md) · [Môi trường payOS](https://payos.vn/docs/moi-truong-test/) |
| G4 · Lịch, BIND và gia hạn | 9,75/10 | 10/10 | Staging LC-031 phát hiện xung đột lịch của A, mở khóa và hoàn đúng một lần. B chỉ BIND sau khi Learner chọn, có 4 Lesson và 4 phân bổ. Hai request gia hạn có provenance riêng. [LC-031](#ledger-của-ca-hai-tutor) · [Gia hạn](SETTLEMENT_AND_RENEWAL_CHECKPOINT.md#L68) |
| G5 · Điểm danh và tài liệu | 9,75/10 | 9,75/10 | Kiểm thử tách đầu, cuối, cả hai đầu và toàn nhóm, giữ ordinal, allocation và lớp kề. Trừ 0,25 vì chưa xác minh race capture/hủy trên hợp đồng Staging và capture trên thiết bị thật. [PGlite capture](../../../apps/api/src/lessons/attendance-capture.migration.spec.ts#L327) · [Stage rollback projection](../../../apps/api/test/class-lifecycle-group-staging.mjs) |
| G6 · Báo vắng và chấm dứt | 9,75/10 | 9,75/10 | Dùng bằng chứng các mốc notice, hai bên báo độc lập, cutoff tự nguyện và pháp lý. Trừ 0,25 vì chưa nghiệm thu trọn vẹn quyết định pháp lý có nguồn đã xác minh và chuyển phiên thật trên Staging. [Ca thi hành pháp lý Staging](../../../apps/api/test/class-legal-termination-staging.mjs) · [Căn cứ hạn chế](../../../supabase/migrations/20261128025459_class_absence_admission_restriction.sql#L22) |
| G7 · Completion, canonical và HOLD | 9,75/10 | 9,75/10 | API local kết nối Staging nhận minh chứng sau Ledger qua kênh riêng. Admin đọc được và HOLD cùng hồ sơ nội bộ không đổi. Trừ 0,25 cho phiên limited thật và ca race alias hoặc im lặng sau phán quyết Admin chưa chạy trọn vẹn trên Staging. [HTTP/PGlite](../../../apps/api/src/post-settlement-support/post-settlement-support.http.spec.ts#L119) · [Canonical/HOLD](../../../apps/api/src/lessons/completion-appeals.migration.spec.ts#L79) |
| G8 · Phạt, bồi hoàn và Ledger | 9,75/10 | 9,75/10 | Ca phạt khác 0, hoàn sớm có đồng thuận và hoàn 280.000 đồng sau hạn thật có Ledger. Trừ 0,25 cho đối soát Ledger sau hạn của hai request đang chờ. Điểm trừ môi trường provider nằm ở G3. [Bảng giao dịch và bút toán](#quyết-toán-theo-giờ-thật-và-đối-soát) · [Hai ca chờ](#điều-kiện-còn-mở) |
| G9 · Hợp đồng, quyền và vận hành | 4,75/5 | 4,75/5 | Hai bảng hỗ trợ có RLS, bốn RPC chỉ dành cho runtime và OpenAPI đã bổ sung tám route. Trừ 0,25 do thiếu ca phiên limited thật và kiểm chứng tách quyền Storage/Realtime đầy đủ. [Quyền SQL](../../../supabase/migrations/20261129126000_post_settlement_support.sql#L32) · [OpenAPI](../openapi.json) |
| G10 · Nghiệm thu tích hợp | 4,25/5 | 4,25/5 | Đã kiểm Direct riêng từ tạo lớp đến phạt và Ledger, worker sau hạn thật ở lớp khác và nhận hồ sơ sau posting. Trừ 0,75 vì hai hành trình đúng request Direct/Class Post đang chờ mốc cuối. [Runner giờ thật](../../../apps/api/test/class-lifecycle-journey-staging.mjs#L678) · [Trạng thái hai lớp](#điều-kiện-còn-mở) |
| **Tổng** | **94,5/100** | **95/100** | Chưa đạt ngưỡng 97 hoặc mục tiêu 99. Giữ nguyên 2 điểm trừ G3 khi thiếu môi trường thử provider. |

| Nguồn kiểm | Revision và phạm vi |
|---|---|
| [Bản đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) | `AHj4eMTLWnajmWxSx9AKbZ8dKKhZLIqGE0ZoxQSfjEQkbP2D9D85YtBGkef-Z2T34XhzFr1QbN7CFw35ay5wHIK1LsKCW9R_JdHM6Ad8qco`. §§4.3, 4.4.2 và 4.19 cho Class Post/BIND. §§4.5, 4.6, 4.10, 4.14, 4.15 và 4.19 cho completion, HOLD, Ledger và kênh hỗ trợ. |
| [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) | `AHj4eMSlQaCfX4Oy79u7ZUBkZQsGLbE7hT1ez2009lxyf02jMpX0ct6R52ENQUJDn29usi9rT7aqHP26WLlgwDGlqoljChvH6RtXRXQKoPs`. B/E và LC-031, G/H nhóm buổi và hồ sơ canonical, I/K chấm dứt và giải ngân. |
| [Prompt nghiệm thu](</C:/Users/dquoc/Downloads/tutornearme_backend_codex_prompt.md:146>) | Mục 7 cho G0–G10. Mục 12–14 cho ca bắt buộc, nghiệm thu tích hợp và bằng chứng. |

## Bằng chứng Staging

- Cổng khai báo trả 409 cho Direct và Class Post khi người học chưa khai báo. Sau khi khai báo mẫu theo đúng cấu trúc với trường danh mục `e340b713-3847-4825-acec-63ce4ac010da`, Tutor đã nhận và đồng ý yêu cầu `da945be5-2f94-4d2d-9af2-57b221e9e191`. Snapshot giữ hai biên nhận của mỗi vai trò, từ chối đọc trực tiếp và giữ nguyên khi yêu cầu thử được hủy. Số khoản đặt cọc của yêu cầu thử bằng 0.
- Admin Staging ghi phân loại Toán theo nguồn chương trình phổ thông. Learner không được sửa phân loại. Khi chưa phân loại hệ thống trả `EDUCATION_COMPLIANCE_REQUIRED`. Sau khi phân loại, cả Class Post lớp 2 và Offering ghép lớp 2 với lớp 7 đều trả `PRIMARY_CURRICULUM_NOT_ALLOWED`.
- Class Post `4a8b260f-b51d-4832-91de-aeaa608874b6` có liên hệ mẫu trên miền `.test` vào hàng Admin với `PUBLIC_CONTACT`, rồi tự đăng sau khi sửa. Class Post `33bff933-0891-4445-8247-94dc1e981cd1` mở hàng đợi với một báo cáo hợp lệ. Chủ bài bị từ chối khi tự báo cáo. Cùng người báo cáo gửi lại giữ một hồ sơ. Bản sửa giữ nguyên thời điểm vào hàng đợi và nội dung chứng cứ. Admin gửi theo revision cũ nhận 409, dùng revision mới xử lý thành công. Cả hai bài đã được rút qua API.
- Offering `832d5238-c5c1-496b-9c3d-3216d8cb365b` giữ dạng draft khi phát hiện lời mời liên hệ ngoài hệ thống. Admin từ chối đúng revision. Tutor sửa và gửi lại, Learner đọc được Offering đã công bố. Bài thử đã được archive qua API.
- Offering `9b70bcf9-15ff-478f-af20-9524f582ebfc` đã thử báo cáo đúng revision qua Learner. Sai revision nhận 409, Tutor không có quyền báo cáo nhận 403. Báo cáo đầu mở hồ sơ và bài vẫn công khai. Phát lại trả cùng biên nhận. Admin đóng hồ sơ theo revision mới, revision hiển thị giữ nguyên. Offering thử đã được archive.
- Offering `53527cf2-b003-41fa-8c52-be8db8e0f85c` đã qua ca Admin tạm ẩn, Tutor sửa nội dung công khai, Admin xem lại và khôi phục. PATCH đổi thời lượng bị từ chối. Sau duyệt, học phí, lịch, thời lượng giữ nguyên. Class Post chưa công khai và Offering bị tạm ẩn đều trả cùng 404 với ID không tồn tại khi người ngoài gọi API báo cáo.
- 28 migration đã ghi vào lịch sử Staging kể từ mốc 82,5. Chạy thử rollback trước mỗi lượt áp dụng và so fingerprint Ledger trong giao dịch. Lượt kiểm tra ranh giới Auth trên 231 route và 53 ca registry/hồ sơ đã PASS. Exporter xác minh 52 operation vòng đời. Open Code Review Delegate rà đủ 18 tệp trong nhóm migration và API ưu tiên. Các phát hiện về Offering tạm ẩn, phản hồi 404 và điều kiện chuyển phiên với lớp cũ đã có bản sửa.
- Bộ hồi quy Backend trong phạm vi vòng đời đạt 1.752/1.752 ca trên 120 suite. Lượt bổ sung sau cập nhật OpenAPI và ràng buộc đọc đúng revision đạt 43/43 ca trên bốn suite. Các lượt kiểm thử có ca trùng. Lượt chạy toàn repo trước đó còn lỗi fixture Auth cũ và giới hạn xử lý tiến trình tệp trên host, nên không dùng để xác nhận toàn repo đạt.
- Phiên giới hạn xét cả lớp cũ khi toàn bộ lịch gốc, kết quả và bút toán từng buổi chứng minh đã quyết toán theo quy trình hợp lệ. Đã kiểm thử 29/29 ca cục bộ và xác minh rollback, quyền cùng cổng SQL trên Staging. Chưa có ca chuyển phiên dương tính qua HTTP với một lớp cũ trên Staging. Lớp cũ thiếu nguồn chứng cứ vẫn giữ trạng thái hiện có.

## Admin, HOLD và quyết toán có tiền phạt

Ca Direct `0f243280-599e-4a4f-81a1-0af8cfd6de82` giữ 240.000 đồng sandbox cho bốn buổi. Buổi đầu được check-in lúc 03:59:04 và checkout lúc 04:14:16 ngày 29/11, giờ Việt Nam. Learner xác nhận buổi đầu đã dạy. Ba buổi tương lai kết thúc theo luồng chấm dứt đơn phương. Admin kiểm toán và tiếp nhận khiếu nại `49d2a6eb-4669-426c-9fa1-a618a887e1e0`.

Lúc 04:15:00.973 sau xác nhận của Learner, hồ sơ còn mở, bốn khoản phân bổ vẫn held và chưa có giao dịch quyết toán. Tutor xác nhận lúc 04:15:03.333 và hồ sơ đóng. Lần chạy đầu chưa ghi sổ vì thiếu tài khoản hạch toán phí sàn VND trong sandbox. Migration `20261129125000` tạo tài khoản số dư mở bằng 0 với audit và fingerprint Ledger giữ nguyên. Worker chuẩn ghi giao dịch `226fd93e-29a8-4dd8-be8a-1e1dd6d5ee84` lúc 04:19:49.148 ngày 29/11, trước hạn 24 giờ.

| Bút toán | Số tiền sandbox |
|---|---:|
| Giải phóng học phí đang giữ | −240.000 đồng |
| Hoàn Learner | +144.000 đồng |
| Thu nhập dạy của Tutor | +54.000 đồng |
| Bồi hoàn Tutor từ tiền phạt Learner | +36.000 đồng |
| Phí sàn | +6.000 đồng |
| **Tổng** | **0,00 đồng** |

API Admin, ví của hai bên và truy vấn Supabase khớp số liệu. Sau khi chạy lại worker, lớp vẫn có đúng một giao dịch quyết toán với năm dòng. Lượt thử điểm danh đầu bị cổng nghĩa vụ buổi trước chặn. Admin xác minh ca thử cũ không có sự kiện điểm danh bằng minh chứng tạo từ log quan sát của đúng fixture rồi luồng thông thường tiếp tục trong giờ buổi mới.

```mermaid
flowchart LR
  A["Đơn hợp lệ vào hàng Admin"] --> B["HOLD các khoản phụ thuộc"]
  B --> C["Admin công bố phán quyết"]
  C --> D["Một bên xác nhận, vẫn HOLD"]
  D --> E["Hai bên xác nhận, hồ sơ đóng"]
  C -->|Im lặng đủ 24 giờ và không có yêu cầu hợp lệ| E
  E --> F["Worker kiểm tra các hồ sơ còn mở, điều kiện lớp và tài khoản Ledger"]
  F --> G["Ghi phạt, bồi hoàn, phí và hoàn tiền trong một giao dịch"]
```

## Luồng kiểm duyệt

```mermaid
flowchart LR
  A["Chủ bài gửi Class Post hoặc Offering"] --> B["API và DB kiểm quyền, khai báo, danh mục, giá và lịch"]
  B --> C["Supabase xét nội dung và revision"]
  C -->|Đạt tiêu chí| D["Công bố"]
  C -->|Có tín hiệu| E["Admin xem đúng revision"]
  D -->|Báo cáo hợp lệ| E
  E -->|Chủ gửi bản sửa| C
  E -->|Admin duyệt| D
  E -->|Admin từ chối| F["Chủ bài xem kết quả và lý do"]
  D --> G["Yêu cầu đã BIND giữ lịch, escrow và Ledger"]
```

[Bản đặc tả API §4.1–4.2](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Kiểm soát vòng đời phần A](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) · [Chính sách C.1](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit)

## Learner chọn giữa hai Tutor

```mermaid
flowchart LR
  A["Tutor A và B gửi ứng tuyển độc lập"] --> B["Learner chọn A"]
  B --> C["Khóa Class Post và giữ học phí của A"]
  C --> D["Worker kiểm lịch và BIND"]
  D -->|Thành công| E["Lớp gắn đúng A"]
  D -->|Kết thúc thất bại| F["Mở khóa đúng A và hoàn học phí chưa BIND một lần"]
  F --> G["B vẫn submitted"]
  G --> H["Learner chủ động chọn B"]
  H --> I["Replay của A giữ nguyên lựa chọn B"]
```

API lấy khóa theo tài khoản rồi `FOR UPDATE` bài, từ chối lựa chọn thứ hai khi đang chốt. Ca Service dùng hai Tutor độc lập. Migration test PGlite chạy admission, release và worker retry với lớp 4 × 63.000 đồng. Yêu cầu chọn A giữ 252.000 sau lần thử 1–2. Learner nhận hoàn 252.000 đúng một lần khi lần thứ ba thất bại. B vẫn `submitted`, chưa phát sinh request. Sau lựa chọn mới của Learner, chỉ có một giao dịch giữ cho yêu cầu chọn B. Replay A giữ nguyên B, 3 giao dịch, 6 dòng, tổng 0, không phát sinh Lesson hoặc slot xác nhận của A. Bộ PGlite dùng đối tượng thay thế cho thao tác ghi ví. [Cổng chọn](../../../apps/api/src/classes/classes.service.ts) · [Service test](../../../apps/api/src/classes/classes.service.spec.ts#L440) · [PGlite](../../../apps/api/src/classes/request-consent-funding.migration.spec.ts#L252)

## Kênh hỗ trợ sau quyết toán

```mermaid
flowchart LR
  A["Lớp đã có Ledger posted"] --> B["Learner hoặc Tutor gửi yêu cầu riêng"]
  B --> C["API trả biên nhận ngay và lưu riêng của chủ hồ sơ"]
  C --> D["Chủ hồ sơ nộp minh chứng PNG"]
  C --> E["Admin đọc hồ sơ tiếp nhận"]
  D --> E
  A --> F["Ledger và hồ sơ khiếu nại nội bộ giữ trạng thái cuối"]
```

`POST /api/post-settlement-support` tiếp nhận yêu cầu theo lớp đã ghi Ledger. Chủ hồ sơ đính kèm, đọc và tải lại PNG đã kiểm tra định dạng, tối đa 5 MiB. Admin đọc hàng tiếp nhận. Phiên limited được phép qua đúng các route của chủ hồ sơ. Hệ thống trả lại cùng biên nhận cho cùng mã thao tác và từ chối nội dung thay đổi với mã đã xử lý. Quy trình thi hành quyết định pháp lý và hạch toán bổ sung có thẩm quyền nằm sau bước tiếp nhận. [Controller](../../../apps/api/src/post-settlement-support/post-settlement-support.controller.ts#L25) · [Auth](../../../apps/api/src/auth/supabase-auth.guard.ts#L48) · [Migration](../../../supabase/migrations/20261129126000_post_settlement_support.sql#L43)

Staging tiếp nhận hồ sơ `7508b47b-a130-42ad-8576-033a3268061e` và minh chứng `3972789a-4fb8-4fa8-a26e-19061ef69473` từ API local lúc 10:52:54.090 ngày 29/11. Learner và Admin tải đúng hash, Tutor bên kia nhận 404, phiên chưa đăng nhập nhận 401, người gọi sai vai trò Admin nhận 403. Đề xuất cho lớp chưa posted nhận 409. Phát lại cả nộp hồ sơ và upload trả cùng ID. Trước và sau giữ đúng giao dịch `11b88bf2-20b9-46ef-92c7-a8ef64b2ac5b`, hai dòng −280.000 và +280.000, 0 hồ sơ nội bộ và không HOLD. Ca HTTP Staging dùng phiên thật của các tài khoản thử. Phần limited đã được kiểm chứng bằng Nest HTTP và SQL PGlite cục bộ. [Staging HTTP](../../../apps/api/test/post-settlement-support-staging.mjs) · [HTTP/PGlite](../../../apps/api/src/post-settlement-support/post-settlement-support.http.spec.ts#L119)

Migration Staging `20261129126000` có SHA256 `389309fbd98129339a8ee814e6249c0c297d4b356784dab7aba7b585af5d1789`. Dry run rollback và áp dụng chính thức chạy riêng, giữ fingerprint toàn Ledger. Hai bảng bật RLS. `tnm_backend` gọi được bốn RPC và không có quyền ghi/đọc bảng trực tiếp. `anon`, `authenticated` và `service_role` không có quyền gọi các RPC này. Thay đổi chỉ được áp dụng lên schema Staging.

## Quyết toán theo giờ thật và đối soát

Mọi thời điểm dưới đây dùng giờ Việt Nam ngày 29/11/2026, trừ khi ghi khác. Truy vấn đối chiếu Staging lúc 10:46:23 xem đúng năm request kiểm thử. Kiểm lại lúc 11:05:59, hai lớp chưa đến hạn vẫn có bốn phân bổ `held` mỗi lớp, 0 hồ sơ nội bộ và 0 giao dịch quyết toán.

| Request | Học phí giữ | Tình trạng và Ledger |
|---|---:|---|
| `b82cbce0-307e-45ad-85da-00e1840aff1b` | 160.000 đồng | Ca Direct cũ, hai bên chấp nhận phán quyết. 4 phân bổ hoàn, 1 giao dịch `6bf9c6c7-2555-451f-82e5-f2abb51d03d4` lúc 13:01:15.119 ngày 28/11, −160.000 escrow và +160.000 Learner, tổng 0. |
| `0f243280-599e-4a4f-81a1-0af8cfd6de82` | 240.000 đồng | Ca Direct có phạt, trước khi bên thứ hai xác nhận vẫn `held` 4/4. Sau đó 1 giao dịch, 1 phân bổ settled và 3 refunded. Học phí giữ 240.000, hoàn thực tế 144.000 đồng, các khoản còn lại 54.000 thu nhập, 36.000 bồi hoàn và 6.000 phí. |
| `34507e61-0ec4-40d8-9f50-549e57d26f6a` | 280.000 đồng | Ca gia hạn cũ im lặng, trước hạn chưa có giao dịch. Hạn 10:25:50.683. Worker ghi lúc 10:37:08.209, 4 phân bổ hoàn, −280.000 escrow, +280.000 Learner. Replay kiểm lại cùng 1 giao dịch, 2 dòng, tổng 0, API Admin trả đúng ID và 2 dòng. |
| `d7de3390-d8c1-4680-bbfb-3ef85a05078a` | 240.000 đồng | Hành trình Direct đang chờ hạn 21:00:54.147685. Sau khi đủ điều kiện dự kiến hoàn 180.000, thu nhập Tutor 54.000, phí 6.000. Chưa có posting tại thời điểm kiểm. |
| `0d17e25b-5cee-4d92-83e6-349eb94bc0b8` | 160.000 đồng | Hành trình Class Post đang chờ hạn 21:46:02.489647. Sau khi đủ điều kiện dự kiến hoàn 120.000, thu nhập Tutor 36.000, phí 4.000. Chưa có posting tại thời điểm kiểm. |

Khiếu nại qua `/appeals` và Admin Finance đọc cùng canonical case `464bed2b-8f74-4fc3-8fe2-fb8b8367112a` trong ca Staging trước. Learner xác nhận vẫn HOLD, Tutor xác nhận thì đóng, và phát lại nhận cùng phản hồi. Ca cục bộ kiểm một vấn đề tạo một hồ sơ và một SLA cho hai bên, nhận chứng cứ của cả hai, từ chối key/trường hợp sai, giữ HOLD theo tổ hợp các phụ thuộc, và timeout im lặng 24 giờ. Ca `financial_calculation` độc lập gửi đối soát mà không tạo bút toán mới. Hồi quy worker bảo toàn Ledger khi lỗi hoặc tài khoản đóng băng, giữ backoff, đưa ca lệch vào hàng audit và xử lý được lớp hợp lệ kế tiếp. Race nhiều alias cùng lúc và đối soát ngân hàng chưa có kết quả Staging. [Canonical/SLA](../../../apps/api/src/lessons/completion-appeals.migration.spec.ts#L79) · [Đối soát khiếu nại](../../../apps/api/src/lessons/class-absence-liability.migration.spec.ts#L94) · [HOLD tổng hợp](../../../apps/api/src/lessons/completion-canonical.migration.spec.ts#L120) · [Worker retry](../../../apps/api/src/payments/class-settlement-worker.migration.spec.ts#L11)

## Lượt kiểm thử đợt này

Các lệnh `npm.cmd test` chạy trong `apps/api`, thêm `--no-file-parallelism --hookTimeout=60000 --testTimeout=60000`. Số ca giữa các lượt có phần trùng và không dùng để suy tuyến tính ra điểm.

| Môi trường và giờ bắt đầu | Lệnh hoặc nhóm ca | Kết quả |
|---|---|---|
| PGlite local, 10:41:06 | `src/lessons/attendance-capture.migration.spec.ts`, `src/lessons/completion-canonical.migration.spec.ts`, `src/lessons/completion-appeals.migration.spec.ts`, `src/lessons/class-absence-liability.migration.spec.ts`, `src/lessons/class-appeal-sla.migration.spec.ts`, `src/payments/class-settlement.migration.spec.ts`, `src/payments/class-settlement-worker.migration.spec.ts` | PASS 76/76. Capture cũ bị vô hiệu khi đổi nhóm. Hai phần tử độc lập giữ hạn. Canonical, HOLD, hết hạn, settlement, replay, rollback và đối soát có ca chuyên biệt. |
| PGlite local, 10:46:34 | `src/lessons/completion-windows.migration.spec.ts`, `src/lessons/completion-canonical.migration.spec.ts`, `src/lessons/legacy-completion-windows.migration.spec.ts` | PASS 13/13. Có nhóm 5 buổi liền nhau, không gộp lớp kế cận khác request, tách đầu/giữa/cuối/nhiều/toàn nhóm và giữ N/ordinal/allocation. |
| Service + PGlite local, 10:47:33 | `src/classes/classes.service.spec.ts`, `src/classes/classes-scheduling.spec.ts`, `src/classes/request-consent-funding.migration.spec.ts`, `src/classes/class-participant-legal-snapshots.migration.spec.ts` | PASS 204/204, gồm ca hai Tutor, retry và rollback BIND. |
| Nest local + PGlite, 10:50:22 | `src/post-settlement-support/post-settlement-support.http.spec.ts`, `src/auth/supabase-auth.guard.spec.ts`, `src/lessons/evidence-image.spec.ts` | PASS 43/43. Migration, route limited, quyền, biên nhận, evidence và bất biến Ledger. |
| Runtime kết nối Staging, khoảng 10:51 | `node test/class-lifecycle-group-staging.mjs` | Lần đầu FAIL do harness tìm SQL cũ trong Service. Đã sửa harness và chạy PASS. So thân function đang triển khai và gọi với runtime thật, dùng bảng tạm rollback cho ca nhóm bốn buổi, tách và kiểm quyền. |
| API local + Supabase Staging, 10:52:54 | `node test/post-settlement-support-staging.mjs` | PASS, gồm nhánh chưa posted. |
| Worker/API local + Supabase Staging, 10:37 và replay sau đó | `node artifacts/staging-test/attendance-1794052973223-0d6c8ea3/current-class-ledger-after-deadline.mjs 34507e61-0ec4-40d8-9f50-549e57d26f6a --replay-worker` chạy từ gốc repo | PASS. Lượt replay trong sandbox host mất kết nối trước khi chạy worker, lượt có kết nối Staging chạy đủ và giữ nguyên transaction. |
| Exporter local, đợt 10:50 ngày 29/11 | `export-openapi.mjs --check-class-lifecycle`, `test/openapi.spec.ts`, `test/openapi-auth-v5.spec.mjs` | PASS 60 operation vòng đời, gồm 8 route mới và 6 schema. Vitest 29/29 và Node Auth V5 1/1. Lượt sinh metadata toàn repo dừng tại 22 operation ngoài phạm vi vì thiếu ánh xạ phản hồi. Snapshot giữ nguyên route và schema đã có, bổ sung API mới từ metadata được sinh. |
| Review source workspace local, đợt 11:00 ngày 29/11 | `ocr delegate preview` và `ocr delegate rule` | Chế độ delegation. 8/8 tệp trong lát cắt chọn gồm API và Auth support, migration và hai harness. 222 mục khác ngoài lát cắt hoặc thuộc bộ lọc CLI. Không phát hiện lỗi nghiêm trọng ở phần mới được rà. |
| Bộ Backend tích hợp local, 10:56:40–11:05:05 | `npm.cmd test -- --no-file-parallelism --hookTimeout=60000 --testTimeout=60000 src/classes src/auth src/appeals src/payments src/catalog src/lessons src/learners src/scheduling src/post-settlement-support test/auth-admin-conformance.http.spec.ts test/auth-registry.http.spec.ts test/profiles-phase2.http.spec.ts test/openapi.spec.ts` | PASS 1.798/1.798 trên 122 suite. Các ca Staging có kết quả riêng ở trên. `tsc -p tsconfig.build.json` và `git diff --check` hoàn tất. |

## Điều kiện còn mở

- **BLOCKED xác nhận chi và đối soát bên ngoài.** payOS ghi rõ hãng dùng API production và không cung cấp sandbox riêng. Chưa có môi trường chi ngân hàng được xác nhận cho thử nghiệm. Bằng chứng sandbox nội bộ và trạng thái `PROCESSING` chưa xác nhận tiền đến tài khoản đích hoặc đối soát với nhà cung cấp. Trần điểm hiện tại là 98/100 nếu G3 giữ 8/10. [Môi trường test payOS](https://payos.vn/docs/moi-truong-test/)
- **CHỜ giờ thật của hai lớp.** Direct `d7de3390-d8c1-4680-bbfb-3ef85a05078a` hết cửa sổ khiếu nại lúc 21:00:54.147685 và Class Post `0d17e25b-5cee-4d92-83e6-349eb94bc0b8` lúc 21:46:02.489647. Hai tiến trình `advance` được xác nhận đang chờ lúc 11:01 để dùng state của chính hai ca. Sau lần ghi sổ, runner gọi lại worker và đòi cùng transaction ID. Nếu tiến trình bị ngắt, dùng lệnh `settle --fixture --run-financial-workers` với đúng state sau hạn. Hai mốc được giữ nguyên trên DB. [Runner](../../../apps/api/test/class-lifecycle-journey-staging.mjs#L678)
- **CHƯA XÁC MINH bằng phiên thực.** Chuyển sang limited qua HTTP sau khi nghĩa vụ đã ghi Ledger, luồng onboarding của tài khoản mới và capture cạnh tranh trên một nhóm hợp đồng Staging. Bằng chứng cục bộ và ca rollback không thay cho các điều kiện này.

## Đối chiếu Staging bổ sung từ 11:16

Hai tài liệu Drive giữ nguyên revision ở bảng nguồn. Áp dụng API §§4.3, 4.4.2 và LC-031 cho hai Tutor. Áp dụng §§4.10, 4.12.5, 4.14, 4.15 và phần H/I/K cho phiên hạn chế, quyền nộp minh chứng, nghĩa vụ chưa hoàn thành và bất biến Ledger. Phần G1 còn chứa tiêu chí kích hoạt onboarding độc lập. Lượt này chỉ kiểm điều kiện role và phiên thực sự được dùng trong vòng đời lớp học. Giữ trọng số và mức trừ cũ.

| Ca | Môi trường và giờ VN | Kết quả |
|---|---|---|
| Đăng nhập để lấy phiên limited | API local và Supabase Staging, khoảng 11:20. `node test/post-settlement-support-staging.mjs --require-limited` chạy từ `apps/api`. | Đăng nhập PASS, Auth V5 cấp `business`. Nhánh nộp minh chứng qua `limited` SKIP `AUTH_LOGIN_DID_NOT_ISSUE_LIMITED_SCOPE`. Harness kết thúc trước thao tác nộp, đọc Ledger trước/sau vẫn cùng giao dịch `11b88bf2-20b9-46ef-92c7-a8ef64b2ac5b`, hai dòng ±280.000 đồng, 0 HOLD và 0 hồ sơ nội bộ. [Harness](../../../apps/api/test/post-settlement-support-staging.mjs#L49) |
| Điều kiện đóng nghĩa vụ trước khi cấp limited | Supabase Staging, 11:18:19 và 11:20:10 trước khi tạo lớp LC-031. | Learner và Tutor của lớp đã posted có 7 lớp chưa có Ledger hoặc bằng chứng quyết toán cuối được chấp nhận, gồm đúng 2 lớp đã giữ đến cuối ngày. Cả hai có 0 căn cứ hạn chế từ báo vắng/chấm dứt. Chỉ hoàn tất 2 lớp vào buổi tối vẫn chưa đủ để hai tài khoản này được cấp limited. Kiểm lại lúc 11:23:26 có 0 hồ sơ hoặc file sinh từ operation của nhánh limited và hai lớp được bảo toàn 8 phân bổ held. [Cổng scope](../../../supabase/migrations/20261129115000_auth_v5_discipline_limited_sessions.sql#L7) · [Kiểm chứng lớp cũ](../../../supabase/migrations/20261129124000_prove_legacy_class_finality_for_auth.sql#L102) |
| Chọn giữa hai Tutor đủ điều kiện, BIND và replay | API local + Staging, 11:26:01.523–11:26:59.127. `node artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lc031-two-tutor-stage-20261129.mjs` chạy từ gốc repo. | PASS 9 mốc. Hai Tutor đăng nhập, khai báo và biên nhận hiện hành. Class Post `d60c7d7e-eea7-45a9-9da6-b009e990cf65`, hồ sơ A `00556fe4-878b-4fe1-8619-3fede7a855d6`, B `7ee0c376-d63f-4c4d-8ec2-b306f49b3c87`. Hai POST đồng thời từ Learner nhận 200 và 409. Tutor chọn nhận 403. B chờ trong khi A khóa bài. [Harness](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lc031-two-tutor-stage-20261129.mjs#L207) · [Bằng chứng](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lc031-two-tutor-stage-20261129-evidence.json) |
| Kiểm hai lớp được giữ đến hạn sau LC-031 | Supabase Staging, 11:30:01. | PASS bảo toàn trước hạn. Hai lớp đều giữ đủ 4 khoản, 0 hồ sơ khiếu nại và 0 giao dịch quyết toán. Hai runner còn hoạt động. Hậu kiểm worker, posting và replay cần lượt sau mốc tương ứng. |

### Ledger của ca hai Tutor

Fixture đối chiếu `c2e403bf-dd26-4495-9e0e-cf53628c53b0` là lớp online mới có bốn buổi của Tutor A, kết thúc sát giờ bắt đầu của bài đang xét. Learner không trùng giờ. Solver áp dụng khoảng chuyển buổi 15 phút của Tutor A. Worker chỉ xử lý batch đã đối chiếu đúng yêu cầu của ca này. [Cổng chọn](../../../apps/api/src/classes/classes.controller.ts#L43) · [Khóa chọn](../../../apps/api/src/classes/classes.service.ts#L633) · [Mở khóa khi xung đột](../../../apps/api/src/classes/classes.service.ts#L164)

| Mốc | Trạng thái và Ledger |
|---|---|
| Trước khi chọn | Bài mở, hai ứng tuyển `submitted`, chưa có `selected_application_id`, request hay giao dịch giữ cho bài. |
| Chọn A | Request `fe495ee8-17b5-475b-b729-06260cb6a018` chờ chốt, giữ 160.000 đồng bằng `ceebba89-5228-464a-a488-8f5dc06a989a`. Chọn B nhận 409. |
| Solver từ chối A | A `schedule_conflict`, bài mở lại và không còn choice. Learner nhận đúng một khoản hoàn 160.000 đồng bằng `fb9b13ef-bd59-4201-a43f-ed0cad86e03f`. A có 0 Lesson và 0 phân bổ. B vẫn `submitted` và chưa có request. |
| Learner tự chọn B | Request `826e9eba-56ad-41ef-8fd9-9bd196b4bdb6` `accepted`, bài `matched` đúng B, 4 Lesson và 4 phân bổ giữ. Giao dịch giữ `5f19f121-258a-4194-811a-75c3d62c8109` là 160.000 đồng. |
| Replay | POST A trả receipt 200 cũ và giữ nguyên B. Replay B trả 200. So snapshot trước/sau của hai request khớp, với hai giao dịch của A và một giao dịch của B. Mỗi giao dịch có hai chân ±160.000 đồng, tổng 0. |

Đọc lại trực tiếp Supabase lúc 11:27:57.469 xác nhận hai khoản giữ đều ghi −160.000 vào tài khoản khả dụng của Learner và +160.000 vào escrow. Khoản hoàn ghi chiều ngược lại đúng một lần. Riêng bài có 3 giao dịch và 6 dòng đã posted. Số dư khả dụng của Learner trước ca là 424.000 đồng, sau ca là 104.000 đồng do hai lớp đã BIND giữ tổng 320.000 đồng. Khoản giữ và hoàn tạm của A triệt tiêu nhau. SHA256 của harness `777b8f2e67e00a0c7bc7941fc88b09d00bd9e3d07de4f5f975ff8b2d70de218f`, SHA256 của bằng chứng `7f12a6fe48d6673eb0fc628e1908bfc45d4ec73ae8ab642104984fd3f53ac2ae`.

Đọc độc lập lúc 11:41:55.531 từ `class_applications.class_post_id` → `class_posts.id` và `tutoring_requests.class_application_id` → `class_applications.id` cho đúng bài `d60c7d7e-eea7-45a9-9da6-b009e990cf65`. Bài còn `matched` và pointer vẫn trỏ application B.

| Application trên cùng Class Post | Request và kết quả cuối | Lesson / slot xác nhận / allocation / allocation đang giữ | Quyết toán |
|---|---|---:|---|
| A `00556fe4-878b-4fe1-8619-3fede7a855d6` | `fe495ee8-17b5-475b-b729-06260cb6a018`. Cả application và request là `schedule_conflict`, reserve `refunded`. | 0 / 0 / 0 / 0 | 0. Có một hoàn khoản giữ trước BIND ở bảng trên. |
| B `7ee0c376-d63f-4c4d-8ec2-b306f49b3c87` | `826e9eba-56ad-41ef-8fd9-9bd196b4bdb6`. Application `selected`, request `accepted`, reserve `bound`. | 4 / 4 / 4 / 4 | 0. Có một `escrow_hold` posted, tổng giữ 160.000. |

Riêng bài có đúng một lớp đã BIND. Lớp kề của A `c2e403bf-dd26-4495-9e0e-cf53628c53b0` là fixture riêng. Tính cả lớp kề, hai lớp đã BIND tạo 8 Lesson và 8 phân bổ đang giữ. Không cộng lớp kề vào thành công của bài hai Tutor. [Kiểm Ledger, đọc output](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lc031-two-tutor-stage-20261129-evidence.json) · [Ca kiểm 4 Lesson và 4 phân bổ](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lc031-two-tutor-stage-20261129.mjs#L289)

## Đối chiếu định danh gia hạn, chấm dứt và hoàn tiền lúc 11:42

Hai request gia hạn cùng xuất phát từ lớp gốc `e4713345-ba78-4830-9b17-86cbb7e21961`. Supabase xác nhận hai proposal, hai batch và hai request riêng. Chấm dứt đồng thuận bốn buổi thuộc chính request gia hạn 280.000 đồng. Chỉ đếm một lần quyết toán cho request này.

| Ca và request | Proposal, batch hoặc chấm dứt | Giao dịch đã posted và phân bổ |
|---|---|---|
| Gia hạn **280.000** `34507e61-0ec4-40d8-9f50-549e57d26f6a` | Proposal `79999440-bd3e-42f6-b091-2e92b589c8a4`, batch `c647ae34-0957-4bab-96bf-0df79b7bd8bd`. Chấm dứt đồng thuận `9e12b448-374f-4ed6-8e48-61c3b810a5a7` hiệu lực 10:25:11.682 ngày 28/11, hủy 4 buổi. | Hold `f008e6ad-1278-4e3a-b218-f83e8b781c00` giữ 280.000. Một `class_settlement` `11b88bf2-20b9-46ef-92c7-a8ef64b2ac5b` lúc 10:37:08.209684 ngày 29/11, sau hạn 10:25:50.683. Hai dòng −280.000 escrow và +280.000 Learner, 4/4 refunded, 0 slot confirmed, 0 case nội bộ. |
| Gia hạn **360.000** `d012248c-f8e2-446a-91b0-afe56ed62fed` | Proposal `5b2dc20b-1a13-4d4e-aad4-be922e04f83f`, batch `2426068e-14c8-4062-9922-37c69278b02d`. BIND lúc 10:17:44.740139 ngày 28/11. | Một `escrow_hold` `7a60cc31-8beb-43b0-9f85-75dfa89db258` lúc 10:17:41.034871 ngày 28/11, −360.000 Learner và +360.000 escrow. Bốn Lesson, bốn slot confirmed và bốn allocation còn giữ. Chưa có termination, closeout hoặc `class_settlement`. |
| Direct **160.000** `b82cbce0-307e-45ad-85da-00e1840aff1b` | Chấm dứt đồng thuận `fdc2d242-43e6-4cba-9228-d21c07c7b72b` hủy 3 buổi tương lai. Hồ sơ `464bed2b-8f74-4fc3-8fe2-fb8b8367112a` đóng sớm lúc 13:00:40.371 ngày 28/11. | Một `class_settlement` `6bf9c6c7-2555-451f-82e5-f2abb51d03d4` lúc 13:01:15.119154 ngày 28/11. −160.000 escrow và +160.000 Learner, 4/4 refunded. |

Đối chiếu theo request, proposal, batch, `request_tuition_reservations.initial_transaction_id` và `class_financial_settlements.ledger_transaction_id`. Hai dòng quyết toán thực của bảng thuộc hai request 280.000 và 160.000. Ca 360.000 chứng minh riêng BIND và tiền giữ. Lượt đọc lúc 11:41–11:42 không gọi lại worker. Bằng chứng replay của ca 280.000 lấy từ lần đã chạy và lưu trước. [Gia hạn và chấm dứt qua API](SETTLEMENT_AND_RENEWAL_CHECKPOINT.md#L68) · [Replay 280.000](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/current-ledger-34507e61-0ec4-40d8-9f50-549e57d26f6a-evidence.json) · [Replay 160.000](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/current-ledger-b82cbce0-307e-45ad-85da-00e1840aff1b-evidence.json)

## Điều kiện phiên limited theo đặc tả và dữ liệu hiện tại

API §§4.12.5 và 4.15 cùng phần K yêu cầu căn cứ hạn chế đang hiệu lực của đúng account/role. Mọi nghĩa vụ được chấp nhận phải kết thúc và các hồ sơ liên quan phải đóng. Khi đủ điều kiện, phiên nghiệp vụ cũ của role bị thu hồi. Chủ tài khoản đăng nhập lại bằng method/grant đang bật để nhận phiên limited. Hậu quyết toán, §4.10 và §4.14 cho tiếp nhận kênh hỗ trợ/pháp lý riêng và bảo toàn Ledger. [Bản đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit)

Kiểm trực tiếp Supabase lúc 11:41:26 trên năm account fixture đã định danh. Cả năm scope `business`, không account nào có căn cứ hạn chế đang hiệu lực hoặc đủ điều kiện cấp `limited`. Lượt trước còn có các Tutor thử khác đã đăng nhập `business`. Không có fixture riêng với căn cứ hợp lệ để chạy ca limited thật. Giữ nguyên mọi căn cứ hạn chế và nghĩa vụ hiện có. Một tài khoản riêng phải đi qua sự kiện nghiệp vụ hợp lệ rồi chốt đủ mọi lớp và hồ sơ liên quan trước khi thử đăng nhập lại. [Cổng căn cứ](../../../supabase/migrations/20261129115000_auth_v5_discipline_limited_sessions.sql#L7) · [Lọc phiên Auth](../../../apps/api/src/auth/supabase-auth.guard.ts#L47)

| Môi trường và ca | Kết quả kiểm chứng |
|---|---|
| SQL PGlite cục bộ, kiểm cấp phiên | PASS 3 ca. `complete authoritative legacy`, `scope-safe reauth`, `time-bounded formal`. Quy trình mở session thật ở tầng SQL cấp `limited` khi fixture có đủ căn cứ và nghĩa vụ đã quyết toán. SQL giữ account còn nghĩa vụ ở `business` và chỉ thu hồi phiên của đúng role. Dữ liệu cấp phiên ở DB cô lập. [Ca cấp phiên](../../../apps/api/src/auth/auth-v5-runtime.migration.spec.ts#L242) |
| Nest HTTP và PGlite cục bộ, hồ sơ minh chứng | PASS 2 ca. `acknowledges a limited-session owner`, `keeps case and evidence`. `authenticate` trả principal `limited` từ fixture. Controller, guard và migration thật kiểm quyền nộp/đọc của Learner và Tutor, 404 giữa hai chủ hồ sơ, Admin đọc đúng quyền và không đổi Ledger. [Biên Auth giả lập](../../../apps/api/src/post-settlement-support/post-settlement-support.http.spec.ts#L103) · [Tutor upload và đọc](../../../apps/api/src/post-settlement-support/post-settlement-support.http.spec.ts#L153) |
| API local kết nối Staging, Learner phiên `business` | PASS từ lượt 10:52. Hồ sơ riêng `7508b47b-a130-42ad-8576-033a3268061e`, file `3972789a-4fb8-4fa8-a26e-19061ef69473`. Learner và Admin đọc được, Tutor bên kia nhận 404. |
| API local kết nối Staging, Tutor phiên `business` | PASS lúc 11:46:35.139. `node test/post-settlement-support-staging.mjs --tutor` từ `apps/api`. Hồ sơ `ff95d4b2-434c-40c5-87da-41b66bb79433`, file `1859dff2-4ad2-46d7-8397-641af15d67c7` trên request 280.000. Tutor và Admin đọc cùng hash `58780f87f4afb2ced1e255ffb32076fe32745fb2f8f82bfc103d022330dd40e8`. Learner nhận 404 nếu đọc hồ sơ hoặc file của Tutor. Replay trả cùng biên nhận. Nhánh thử lớp chưa posted được lọc ra để giữ nguyên fixture đợi hạn. [Harness](../../../apps/api/test/post-settlement-support-staging.mjs#L49) |
| API local kết nối Staging, phiên `limited` thật | SKIP do thiếu role fixture có căn cứ hạn chế hiệu lực và nghĩa vụ đã xong. Không cấp điểm. |

Lệnh cục bộ từ `apps/api` `npm.cmd test -- --no-file-parallelism --hookTimeout=60000 --testTimeout=60000 src/auth/auth-v5-runtime.migration.spec.ts src/post-settlement-support/post-settlement-support.http.spec.ts -t 'complete authoritative legacy|scope-safe reauth|time-bounded formal|acknowledges a limited-session|keeps case and evidence'` chạy từ 11:46:16, PASS 5 ca trên 2 suite. 25 ca khác SKIP theo bộ lọc.

Đọc độc lập Staging lúc 11:48:10.933 sau ca Tutor xác nhận cùng `class_settlement` `11b88bf2-20b9-46ef-92c7-a8ef64b2ac5b`, một lần posting, hai dòng ±280.000, tổng 0 và 0 HOLD hoặc khiếu nại nội bộ. Hai hồ sơ hỗ trợ và hai file thuộc quyền riêng của hai bên trong cùng một lớp đã posted. Đếm một lần quyết toán. Lượt này thay đổi hai tệp kiểm thử và báo cáo. Chỉ sinh hồ sơ và file trên fixture 280.000 đã chốt. Hai runner theo dõi mốc 21:00:54 và 21:46:02 còn hoạt động tại thời điểm kiểm, chưa chạy worker cho hai lớp trong lượt này.

## Kiểm toán lịch, điểm danh và hủy lớp từ 11:54

Đối chiếu độc lập G5–G7 theo API §§4.4.2, 4.5.1, 4.6, 4.8 và 4.9, cùng phần E, F, G.1–G.2 và H.1 của Kiểm soát vòng đời lớp học. Cả hai revision Drive giữ nguyên như bảng nguồn. Graphify cung cấp sơ đồ tra cứu cũ, kết luận trong bảng dựa trên source và lượt kiểm hiện tại. Hai ca Tutor và hai lớp đợi quyết toán tối nay nằm ngoài lượt kiểm này.

| Mã kiểm toán | Đặc tả → mã | Bằng chứng và kết quả |
|---|---|---|
| LC-015 · Gộp khối và tách đúng nhóm | Gộp chuỗi cùng request và liền giờ, bỏ qua hình thức, địa chỉ/phòng và meeting URL. `LessonsService.detail` gọi `lesson_attendance_group`. Hủy buổi giữa làm tách ngay, không cập nhật nhóm độc lập. [API đọc](../../../apps/api/src/lessons/lessons.service.ts#L223) · [Projection](../../../supabase/migrations/20261128103000_attendance_intent_group_revision.sql#L4) | PASS trên Staging bằng bảng tạm đã rollback. So nguyên thân function đang chạy và quyền runtime, thử 5 buổi cùng request với cả online và tại nhà, một lớp khác liền giờ, một nhóm sau khoảng trống. Sau khi loại buổi thứ hai, nhóm trước thành singleton, nhóm sau đổi revision, lớp khác và nhóm cách quãng giữ nguyên. [Harness Staging](../../../apps/api/test/class-lifecycle-group-staging.mjs) |
| LC-030 · Hủy buổi giữa khi đang dạy và giải phóng lịch | Hủy ngay nếu còn dưới 24 giờ và trước hoặc trong buổi. Giải phóng lịch bận của hai bên nếu buổi chưa bắt đầu, giữ lịch lịch sử nếu đang diễn ra. Chỉ ghi lại completion window của nhóm chịu tác động. [RPC báo vắng](../../../supabase/migrations/20261127150000_absence_cancellation_lifecycle.sql#L188) · [Trigger tách](../../../supabase/migrations/20261127152002_completion_windows_on_schedule_split.sql#L4) | PASS cục bộ với `AbsenceNoticesService`, receipt và SQL PGlite. Buổi A đang diễn ra thì hủy B, C–D có mốc nhóm mới, buổi độc lập giữ nguyên deadline. Hai `timetableVersion` tăng một lần cho buổi B. Giữ bằng chứng A, N, ordinal và phân bổ. Replay trả biên nhận gốc, lệnh báo vắng mới cho B đã hủy trả 409. Lượt đầu gọi thẳng RPC khi replay và nhận guard `DA009`; đã sửa bài kiểm để đi qua service vốn giữ receipt. [Ca gộp, tách và replay](../../../apps/api/src/lessons/absence-cancellation.migration.spec.ts#L196) |
| LC-020/021 · Learner xác nhận và nghĩa vụ checkout | Learner xác nhận hợp lệ trong cửa sổ completion kể cả thiếu report/checkout. Chỉ buổi/khối trước còn nghĩa vụ và chưa có kết quả hợp lệ mới chặn check-in sau. [Cửa sổ completion](../../../supabase/migrations/20261127152001_lesson_completion_windows.sql#L18) · [Xác nhận](../../../apps/api/src/lessons/completion-outcome.migration.spec.ts#L100) | PASS local. Xác nhận đúng hạn không cần checkout, worker chỉ gán timeout cho buổi chưa có kết quả, replay giữ `completed` và `not_completed`. Capture checkout đã chuẩn bị bị chặn khi kết quả đã chốt hoặc buổi đã hủy, không phát sinh event hay evidence `ready` mới. Ca capture dùng SQL thực với trạng thái outcome do fixture cung cấp. [Capture](../../../apps/api/src/lessons/attendance-capture.migration.spec.ts#L401) |
| LC-028 · Giữ nguyên outcome sau phán quyết | Trước bản sửa, cả hai bên chấp nhận phán quyết canonical sớm trong cửa sổ completion thì phán quyết đã chốt. `confirm_lesson_teaching` vẫn có thể ghi kết quả Learner trái ngược và trả thành công nếu chưa có outcome ban đầu. Sau bản sửa, kiểm kết quả canonical đã chốt trong cùng transaction sau khóa request và Lesson, giữ hành vi khi phán quyết còn sơ bộ. [Migration 132000](../../../supabase/migrations/20261129132000_lock_completion_after_canonical_decision.sql#L13) | Đã tái hiện FAIL bằng hai lần gọi RPC chấp nhận phán quyết thật trong PGlite. PASS sau sửa với quyết định sơ bộ, quyết định ban đầu đã chung thẩm sớm và quyết định cuối sau khi mở lại. Lệnh Learner trả `TF004`, không ghi kết quả trái ngược. [Regression canonical](../../../apps/api/src/lessons/completion-outcome.migration.spec.ts#L144) |
| LC-019 · Mốc cuối lớp khi hủy tự nguyện | Mốc khóa là `starts_at` chính thức của buổi cuối theo lịch gốc. Guard cũ yêu cầu còn buổi tương lai, khóa sớm khi buổi cuối đã hủy nhưng buổi trước đang dạy. Bản sửa xét cả buổi còn đang diễn ra và chưa có outcome hợp lệ. Phán quyết đang xem xét lại vẫn giữ nghĩa vụ, phán quyết chung thẩm mới đóng. [Migration 131000](../../../supabase/migrations/20261129131000_class_termination_ongoing_obligation.sql#L4) | Đã tái hiện FAIL trước sửa. PASS cục bộ với buổi cuối đã hủy, buổi trước đang dạy, và lớp đã hết nghĩa vụ. Từ giờ bắt đầu buổi cuối, tạo, đồng ý, từ chối và xác nhận bị chặn. Yêu cầu chưa hiệu lực đọc `expired`, giữ lịch và không ghi tác động hủy. Đường `DELETE /api/classes/:classId` chỉ xử lý bài đăng mở chưa có cam kết. [Hồi quy cutoff](../../../apps/api/src/lessons/class-voluntary-termination.migration.spec.ts#L96) · [Guard hủy bài đăng](../../../apps/api/src/classes/learner-class-cancellation.service.ts#L51) |

Đọc schema Staging lúc 12:04:08.634 xác nhận sáu function trên có trong `tnm_private`. `tnm_backend` được gọi các entrypoint cần thiết. `split_lesson_completion_windows` chạy qua trigger và runtime không có quyền gọi trực tiếp. Các ca cục bộ có fixture PGlite hoặc Nest với dependency khoanh phạm vi. Ca nhóm hỗn hợp trên Staging chỉ dùng bảng tạm. Race giữa capture thật và hủy trên hợp đồng Staging, cùng ca trên thiết bị thật, chưa được nghiệm thu.

| Lệnh và môi trường | Kết quả |
|---|---|
| Local `apps/api` · `npm.cmd test -- --no-file-parallelism --hookTimeout=60000 --testTimeout=60000 src/lessons/absence-cancellation.migration.spec.ts src/lessons/class-voluntary-termination.migration.spec.ts src/lessons/completion-outcome.migration.spec.ts src/lessons/attendance-capture.migration.spec.ts src/lessons/completion-appeals.migration.spec.ts src/lessons/completion.service.spec.ts` | PASS **108/108**, 6 suite, 0 skip. Bắt đầu 12:10:54, 46,42 giây. |
| Local `apps/api` · `npm.cmd test -- --no-file-parallelism --hookTimeout=60000 --testTimeout=60000 src/lessons/class-voluntary-termination.migration.spec.ts src/lessons/lessons-status.migration.spec.ts` | PASS 11/11, 0 skip, 12:10:36. Có ca trùng với lượt 108. |
| Local `apps/api` · `.\node_modules\.bin\tsc.cmd -p tsconfig.json --noEmit --pretty false` và chạy lại `src/lessons/absence-cancellation.migration.spec.ts` | Lượt đầu typecheck báo thiếu kiểu dữ liệu của một truy vấn fixture. Đã bổ sung kiểu, typecheck PASS và suite PASS 10/10 sau thay đổi lúc 12:14:14. |
| Staging `apps/api` · `node test/class-lifecycle-group-staging.mjs` | PASS kiểm function, quyền runtime và dữ liệu tạm gộp/tách hỗn hợp. Đã rollback. |
| Staging, từ gốc repo · `node artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lifecycle-cutoff-finality-dry-run.mjs 20261129131000_class_termination_ongoing_obligation.sql 20261129132000_lock_completion_after_canonical_decision.sql` | PASS lúc 12:10:58.066. Hai định nghĩa mới khớp schema, cùng owner và quyền cũ. Sau rollback, hash function trở lại đúng giá trị trước lượt thử. Lệnh không thao tác trên bản ghi lớp. [Harness rollback](../../../artifacts/staging-test/attendance-1794052973223-0d6c8ea3/lifecycle-cutoff-finality-dry-run.mjs) |

SHA256 migration 131000 `6e1ac9895fc70176fb0fb22866055d4a4d51a028787cb664a8fd417c88e4ff86`. SHA256 migration 132000 `e1b66b077b9ba23b08253ccd20e969fc6bcc6611dace7d64e8c078f3f0b4922b`. Nhánh `rebuildallsrouce`, HEAD `2ac2794fde3fcf10d2cf0949fafd353eb677976d`. Dirty delta của lượt này gồm 2 migration mới, bốn tệp hồi quy buổi học và một harness gộp/tách Staging, cùng cập nhật báo cáo. Harness rollback nằm trong `artifacts/`. Các thay đổi dang dở từ trước được bảo toàn.

Điểm giữ **95/100**. Hai migration mới ở worktree. Kiểm thử local và dry run xác nhận sửa source và tương thích schema. Điểm trừ G5–G7 còn giữ do chưa có lượt nghiệm thu sau khi áp dụng migration lên Staging, thiếu ca capture/hủy thật và phiên limited. Hai fixture 21:00:54 và 21:46:02 không được dùng trong đợt kiểm này.
