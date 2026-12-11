# S3 · Luồng ghép lớp, bài tập và hồi quy desktop V18

Các ca native chạy DB cô lập, mỗi ca gieo lớp, giá, tài khoản và dữ liệu tổng hợp riêng. Luồng ghép lớp kiểm cửa sổ một giây, xung đột lịch và tuyến di chuyển, lịch bốn tuần, lớp gia hạn, rollback và retry. Trường hợp sát hạn chỉ giữ một kết quả đúng. Hai vai trò chung UID không tự ghép. [Bản dựng](build.json) · [20 ca native](legacy-native.txt) · [Biên và bộ giải](legacy-and-boundaries.txt) · [Đối chiếu hai màn](legacy-flow-confirmations.txt)

Bài tập đối chiếu thời điểm ghi Storage với hạn nộp, bản thay, khóa trước download, bytes của từng version, điểm 0 và replay. Lock tệp, quyết toán và scan dùng phiên bản thật trong DB cô lập. Bộ SQL chạy lại với các migration chuẩn hóa LF như runner native, sau khi xác nhận ba tệp test khớp source. Lượt này đạt 29/29. [Ca SQL](homework-completion-lf.txt) · [Guard và phạm vi tệp](api-native.txt)

Ca dùng bàn phím và reflow, phòng học, cửa sổ giữ nguyên ordinal khi hủy buổi kế tiếp, dữ liệu qua hai bản Web và bản nâng cấp đích đều được đối chiếu. Ca nâng cấp dữ liệu cũ chạy migration cửa sổ hoàn thành và phần backfill phiên bản bài tập bằng dữ liệu gieo trước migration. [Native](legacy-native.txt) · [Hạn và dữ liệu cũ](attendance-sql.txt)
