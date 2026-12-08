# S2 · Bổ sung khóa đề API-077 và API-128

Run `s2-application-scope-before-e6eccc7-20261208` dùng Website `e6eccc7` và Nest `2b45db6`. Đọc lại tiêu chí của `T-API-077-SCOPE-ID` xác nhận danh sách theo mã lớp phải từ chối tài khoản ngoài phạm vi bằng 403 hoặc 404. OpenAPI quy định quyền theo phiên đã xác thực. Ca mới yêu cầu Tutor không có ứng tuyển nhận cùng phản hồi 404 cho lớp thật và mã lớp không tồn tại. Danh sách theo tài khoản vẫn trả 200 với danh sách rỗng khi Tutor chưa ứng tuyển. [Manifest V4.3](../../integration-manifest.json) · [OpenAPI](../../../../api/openapi.json)

`T-API-077-QUERY-EDGE` và `T-API-128-QUERY-EDGE` bổ sung hai thời điểm tạo cố định, biên trang, biên kích thước trang và lọc kết hợp trạng thái, thứ tự, thời gian có múi giờ. Ca dữ liệu hợp lệ trên biên đúng bằng thời điểm tạo trả duy nhất hồ sơ được phép xem.

Desktop đạt 5/6, unit đạt 8/9. Ca đỏ tái hiện đúng 200 với danh sách rỗng khi Tutor đọc danh sách theo mã lớp của người khác. [Desktop baseline](scope-baseline.txt) · [Unit baseline](scope-unit-baseline.txt)
