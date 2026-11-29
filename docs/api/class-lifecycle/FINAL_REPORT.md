# Trạng thái nghiệm thu vòng đời lớp học

## Điểm kiểm chứng ngày 29/11/2026

**91,25/100 trên thang G0–G10 hiện hành.** Mốc trước là 88,75/100. Khối lượng kiểm thử ở hai mốc có phần trùng nhau. Điểm dưới đây phản ánh bằng chứng mới và vẫn giữ nguyên trọng số, kể cả mục thiếu sandbox.

| Nhóm | Trước | Hiện tại | Bằng chứng bổ sung |
|---|---:|---:|---|
| G0 | 4,5/5 | 4,75/5 | Đồng bộ và đọc lại đúng các mục kiểm duyệt trong ba tài liệu Drive. Còn truy vết OCR toàn bộ. |
| G1 | 8/10 | 9/10 | Hai văn bản nội bộ của mỗi vai trò đã phát hành riêng trên Staging. HTTP xác nhận đúng version/hash, từ chối version cũ, từ chối tài liệu sai vai trò, yêu cầu chấp thuận rõ ràng và phát lại đúng biên nhận. |
| G2 | 13,25/15 | 14/15 | HTTP chặn Toán tiểu học ở cả hai đường công bố, xác minh quyền Admin và chống replay. Class Post hợp lệ tự công bố, bài có liên hệ công khai vào Admin với mã PUBLIC_CONTACT. Ca consent tạo snapshot riêng với hai biên nhận mỗi vai trò, đồng thời phát hiện Learner thiếu khai báo vẫn qua cổng cũ. Còn nghiệm thu cổng chặn, Offering, báo cáo theo revision và snapshot dương tính đủ hồ sơ. |
| G3 | 7,5/10 | 8/10 | Hai lần gián đoạn sandbox nội bộ, trước và sau khi nhận callback, phục hồi về một bút toán credit và một provider event cho mỗi giao dịch. Điều phối callback riêng và chuyển tiếp hàng đợi đã xác minh ở migration. PayOS và chi ngân hàng thật vẫn BLOCKED do thiếu sandbox. |
| G4–G10 | 55,5 | 55,5 | Giữ điểm trước. Phiên business và đọc lịch sử hạn chế đã chạy thật qua HTTP. Chưa nghiệm thu người dùng chuyển sang phiên limited trên Staging hoặc Ledger cuối của hai lớp đang chờ. |
| **Tổng** | **88,75/100** | **91,25/100** | Chưa đạt mục tiêu 99/100. |

[Bản đặc tả API §4.1–4.2](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Kiểm soát vòng đời phần A](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) · [Chính sách và Điều khoản C.1](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit) · [Tiêu chí và kiểm thử](PUBLICATION_MODERATION_SPEC.md)

Mười chín migration đã ghi vào lịch sử Staging so với mốc 82,5. Sáu migration bổ sung xử lý mục đích dọn lớp chính xác theo tài khoản, snapshot pháp lý, điều phối provider sandbox, phân loại chương trình học, phiên giới hạn và kiểm duyệt Class Post. Mỗi giao dịch áp dụng xác minh fingerprint Ledger. Bốn văn bản Staging dùng phiên bản `staging-internal-1.0-20261127`. Bản sửa C.1 trên Drive chưa phát hành thành phiên bản mới cho tài khoản.

```mermaid
flowchart LR
  A["Class Post hoặc Offering"] --> B["API kiểm tra quyền, hồ sơ, danh mục, giá và lịch"]
  B --> C["Supabase xét nội dung và lịch sử theo revision"]
  C -->|Đủ điều kiện| D["Công bố"]
  C -->|Có tín hiệu| E["Admin xem đúng phiên bản trong 24 giờ"]
  E -->|Chủ gửi bản sửa| C
  E -->|Quyết định có căn cứ| D
  D -->|Đã BIND| F["Lịch lớp, escrow và Ledger tiếp tục"]
```

Sơ đồ thể hiện đặc tả đồng bộ từ Drive. Bằng chứng Staging đã xác minh nhánh tự công bố và đưa vào hàng Admin của Class Post. Nhánh tự kiểm duyệt Offering và báo cáo trên revision còn mở.

## Kiểm thử lại sau mốc 82,5 · 28–29/11/2026

**88,75/100 điểm đã kiểm chứng. Hai lớp chờ hết cửa sổ khiếu nại trước khi đối soát Ledger.** Phạm vi là Backend API, Supabase, kiểm thử và OpenAPI. Điểm nền là 82,5/100 trên commit `2ac2794`. Lượt này chỉ cộng điểm ở những phần đủ bằng chứng. Phần xử lý giờ thật dùng tài khoản fixture đã chỉ định và tài liệu thử được lưu qua API thật.

### Các sai lệch đã xử lý

