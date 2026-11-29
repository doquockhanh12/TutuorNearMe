# Tiêu chí kiểm duyệt Class Post và Offering

Phiên bản 1.0 ngày 29/11/2026. Áp dụng cho nội dung hiển thị công khai của Class Post và Offering. Chủ dự án giao xây dựng tiêu chí tự duyệt, lý do chuyển hàng đợi và cập nhật đặc tả. Tài liệu repo lưu phần bổ sung cho ba tài liệu Drive bên dưới. Trạng thái triển khai và đồng bộ Drive được ghi trong báo cáo nghiệm thu. [Báo cáo](FINAL_REPORT.md)

## Bổ sung Bản đặc tả API §4.1 và §4.2

Sau khi Backend kiểm tra người tạo, điều kiện giao kết, danh mục, giá, hình thức và lịch, hệ thống kiểm tra tiêu đề cùng nội dung công khai. Dữ liệu không hợp lệ trả lỗi để người tạo sửa. Cùng một bộ tiêu chí áp dụng cho hai loại bài. Backend lấy loại bài, chủ tài khoản, thời điểm, revision và lịch sử từ dữ liệu có thẩm quyền.

| Lý do chuyển kiểm duyệt | Điều kiện phiên bản 1.0 |
|---|---|
| `PUBLIC_CONTACT` | Tiêu đề hoặc nội dung có email, số điện thoại Việt Nam 10 chữ số ở dạng `0…` hoặc tương đương `+84…`, hoặc địa chỉ HTTP/HTTPS ngoài danh sách nguồn học liệu được duyệt. Số điện thoại có thể có dấu cách hoặc dấu phân tách. |
| `EXTERNAL_TRANSACTION` | Có lời mời liên hệ qua Zalo, Telegram hoặc WhatsApp kèm động từ liên hệ. Có lời yêu cầu chuyển khoản, đặt cọc hoặc thanh toán ngoài hệ thống. Tên kênh được đề cập riêng chỉ là ngữ cảnh. |
| `MISLEADING_GUARANTEE` | Có cụm như “bao đỗ” hoặc “cam kết” đi cùng “100%” và ngữ cảnh thi cử, điểm số hoặc kết quả chứng chỉ. Admin đọc ngữ cảnh trước khi kết luận. |
| `HARMFUL_OR_FRAUD_SIGNAL` | Có dấu hiệu rõ như thi hộ, bằng giả hoặc chứng chỉ giả. Hệ thống ghi tín hiệu để Admin xem nội dung và ngữ cảnh. |
| `DUPLICATE_ACTIVE_LISTING` | Tiêu đề và nội dung sau chuẩn hóa giống một bài khác đang công khai hoặc chờ duyệt, cùng loại bài, môn và chủ tài khoản đúng vai trò. Bỏ qua chính bài đang sửa, bài đã rút và bài đã bị từ chối. |
| `EXCESS_SUBMISSIONS` | Lượt yêu cầu công bố hợp lệ thứ tư trở đi trong cửa sổ trượt 10 phút, tính theo cùng chủ tài khoản, vai trò và loại bài. Đếm theo thời điểm server. Cùng mã thao tác phát lại chỉ tính một lần. Bản nháp lưu riêng và đầu vào không hợp lệ không bị tính. |
| `REPORTED_REVISION` | Có báo cáo hợp lệ của tài khoản đã xác thực, đủ quyền, khác chủ bài và trỏ đúng revision đang công khai. Mỗi tài khoản được ghi một báo cáo cho revision. Hai báo cáo độc lập hoặc quyết định Admin có căn cứ mới tạm ẩn bài đang công khai. Báo cáo đầu tiên mở hồ sơ để Admin rà. |
| `ADMIN_RISK_EVIDENCE` | Admin ghi nhận chứng cứ cụ thể trên revision hiện hành, gồm nội dung vi phạm, quảng cáo sai lệch, spam, lừa đảo hoặc chuyên môn đáng ngờ. Audit lưu actor, căn cứ, đối tượng và thời điểm. |

Hệ thống chuẩn hóa nội dung để xét cụm từ và so bài trùng theo Unicode NFKC, hoa thường, khoảng trắng và dấu phân tách. Nội dung gốc được giữ để Admin đọc trong ngữ cảnh. Danh sách nguồn học liệu được duyệt do hệ thống quản lý và mặc định trống. Các lý do và phiên bản bộ tiêu chí được lưu theo revision. API tìm kiếm không trả nội dung liên hệ đã được phát hiện.

