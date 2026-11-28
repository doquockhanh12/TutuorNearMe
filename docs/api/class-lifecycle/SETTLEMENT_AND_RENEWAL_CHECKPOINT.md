# TutorNearMe · Quyết toán, bồi hoàn và gia hạn

**Điểm khớp hiện tại 90/100, tăng 10,25 điểm từ mốc 79,75/100.** Điểm dùng cùng thang G0–G10 và kết hợp đối chiếu mã nguồn với bằng chứng chạy. Các ca Staging chỉ nhận điểm ở các bước đã thực hiện và đối soát. [Mốc 69,25](FINANCE_APPEALS_CHECKPOINT.md) · [Thang chấm G0–G10](CONFORMITY_AUDIT.md)

| Nhóm | Trước | Hiện tại | Bằng chứng hoặc khoảng trống |
|---|---:|---:|---|
| G0 · Nguồn và truy vết | 4/5 | 4/5 | Đối chiếu đặc tả và các quyết định bổ sung của chủ hệ thống. |
| G1 · Hợp đồng và nền dùng chung | 7,5/10 | 8/10 | Đọc văn bản hiện hành theo vai trò, ghi riêng một biên nhận cho mỗi loại. Chưa nối phiên onboarding giới hạn và chưa phát hành cặp văn bản. |
| G2 · Tạo lớp, kiểm duyệt, consent | 9/15 | 14/15 | Cả hai luồng khởi tạo trực tiếp và Class Post đi tới BIND qua API local với Staging. Đã kiểm danh mục trường, hồ sơ nghề nghiệp, kỹ năng, duyệt lại và hạn chọn từ lịch lúc ứng tuyển. Còn phân loại để tự đăng và điều kiện pháp lý đầy đủ. |
| G3 · Funding và reserve | 7/10 | 7,5/10 | Direct, Class Post và gia hạn giữ đúng học phí và replay không trừ trùng. Luồng direct nạp ví sandbox qua callback localhost và tách đồng ý của Tutor khỏi Learner giữ tiền. Còn kiểm chứng với provider nạp/rút. |
| G4 · Lịch, BIND, gia hạn | 8/10 | 9,75/10 | Gia hạn tạo request mới sau chấp thuận và chỉ Learner thực hiện funding. Ca HTTP thật trên Staging đã chạy đến BIND và xác nhận 4 Lesson, 4 lịch và 4 allocation. |
| G5 · Dạy, điểm danh, tài liệu | 7,5/10 | 9,5/10 | Tutor nộp tài liệu chính và homework vào bucket riêng, Learner đọc đúng byte, API chấm 10 điểm đúng hạn từ hai tệp sẵn sàng. Kiểm hồi quy checkout và điều kiện mở lại. Còn điểm danh thực và xác nhận giảng dạy sau giờ học. |
| G6 · Vắng, hủy buổi, chấm dứt lớp | 7,75/10 | 9,5/10 | Ca Staging xác nhận thu hồi khi chờ hủy giữ nguyên lịch. Bên còn lại đồng ý chỉ hủy buổi được báo vắng, không thể thu hồi sau đó, lịch sử còn đọc được. Chấm dứt đơn phương có kiểm toán. Còn quyết định pháp lý, bộ đếm chấm dứt và khóa vai trò. |
| G7 · Completion, khiếu nại | 7,5/10 | 9,5/10 | Khiếu nại vắng và quyết định chấm dứt dùng hồ sơ canonical với Admin queue và HOLD. Bản chốt đánh giá của Admin đợi trạng thái cuối toàn lớp. Chưa có hành trình khiếu nại hợp lệ trọn vẹn chạy theo giờ thật trên Staging. |
| G8 · Phạt, bồi hoàn, quyết toán, Ledger | 6/10 | 9,75/10 | Đã kiểm thử SQL phạt và bồi hoàn, ghi nguyên tử toàn lớp. Chốt đánh giá và xếp hạng phải đối chiếu Ledger cuối, allocation và HOLD. Còn kiểm thử bút toán quyết toán sau cửa sổ khiếu nại theo giờ thật Staging và giao dịch provider. |
| G9 · API, quyền và vận hành | 4/5 | 4,75/5 | Đối chiếu quyền Admin cho danh mục, sửa ACL Class Post và kiểm tra 35 hợp đồng OpenAPI trong phạm vi. Còn phiên giới hạn để tiếp tục nghĩa vụ khi bị hạn chế và xử lý ngay khi quyết định có hiệu lực. |
| G10 · Kiểm thử tích hợp | 1/5 | 3,75/5 | Bốn ca HTTP đã đến BIND, hai loại khởi tạo lớp và hai ca gia hạn. Đã chạy kiểm duyệt, tài liệu, chốt đánh giá sớm bị chặn, chấm dứt đồng thuận và hai nhánh báo vắng. Còn bài dạy và HOLD đến quyết toán theo đồng hồ thật cùng giao dịch provider. |

