# Kho mật khẩu Auth theo UID

- Migration `20261207100000_auth_uid_password_storage.sql` tạo kho mật khẩu riêng theo UID, chuyển các credential Learner/Tutor đã thống nhất và ngăn ghi bản sao xuống bảng Auth theo vai trò.
- SHA-256 migration `d36c710e651cffd905732b76f6606efcc30d87c243b416c2bb91861783d23552`. SHA-256 SQL xóa staging `9eb5584f37b8f0eef4ee5b0c317a20dbb54ae87f6b1b7fe0308768dc35a8eae0`.
- Quy tắc staging đã chốt ngày 07/12/2026. Chỉ nhóm UID cũ có nhiều bản ghi băm khác nhau thuộc tác vụ xóa mật khẩu. Script xóa giá trị mật khẩu trong bảng Auth theo vai trò và trường `auth.users.encrypted_password` của nhóm này, thu hồi phiên và giữ UID, role account cùng các grant đã duyệt. Người dùng có thể đặt lại mật khẩu qua định danh chính đã xác minh với grant hợp lệ. [Quyết định S1](../../s1-open.md)
- PostgreSQL cô lập đạt 1/1. Kiểm tra migration dừng với dữ liệu xung đột khi chưa dọn, dọn đúng nhóm UID mục tiêu, giữ grant và phiên không thuộc diện dọn, chuyển vai trò với credential bcrypt cũ, và khôi phục một mật khẩu cho cả hai vai trò. [Log PostgreSQL](postgres.txt)
- API biên dịch thành công và Vitest đạt 192/192. [Log Vitest](vitest.txt)
- Playwright desktop đạt 1/1 với kho credential mới, gồm đổi mật khẩu từ Cài đặt bảo mật và đăng nhập lại qua vai trò còn lại. Kiểm tra Node của Website và S0 đạt 33/33. [Log Playwright](playwright.txt) · [Log Node](web-node.txt)
- Đã áp dụng migration và dọn mật khẩu đúng 1 UID trên dự án staging `gxplhjprdiomwdrmjwge` ngày 07/12/2026. Truy vấn sau commit xác nhận 16 role account, 16 grant, 9 credential theo UID và 0 credential Learner/Tutor còn ở bảng theo vai trò. [Bằng chứng staging](staging.md)
- Kiểm khóa SDD và baseline V4.2 đạt. Checklist S1 giữ trạng thái chưa nghiệm thu.
