# S2 · Khóa ca đồng bộ danh mục Public và Search

Run baseline `s2-catalog-search-baseline-8212ac1-20261208` đạt 18/18 trên Website API desktop 1440×900. PostgreSQL cô lập chứa một môn và một trường đang hoạt động, danh mục đã lưu trữ, cấp học và kỹ năng tổng hợp. Test chọn vai trò Learner qua GoTrue thật để mở bộ lọc Search. [Bản dựng](../s2-selection-20261208/build.json) · [Log baseline](baseline.txt)

Ca xuyên tầng so môn đang hoạt động trên hai trang giới thiệu và bộ lọc Search. Sau khi fixture lưu trữ môn và trường trong DB, tải lại Search vẫn hiện cấp học nhưng loại môn đó. Tìm trường theo alias ở cả hai trang giới thiệu trả `200` với danh sách rỗng. Ca `TF-PUBLIC-04` có fixture lỗi nguồn riêng và `LGC-06` áp dụng cho nội dung Public.