| Nhóm | Thay đổi | Kiểm chứng |
|---|---|---|
| G2 | Cổng xung đột trường xét quan hệ công tác đang còn hiệu lực độc lập với chức danh hiện tại. | Hồi quy đủ cổng tạo yêu cầu, giữ tiền và BIND, gồm hợp nhất trường, kết thúc công tác và Learner không theo học. |
| G4 | Learner và Tutor nhận thông báo khi yêu cầu đã vào hàng đợi nhưng thất bại hoặc hết hạn. | Kiểm thử ghi cùng giao dịch, phát lại không trùng, rollback đồng thời. Adapter HERE và solver chạy với địa điểm công cộng TP.HCM. Lượt sau trả 449 giây, loại khoảng cách 1 giây, nhận đúng biên 449 giây và kiểm online 899/900 giây độc lập khỏi tuyến đường. Hai kết nối PostgreSQL trên Staging xác nhận khóa chung Learner và hai ràng buộc chống trùng lịch, không ghi hàng. |
| G5 | Tutor có thể gửi revision đã đọc khi tạo capture. Buổi cũ có chứng cứ lịch đầy đủ được phục hồi cửa sổ completion theo đúng lịch gốc. | Capture stale bị từ chối trước khi cấp evidence. Rollback và áp dụng thật chỉ khôi phục 12 cửa sổ của lớp fixture `e4713345-ba78-4830-9b17-86cbb7e21961`. Worker ghi `not_completed` khi hết hạn bằng thời điểm thật. |
| G6 | Admin xác minh hủy theo quyết định pháp lý, giải phóng lịch tương lai ngay. Hệ thống giữ căn cứ HOLD và kiểm toán trước khi giải ngân. | Phiên thật và SQL rollback Staging xác nhận bốn lịch tương lai được giải phóng, yêu cầu tự nguyện đang chờ được thay thế, hai bên có thông báo và Ledger giữ nguyên. Chứng cứ pháp lý chỉ là fixture rollback. Test riêng sau cutoff giữ buổi đang diễn ra để kiểm toán, chặn check-in mới và ẩn link họp khỏi API. |
| G6 · Vi phạm | Bộ đếm theo tháng lịch Việt Nam bắt đầu từ lần vi phạm đủ căn cứ đầu tiên. Lần 5 cảnh cáo, lần 6 chặn nghĩa vụ mới đến hết kỳ. | Tính khi Admin xác minh, tính lại theo phán quyết sau khiếu nại. Hồi quy có cuối tháng, năm nhuận, biên kỳ và tách căn cứ hạn chế. |
| G7 | Hồ sơ còn mở nhận phản hồi sau phán quyết. Tài liệu chính và homework khiếu nại riêng theo từng nghĩa vụ. | Phán quyết chỉ sửa điểm, giữ hạn và tệp. Miễn trừ dùng hồ sơ vi phạm gốc. Nhánh Ledger độc lập chuyển đối soát khi Admin xác nhận sai lệch. |
| G7 · SLA Admin | Hồ sơ chưa có phán quyết khi quá 24 giờ sẽ phát một cảnh báo trong ứng dụng cho Admin đang hoạt động. Mốc SLA và HOLD giữ nguyên. | 56/56 ca thuộc ba suite tập trung. Tạo cảnh báo và đánh dấu hồ sơ cùng giao dịch, chống trùng khi worker chạy lại. Migration `20261129100000` đã áp dụng trên Staging sau rollback. |
| G8 | Kết quả đã dạy mâu thuẫn với xác minh vắng được giữ tiền kèm một mục đối soát. | Hồi quy phát hiện trước và sau closeout, không ghi thêm bút toán khi dữ liệu còn mâu thuẫn. |
| G9 | OpenAPI bổ sung các thao tác mới và API đọc chi tiết, danh sách, thống kê theo kết quả giảng dạy có hiệu lực. | 40 operation trong trình kiểm tra có chọn lọc. Buổi hoàn thành nhất quán giữa lọc, phân trang và chi tiết. Buổi đã hủy lịch vẫn giữ trạng thái hủy. |

**Đối chiếu Staging.** Mười ba migration mới từ `20261128101000` đến `20261129100000` đã chạy thử rollback rồi được ghi vào lịch sử đúng project. Sổ Ledger giữ nguyên fingerprint trong các giao dịch áp dụng migration. Bộ hồi quy mới nhất đạt **876/876 ca trên 80 suite**, gồm cảnh báo SLA. TypeScript đạt. Lượt tập trung sau thay đổi link đạt **29/29 ca** trên ba suite có phạm vi trùng một phần.

### Hai hành trình cùng request

| Nguồn lớp | Request và buổi đầu | Trạng thái |
|---|---|---|
| Direct Offering online | Request `d7de3390-d8c1-4680-bbfb-3ef85a05078a`, Lesson đầu `1d39ae15-15f2-4a2a-a21b-40705d0a4d07`, 20:45–21:00 giờ Việt Nam | BIND qua HTTP, bốn lịch, giữ một lần 240.000 đồng sandbox và đọc lại hai tệp. Check-in 20:45:18 và checkout 21:00:29 verified qua API, đầy đủ hai đối tượng Storage cho mỗi lượt. Learner xác nhận hoàn thành buổi đầu, hai bên chấm dứt ba buổi sau. Closeout 28/11 lúc 21:00:54.147. Hạn khiếu nại tới 29/11 lúc 21:00:54.147, tiền vẫn held. |
| Class Post tại nhà | Request `0d17e25b-5cee-4d92-83e6-349eb94bc0b8`, Lesson đầu `d5d93762-3f6b-47ad-8c70-64e09e54514e`, 21:30–21:45 giờ Việt Nam | Learner đăng, Admin duyệt, Tutor ứng tuyển, Learner chọn. BIND qua HTTP, bốn lịch, giữ một lần 160.000 đồng sandbox và đọc lại hai tệp. Check-in 21:30:24 và checkout 21:45:38 verified, đủ hai đối tượng Storage cho mỗi lượt. Learner xác nhận hoàn thành buổi đầu, hai bên chấm dứt ba buổi sau. Closeout 28/11 lúc 21:46:02.489. Hạn khiếu nại tới 29/11 lúc 21:46:02.489, tiền vẫn held. |

Kịch bản xét một buổi được xác nhận giảng dạy và ba buổi tương lai hủy theo đồng thuận trên từng request. Bằng chứng điểm danh sử dụng ảnh và GPS fixture được đánh dấu rõ, lưu qua luồng API và Storage Staging. Quyết toán cần các outcome chính thức, closeout, hết cửa sổ 24 giờ khi hai bên không khiếu nại và đối soát giao dịch sau khi worker chạy. Không rút ngắn cửa sổ hoặc cập nhật thẳng kết quả cuối.

