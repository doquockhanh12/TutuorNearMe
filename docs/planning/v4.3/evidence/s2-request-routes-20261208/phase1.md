# S2 · Pha 1 · Năm tuyến yêu cầu học desktop

Run `s2-request-routes-before-1662a69-20261208` đạt năm tuyến WEB-041, WEB-042, WEB-043, WEB-062 và WEB-063 trên Chromium 1440×900, Nest và PostgreSQL loopback. Từng tuyến kiểm lần mở đầu, F5, nội dung từ API, quyền khách, quyền sai vai trò, bề rộng và lỗi trình duyệt. Alias WEB-043 giữ nguyên Tutor và Offering khi chuyển tới form. [Bản dựng](../s2-tutor-radius-20261208/build.json) · [Baseline](baseline.txt)

Lượt đầu dồn quá nhiều phiên SSE vào cùng IP loopback và gặp 429. Lượt baseline tách các nhóm thao tác theo cửa sổ hạn mức thực của SSE, giữ kết nối thông báo và kiểm cả phản hồi API cùng nguồn. Lượt này đạt trên source hiện có.
