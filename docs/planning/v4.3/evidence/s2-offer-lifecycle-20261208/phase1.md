# S2 · Khóa ca vòng đời Offering và lịch cũ

Baseline Website và Nest `8212ac1` chạy với fixture PostgreSQL, GoTrue trên loopback. Chromium dùng desktop 1440×900. Fixture tạo Offering học phí `9007199254740993` VND, thời lượng 45 phút và lịch thứ Ba lúc 17:30 Việt Nam. Khi sửa, giờ đổi sang 18:15 cùng thứ. [Bản dựng](../s2-selection-20261208/build.json)

| Run ID | Kết quả |
|---|---|
| `s2-offer-live-baseline-8212ac1-20261208` | 1 PASS, 2 FAIL. GET và PUT lịch dùng chung trả `410`, PATCH môn cũ trả `400` hoặc `404`, dữ liệu giữ nguyên. Hai ca đỏ có nguyên nhân thực tế. Nút Lưu thay đổi gọi POST lưu trữ thay vì PATCH bản nháp. Offering trùng nội dung ở trạng thái `draft` chờ duyệt theo API, nhưng Website không hiện trạng thái chờ duyệt. [Log](live-baseline.txt) |
| `s2-offer-unit-baseline-8212ac1-20261208` | 14/14 sau cập nhật ca thử. Hai Offering giữ dữ liệu riêng và giá chính xác. Khung tuần kiểm 7 ngày, 06:00, 24:00, sát nhau, chồng lấn và ba múi giờ. [Log](unit-baseline.txt) |
| `s2-offer-unit-old-expectation-8212ac1-20261208` | Ca cũ đòi hiện mã giao dịch nội bộ nếu chưa có nhãn. Cập nhật ca để giữ yêu cầu giao diện chỉ hiện nhãn người dùng. Luồng nguồn tiền thử nghiệm và chi trả vẫn có kiểm tra riêng. [Log](legacy-expectation.txt) |

Ca Offer kiểm các màn quản lý gói và điều hướng alias của Tutor. Đây là bằng chứng cho phạm vi Offering, lịch dùng chung đã nghỉ và thao tác môn cũ, chưa thay cho nghiệm thu luồng DF của lớp đã ghép.