- Bài mới đầy đủ điều kiện và không có tín hiệu được công bố tự động. Bài mới có tín hiệu vào hàng đợi. Offering giữ quyền đọc của chủ bài khi chờ quyết định và không xuất hiện trong tìm kiếm hoặc nhận yêu cầu mới trong thời gian bị giữ công bố.
- Hệ thống xét lại sau khi chủ bài sửa nội dung. Admin quyết định trên đúng revision. Cập nhật trạng thái, lưu audit và phát sự kiện trong cùng giao dịch với thay đổi tương ứng. Bộ kiểm tra gặp lỗi thì giữ bài chờ kiểm duyệt. Tín hiệu tự động chỉ mở review. Quyết định từ chối cần Admin và lý do.
- Hạn xử lý là 24 giờ từ lúc vào hàng đợi. Bài quá hạn tăng ưu tiên. Hệ thống giữ nguyên thời điểm vào hàng đợi khi cùng hồ sơ còn mở và chủ bài gửi bản sửa. Bài chuyển xử lý lại sau khi hồ sơ trước đã đóng sẽ có revision và mốc riêng.
- Thay đổi mức hiển thị ngăn mở kết nối mới khi bài đang bị ẩn. Hợp đồng đã BIND, lịch đã chốt và sổ Ledger tiếp tục theo quy trình lớp hiện có. Audit giữ lịch sử quyết định theo quyền và giảm lưu dữ liệu liên hệ nhạy cảm ở trường lý do.

Tài liệu gốc cần cập nhật ở §4.1 phần tự công bố và §4.2 phần hiển thị. [Bản đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

## Bổ sung Kiểm soát vòng đời lớp học

| Ca kiểm thử | Kết quả bắt buộc |
|---|---|
| Class Post và Offering hợp lệ, nội dung bình thường | Tự công bố qua API thật. Nhà cung cấp không tham gia quyết định. |
| Sai danh mục, giá, lịch, quyền hoặc điều kiện giao kết | API trả lỗi phù hợp. Bài không được công bố và không sinh quyết định kiểm duyệt. |
| Email, điện thoại, liên hệ qua kênh ngoài, yêu cầu trả tiền ngoài, hay lời hứa bảo đảm kết quả | Bài vào đúng hàng đợi theo risk code. Admin xem nội dung gốc trong đúng revision. |
| Dấu hiệu gian lận trong nội dung với ngữ cảnh có thể là trích dẫn | Vào hàng đợi. Admin có thể duyệt kèm lý do. |
| Bài trùng của cùng chủ, bốn yêu cầu công bố hợp lệ trong 10 phút, tiếp tục phát lại đúng mã | Lý do riêng cho trùng bài và tần suất. Phát lại không tăng bộ đếm, audit hay queue. |
| Một tài khoản báo cáo hai lần, hai tài khoản độc lập báo cùng revision, báo cáo revision cũ | Một tài khoản chỉ tính một lần. Báo cáo hợp lệ đầu tiên mở review. Báo cáo độc lập thứ hai tạm ẩn. Revision cũ bị từ chối. |
| Chủ sửa bài đúng lúc Admin xử lý | Chỉ quyết định trên revision khớp được ghi. Queue và lịch sử được giữ theo thời điểm gốc của hồ sơ đang mở. |
| Quá hạn 24 giờ hoặc bộ kiểm tra gặp lỗi | Giữ review, ưu tiên quá hạn, không phát sinh quyết định duyệt do hết thời gian. |
| Bài đã có lớp BIND bị tạm ẩn hoặc từ chối | Kết nối mới bị chặn. Lịch đã chốt, dữ liệu lớp, escrow và Ledger của lớp cũ tiếp tục theo nghiệp vụ. |

Cập nhật ma trận phần A và bất biến khi sửa, báo cáo, công bố, kiểm duyệt. [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit)

## Bổ sung Chính sách và Điều khoản mục C.1

Bài đăng hoặc Offering đầy đủ thông tin và qua các kiểm tra công bố có thể được đăng tự động. TutorNearMe chuyển bài cho Admin xem xét khi nội dung có thông tin liên hệ hoặc đề nghị giao dịch ngoài hệ thống, lời hứa sai lệch về điểm hoặc kết quả, dấu hiệu gian lận, đăng lặp, đăng dồn dập hoặc báo cáo hợp lệ. Bài đang công khai có thể tạm ẩn khi có đủ căn cứ. Chủ bài được xem trạng thái, lý do phù hợp và gửi bản sửa. Admin xem xét theo nội dung và căn cứ của đúng phiên bản. Thời hạn xử lý mục tiêu là 24 giờ. Quyết định về bài đăng không hủy lớp đã chốt hay tự thay đổi học phí, khoản giữ và Ledger của lớp đó.

Phần này bổ sung chính sách xuất bản nội bộ. Phiên bản văn bản đã được tài khoản chấp thuận giữ nguyên nội dung và mã băm. [Chính sách và Điều khoản](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit)
