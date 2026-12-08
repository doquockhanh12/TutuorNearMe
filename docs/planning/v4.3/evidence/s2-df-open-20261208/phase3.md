# S2 · Nghiệm thu tin lớp Open theo DF-01

Website `54c6da2` và Nest `8212ac1` dùng fixture GoTrue, PostgreSQL trên loopback. Chromium dùng desktop 1440×900. Mỗi ca có dữ liệu tổng hợp riêng. [Bản dựng và SHA-256](build.json)

| Run ID | Kết quả |
|---|---|
| `s2-df-open-acceptance-54c6da2-20261208` | 1/1 `TE-E04-02`. Duyệt hai tin Open đang hiện, 0 gia sư được chốt và 0 Lesson. Tiêu đề sửa đọc lại đúng ở danh sách và chi tiết sau F5. Thời khóa biểu trống. Sau khi Tutor nộp đơn, API từ chối sửa học phí và chặn sửa tiêu đề. Giá vẫn `180000` VND và PostgreSQL không có Lesson mới. [Log](acceptance.txt) |
| `s2-df-e04-regression-54c6da2-20261208` | 4/4 ca E04 đã khóa cho S2. Kiểm thêm rút đơn, chọn ứng viên đã rút, hạn chế nhận lớp và báo cáo theo đúng revision. [Log](e04.txt) |
| `s2-df-regression-54c6da2-20261208` | 206/206 ca API, 34/34 ca Website và 10/10 ca hợp đồng S0. [API](api.txt) · [Website](web.txt) · [S0](s0.txt) |

Ca này chứng minh `DF-01` với tin chưa ghép. Luồng đã ghép, buổi học, đối chiếu đánh giá và tổng số qua nhiều vai trò tiếp tục theo các ID DF và Legacy tương ứng. [Quyết định áp dụng DF](../s2-open.md)
