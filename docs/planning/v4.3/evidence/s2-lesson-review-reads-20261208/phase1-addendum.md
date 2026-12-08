# S2 · Bổ sung khóa đề quyền đọc đánh giá

Run `s2-lesson-review-roles-9078fc2-20261208` đạt 5/5 tại điểm vào HTTP của Nest. Fixture xác thực đẩy từng vai trò Admin, Super Admin và Learner có trạng thái eKYC chưa xác minh, đang xử lý hoặc bị từ chối qua guard thật của endpoint. Cả hai quyền quản trị nhận 403 ở hai API và service đọc không được gọi. Learner chưa xác minh nhận mã yêu cầu xác minh trước khi đọc đánh giá công khai. [Kết quả quyền đọc](roles.txt)