Hai snapshot phí tại BIND đều là 10%. Số đối chiếu dự kiến của Direct Offering là Tutor 54.000, phí sàn 6.000 và hoàn Learner 180.000 đồng. Số đối chiếu dự kiến của Class Post là Tutor 36.000, phí sàn 4.000 và hoàn Learner 120.000 đồng. Chỉ ghi PASS khi API Admin và DB xác nhận đủ các bút toán đó. Lượt đọc DB lúc 21:46:41 ngày 28/11 xác nhận hai lớp đều có một buổi hoàn thành, ba buổi hủy, 0 khiếu nại, 0 giao dịch quyết toán và cổng ghi sổ chưa mở.

Đọc lại Staging lúc 02:08 ngày 29/11 cho cùng kết quả. Hai runner còn hoạt động và có lưu checkpoint. Sau hạn thật của từng lớp, runner chạy worker tài chính, rồi đọc giao dịch và chi tiết bút toán bằng phiên Admin. Chưa đánh dấu hoàn tất và chưa cộng điểm Ledger.

### Điểm tại thời điểm đã closeout hai lớp

| Nhóm | Mốc 82,5 | Điểm đang có | Hạng mục còn thiếu |
|---|---:|---:|---|
| G0 · Đặc tả và truy vết | 4,5/5 | 4,5/5 | Chưa rà toàn bộ từng tệp theo OCR. |
| G1 · Hợp đồng và dữ liệu nền | 8/10 | 8/10 | Chưa ban hành văn bản vai trò và hoàn thành onboarding giới hạn. |
| G2 · Tạo lớp, duyệt bài, consent | 12,5/15 | 13,25/15 | Guard trường đã sửa. Còn phân loại tiểu học, kiểm duyệt ngoại lệ và đủ snapshot pháp lý. |
| G3 · Funding và giữ tiền | 7,5/10 | 7,5/10 | Nạp/rút qua provider và đối soát kết quả `UNKNOWN`. |
| G4 · Lịch, BIND và gia hạn | 9/10 | 9,75/10 | Có routing thật qua solver và bằng chứng khóa hai kết nối. Ca BIND với hai Tutor khác nhau vẫn BLOCKED do thiếu Tutor fixture thứ hai đủ điều kiện và có Offering. |
| G5 · Điểm danh và tài liệu | 8,5/10 | 9,5/10 | Cả hai hình thức đã check-in và checkout qua HTTP với ảnh/GPS fixture lưu Storage. Còn nghiệm thu capture trên thiết bị thật và race đổi biên nhóm trên Staging. |
| G6 · Báo vắng và chấm dứt | 8,75/10 | 9,75/10 | Có thi hành pháp lý và bộ đếm. Còn phiên giới hạn khi role bị khóa và nghiệm thu điều kiện pháp lý với hồ sơ thật. |
| G7 · Completion và khiếu nại | 8,5/10 | 9,5/10 | Đã sửa phản hồi, intake độc lập và thêm cảnh báo SLA. Còn race khiếu nại sống và 24 giờ im lặng sau phán quyết Admin. |
| G8 · Phạt, bồi hoàn và Ledger | 8,5/10 | 8,75/10 | Đã có đối soát khi dữ liệu mâu thuẫn. Chờ cả hai bút toán quyết toán qua giờ thật. |
| G9 · Quyền, OpenAPI và vận hành | 4/5 | 4,75/5 | Contract và trạng thái giảng dạy nhất quán hơn. Staging xác nhận 9 quyền EXECUTE cho Backend, 18 từ chối với anon/authenticated, 5 bảng có RLS và 60 kiểm tra quyền bảng bị từ chối. Còn Realtime, Storage và phiên giới hạn đầy đủ. |
| G10 · Nghiệm thu tích hợp | 2,75/5 | 3,5/5 | Hai lớp mới đã qua BIND, điểm danh, hoàn thành, chấm dứt và closeout. Còn giao dịch cuối trên cùng request. |
| **Tổng** | **82,5/100** | **88,75/100** | Số thực đo đến closeout, có cảnh báo Admin và kiểm chứng thêm về xếp lịch. Còn 1,25 điểm tới mục tiêu. |

```mermaid
flowchart LR
  A["Direct Offering: Learner gửi yêu cầu, Tutor đồng ý"] --> C["Learner giữ học phí sandbox"]
  B["Class Post: Admin duyệt, Tutor ứng tuyển, Learner chọn"] --> C
  C --> D["Worker BIND: bốn buổi và bốn khoản phân bổ"]
  D --> E["Điểm danh, tài liệu và xác nhận buổi đầu"]
  E --> F["Chấm dứt ba buổi sau theo đồng thuận"]
  F --> G["Closeout và cửa sổ khiếu nại 24 giờ"]
  G --> H["Worker ghi Ledger: thu nhập, phí và hoàn tiền"]
```

**BLOCKED cổng thu chi ngoài.** Cấu hình có các biến PayOS nhưng cờ PayOS đang tắt. Các ca trên chỉ dùng ví sandbox nội bộ. Mục provider ngân hàng, đối tác quyên góp và bước phát hành văn bản chấp thuận theo vai trò vẫn theo điều kiện riêng.

## Đánh giá commit đã đẩy · 28/11/2026

**82,5/100 điểm khớp với prompt. Chưa đủ điều kiện nghiệm thu Backend API và Supabase.** Điểm bao phủ 11 nhóm G0–G10 và đối chiếu 17 nhóm ca ở mục 12 của prompt. Mốc 90/100 là điểm của checkpoint tích hợp trước. Lần này chấm lại từ mã nguồn đã đẩy, kiểm thử mới và bằng chứng Staging của từng bước. Điểm giảm 7,5 do các khoảng trống được xác định lại, đặc biệt ở cổng pháp lý, điểm danh, khiếu nại và nghiệm thu trọn luồng. [Thang điểm](CONFORMITY_AUDIT.md) · [Checkpoint trước](SETTLEMENT_AND_RENEWAL_CHECKPOINT.md)

