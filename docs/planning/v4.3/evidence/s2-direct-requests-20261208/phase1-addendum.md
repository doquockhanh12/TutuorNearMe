# S2 · Bổ sung khóa đề yêu cầu trực tiếp

Bổ sung Tutor không thuộc yêu cầu để kiểm API đọc, chấp thuận và từ chối. Thêm phiên sai context khi tạo yêu cầu và Offering không tồn tại. Fixture duy trì lỗi đọc trên bốn màn list/chi tiết đến ngay trước thao tác thử lại. Cách này giữ đúng lỗi nguồn dù màn hình tự truy vấn lại với bộ lọc ban đầu. Run `s2-direct-requests-relocked-before-71a94cb-20261208` giữ 5 PASS, 3 FAIL đúng lỗi Website ban đầu. [Log baseline](baseline-relocked.txt)

Hồi quy địa chỉ Learner từng tìm tên Offering trên toàn trang và chọn phần tử trùng trong hộp thoại báo cáo đang đóng. Selector mới kiểm đúng tên Offering trong form gửi yêu cầu, cùng địa chỉ do máy chủ trả về.