## Luồng từ kết luận đến ghi sổ

```mermaid
flowchart LR
  A["BIND và khoản giữ gốc"] --> B["Kết quả buổi, tài liệu, kết luận vắng"]
  B --> C["Chốt lớp và kiểm hồ sơ khiếu nại"]
  C --> D{"Đủ điều kiện quyết toán?"}
  D -->|Còn hồ sơ đang mở| E["HOLD, Admin ra phán quyết và chờ hai bên xác nhận hoặc hết hạn"]
  D -->|Chưa có hồ sơ khiếu nại| W["Áp dụng cửa sổ 24 giờ kể từ chốt lớp"]
  E --> D
  W --> D
  D -->|Đã đủ| F["Tính phạt, bồi hoàn và phí theo snapshot"]
  F --> G["Một giao dịch Ledger cân cho toàn lớp"]
  G --> H["Đối chiếu nguồn rút và số dư có thể dùng"]
  H --> I["Giữ khoản rút nguyên tử"]
  I --> J["Callback kiểm lại cùng khoản phân bổ"]
```

```mermaid
flowchart LR
  A["Learner đăng bài"] --> B["Admin kiểm theo phiên bản"]
  B -->|Từ chối| C["Learner sửa và gửi lại"]
  C --> B
  B -->|Duyệt| D["Tutor ứng tuyển"]
  D --> E["Learner chọn trước hạn và xác nhận giữ học phí"]
  E --> F["Scheduler xác nhận đúng các buổi và BIND"]
```

