# S2 · Nghiệm thu luồng yêu cầu học desktop

Run `s2-request-flow-1662a69-20261208` đạt 10/10 ca trực tiếp và 6/6 ca gia hạn trên cùng bản dựng Chromium 1440×900 với API và PostgreSQL cô lập. Các API của luồng đã có bằng chứng riêng. [Bản dựng](../s2-tutor-radius-20261208/build.json) · [Yêu cầu học](flow-desktop.txt) · [Hồi quy gia hạn](flow-renewal-regression.txt)

- `TF-REQUEST-01` kiểm tạo bằng Offering và giá do máy chủ quyết, chờ phản hồi Gia sư và lưu đúng điều kiện trước bước giữ tiền.
- `TF-REQUEST-02` kiểm sai quyền và dữ liệu, cùng mã 409 khi hết hạn phản hồi. Hết hạn giữ nguyên yêu cầu, số dòng ledger, giữ học phí và Lesson.
- `TF-REQUEST-03` chạy chấp thuận đồng thời với hủy. Gửi lại kết quả chấp thuận cũ không mở lại yêu cầu hủy hay tạo Lesson hoặc giữ học phí.
- `TF-REQUEST-04` đối chiếu trạng thái chờ và kết thúc giữa hai vai trò sau F5. Ca lỗi nguồn hiện mã yêu cầu và cho thử lại tại chỗ.
- Gia hạn tái hiện trường hợp trực tuyến và tại nhà, xác nhận đúng địa chỉ lớp cũ rồi chỉ ghi một yêu cầu chưa giữ học phí. Chu kỳ tài chính và lịch lớp mới thuộc lượt nghiệm thu S5.
