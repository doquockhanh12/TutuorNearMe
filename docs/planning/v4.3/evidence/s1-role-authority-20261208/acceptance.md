# Nghiệm thu S1 · phạm vi chuyển vai trò và chấp thuận thay đổi thông tin chính

Bản dựng `35d2e64-web-3d47ce8ccd81da22-api-56e694f41970f0d0`. SHA-256 Website là `3d47ce8ccd81da22519c4d5e84c472fea0e547dd8daa956d6d2f2a002421ed00`. SHA-256 API là `56e694f41970f0d030ea8b952ae2a93fd81abd0f5344a588b5e1b98234b14e2d`. Chromium desktop và PostgreSQL loopback dùng fixture tổng hợp.

- `API-195` xác nhận thiếu phiên, thiếu CSRF, sai ngữ cảnh, bốn biến thể DTO, và sai mật khẩu. Với phiên hợp lệ, tài khoản thuộc UID khác và ID chưa tồn tại đều trả 403. Trình duyệt dùng nút chuyển vai trò, vào đúng Tutor. Dữ liệu lớp và ví giữ đúng vai trò, tab Learner cũ nhận 409 khi ghi. Hai yêu cầu đổi đồng thời chỉ sinh một context Tutor, và phiên Learner cũ không mở thêm context. [HTTP](http-after.txt) · [E02](e02-after.txt)
- `API-208` với đúng phiên và proof của trình duyệt chỉ cho phép UID của flow chấp thuận. UID khác nhận 403, thiếu proof nhận 401, sai context nhận 409. Sau hai xác nhận riêng, một thử thách xác minh được gửi và DB có đúng hai biên nhận thuộc hai vai trò. Nút chấp thuận trên Website giữ form khi reload flow, rồi chuyển sang đúng bước xác minh. [HTTP](http-after.txt) · [Website](web-after.txt)
- `AV-52` hai yêu cầu tạo vai trò từ flow đã xác thực cho kết quả một account onboarding và một grant chờ kích hoạt. Gửi đồng thời yêu cầu bắt đầu đổi chính và xác minh chỉ mở một flow, gửi một thử thách và cập nhật định danh một lần. [HTTP](http-after.txt)

Backend đạt 114/114, E02 chạy trọn đạt 5/5 và Website/hồi quy S0 đạt 11/11. [Backend](http-after.txt) · [E02](e02-after.txt) · [Website](web-after.txt)