- Báo vắng hợp lệ làm hủy buổi đang diễn ra đưa toàn bộ học phí buổi đó vào cơ sở hoàn. Kết luận trách nhiệm và khiếu nại còn hiệu lực vẫn giữ tiền. Mốc chấm dứt tự nguyện bị hết hạn khi chưa hiệu lực không chặn quyết toán thông thường. Chấm dứt có đồng ý chỉ xác nhận hoàn cho buổi có căn cứ hủy và lịch giải phóng tương ứng. [Căn cứ hủy và khiếu nại](../../../supabase/migrations/20261128003116_canonical_absence_appeals.sql) · [Writer](../../../supabase/migrations/20261127192143_class_settlement_atomic_base.sql)
- Phạt vắng theo số buổi vi phạm đã xác minh và trọng số toàn tập. Phạt Tutor trừ trước phí nền tảng. Phạt Learner lấy từ học phí buổi vi phạm đủ căn cứ hoàn. Bút toán bồi hoàn tách riêng. Người học sửa đánh giá đến khi lớp ghi sổ cuối, trên cùng khóa request. [Ledger toàn lớp](../../../supabase/migrations/20261127192143_class_settlement_atomic_base.sql) · [Khóa đánh giá](../../../supabase/migrations/20261128003048_lock_lesson_rating_at_class_settlement.sql)
- Khoản rút có thể kết hợp nguồn thu nhập từng buổi cũ và Ledger toàn lớp. Giữ và callback đối chiếu cùng số tiền chính xác. Lỗi xác định giải phóng nguồn qua trạng thái giao dịch. Worker quyết toán chỉ dành cho sandbox đúng Staging và cần bật cờ API. Cờ này chưa được bật cho lượt đối chiếu Staging. [Nguồn tiền rút](../../../supabase/migrations/20261128005200_class_payout_source_attribution.sql) · [Worker sandbox](../../../supabase/migrations/20261128005736_handle_due_class_settlement_sandbox.sql)
- Gia hạn giữ nguyên lịch sử lớp cũ. Hệ thống nhắc hai bên trước 48 giờ. Learner hoặc Tutor có thể gửi đề xuất lịch 4 tuần và học phí mới. Bên nhận có 24 giờ từ lúc thông báo để đồng ý nguyên điều kiện. Đề xuất tại nhà do Tutor tạo dùng địa chỉ lớp cũ còn thuộc Learner, Learner xác nhận rõ địa chỉ khi đồng ý. Đề xuất lưu độc lập với lớp đã BIND, kể cả khi Tutor không còn Offering. [Nhắc gia hạn](../../../supabase/migrations/20261128004543_class_renewal_reminders.sql) · [Đề xuất gia hạn](../../../supabase/migrations/20261128005454_renewal_proposal_source.sql)

```mermaid
flowchart LR
  A["Lớp cũ và lịch sử"] --> B["Đề xuất lịch 4 tuần và giá mới"]
  B --> C["Đối tác chấp thuận trong 24 giờ"]
  C --> D["Request mới chờ giữ học phí"]
  D --> E["Learner giữ đủ tiền qua API"]
  E --> F["Scheduler kiểm tra lịch và BIND"]
  F --> G["Accepted + N lịch + N Lesson + N allocation"]
```

## Kiểm chứng và các phần bị chặn

