# S1 V4.3 · khóa đề phiên giới hạn và phản hồi ghi bị gián đoạn

Các ca dùng Website API, Chromium desktop và DB PostgreSQL cô lập.

- `CORE-02` mô phỏng máy chủ ghi liên hệ một lần rồi mất phản hồi. Transport trả lỗi mạng và không tự gửi lại. Lượt gửi lại chủ động với cùng operation ID nhận đúng biên nhận. [Unit](core02-unit.txt)
- Ca Tutor bị kỷ luật tạo một basis có thời hạn cho account thử nghiệm, kiểm phiên cũ, phiên giới hạn mới, các route cho phép và cách ly Learner cùng UID. Ca đầu đọc `auth/me` ngay sau click, trước phản hồi chọn vai trò. Fixture chờ đúng POST chọn vai trò và kiểm scope trên phản hồi trước khi đọc `me`. [Baseline](scope-before.txt)
