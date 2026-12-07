# S1 desktop · Pha 1

Baseline `5498bb8` và ứng viên `desktop-staging-a53dda39913faac62957`. Tracker xác minh 10 tệp V4.2, S0 đạt 37/37, S1 đạt 3/174.

| Run | Kết quả nền |
| --- | --- |
| `s1-next-desktop-red` | 1/7 đạt, 6 đỏ. Chuông chưa nối SSE khi mở trang, badge chưa được tải theo vai trò và lỗi GET thiếu mã yêu cầu. Phiên onboarding đã đủ điều kiện thiếu nút kích hoạt, màn trạng thái eKYC còn nút khởi tạo. |
| `s1-next-e01-red` | `TE-E01-01` hết thời hạn ở Learner trên ứng viên nền. Oracle mới đi qua đăng ký mới, OTP stub, cấp phiên onboarding bằng CTA, F5, kích hoạt, và đăng nhập lại qua trang chọn vai trò. Fixture eKYC và profile gắn đúng account. |
| `s1-next-auth-red` | Đã thấy các biên DTO, CSRF, proof khác UID và reset đồng thời trong HTTP trên PostgreSQL cô lập. Lượt đầu còn lỗi fixture do tính cookie rỗng là credential, cộng dồn số lần gọi mock và đụng cổng rate limit CSRF. Đã sửa đúng oracle và tách IP test của các kịch bản độc lập. Cổng rate limit ứng dụng vẫn chạy. |

Căn cứ API §4.15 và §4.19, SSE chỉ cho phiên nghiệp vụ và dùng event rỗng để tải lại thông báo theo account. Phiên onboarding có quyền đọc trạng thái eKYC, hoàn tất hồ sơ vai trò và chấp thuận trước khi kích hoạt. Quyết định Website chỉ đọc eKYC áp dụng cho đợt này. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Lượt chạy ban đầu dùng bộ lọc phủ định và vô tình chọn cả ca chuông ở 390 px. Lượt baseline chính thức dùng danh sách tên ca desktop, log có đúng 7 ca. Kết quả 390 px không được dùng làm bằng chứng.