- Đợt đồng bộ được duyệt ngày 28/11/2026 đã áp dụng **41 migration** trên Supabase Staging, từ `20261127150000` đến `20261128010742`. Danh sách dry-run và lịch sử migration sau khi ghi khớp. Số dòng, tổng và checksum Ledger giữ nguyên qua đợt đồng bộ. Backend có quyền gọi tác vụ quyết toán sandbox. Client trực tiếp không có quyền. Bucket tài liệu riêng đã có trên Staging.
- Đợt hai đã áp dụng tiếp **3 migration**, từ `20261128025415` đến `20261128025459`. Chạy thử cả ba cùng nhau trong transaction rollback, kiểm 11 thân hàm và đối chiếu checksum Ledger qua cả rollback lẫn đồng bộ. Staging đã cài nhóm hàm kiểm toán chấm dứt đơn phương, reserve/BIND cho gia hạn và hạn chế tạo nghĩa vụ mới khi đạt ngưỡng vắng.
- Đợt ba và bốn đã áp dụng tiếp **3 migration**, đến `20261128032617`. Lượt rollback kiểm 5 thân hàm. SHA của các bản duyệt, kế hoạch áp dụng và lịch sử Staging khớp. Kiểm quyền trên Staging xác nhận chỉ backend gọi được hàm kiểm duyệt và sửa bài của chủ bài trong các vai trò ứng dụng. Số dòng, tổng và checksum Ledger giữ nguyên qua các đợt đồng bộ. [Kiểm duyệt](../../../supabase/migrations/20261128031934_class_post_moderation_queue.sql) · [Sửa và gửi duyệt lại](../../../supabase/migrations/20261128032617_class_post_owner_revision_requeue.sql)
- Các đợt kế tiếp đã áp dụng 5 migration đến `20261128034000`, rồi thêm 3 migration dành cho kỹ năng, chủ đề Offering, điểm tài liệu và rating trung tính. **Tổng cộng 55 migration đã đối soát trên Staging**, bản cuối `20261128035200`. Kiểm rollback các hàm đã đổi, kiểm phạm vi quyền và xác nhận checksum Ledger giữ nguyên qua các đợt. [Hạn chọn](../../../supabase/migrations/20261128033240_class_application_consent_cutoff.sql) · [Kiểm quyết toán trước đánh giá](../../../supabase/migrations/20261128033900_require_final_class_settlement_for_evaluation.sql) · [Xác nhận lịch](../../../supabase/migrations/20261128034000_class_application_canonical_schedule_acceptance.sql) · [Chấm tài liệu đúng hạn](../../../supabase/migrations/20261128035200_class_preparation_and_neutral_rank.sql)
- API local cùng scheduler thật và Supabase Staging đã BIND request gia hạn `d012248c-f8e2-446a-91b0-afe56ed62fed`, batch `2426068e-14c8-4062-9922-37c69278b02d`. Request accepted, reservation bound 360.000 đồng cho 4 buổi × 90.000 đồng, có 4 Lesson, 4 lịch confirmed và 4 allocation. Postgres xác nhận provenance khoản giữ hợp lệ và đúng một giao dịch escrow hold posted. Bên gửi tự chấp thuận bị từ chối và Tutor không thể fund thay Learner.
- Ca riêng `34507e61-0ec4-40d8-9f50-549e57d26f6a` BIND 280.000 đồng. Sau khi Learner gửi yêu cầu và Tutor đồng ý qua API, cả bốn buổi tương lai chuyển sang đã hủy và lịch được giải phóng. Gửi lại cùng thao tác trả cùng kết quả. Tác vụ chuẩn ghi mốc chốt lúc **10:25:50 ngày 28/11/2026** giờ Việt Nam. Trước **10:25:50 ngày 29/11/2026**, hệ thống giữ nguyên escrow và lời gọi quyết toán trong rollback trả `NULL`. Ca này chưa có khiếu nại mở và chưa đến hạn ghi Ledger cuối.
- Class Post `e9be98d9-19c6-40a6-a7ca-1ff6ea2142f6` đã đi qua Admin từ chối, chủ bài sửa, Admin duyệt phiên bản mới, Tutor ứng tuyển và Learner xác nhận thanh toán. Batch `1541eb1a-8891-412b-b2d5-85cc718dcf3a` từng lỗi do cổng BIND bắt lịch tuần mang con trỏ lịch cố định cũ. Sau migration, thao tác vận hành đưa lại đúng batch này vào hàng đợi và giữ nguyên Ledger. Scheduler thật đã BIND request `12afca8c-4f43-4e26-bf9e-0eda5fc04382`. Cả hai bên đọc được bốn buổi. Postgres xác nhận bốn lịch, bốn allocation, provenance hợp lệ, đúng một khoản giữ với hai bút toán −160.000 và +160.000 đồng sandbox.
- Sau khi nhận khai báo giảng viên Trí tuệ nhân tạo ở Trường Đại học Công nghệ Thông tin, Tutor cập nhật hồ sơ và đăng Offering `3fd3e4d5-499b-4e0b-b6a3-0ca15a02c5cd`. Learner chọn lịch và tạo request direct `93715ce0-146e-4ffc-9e10-391de562de3b`. Tutor chấp thuận khi số dư Learner vẫn bằng 0. Sau khi callback localhost ghi nạp 240.000 đồng sandbox, Learner chủ động giữ đủ tiền và replay không trừ thêm. Batch `8c2eb4ad-c5bc-4d89-a82a-8260bc918965` đã BIND với bốn Lessons và bốn allocations. Postgres xác nhận đúng một khoản giữ với hai bút toán −240.000 và +240.000 đồng sandbox.
- Tutor nộp tài liệu chính Markdown và bài tập CSV cho buổi AI `891d1258-b75a-45a1-a13c-bde53d27c925`. API lưu hai tệp đúng hạn trong Supabase Storage và replay trả cùng ID. Learner tải lại đúng từng byte qua endpoint có phiên, bị `403` nếu tải lên. Tutor đọc đánh giá tạm thời 10 điểm tài liệu. Admin chốt sớm bị `409`, cả lớp vẫn `pending_financial_closeout`.
- Learner báo vắng trước 24 giờ trên buổi `85459de4-fa92-43a4-b4e4-ac61ce1d2261`, Tutor đọc được thông báo và Learner thu hồi khi chờ hủy. Gửi lại thao tác trả cùng kết quả. Bản ghi `3e4bea1b-bb14-4551-8a43-7939d0fe7d54` ở revision 2, lịch `7e0a053d-259d-492b-a8c7-dca71acf8a6a` vẫn `confirmed`. Cả hai vai trò đọc được lịch sử buổi đã hủy `cfbce17b-7f0c-4720-a343-0d402aa473c7` và bị từ chối báo vắng mới bằng `409 LESSON_CANCELLED`.
- Trên Class Post đã BIND, Tutor báo vắng buổi `9cfcd016-058b-4760-bff6-e4116234fbfb`, Learner đồng ý và cả hai thấy đúng một buổi bị hủy. Tutor thử thu hồi sau đó nhận `409 LESSON_CANCELLED`. DB xác nhận lịch của buổi chuyển `cancelled` và liên kết đúng báo vắng `87470297-fc60-48ba-b086-5e7fc36d262c`. Ba buổi còn lại giữ trạng thái đã xác nhận.
- Admin thêm, sửa nguồn và lưu trữ bản ghi danh mục `b12923be-221f-4c13-9ff9-87eddc65f494` (QSC) qua revision 3, ghi đủ ba mục nhật ký của phép thử. Sau đó Admin tạo một bản QSC đang hoạt động cho hồ sơ giảng viên và liên kết bản lưu trữ tới bản hiện hành qua API. Learner gặp `403` khi quản lý. Lưu trữ sai revision nhận `409`. [Nguồn tuyển sinh của trường](https://tuyensinh.uit.edu.vn/node/1676)
- Hồi quy cục bộ đạt 39/39 cho kết luận vắng, các cổng tạo nghĩa vụ, dọn hồ sơ chờ và Ledger. Nhánh chấm dứt có 24/24 ca SQL, gồm giữ khi chưa kiểm toán, phạt 20% đúng cơ sở, miễn trừ, HOLD tới kết luận cuối và không ghi trùng. Nhánh gia hạn qua 186 ca liên quan, sau đó 15/15 ca SQL chuyên biệt kiểm tra request/snapshot sinh đúng một lần và chỉ lập khoản giữ sau thao tác funding. Các ca cục bộ và kiểm tra rollback không đại diện cho hành trình HTTP toàn lớp.
- Cặp kiểm thử `tnm-attendance-…` đạt kiểm tra định danh cặp và đã được cấp quyền sandbox trên Staging. Learner có sẵn 800.000 đồng trong sổ cái thử. Việc đăng nhập bằng hai vai trò đã kiểm tra qua API local. Dữ liệu xác minh của cặp này là dữ liệu mô phỏng dành cho Staging.
- Staging `gxplhjprdiomwdrmjwge` chạy thành công **41 migration trong transaction rollback**, kiểm **42 thân hàm** và **28 điều kiện quyền hoặc mốc nghiệp vụ**. Checksum, tổng và số dòng Ledger giữ nguyên. Không có lớp lịch sử nào tạo được marker closeout theo dữ liệu gốc hiện có. [Kịch bản Staging](../../../apps/api/test/class-lifecycle-finance-staging-preflight.mjs)
- API build và TypeScript đạt. Lượt kiểm thử 112/112 kiểm HTTP, SQL điểm danh, khiếu nại, completion và Ledger. Lượt 188/188 kiểm dịch vụ lớp, lịch và kiểm duyệt. Lượt 55/55 kiểm đánh giá, xếp hạng và scheduler. Kiểm tra OpenAPI riêng xác nhận 35 operation. Xuất toàn API còn thiếu hợp đồng phản hồi ở nhóm avatar, hồ sơ chuyên môn và video.
- Cặp tài khoản đăng ký mới vẫn chưa có hồ sơ xác minh đủ điều kiện giao kết. Cặp này hiện có ví nội bộ và quyền sandbox, phù hợp cho ca kiểm tra API từ chối đúng điều kiện. Khoản giữ lịch sử thuộc một lớp cũ thiếu snapshot cần thiết để thay thế ca nghiệm thu trọn vòng đời.
- **BLOCKED provider và quyên góp**. Chưa có kết quả giao dịch với provider sandbox thật và chưa có đơn vị nhận phần lẻ được duyệt. Quy ước từ chối quyên góp vẫn giữ phần lẻ trong ví.
- **BLOCKED bản điều khoản có hiệu lực**. Google Docs hiện vẫn đánh dấu nội bộ và thiếu pháp nhân, hỗ trợ, ngày hiệu lực. Hệ thống đã có lưu nội dung/hash và chấp thuận tách theo vai trò. Phần còn lại gồm phát hành văn bản, chính sách phiên giới hạn, dữ liệu phân loại để tự duyệt và nghiệp vụ kỷ luật chấm dứt còn chờ các quy tắc chi tiết. [Chính sách và Điều khoản](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit)
- Gia hạn có nguồn thương mại riêng từ đề xuất bất biến. Request mới được tạo ở trạng thái chờ sau khi đối tác chấp thuận. Funding qua API Learner và BIND chạy qua cùng các cổng reserve và scheduler. [Nguồn request gia hạn](../../../supabase/migrations/20261128025420_renewal_request_funding_and_bind.sql)

## Lượt kiểm thử Admin, HOLD và Ledger ngày 28/11/2026

Giờ trong phần này là giờ Việt Nam. Điểm G0–G10 vẫn là 90/100. Lượt này ghi nhận tiến độ riêng của hai ca kiểm thử.

| Ca | Kết quả đã đối soát | Điều kiện để chạy bước tiếp theo |
|---|---|---|
| Quyết toán sau chấm dứt đồng thuận `34507e61-0ec4-40d8-9f50-549e57d26f6a` | Supabase tại 12:09:35 xác nhận bốn khoản escrow đang giữ, tổng học phí 280.000 đồng sandbox, chưa có hồ sơ khiếu nại và chưa có giao dịch quyết toán. Toàn Staging có 0 lớp đến hạn chưa quyết toán tại thời điểm kiểm. Bộ chạy kiểm mốc lại lúc 12:18:30 và trả `waiting`. | Chạy worker chuẩn sau **10:25:50 ngày 29/11/2026**, khi DB đã qua `closed_at + 24 giờ`. Đối chiếu một giao dịch `class_settlement`, thời điểm posted, bút toán hoàn về ví Learner và cả bốn allocation. |
| Khiếu nại kết quả giảng dạy `b82cbce0-307e-45ad-85da-00e1840aff1b` | API local đã BIND lớp riêng, 4 buổi × 40.000 đồng sandbox. Buổi đầu `cb76d5ef-c08c-4685-b05c-9fa6fc1e2df8` có escrow `held`. Gửi khiếu nại trước giờ kết thúc trả `409 FINANCIAL_STATE_CONFLICT`. Hàng đợi trả `200` cho Admin, chưa có ca này, và trả `403` cho Learner. | Cửa sổ gửi đơn mở **13:00 ngày 28/11/2026**. Sau khi tạo đơn, kiểm Admin nhận và xử lý, HOLD trên toàn lớp và mốc xem xét lại. Mốc quyết toán phụ thuộc cả kết luận cuối lẫn mốc đóng lớp. |

- Hồi quy cục bộ **43/43** qua 5 bộ kiểm thử, gồm nhận đơn, vòng đời xem xét lại, HOLD, hạch toán nguyên tử và retry. Lượt đầu hết timeout khi khởi tạo PostgreSQL nhúng. Lượt chạy lại với timeout khởi tạo 45 giây đạt đủ ca. Các ca SQL cục bộ không thay thế bước Staging sau mốc chờ.

## Xác nhận phán quyết và quyết toán sớm

- Admin ra phán quyết và công bố ngay khi xử lý xong. `POST /api/appeals/:id/decision/accept` nhận `operationId` và `decisionId`. Learner và Tutor xác nhận riêng trên cùng phán quyết. Gửi lại cùng thao tác nhận cùng kết quả. Nếu đang thẩm định yêu cầu xem xét lại hoặc hồ sơ đã mở lại, hệ thống tiếp tục xử lý theo luồng xem xét lại.
- Nếu cả hai xác nhận khi hồ sơ chưa mở lại và không còn yêu cầu xem xét lại đang chờ, hệ thống đóng hồ sơ ngay. Một xác nhận vẫn giữ HOLD. Nếu thiếu xác nhận, hệ thống tự đóng sau 24 giờ từ phán quyết khi không còn yêu cầu xem xét lại hợp lệ.
- Quyết toán đủ điều kiện khi hồ sơ khiếu nại ảnh hưởng đến tiền đã đóng, lớp đã có mốc closeout, không còn hồ sơ khiếu nại nào khác đang mở và đã đủ các điều kiện Ledger. Lớp chưa có hồ sơ khiếu nại liên quan quyết toán vẫn dùng giới hạn 24 giờ tính từ closeout.
- Migration `20261128035300` đã áp dụng trên Supabase Staging. Rollback, dry-run và lịch sử migration khớp. Kiểm thực thi xác nhận vai trò backend được gọi và client trực tiếp không được gọi. Checksum Ledger giữ nguyên qua đợt migration. Hồi quy **39/39** và kiểm **36 hợp đồng OpenAPI** đạt. [Migration](../../../supabase/migrations/20261128035300_bilateral_appeal_decision_acceptance.sql)
- **Staging PASS · Chủ động xác nhận và quyết toán sớm.** Ca `464bed2b-8f74-4fc3-8fe2-fb8b8367112a` của lớp `b82cbce0-307e-45ad-85da-00e1840aff1b` vào hàng đợi Admin lúc **13:00:27 ngày 28/11/2026** giờ Việt Nam. Admin công bố kết quả hoàn lại học phí buổi không hoàn thành và thao tác chốt thay người dùng bị chặn. Sau khi Learner xác nhận, PostgreSQL vẫn trả HOLD toàn lớp và chưa có bút toán cuối. Tutor xác nhận cùng phán quyết, hồ sơ tự đóng lúc **13:00:40**, trước hạn xem xét lại một ngày. Lượt gửi lại cùng thao tác trả cùng kết quả.
- Sau khi hai bên chấm dứt đồng thuận ba buổi còn lại, worker chuẩn ghi closeout lúc **13:01:11** và giao dịch `6bf9c6c7-2555-451f-82e5-f2abb51d03d4` chuyển `posted` lúc **13:01:15** cùng ngày. Bốn allocation đã hoàn đủ. Ledger có hai dòng **−160.000 đồng** khỏi escrow và **+160.000 đồng** vào ví Learner, tổng bằng 0. Chạy lại worker vẫn chỉ có cùng một giao dịch. Admin đọc lại giao dịch và bút toán qua API local. Lớp 280.000 đồng vẫn chờ đến hạn vì chưa có hồ sơ khiếu nại.
- Nhánh một bên im lặng và nhánh còn hồ sơ khác được kiểm thử bằng SQL cục bộ. [Bản đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit) · [Chính sách và Điều khoản](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit)