- Nguồn đã chấm gồm prompt `tutornearme_backend_codex_prompt.md` (472 dòng, SHA-256 `95F7EB8C42540A429C2F6BE981D13DD4DEA2AD5F30C878E0C1AB978D1DD76E41`), API Spec, Vòng đời lớp học, Chính sách và Điều khoản cùng các quyết định bổ sung của chủ dự án. Revision Drive được đọc lại ngày 28/11 và ghi ở cuối mục này. [API Spec](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) · [Chính sách và Điều khoản](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit)
- Bản chấm là `2ac2794fde3fcf10d2cf0949fafd353eb677976d` trên `rebuildallsrouce`. GitHub đã xác nhận SHA của nhánh. Commit gồm 191 tệp Backend API, công cụ kiểm thử, tài liệu và migration. Phạm vi là API local và Supabase Staging. Frontend, triển khai eKYC, xếp hạng, Rewards, quyên góp, Docker và Production nằm ngoài mẫu số. Tích hợp nạp/rút trong đặc tả vẫn được tính theo mức bằng chứng hiện có. [Commit GitHub](https://github.com/doquockhanh12/TutuorNearMe/commit/2ac2794fde3fcf10d2cf0949fafd353eb677976d)

### Bảng điểm

Trọng số lấy từ hồ sơ chấm hiện có. Mỗi dòng cho điểm theo phần đã triển khai và mức đã kiểm chứng. Các ca cục bộ, HTTP thật, race PostgreSQL, quyền và đối soát được ghi riêng bên dưới.

| Nhóm | Điểm | Căn cứ và phần thiếu |
|---|---:|---|
| G0 · Đặc tả và truy vết | 4,5/5 | Cố định SHA, revision và phạm vi. Có ma trận luồng và đối chiếu 70 migration. Lượt OCR toàn commit vượt thời hạn, còn thiếu review từng tệp. |
| G1 · Hợp đồng và dữ liệu nền | 8/10 | Có cấu trúc request/Lesson, tiền chính xác và biên nhận chấp thuận theo vai trò. Staging chưa có cặp văn bản đã ban hành. Chưa nối đầy đủ phiên onboarding giới hạn vào luồng bắt buộc chấp thuận. |
| G2 · Tạo lớp, duyệt bài, consent | 12,5/15 | Hai đường tạo lớp chốt lịch thật. Danh mục và hồ sơ nghề nghiệp có kiểm thử. Guard xung đột trường phụ thuộc chức danh hiện tại; thiếu phân loại tiểu học tại cổng và snapshot đầy đủ khai báo/cam kết hai bên. Kiểm duyệt ngoại lệ còn thiếu. |
| G3 · Funding và giữ tiền | 7,5/10 | Đã giữ đúng tiền cho Direct, Class Post và gia hạn. Callback thành công qua loopback trong sandbox nội bộ. Chưa có chứng cứ kết nối PayOS qua API chạy thật và xử lý đủ trạng thái kết quả chưa xác định (`UNKNOWN`). |
| G4 · Lịch, BIND và gia hạn | 9/10 | Có batch, chốt lịch và cả hai chiều gia hạn. Tutor cách ít nhất 15 phút khi một trong hai buổi liền nhau là online; chỉ tính tuyến đường cho cặp tại nhà, Learner chỉ kiểm trùng giờ. Còn thiếu thông báo thất bại trong một số nhánh và bằng chứng race giữa hai Tutor hoặc tuyến HERE trực tiếp. |
| G5 · Điểm danh và tài liệu | 8,5/10 | Đã có nhóm điểm danh, capture online/tại nhà, deadline tài liệu và test Storage thật. Client chưa gửi được revision của nhóm đã đọc khi tạo intent. Chưa có lượt điểm danh và dạy đủ tới quyết toán trên hai lớp mở mới. |
| G6 · Báo vắng và chấm dứt | 8,75/10 | Bằng chứng thực thi có thu hồi khi chờ hủy, khóa thao tác sau hủy và giữ lịch sử/khiếu nại. Báo vắng muộn hủy ngay, kể cả đang diễn ra. Thiếu luồng thi hành quyết định pháp lý cạnh tranh với yêu cầu tự nguyện và giới hạn theo số lần chấm dứt đơn phương. |
| G7 · Completion và khiếu nại | 8,5/10 | Có hồ sơ canonical, HOLD ngay khi đơn hợp lệ và chốt sớm sau hai xác nhận. Một số khiếu nại độc lập chưa mở qua API. `respond` bị khóa khi có phán quyết đầu dù hồ sơ còn mở; `reconsider` theo chứng cứ mới là thao tác riêng. |
| G8 · Phạt, bồi hoàn và Ledger | 8,5/10 | Công thức phạt, bồi hoàn và phí đã có kiểm thử SQL. Staging xác nhận một lần hoàn toàn bộ, Ledger cân đối. Một số mâu thuẫn nghiệp vụ giữ tiền nhưng chưa tạo mục đối soát. Chưa xác nhận quyết toán hỗn hợp và lỗi provider trên Staging. |
| G9 · Quyền, OpenAPI và vận hành | 4/5 | Có guard và quyền RPC kiểm tra thật. Bản OpenAPI lưu trong repo thiếu route xác nhận phán quyết. Còn ca quyền theo vai trò bị hạn chế, RLS, Storage và Realtime cần kiểm đủ. |
| G10 · Nghiệm thu tích hợp | 2,75/5 | Hai đường mở lớp đã BIND và có ca riêng đóng hồ sơ sớm, hoàn tiền thật trên Staging. Hai đường dạy thành công rồi closeout và Ledger cùng request vẫn là 0/2. |
| **Tổng** | **82,5/100** | **Thiếu 7,5 điểm so với mục tiêu 90.** |

### Bằng chứng kiểm thử và đối soát

- **PASS cục bộ.** Vitest chạy lại **851/851 ca trong 74 suite**. Phạm vi gồm `classes`, `scheduling`, `lessons`, `appeals`, `payments`, `wallet`, `catalog`, `reviews`, hồ sơ Learner/Tutor, migration policy, moderation và HTTP contract khiếu nại. Lệnh từ `apps/api` là `npx.cmd vitest run --maxWorkers 1 --hookTimeout 60000 --testTimeout 60000 src/classes src/scheduling src/lessons src/appeals src/payments src/wallet src/catalog src/reviews src/learners src/tutors/tutor-profile-read.spec.ts src/tutors/tutor-profile-update.spec.ts src/auth/role-policies.migration.spec.ts src/admin/admin-class-moderation.migration.spec.ts test/appeals-contract.http.spec.ts`. TypeScript `npx.cmd tsc -p tsconfig.build.json --noEmit --incremental false` đạt. Kiểm tra `node test/export-openapi.mjs --check-class-lifecycle` đạt **36 operations**. Lượt QA tách phạm vi về điểm danh/chấm dứt và tài chính/khiếu nại đã chạy lại thành công hai suite từng hết thời gian khởi động PGlite. Các ca QA trùng phạm vi nên không cộng vào 851.
- **PASS đối chiếu API local và Staging.** Đọc lại lịch sử thấy **70/70 migration của commit**, migration mới nhất `20261128035300`. Hai API Admin đọc giao dịch và các bút toán đều trả 200, kết thúc phiên bằng 204. Snapshot đối soát hiện tại ghi nhận 0 giao dịch posted lệch tổng, 0 ví VND khả dụng âm, 0 lớp đã đủ guard quyết toán còn chưa posted và 0 văn bản theo vai trò đã ban hành. RPC xác nhận phán quyết cho `tnm_backend` thực thi và từ chối cấp EXECUTE trực tiếp cho `authenticated`.
- **PASS ca quyết toán sớm.** Hồ sơ `464bed2b-8f74-4fc3-8fe2-fb8b8367112a` của lớp `b82cbce0-307e-45ad-85da-00e1840aff1b` lưu hai xác nhận của Learner và Tutor. Ngày 28/11 theo giờ Việt Nam, hồ sơ đóng **13:00:40.371**, closeout **13:01:11.112**, Ledger posted **13:01:15.119**. Giao dịch `6bf9c6c7-2555-451f-82e5-f2abb51d03d4` có bốn khoản phân bổ hoàn, hai bút toán **−160.000 / +160.000 đồng**, tổng bằng 0. Bằng chứng trước cho thấy xác nhận đầu tiên giữ HOLD và lần chạy lại worker giữ nguyên một giao dịch. Ca này xác nhận nhánh hoàn toàn bộ khi hai bên đồng ý. Quyết toán sau khi có bên im lặng và hết 24 giờ, cùng ca trả thu nhập Tutor + phí + phạt hoặc bồi hoàn trên Staging, còn thiếu bằng chứng đầu cuối. [SQL chốt hồ sơ](../../../supabase/migrations/20261128035300_bilateral_appeal_decision_acceptance.sql)
- **PARTIAL hai luồng mở lớp.** Direct Offering online `93715ce0-146e-4ffc-9e10-391de562de3b` và Class Post tại nhà `12afca8c-4f43-4e26-bf9e-0eda5fc04382` đã đến BIND bằng phiên thật theo checkpoint. Đã xác minh **2/2 loại khởi tạo tới BIND** và **0/2 loại đi đủ dạy, xác nhận, closeout và Ledger trên cùng request**. Lượt chấm này đọc lại ca tài chính qua API và DB. Các ca BIND, báo vắng, tài liệu và gia hạn lấy bằng chứng HTTP đã ghi ở checkpoint tích hợp. [Checkpoint tích hợp](SETTLEMENT_AND_RENEWAL_CHECKPOINT.md)
- **BLOCKED nhà cung cấp.** API thanh toán ở bản này gửi callback sandbox về localhost. Chưa kiểm chứng gọi PayOS, chi ngân hàng, tuyến HERE thực hoặc các ca `UNKNOWN` với nhà cung cấp bên ngoài Staging. Quyên góp nằm ngoài điểm, còn chặn do chưa có đơn vị nhận. [Mã thanh toán sandbox](../../../apps/api/src/payments/payments.service.ts#L158-L168)
- Graphify hỗ trợ tìm điểm giao bằng ảnh chụp graph trước commit. Open Code Review Delegate lấy rule và rà chi tiết sáu tệp điểm giao về legal, routing, thanh toán và appeal. Lượt preview toàn bộ commit chạm giới hạn thời gian của CLI. Đây là mức bao phủ review theo tệp, độc lập với việc đối chiếu 11 nhóm nghiệp vụ.

### Ma trận 17 nhóm ca trong mục 12

Mỗi dòng là một nhóm ca. `PARTIAL` có bằng chứng cho một phần nhóm. `BLOCKED` cần nhà cung cấp để xác nhận điều kiện còn lại. Cột bằng chứng phân biệt kiểm thử cục bộ, HTTP/Staging đã ghi và kiểm tra DB đọc lại trong lượt này.

| Nhóm | Trạng thái | Bằng chứng và điều kiện còn thiếu |
|---|---|---|
| Hành trình hoàn chỉnh | PARTIAL | HTTP/Staging đã BIND cả hai đường và có một lớp riêng hoàn quyết toán. Thiếu 2 ca dạy thành công tới Ledger trên đúng request. |
| Tutor · Ba nhánh cố định | PARTIAL | Có kiểm thử unit/HTTP khai báo và danh mục Admin. Cần phủ đủ từng nhánh tại Offering, funding/BIND và race hai Admin. |
| Tutor · Khác | PARTIAL | Code và test cục bộ kiểm chuỗi bắt buộc và không dùng `schoolId`. Thiếu bằng chứng HTTP đủ các biến thể đầu vào và tại cổng giao kết. |
| Tutor · PATCH và điểm giao | PARTIAL | HTTP xác nhận khai báo nơi công tác còn sau đổi nghề. Guard nhập lớp còn bỏ lọt xung đột nếu chức danh đổi. Snapshot cam kết thiếu một số trường của cả hai bên. |
| Kết thúc trước BIND | PARTIAL | SQL cục bộ kiểm hết hạn/hoàn reserve và retry. Thiếu vòng HTTP thật cho toàn bộ kết thúc và callback muộn. |
| Cạnh tranh lựa chọn/funding | PARTIAL | Có khóa, kiểm thử migration và giữ tiền trên Staging. Thiếu chiến dịch race trên kết nối Postgres độc lập đủ hai tab và webhook cũ. |
| Cạnh tranh lịch | PARTIAL | Có guard, khóa và BIND thật. Thiếu ca hai Tutor tranh lịch cùng Learner, cùng ca hủy hoặc restriction cạnh tranh với commit trên Staging. |
| Solver và worker | PARTIAL | Test cục bộ bao phủ chọn lịch, timeout và retry. Còn nhánh thông báo thất bại và chứng minh restart/replay toàn chuỗi trên Staging. |
| Attendance và tài liệu | PARTIAL | Có test nhóm/tách khối, upload/download thật cho tài liệu. Còn revision lúc bắt đầu intent và điểm danh dương tính cả hai hình thức, gồm race khi hủy. |
| Vắng và chấm dứt | PARTIAL | HTTP/Staging có thu hồi và khóa sau hủy. Test cục bộ có quota/cutoff. Còn quyết định pháp lý, đua với tự nguyện và ngưỡng hạn chế khi chấm dứt. |
| Completion | PARTIAL | Cục bộ có cửa sổ, giữ outcome và checkout; còn tích hợp xác nhận thực, đối chứng timeout và report cạnh tranh trên Staging. |
| Canonical case | PARTIAL | Test canonical/dedupe và hồ sơ thật đóng sớm. Thiếu intake đủ loại vấn đề và ca cạnh tranh hai role, nhiều route trên Postgres thật. |
| Xem xét lại và HOLD | PARTIAL | Cục bộ đã thử nhiều căn cứ HOLD và chỉ mở lại một lần. Staging có ca hai bên xác nhận. Còn quyền phản hồi khi hồ sơ chưa đóng và race sát hạn, cùng nhánh im lặng chạy đủ giờ thật. |
| Số tiền | PARTIAL | Tính phạt, bồi hoàn, phí và phần lẻ đã có test cục bộ. Staging xác nhận hoàn 160.000 đồng; thiếu ca kết hợp đủ thu nhập, phí và phạt/bồi hoàn. |
| Provider và phục hồi | BLOCKED | HTTP loopback có thể kiểm retry và idempotency nội bộ. Thiếu sandbox PayOS/ngân hàng nối với ứng dụng để chứng minh callback thật, timeout và kết quả chưa xác định. |
| Quyền | PARTIAL | Có xác minh nhiều vai trò qua HTTP và một ACL RPC trực tiếp trên Staging. Chưa đủ ma trận IDOR, restriction, grants, RLS, Storage và Realtime. |
| Nhất quán | PARTIAL | Admin read-after-write và đối soát snapshot cân bằng. Còn mâu thuẫn dữ liệu có thể giữ tiền mà không mở đối soát cho Admin, cùng ca failover/replay toàn chuỗi. |

### Sai lệch cần tính vào kết quả

1. Cổng xung đột trường chỉ xét Tutor khi chức danh hiện là `school_teacher`. Quan hệ công tác khai báo còn hiệu lực có thể bị bỏ khỏi kiểm tra sau khi Tutor đổi chức danh. [SQL kiểm tra trường](../../../supabase/migrations/20261128010047_class_school_conflict_admission.sql#L5-L13)
2. Lesson trả `groupRevision`. DTO capture intent thiếu revision người dùng vừa đọc, nên phần kiểm soát thay đổi giữa lúc xem nhóm và lúc bắt đầu capture chưa khép kín. [Đọc nhóm](../../../apps/api/src/lessons/lessons.service.ts#L190-L218) · [DTO capture](../../../apps/api/src/lessons/completion.dto.ts#L19)
3. SQL khóa `respond` sau phán quyết đầu, trong khi API Spec §4.10 cho bên còn lại phản hồi và nộp chứng cứ đúng quyền đến khi đóng hồ sơ. API cũng chưa tiếp nhận đầy đủ khiếu nại độc lập về tài liệu, miễn trừ và phép tính tài chính. [SQL phản hồi](../../../supabase/migrations/20261128003116_canonical_absence_appeals.sql#L399-L411) · [Intake API](../../../apps/api/src/appeals/appeals.service.ts#L251)
4. Khi kết quả giảng dạy hoàn thành xung đột với một số kết luận vắng, RPC quyết toán có thể trả rỗng và giữ tiền. Worker tạo mục đối soát cho lỗi đã phân loại, nên mâu thuẫn này có thể thiếu mục để Admin xử lý. [Guard quyết toán](../../../supabase/migrations/20261127192143_class_settlement_atomic_base.sql#L132-L150) · [Worker đối soát](../../../supabase/migrations/20261128005736_handle_due_class_settlement_sandbox.sql#L39-L74)
5. Route xác nhận phán quyết có trong controller và kiểm tra contract chọn lọc. Bản OpenAPI lưu trong repo chưa liệt kê route này. [Controller](../../../apps/api/src/appeals/appeals.controller.ts#L39) · [OpenAPI đã lưu](../openapi.json#L19833)

### Revision Drive đã đối chiếu

| Tài liệu | Revision |
|---|---|
| API Spec | `AHj4eMShxIYlCBEaTuq2SJbsUYFRr7AgRhowri9syes9koxBsrYVvTWlLuUdB0gZGTyaQvPnZt-mio2yKJuck9uvNuAvjLcXoMGV_HT716M` |
| Vòng đời lớp học | `AHj4eMQMQCAVk-zfBP0Spu1BTP0n7ZJy0kSmHCQQ70m6SlzFSYhdv0qyIIGWBChCnm83r9YnXefUrWSgfS66HpY7C4C3f5Zh0gnLFrgfbfU` |
| Chính sách và Điều khoản | `AHj4eMQ2HKdYjQs9a_L41rDjZNwoVgDOzIvmu5t8oYyv0RAdEQEo74vLiXICuF-dJe6WIMX4HbW4HePTFTIvOt5HXM8WmeAEFjTGbROIME6w` |

## Nhật ký kiểm thử trước lần chấm commit `2ac2794`

Đang thực hiện. Chưa xác nhận CORE CLASS LIFECYCLE DONE. Cần đối chiếu bản tích hợp qua HTTP local và Supabase Staging, kiểm tra race trên PostgreSQL độc lập, quyền, các nhánh HOLD, provider và toàn bộ Ledger. Trạng thái từng nhóm ở TRACEABILITY và TEST_EVIDENCE.

### Kết quả đã kiểm tra ngày 27/11/2026

- Admin thường tạo được ba trường có UUID thật, đọc theo ID, cập nhật theo revision và phát lại yêu cầu an toàn. Yêu cầu cập nhật cũ trả HTTP 409. Xem ID và kết quả audit trong TEST_EVIDENCE.
- Có 14 migration của đợt này trong lịch sử Staging, gồm snapshot xếp lịch v2 `20261127112606`, báo vắng `20261127122727` và khóa thao tác trên buổi đã hủy `20261127134131`. Đã lấy bản Chính sách nội bộ 1.0 từ Drive. Danh mục văn bản chấp thuận đang trống vì bản này chưa ban hành.
- Với cùng bản nháp `c1aff142-9966-4149-a16a-e2e30aaa19d8`, GET của chủ hồ sơ đã chuyển từ 503 sang 200 sau khi sửa quyền đọc danh sách cấp độ kỹ năng. Đăng Offering và tạo yêu cầu học trả 403 vì hai tài khoản thử chưa xác minh danh tính.
- Bốn dòng sổ cái cũ giữ nguyên checksum. Kiểm tra sau migration tài chính cho thấy không có giao dịch đã ghi sổ lệch tổng và không có ví khả dụng âm.
- Phiên Tutor thật lưu, đổi và đọc lại bốn nhánh nghề nghiệp. Thử kết hợp `other` với schoolId trả 400. Nơi công tác do Tutor khai được giữ qua lần đổi nghề và đăng nhập lại.
- Admin đã phân loại Hà Nội – Amsterdam vào cả THCS và THPT. Từng nhánh trả cùng UUID, đúng một lần. API local đã kiểm chứng Admin lưu trữ trường, replay, revision cũ và quyền hai role trên Staging. Sau rollback, trường kiểm thử vẫn hoạt động và chọn được. Ca hợp nhất đồng thời giữa hai Admin còn mở.
- Sau khi Supabase Auth sẵn sàng xử lý hai số test tạm, Learner và Tutor đăng ký, xác minh OTP, hoàn tất hồ sơ, đăng nhập và đọc hồ sơ thành công. DB liên kết hai UID với đúng hai Account ID và đúng vai trò. Cấu hình Auth đã khôi phục. Cả hai hồ sơ có trạng thái eKYC `unverified`.
- Bộ xếp lịch đã có kiểm thử giữ nguyên lựa chọn Tutor mới khi tác vụ cũ kết thúc. QA kiểm tra trigger thay thế trên Staging trong giao dịch rollback và dùng bảng tạm cho tình huống ứng tuyển đã sinh request. Luồng chọn Tutor qua HTTP với một lớp đủ điều kiện còn chờ kiểm chứng.
- Qua phiên Tutor thật, yêu cầu 0,50 đồng trả 409 để hỏi ý kiến. Khi Tutor từ chối, API trả 200 và đọc lại ví như trước. Với yêu cầu 10.000,50 đồng có từ chối quyên góp, sandbox chỉ nhận phần nguyên nếu chủ ví đủ điều kiện. Ca Staging bị chặn 403 và không tạo giao dịch. Luồng đồng ý quyên góp BLOCKED vì chưa có đối tác tiếp nhận.
- Luồng dương tính từ hai tài khoản mới đến một lớp có đủ consent, reserve, BIND, outcome và closeout đang chờ nghiệm thu. Các mục nhà cung cấp thiếu sandbox được đánh dấu BLOCKED riêng theo từng luồng.
- API báo vắng đã nối với RPC Staging cho đọc, tạo, phản hồi và thu hồi. Kiểm chứng thành công bằng SQL trong bảng tạm và kiểm tra nhánh từ chối qua HTTP với hai phiên thật. Ca báo vắng, phản hồi và thu hồi thành công trên lớp đã chốt còn BLOCKED vì chưa có lớp thử đủ điều kiện. Theo quy tắc mới, buổi đã hủy và giải phóng lịch là trạng thái kết thúc. Trạng thái chờ hủy còn chờ định nghĩa, và xử lý tài chính còn mở.

### Báo vắng

```mermaid
flowchart TD
  Actor["Learner hoặc Tutor thuộc Lesson"] --> API["API local · kiểm tra phiên và quyền"]
  API --> Cancelled{"Buổi đã hủy?"}
  Cancelled -->|Có| History["Xem lịch sử và khiếu nại theo quyền"]
  Cancelled -->|Chưa| Action{"Thao tác"}
  Action -->|"Gửi báo vắng"| Report["Nhận đến hết giờ buổi học"]
  Action -->|"Bên còn lại phản hồi"| Respond["Một lần · đến đúng giờ bắt đầu"]
  Action -->|"Chủ thông báo thu hồi"| Withdraw["Đến trước giờ bắt đầu ít nhất 24 giờ"]
  Report --> Notice["Supabase Staging · báo vắng riêng mỗi vai trò"]
  Respond --> Notice
  Withdraw --> Quota["Cập nhật quota tháng Việt Nam và thông báo bên kia trong cùng transaction"]
  Quota --> Notice
  Report -->|"Đã quá giờ kết thúc"| Appeal["Đi qua luồng khiếu nại hiện có nếu đủ điều kiện"]
  Notice --> Calendar["Trả trạng thái lịch thực tế"]
```

Trong ca báo vắng, phản hồi và thu hồi độc lập bằng dữ liệu tạm, mỗi lần đúng biên được chấp nhận và sau 1 microgiây bị từ chối. Các ca HTTP thử quyền, định dạng và Lesson không tồn tại. [Chi tiết kiểm thử](TEST_EVIDENCE.md)

Khi buổi đã hủy, báo vắng, phản hồi, thu hồi và ghi chú mới bị chặn. Các thao tác ghi điểm danh xét lại trạng thái sau khi lấy khóa. Người có quyền vẫn đọc hồ sơ và dùng luồng khiếu nại riêng. Lịch đã giải phóng là trạng thái kết thúc. Còn chờ xác định thao tác vào và ra khỏi trạng thái chờ hủy để giới hạn thu hồi theo đúng giai đoạn.

### Xếp lịch Tutor và Learner

| Hai buổi liền nhau của Tutor | Điều kiện |
|---|---|
| Tại nhà → online, online → online, online → tại nhà | Tối thiểu 15 phút từ lúc buổi trước kết thúc đến khi buổi sau bắt đầu |
| Tại nhà → tại nhà ở hai địa điểm | Đủ thời gian theo tuyến đường từ điểm trước sang điểm sau, tại giờ kết thúc buổi trước, kèm khoảng đệm cấu hình |
| Tại nhà → tại nhà cùng địa điểm | Buổi sau có thể bắt đầu ngay khi buổi trước kết thúc |

Learner có thể học nối giờ. Nếu hai buổi bị trùng, solver loại lịch đang xét.

```mermaid
flowchart TD
  HTTP["API local · tiếp nhận request"] --> Guard{"Tài khoản đủ điều kiện?"}
  Guard -->|"Hai tài khoản thử · HTTP 403"| Stop["Dừng trước khi vào batch"]
  Guard -->|Đủ điều kiện| Worker["Worker · lấy lịch theo batch và lease"]
  Worker --> DB["Supabase Staging · snapshot v2"]
  DB --> Learner{"Learner trùng giờ?"}
  Learner -->|Có| Conflict["Bỏ lịch xung đột"]
  Learner -->|Không| Tutor{"Cặp buổi liền kề của Tutor"}
  Tutor -->|"Có buổi online"| Gap["Kiểm tra khoảng cách tối thiểu 15 phút"]
  Tutor -->|"Tại nhà, khác địa điểm"| Route["Tính tuyến đường đúng cặp và giờ khởi hành"]
  Tutor -->|"Tại nhà, cùng địa điểm"| Same["Kiểm tra không trùng giờ"]
  Gap --> Decision["Solver đánh giá lịch đủ điều kiện"]
  Route --> Decision
  Same --> Decision
  Decision --> Bind["BIND · luồng thành công chưa nghiệm thu"]
```

**Đã kiểm tra.** Local đạt 256/256 ca, gồm ranh giới 14:59.999 và 15:00. Staging đã xác minh quyền RPC, lease sai bị từ chối và dữ liệu lịch trả về khi chạy bộ ca trong giao dịch rollback với bảng tạm. API local trên bản đã biên dịch trả 200 khi hai tài khoản Staging đăng nhập, 401 khi poll thiếu phiên và 404 khi poll một ID chưa tồn tại.

**BLOCKED.** Luồng BIND dương tính qua HTTP dừng tại bước xác minh danh tính của hai tài khoản thử. Tuyến đường được kiểm tra bằng HERE giả lập. Bằng chứng cho từng môi trường nằm trong [TEST_EVIDENCE](TEST_EVIDENCE.md).

### Luồng có bằng chứng trên Staging

```mermaid
flowchart LR
  Admin["Phiên Admin"] --> Tree["API local quản trị trường"]
  Tree --> Schools["Supabase · ba UUID trường"]
  Tree --> Audit["Supabase · audit và revision"]
  TestOTP["Hai số OTP test"] --> Auth["Supabase Auth"]
  Auth --> Login["API local · đăng nhập"]
  Login --> Profiles["DB · tài khoản và hồ sơ theo vai trò"]
  Profiles --> Tutor["Tutor active, eKYC unverified"]
  Schools --> Occupation["Kiểm tra nguồn trường theo nhánh nghề"]
  Tutor --> Occupation
  Occupation --> Readiness["Điều kiện nghề nghiệp để đăng Offering · đã thử bằng rollback"]
```
