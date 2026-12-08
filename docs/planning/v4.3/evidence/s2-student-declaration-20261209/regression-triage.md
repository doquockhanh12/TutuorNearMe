# S2 · Tách fixture thử lại khỏi hạn mức kiểm duyệt

Lượt hồi quy gộp ghi nhận 22/23. Ca tạo và sửa tin giữ trạng thái chờ vì Học viên tổng hợp đã dùng cùng hạn mức với các ca đứng trước. Khi có ít nhất ba tin trong mười phút, API ghi tín hiệu `EXCESS_SUBMISSIONS` và giữ tín hiệu này khi sửa ngay sau đó. Ca tạo và sửa chạy riêng đạt 1/1 trên cùng bản dựng. [Quy tắc kiểm duyệt](../../../../../supabase/migrations/20261129116000_class_post_automatic_moderation.sql)

Fixture thử lại `LRN-15` dùng một Học viên tổng hợp riêng. Ca giữ nguyên mất phản hồi sau khi DB ghi, F5, tab thứ hai, cùng operationId và cùng định danh. Hợp đồng hạn mức và các kỳ vọng của ca chỉnh sửa giữ nguyên.
