# S2 · Nghiệm thu thử lại đăng tin desktop

Run `s2-lrn-15-994cab0-20261209` đạt 3/3 ca API và desktop bằng Nest, PostgreSQL và GoTrue cô lập, 17/17 ca Web và 12/12 ca S0 cùng cặp bản dựng. [Bản dựng](build.json) · [API và desktop](live.txt) · [Web](web.txt) · [S0](s0.txt)

Khi API đã ghi tin mà trình duyệt mất phản hồi, màn hình giữ nội dung và cho thử lại. Tải lại và gửi cùng điều kiện từ tab thứ hai giữ nguyên operationId, nhận lại cùng định danh tin và DB chỉ có một tin. Ca hồi quy kiểm lỗi đầu vào, cập nhật cũ và mất phản hồi khi hủy. Trình duyệt giữ mã thao tác và khóa băm theo tài khoản tối đa 24 giờ, xóa bản ghi theo dõi khi API xác nhận thành công, và không lưu nội dung biểu mẫu trong đó.
