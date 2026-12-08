# S2 · Pha 1 · Thử lại đăng tin sau mất phản hồi

Hai ca khóa `LRN-15` trên bản dựng `3bb6e3f`. Chromium 1440×900 kiểm nút xác nhận bị khóa lúc chờ, phản hồi đã ghi bị ngắt, form vẫn giữ dữ liệu trước khi tải lại, và gửi lại cùng điều kiện từ tab thứ hai. Ca API thật dùng DB PostgreSQL và GoTrue cô lập. Ca trình duyệt dùng fixture có trạng thái theo operationId để tái hiện nhanh. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Baseline](baseline.txt)

Hai ca đỏ đúng ở operationId. Request thứ hai giữ các điều kiện đã nhập và nhận 201 nhưng dùng mã thao tác mới sau F5. Tiêu chí đạt yêu cầu cùng mã thao tác, cùng định danh tin và chỉ một bản ghi.
