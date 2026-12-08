# S2 · Bổ sung ca quyền và phạm vi đọc ảnh đại diện

Trên cặp bản dựng `3bb6e3f`, ca tích hợp API với GoTrue và PostgreSQL cô lập đạt 1/1. Ca kiểm Học viên đọc ảnh đang hoạt động của Gia sư, thiếu ảnh, thu hồi, khách đọc cùng URL và lỗi Storage 503. Dữ liệu ảnh là PNG tổng hợp. Bộ guard Nest đạt 3/3 cho Học viên, Gia sư và Admin, đồng thời từ chối khách và Super Admin. [Bản dựng](build.json) · [Baseline tích hợp](scope-baseline.txt) · [Baseline guard](guard-baseline.txt)
