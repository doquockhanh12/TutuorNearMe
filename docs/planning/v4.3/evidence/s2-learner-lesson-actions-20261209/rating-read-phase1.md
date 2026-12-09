# S2 · Bổ sung khóa ca đọc quyền đánh giá sau tải lại

`LRN-34` cần lấy quyền đánh giá và đánh giá đã lưu từ nguồn của buổi. Test PGlite đỏ SQL `42883` do chưa có phép đọc theo đúng chủ buổi. Ca yêu cầu phân biệt buổi chưa hoàn tất, buổi đủ điều kiện, đánh giá đã lưu, lớp đã quyết toán và phiên ngoài quyền. Thao tác ghi đánh giá hiện dùng API và quy tắc quyết toán sẵn có. [Baseline](rating-read-baseline.txt) · [API Spec mục 4.7 và 4.14](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)
