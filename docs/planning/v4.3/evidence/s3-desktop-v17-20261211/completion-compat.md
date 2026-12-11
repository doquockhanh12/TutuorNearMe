# S3 · API-251 · Tương thích gửi báo cáo hoàn thành

Bản dựng V17 chạy Website desktop, Backend và PostgreSQL cô lập. Ca `s3-completion-tutor-cutoff.live.test.mjs` gửi báo cáo qua API tương thích một mili giây trước hạn. Ca kiểm 401 khi thiếu phiên, 403 khi sai vai trò hoặc thiếu CSRF, 404 cho Gia sư ngoài lớp và 400 với DTO thiếu minh chứng. Ở đúng hạn và sau hạn không ghi báo cáo mới. Cùng operation nhận cùng biên nhận qua cả hai API, trạng thái giữ học phí và ledger giữ nguyên. [Kết quả backend](completion-compat-backend.txt)

Ca `s3-completion-submit-guards.live.test.mjs` kiểm nút gửi báo cáo thật trên desktop. Browser ghi hai POST tới `/completion-submit`, một lượt bị từ chối do DTO và một lượt hợp lệ. Trace ghi 0 POST tới `/complete`. Lượt đồng thời giữ một biên nhận và trạng thái đọc lại khớp API. [Kết quả Website](completion-compat-website.txt) · [Đính chính đã duyệt](../../lesson-completion-compat-errata.md) · [Bản dựng](build.json)
