# S2 · Pha 1 bổ sung · Dữ liệu lỗi đọc avatar

Lượt `s2-avatar-metadata-isolated-20261209` trên [bản dựng tích hợp](../s2-lesson-actions-20261209/build.json) tái hiện ca metadata đỏ. Header và trang hồ sơ đều có thể đọc cùng URL. Fixture cũ chỉ trả 500 cho lượt đọc đầu và không bảo đảm trang hồ sơ nhận phản hồi lỗi. [Ca baseline](baseline.txt)

Fixture trả 500 cho mọi GET đến metadata trong thời gian mở hồ sơ. Sau khi kiểm đúng vùng báo lỗi và mã yêu cầu, gỡ fixture rồi giữ nguyên kiểm nút thử lại trả 200 và hết báo lỗi. Ca metadata đã đạt. Cùng lượt này hai ca giải mã PNG trả 422 và được giữ trong log để đối chiếu riêng. [Lượt chạy lại](rerun.txt)
