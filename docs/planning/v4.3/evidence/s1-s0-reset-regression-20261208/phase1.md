# Hồi quy S0 khi chạy migration Auth UID của S1

Hai lượt `s1-v43-recovery-s0-reset` và `s1-v43-recovery-s0-reset-r2` kết thúc ở cổng 10 giây trên PostgreSQL 17 loopback. Kiểm role seed, timestamp và rollback kiểm SuperAdmin đứng trước phép đo. Sau mỗi lần clone, script đọc toàn bộ bảng theo câu lệnh tuần tự ba lần để băm trạng thái. [Hai lỗi giới hạn thời gian](reset-before.txt)

Phép đo tiếp tục tính cả clone, seed và xác minh. Mỗi bảng giữ nguyên tên schema, thứ tự và dữ liệu tuần tự hóa trên PostgreSQL. Hai vòng phải đồng nhất trước seed, sau seed và sau rollback, với đúng bảy UID và bảy tài khoản được thêm. Giới hạn của từng vòng vẫn dưới 10 giây.
