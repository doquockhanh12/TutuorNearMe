# S2 · Pha 1 · Ảnh đại diện desktop

Run `s2-avatar-before-c1f3ddb-20261208` dùng Website `c1f3ddb` cùng API `9078fc2`, Chromium desktop 1440×900 và GoTrue/PostgreSQL cô lập. Tệp PNG 4×4 tổng hợp. Fixture chặn yêu cầu Storage và chỉ cho phép gửi theo URL đã cấp trong bộ thử. Các yêu cầu Auth đi qua GoTrue loopback. [Bản dựng](../s2-lesson-review-reads-20261208/build.json)

Lượt đầu xác nhận 2/3 ca, gồm upload, confirm, ảnh sau khi đọc từ máy chủ và xóa trên hồ sơ Tutor. Ca đọc metadata chỉ thiếu mã yêu cầu và thao tác thử lại khi nguồn lỗi. [Kết quả lượt đầu](upload-existing.txt)

Lượt khóa đề đạt 1 PASS, 2 FAIL, 0 SKIP. Ca API kiểm CSRF, context, dữ liệu sai, upload lặp, cùng vai trò ngoài quyền confirm, tệp chưa tới và PNG sai, nội dung có hash đúng và thu hồi qua API. Hai ca chủ đích đỏ khi Website mất mã yêu cầu cho cả metadata và nội dung ảnh sau lỗi nguồn 500. Hai ca yêu cầu người dùng có thể thử lại trên cùng hồ sơ. [Log baseline](baseline.txt)
