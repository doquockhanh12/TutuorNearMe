# TutorNearMe · Kết nối web với API trên Windows

Nhánh `rebuildallsrouce`, mốc Git `57bd3be`, ngày 15/12/2026. Các thay đổi vẫn ở thư mục làm việc. Không commit, push hay triển khai.

**Kết quả theo phạm vi** — 745/746 lượt kiểm tra TAP trong các nhóm có kết quả cuối cùng, tính cả 4/5 ca hiển thị nội dung ở tệp đã khóa. Các ca có thể giao nhau. Không cộng dồn các lần chạy lại, 9 ca Playwright xác thực, 982 ca Vitest backend hay lượt DEMO dừng sớm vào số này. Kết quả xác nhận luồng cục bộ, chưa phải biên bản phát hành.

## Mở trên máy này

Chạy từ thư mục gốc với PowerShell 7 và các bản dựng đã tạo trên máy.

```powershell
pwsh -NoProfile -File tools/local/preview-desktop.ps1
```

Terminal hiển thị URL cục bộ và hai tài khoản dùng trong phiên. Mở URL và chọn vai trò sau khi đăng nhập. Nhấn Enter để dừng và dọn cơ sở dữ liệu tạm. Mỗi lần mở có dữ liệu riêng. Dùng thêm `-Check` để kiểm tra hai lượt đăng nhập bằng Chromium rồi tự dừng. Lệnh này đã đưa học viên vào `/learner/search` và gia sư vào `/tutor/dashboard`. Trình khởi chạy sử dụng chứng chỉ công khai có sẵn trên máy trong riêng phiên chạy nếu cần. Tệp chứng chỉ tạm đã được dọn sau lượt kiểm tra.

## Phạm vi đã kiểm tra

- Bản dựng API sử dụng Nest, PostgreSQL và GoTrue cục bộ. Đã kiểm tra đề xuất gia hạn, từ chối, học phí, số dư, lịch và phản hồi khi có lỗi. Xem [28 ca lớp học, lịch và kháng cáo](../desktop-lesson-appeals-20261215/verification.md).
- Bộ web cấp ứng dụng đạt 507/507. Playwright đạt 9/9 với phản hồi xác thực giả lập, gồm lỗi tải hồ sơ sau khi máy chủ chấp nhận lựa chọn vai trò. Thử tải lại không gửi lại thao tác chọn. Chưa xác minh tải lại toàn trang khi lỗi hồ sơ vẫn tiếp diễn.
- Vitest chạy riêng trên 96 tệp backend được chọn đạt 982/982. Kết quả này có trước bản sửa ràng buộc biên nhận quản trị. Các ca kiểm tra quản trị mới dùng cơ sở dữ liệu tạm khởi tạo với bản sửa.
- Ba tệp SQL bổ sung trong `supabase/migrations` xử lý từ chối gia hạn, minh chứng kháng cáo và biên nhận thao tác quản trị. Chỉ áp dụng trên dữ liệu thử. Mã băm bản dựng bao gồm ba thư mục dist. Mã băm tệp SQL được lưu riêng.
- Kho tệp riêng và giao dịch bên ngoài dùng mô phỏng có kiểm soát. Không dùng giấy tờ, tài khoản khách hàng hoặc tiền thật.

## Vấn đề đã phát hiện

