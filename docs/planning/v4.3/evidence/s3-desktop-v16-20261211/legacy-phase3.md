# S3 · LES-27 · Đọc dữ liệu qua hai bản Website

Chromium desktop chạy lần lượt Website V12 và V16 trên cùng Backend V16 và PostgreSQL cô lập. Hai bản mở đúng lịch đã chốt và bài tập đã nộp. Điểm 0 được giữ khi đọc lại, bản mới ghi điểm 7 với revision 2 và bản cũ đọc lại cùng kết quả. Lịch, ngày, khoản giữ 720.000 đồng và các bút toán giữ nguyên. [Kết quả desktop](legacy-web.txt) · [Định danh V16](build.json) · [Định danh V12](../s3-desktop-v12-20261211/build.json)

Ca lưu dữ liệu trước migration chạy toàn bộ migration cửa sổ hoàn thành và phần DDL/backfill phiên bản tệp của migration bài tập trên PGlite. Ca kiểm giữ nguyên trạng thái lớp và buổi, ngày, học phí, ledger, điểm 0, ID và version tệp. Toàn bộ chuỗi migration PostgreSQL đã chạy trong ca desktop với DB tạo mới. Chứng cứ nâng cấp dữ liệu cũ dùng hai đoạn migration nêu trên. [Kết quả SQL](legacy-sql.txt) · [Ca migration](../../../../../apps/api/test/v4/s3-legacy-lesson-upgrade.v4.spec.ts)
