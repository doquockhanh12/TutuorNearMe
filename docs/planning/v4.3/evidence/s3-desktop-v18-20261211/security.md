# S3 · C-07 · Quyền và phạm vi trên V18

Ma trận 67 ID kiểm đường xác thực, vai trò, CSRF và phạm vi sở hữu trên 34 API S3. API thật chạy trên Nest và PostgreSQL cô lập, dùng tài khoản tổng hợp. Bản ghi quyền liên kết từng ID V4.3 với ca kiểm đã chạy. [Bản dựng](build.json) · [Chỉ mục](security-case-index.json) · [Ma trận native](api-native.txt)

- Ca cùng UID giữ riêng phạm vi Gia sư và Học viên. Ma trận Admin và SuperAdmin kiểm quyền đọc chéo theo từng loại hồ sơ. Danh sách và chi tiết buổi kiểm phiên khách và tài khoản ngoài lớp trực tiếp. [Quyền đọc lịch](calendar-integration.txt)
- Kiểm dấu phiên và CSRF qua luồng chuyển vai trò, làm mới phiên, thay mật khẩu và các API ghi. Hồ sơ Admin yêu cầu CSRF đúng phiên và từ chối quyết định khi thiếu. [Phiên và hồ sơ điểm danh](security-confirmations.txt)
- Tệp bài và ảnh minh chứng kiểm quyền theo đối tượng, phiên bản, phạm vi URL ký và lỗi khi người ngoài lớp truy cập. Log chỉ lưu kết quả kiểm thử và mã hỗ trợ tổng hợp.
