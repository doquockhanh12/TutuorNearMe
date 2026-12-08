# S2 · Pha 1 · Lấy hồ sơ mặc định khi đăng lớp và gửi yêu cầu

Bản dựng baseline từ `2b45db6` chạy cùng Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. HERE fixture xác định hai địa chỉ ở tọa độ (10.7721, 106.6884) và (10.7722, 106.6884). Offering học trực tiếp có học phí 180.000 VND và một khung giờ thứ Hai 18:00 theo giờ Việt Nam. Hai tab dùng chung phiên học viên, còn tài khoản đối chiếu dùng phiên riêng. [Bản dựng baseline](../s2-learner-profile-20261208/build.json)

Run `s2-learner-flow-before-ef96e0b-20261208` có 7/10 PASS và 3 FAIL, 0 SKIP.

| Ca đỏ | Quan sát |
|---|---|
| `TF-LEARNER-03/04` | Hai tab lưu thành công và truy vấn lại đúng địa chỉ thuộc tài khoản. Sau khi chuyển màn hình, trang đăng lớp thiếu phần hiển thị địa chỉ mặc định. |
| `TF-LEARNER-01` | Khi chuyển ngay sau phản hồi PATCH 200, URL đã tới trang đăng lớp nhưng form chưa xuất hiện sau 30 giây. |
| `TF-LEARNER-04` | Đường dẫn tạo yêu cầu có đúng gia sư và Offering lại chuyển về trang tìm kiếm. |

Các ca đang đạt kiểm quyền đọc/ghi, địa chỉ HERE không hợp lệ, trường đang hoạt động đúng cấp học, lỗi khi thiếu trường hoặc chọn sai trường và tạo lớp online không cần địa chỉ. Test online kiểm phản hồi 500 giữ lại dữ liệu form, DB chưa có tin, sau đó gửi lại thành công. [Log baseline](baseline.txt)
