# S1 V4.3 · hồi quy snapshot điều khoản

Run `s1-v43-policy-boundaries-regression` trên `17f12c7` với embedded PostgreSQL. Ca snapshot lỗi ngay khi áp dụng migration `20261129111000_class_participant_legal_snapshots.sql`. Migration chuẩn hóa định nghĩa hàm về LF trước khi so anchor. Fixture lại đưa anchor CRLF từ checkout Windows vào tham số. Snapshot độc lập PostgreSQL dùng cho E01 đã nạp cùng migration thành công.

Giữ các kiểm tra version hiệu lực, hash, chủ vai trò, biên nhận, lớp accepted và bản ghi thanh toán; fixture chuẩn hóa dòng SQL về LF như launcher của PostgreSQL loopback. [Bản nền](before.txt)

Ca bổ sung công bố V2 khi lớp V1 đã accepted, sau đó kiểm lớp cũ vẫn thực hiện được thao tác và giữ nguyên snapshot. Yêu cầu mới thiếu biên nhận V2 bị chặn bằng TF010, yêu cầu hợp lệ đi tiếp với snapshot chứa hash và biên nhận V2. [Lượt V2](after.txt)
