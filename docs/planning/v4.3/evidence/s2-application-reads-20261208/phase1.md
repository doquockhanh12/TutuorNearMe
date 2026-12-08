# S2 · Pha 1 · Đọc hồ sơ ứng tuyển

Run `s2-application-reads-before-d87d941-20261208` dùng Chromium 1440×900, Website `8a9c16e` và Nest `2b45db6`. PostgreSQL và GoTrue cô lập dùng hai Learner, hai Tutor, học phí cố định 180.000 VND và lịch thứ Ba 17:00 theo giờ Việt Nam. Hai hồ sơ của Tutor có trạng thái chờ và đã rút. Một Tutor độc lập không có đơn ứng tuyển. [Bản dựng baseline](../s2-learner-flow-20261208/build.json)

API-077 và API-128 đạt phân trang, lọc trạng thái, quyền đọc và cách ly theo tài khoản trên DB test. Bổ sung ca HTTP kiểm Administrator, SuperAdmin và phiên hết hạn. HTTP đạt 21/21. [Log HTTP](http-baseline.txt)

Desktop đạt 1/5 ca, với 4 ca đỏ có chủ đích và 0 SKIP. Chi tiết lớp và hộp thoại so sánh của Learner hiện lỗi nguồn nhưng thiếu thao tác thử lại tại chỗ. Tab ứng tuyển tìm lớp và tab đang ứng tuyển trong Lớp dạy của Tutor mất mã yêu cầu khi API trả 500. [Log desktop](baseline.txt)
