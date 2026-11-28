# Vòng đời lớp học · baseline 27/11/2026

| Mục | Bản đối chiếu |
|---|---|
| API | [Bản đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit), tab `t.0`, revision `AHj4eMQgbEsLqYxaodO7C_GtOmhDNk0yVhtkcV1NEEJ0nSa7Vxq7UnqtOeDZlM7ASeCg1dLoP2zGg5pC7yWv0EQ9pPEkp_LMkSCIBchnleo` |
| Vòng đời | [Kiểm soát vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit), tab `t.0`, revision `AHj4eMRid6hV8OeuxIwH8v58iU1rRSZMt9qGRoXKyRv3hgig1qJe8zqv4fjdACwQN9meD2m-7V56oo0Yu0GTN7G9Cq46d5cOcKml9zIpRgE` |
| Cam kết | [Chính sách và Điều khoản, phần I](https://docs.google.com/document/d/1TD-Jq-4lCkb1woS8kYNu2Q2dYlzToNQ50seaXTJ-Ga8/edit) |
| Repo | `doquockhanh12/TutuorNearMe`, `rebuildallsrouce`, `3ed93ebba3b39a9a5f9f5939c0ad9505c2ef7606` |
| DB và API | NestJS local, `TutorNearMe-Staging/gxplhjprdiomwdrmjwge`, 82 migrations tới `20261112055342` ở baseline |
| Trạng thái ban đầu | Git chỉ báo thư mục review cũ `artifacts/backend-supabase-review-20261127/` chưa track |
| Điều phối | Astra 6.2 xhigh. Bốn slot gồm điều phối, Sol 6.2 xhigh triển khai, Sol 6.2 xhigh QA-SPEC và Terra 6.1 xhigh kiểm thử |
| Phạm vi ghi | Module nghiệp vụ và test trong `apps/api/src`, `apps/api/test`, migration mới trong `supabase/migrations`, contract và hồ sơ backend trong `docs/api`. Phân quyền file theo TASKS. Frontend, mã eKYC và các migration lịch sử ngoài phạm vi ghi. |

### Đối chiếu bản hiện hành từ Google Drive

Ba bản xuất văn bản tải trực tiếp từ tài liệu gốc ngày 27/11/2026 lúc 19:07 giờ Việt Nam. Các mã dưới đây là SHA-256 của bản xuất, gồm cả ký tự xuống dòng.

| Tài liệu | SHA-256 |
|---|---|
| Đặc tả API | `7ea97106284c946ee8b1a5cb85661f892524284645a659c6d8b533c862b66517` |
| Kiểm soát vòng đời lớp học | `ebdb52ca7b64aed58d3e1cce338e441a907d97c77957261814bfd239fc8ec26f` |
| Chính sách và Điều khoản | `8d5982399d4248a122b98ee11ec97669bb852cdc513d1a4642029bdbe70b290b` |

Đã đối chiếu lại API §4.8, vòng đời §G.1 và Chính sách phần I. Bản Chính sách là phiên bản quản lý nội bộ 1.0, chưa ban hành đối ngoại. Hai loại văn bản chấp thuận vẫn chờ bản có hiệu lực. [Thư mục tài liệu](https://drive.google.com/drive/folders/1PpOMkv55x6tUEr5_W4kVkcp8PFSfOchx?hl=vi)

Ngày 28/11/2026 đã đọc lại trên Drive cả ba bản cập nhật về gia hạn. Bảng SHA-256 phía trên áp dụng cho bản xuất lịch sử ngày 27/11.

| Tài liệu | Revision đã kiểm chứng sau cập nhật gia hạn |
|---|---|
| Đặc tả API §4.3–4.4 | `AHj4eMTEsLTlS5cfDB6tME0KBaWoHjT4jo3M8C19zLC9Bu-Yeo8Xhrn6f1FkBEi4FmlkmZMNk83ytqfBkMqXiC9sOE1U5XPfERbmGVDTlfY` |
| Kiểm soát vòng đời lớp học §B, §D và tiêu chí D/E | `AHj4eMQNavXd2LuCjZApjSzbmwhcjA5SDl5xmBtTQlqxDvyKwOi9q8775Ji2A4IElRUUb-85rNzLiVF5T2QpQg-4Hw7eJ2CCeWo0HFzcno4` |
| Chính sách và Điều khoản §C.2–C.3 | `AHj4eMTny43TaN2ToohpEy1ad41gTegBweeedbNdurVQinDV1eOS7pM3jh5db7M9aQUq5UXXregbmFRySqym02MXdI4BKhmZLpNrI-FpYvI` |

## Quyết định của chủ hệ thống

- Tạo tài khoản mới trên Staging. Bằng chứng nghiệp vụ phải truy được Auth UID, account ID, quan hệ học viên và dữ liệu phát sinh từ API. Trạng thái tài khoản, xác minh định danh và giao kết được kiểm chứng riêng.
- Giữ mốc thu hồi báo vắng theo tháng lịch `Asia/Ho_Chi_Minh`, neo tại lần thu hồi thành công đầu tiên.
- Nhận báo vắng đến đúng giờ kết thúc buổi. Sau mốc đó, tiếp nhận chứng cứ qua luồng khiếu nại hiện có nếu đủ điều kiện. Bên còn lại chỉ phản hồi một lần, muộn nhất đúng giờ bắt đầu. Đồng thuận học lại là quyết định riêng.
- Theo quyết định mới nhất, chỉ được thu hồi khi đang chờ hủy. Hủy đã có hiệu lực và đã giải phóng lịch là trạng thái kết thúc. Quyết định này thay cho hướng khôi phục lịch đã giải phóng. Chờ chủ hệ thống xác định đối tượng ở trạng thái chờ hủy và sự kiện chốt hủy.
- Với buổi đã hủy, khóa thao tác trên buổi. Các bên có quyền vẫn xem được hồ sơ và gửi khiếu nại qua luồng riêng.
- Với Tutor, hai buổi liền nhau có ít nhất một buổi online phải cách nhau ít nhất 15 phút, tính từ lúc buổi trước kết thúc. Chỉ tính tuyến đường khi cả hai buổi liền nhau đều tại nhà. Với Learner, chỉ kiểm tra trùng giờ; buổi sau bắt đầu đúng lúc buổi trước kết thúc là hợp lệ.
- Nhắc cả Learner và Tutor trước khi chu kỳ cũ kết thúc 48 giờ theo giờ Việt Nam. Một trong hai bên có thể đề xuất lịch 4 tuần mới với đúng đối tác của lớp cũ, kể cả khi Tutor không có Offering phù hợp. Bên đề xuất quyết định học phí mỗi buổi. Bên nhận chỉ được chấp thuận nguyên điều kiện trong 24 giờ kể từ lúc hệ thống gửi thông báo, áp dụng cho cả hai chiều. Hết hạn thì đề xuất không tạo lớp.
- Khi Tutor đề xuất học tại nhà, chỉ dùng lại địa chỉ của lớp cũ còn thuộc Learner và cần Learner xác nhận rõ khi đồng ý. Sau đồng thuận, Learner thực hiện riêng bước giữ đủ học phí. Hợp đồng mới chỉ hình thành sau khi qua kiểm tra điều kiện, xếp lịch và BIND.
- Học viên thực tế có thể khai không theo học tại trường. Buổi đang diễn ra bị hủy do báo vắng hợp lệ đưa toàn bộ học phí buổi đó vào cơ sở hoàn. Các căn cứ HOLD còn hiệu lực vẫn được xét khi quyết toán.
- Nạp, ghi thu nhập/hoàn vào ví và rút qua ngân hàng là ba luồng. Đánh dấu BLOCKED riêng bước phụ thuộc sandbox chưa được cấp.
- Thông báo số lẻ không rút được và hỏi chủ ví có quyên góp. Chỉ ghi tiền vào quỹ khi có sự đồng ý rõ ràng. Từ chối để nguyên phần lẻ. Không dùng doanh thu hoặc bể thưởng để thay cho nguồn đóng góp từ ví.
- Chủ hệ thống xác nhận chưa có đối tác nhận phần lẻ. Đánh dấu quyên góp BLOCKED.
- Khởi đầu bằng một số trường đã xác minh. Admin quản trị cây và các thay đổi tên, phân loại, lưu trữ. Bảo toàn tham chiếu lịch sử. Người dùng chịu trách nhiệm cho khai báo theo cam kết.
