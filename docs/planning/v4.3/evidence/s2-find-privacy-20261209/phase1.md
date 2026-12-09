# S2 · Pha 1 bổ sung · Quyền riêng tư TF-FIND-02

Lượt `s2-find-privacy-baseline-20261209` đạt 2/2 trên [cặp bản dựng baseline](../s2-direct-tracking-20261209/build.json) với PostgreSQL, GoTrue và ba tài khoản tổng hợp. [Log](baseline.txt)

Hồ sơ Gia sư và Offering trả 401 cho khách, 403 cho Học viên chưa xác minh và 200 cho Học viên đủ điều kiện. Danh mục tìm kiếm vẫn trả 200 cho Học viên chưa xác minh. Gia sư nhận chi tiết bài đang tuyển từ API trước BIND, còn ID Học viên, địa chỉ nhà, tọa độ và trường được loại khỏi phản hồi dù bài đăng giữ địa chỉ thật của fixture trong DB.
