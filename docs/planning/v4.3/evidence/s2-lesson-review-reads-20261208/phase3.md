# S2 · Nghiệm thu đọc đánh giá từ buổi học

Run `s2-lesson-review-reads-acceptance-c1f3ddb-20261208` dùng Website `c1f3ddb`, API `9078fc2`, Chromium desktop 1440×900 và GoTrue/PostgreSQL cô lập. [Định danh bản dựng](build.json)

| Ca bắt buộc | Quan sát |
|---|---|
| `T-API-125-CONTRACT`, `T-API-136-CONTRACT` | Các GET trả 200 application/json, private/no-store. Đối chiếu đúng ID, điểm 8 và 9, nội dung và ngày cố định của hai Lesson có nhận xét đã duyệt. Nhận xét còn pending vắng mặt. |
| `T-API-125-AUTH-RBAC`, `T-API-136-AUTH-RBAC`, `T-API-125-SCOPE-ID` | Khách và phiên có token hết hạn nhận 401. Vai trò Learner/Tutor sai route, Admin và Super Admin nhận 403. Learner chưa đủ xác minh bị chặn theo guard. Mã tài khoản thay cho tutor profile và profile không tồn tại nhận cùng 404. Tutor còn lại chỉ thấy danh sách của mình. |
| `T-API-125-QUERY-EDGE`, `T-API-136-QUERY-EDGE` | Hai trang một mục có thứ tự ổn định và `hasMore` chính xác. Hai biểu diễn múi giờ của cùng thời điểm khớp một nhận xét. Bộ lọc lỗi ngày, đảo ngày, khoảng quá dài, khóa query lạ và phân trang không hợp lệ nhận 400. |
| `T-API-125-WEB-LIVE`, `T-API-136-WEB-LIVE` | Trang Learner hiển thị 8,5/10 từ hai Lesson. Trang Tutor đọc nhận xét của chính vai trò đang dùng. Khi nguồn trả 500, hai trang hiện mã yêu cầu, giữ trạng thái rỗng ngoài màn hình và thử lại thành công tại chỗ. Chỉ hai nhận xét đã duyệt xuất hiện sau khi thử lại. |

Desktop 4/4 và 5/5 ca quyền đọc bổ sung. Hồi quy báo cáo Offering 3/3, E03 thuộc S2 2/2, API 35/35, Website 11/11 và S0 12/12. Lượt chạy gộp trước đó có timeout khởi tạo và được thay bằng hai lượt chạy riêng trên cùng SHA-256. [Desktop](acceptance.txt) · [Quyền đọc](roles.txt) · [Báo cáo Offering](offering-report.txt) · [E03](e03.txt) · [API](api.txt) · [Website](web.txt) · [S0](s0.txt)
