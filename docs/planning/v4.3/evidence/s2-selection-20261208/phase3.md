# S2 · Nghiệm thu chọn ứng viên và báo cáo theo revision

Nguồn dựng Website và Nest lấy từ `ab24f61` cùng hai file đã đối chiếu với commit triển khai `8212ac1`. Các lần kiểm dùng một cặp artifact API và Website, Chromium desktop 1440×900 và PostgreSQL, GoTrue trên loopback với fixture tổng hợp. [Định danh bản dựng và SHA-256](build.json) · [Baseline có chủ đích](../s2-e04-20261208/expanded-phase1.md)

| Run ID | Kết quả |
|---|---|
| `s2-selection-e03-e04-8212ac1-20261208` | 4/4. Chạy lại ca E03 của S2 cùng ba ca E04 về chọn ứng viên và báo cáo. [Log](e03-e04.txt) |
| `s2-selection-acceptance-8212ac1-20261208` | 3/3. Learner bấm nút chọn sau khi Tutor A rút đơn qua Website. API trả `409`, modal hướng dẫn tải lại danh sách, không có ứng viên được chọn, yêu cầu học hay giao dịch. Tutor C không gửi được đơn và có lối tới `/appeals`. [Log](acceptance.txt) |
| `s2-selection-api-8212ac1-20261208` | 241/241. Hồi quy API lớp, báo cáo, quyền đọc danh mục, hợp đồng hồ sơ và lịch cũ. [Log](api.txt) |
| `s2-selection-gates-8212ac1-20261208` | 23/23 hồi quy Website về lỗi, giữ học phí, hợp đồng transport và `LGC-06`. Kiểm thêm 11/11 ca hợp đồng và clock S0. [Website](web.txt) · [S0](s0.txt) |

`API-226` trả `401` cho khách, `403` khi thiếu CSRF hoặc chủ tin tự báo, `400` cho bốn biến thể DTO và `409` cho revision sai. Hai lần gửi song song cùng mã ghi một báo cáo. Hai actor độc lập chuyển tin sang ẩn và replay giữ biên nhận cũ. Ledger không đổi. Modal dùng revision thật, xử lý lỗi xác thực payload bằng tiếng Việt và không còn thấy tin sau tải lại khi API đã ẩn tin.