- Tài khoản quản trị gửi lệnh tạm khóa học viên từng nhận HTTP 500. PostgreSQL từ chối loại biên nhận với SQLSTATE 23514. Bản sửa giữ điều kiện hiện có và cho phép thêm đúng ba loại thao tác đang được máy chủ sử dụng. Đã kiểm tra tạm khóa, mở khóa và lịch sử sau khi tải lại. Xem [đối chiếu lỗi và kết quả sau sửa](../desktop-admin-actions-20261215/verification.md).
- Khi chạy nhiều bộ đồng thời, bốn nhóm có lỗi chờ trang, chọn vai trò hoặc kết nối. Lượt đầu đạt 16/17 ca tài chính, 6/7 ca kiểm duyệt, 33/34 ca quản trị tài chính và 30/31 ca ví (một ca bị hủy). Từng tệp bị ảnh hưởng đã đạt khi chạy lại. Lượt thưởng ban đầu bị ngắt khi lấy phiên CSRF. Lần chạy riêng với đồng hồ thử đạt 18/18, gồm các chu kỳ được mô phỏng từ lịch sử và thao tác trên trình duyệt. Khi chạy lại nhóm kiểm duyệt có một lần trình xem PDF không hiển thị trang đầu trong giới hạn 5 giây. Chạy tuần tự đến hết các nhóm trên, kết quả cuối cùng lần lượt đạt 17/17, 7/7, 34/34 và 31/31. Các lần chạy lại này giữ nguyên điều kiện kiểm tra và giới hạn thời gian.
- Một phép thử danh mục trường cũ đã không ổn định do kiểm tra ngay sau khi thấy dòng dữ liệu có sẵn. Lần chạy riêng trên bản dựng này đạt 7/7. Hai ca mới dùng dữ liệu khác nhau giữa các trang để kiểm đúng truy vấn và kết quả cho hai vai trò.

## Giới hạn nghiệm thu

- Tệp khóa `s2-output-encoding.api.test.js` [đạt 4/5](encoding.txt). Ca còn lại đòi nội dung kháng cáo qua `GET /api/admin/appeals/:id`, tuyến không có trong hợp đồng hiện hành. Danh sách quản trị chỉ hiển thị trường được phép. Chi tiết tranh chấp nằm ở tuyến tài chính có kiểm tra quyền. Không mở thêm dữ liệu riêng tư để thỏa giả định cũ.
- Bộ DEMO cũ được dừng khi có [27/290 ca có kết quả](legacy-partial.txt), gồm 14 đạt và 13 lỗi. Một số ca còn chờ câu chữ, tab hoặc bộ chọn của giao diện cũ. Chưa phân loại toàn bộ 13 lỗi. Hai tệp chứa tám ca ảnh chụp có đích ghi cố định vào hồ sơ Windows khác đã được loại khỏi lệnh chạy ngay từ đầu.
- Cổng SDD báo hai tệp có thay đổi Git chưa commit, gồm `s4-rewards.live.test.mjs` và `s4-wallet-balances.live.test.mjs`. 254 mã băm đã kiểm tra khớp khóa, gồm 243 mã gốc. Chưa ký nghiệm thu S4, S5 hoặc S6. Bảng theo dõi chính thức vẫn ở S4 70/86, S5 0/73 và S6 0/168. Không xác nhận Quỹ trên Staging, kết quả triển khai hay diễn tập rollback.
- Trường hợp tranh chấp muộn bị từ chối HTTP 409, nhưng mã xung đột chung chưa khớp `DISPUTE_WINDOW_CLOSED` trong E07. Không gán mọi xung đột tài chính thành hết hạn.


## Các lần chạy đã đối chiếu trên máy

- [b13-s5](b13-s5.txt) · 5/5
- [b13-rank](b13-rank.txt) · 5/5
- [b13-history](b13-history.txt) · 2/2
- [b13-web](b13-web.txt) · 507/507
- [b13-roles](b13-roles.txt) · 36/36
- [b13-notify](b13-notify.txt) · 1/1
- [b13-renew](b13-renew.txt) · 10/10
- [b13-df](b13-df.txt) · 12/12
- [b13-pay-disabled](b13-pay-disabled.txt) · 3/3
- [b13-learner](b13-learner.txt) · 9/9
- [b13-roles-more](b13-roles-more.txt) · 33/33
- [b13-public](b13-public.txt) · 7/7
- [b13-directory3](b13-directory3.txt) · 1/1
- [b13-rewards-rerun](b13-rewards-rerun.txt) · 18/18
- [b13-admin-actions](b13-admin-actions.txt) · 3/3
- [b13-finance-final](b13-finance-final.txt) · 17/17
- [b13-wallet-final](b13-wallet-final.txt) · 31/31
- [b13-media-final](b13-media-final.txt) · 7/7
- [b13-management-final](b13-management-final.txt) · 34/34

Các nhóm đạt trong bảng trên có tổng cộng **741/741** lượt kiểm tra TAP. Có thể có ca chung khi hai lần chạy cùng kiểm tra một chức năng. Kết quả bổ sung và thông tin bản dựng nằm trong [biên bản](runs.json).
